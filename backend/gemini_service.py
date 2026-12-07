"""Gemini text generation with strict usage limits, caching and template fallback.

- Called only from an explicit user action (Explain / Kannada button) on an X-ray or a visit.
- Results cached on the study per language + content hash, so repeats cost nothing.
- Only clinical text is sent (finding, care plan, visit note): no images, no names, no personal details.
"""
import hashlib
import logging
import threading
import time
from datetime import date

import httpx

import config

log = logging.getLogger("dtl.gemini")

LANG_NAMES = {"en": "English", "kn": "Kannada"}

_lock = threading.Lock()
_usage = {"day": date.today().isoformat(), "count": 0, "last": 0.0}


def is_configured() -> bool:
    return bool(config.GEMINI_API_KEY)


def usage() -> dict:
    with _lock:
        return {"day": _usage["day"], "used": _usage["count"], "limit": config.GEMINI_DAILY_LIMIT}


def cache_key(lang: str, content: str) -> str:
    return f"{lang}:{hashlib.sha1(content.encode()).hexdigest()[:12]}"


def _reserve_call() -> str | None:
    """Returns a reason string if the call must be skipped, else None."""
    with _lock:
        today = date.today().isoformat()
        if _usage["day"] != today:
            _usage.update(day=today, count=0)
        if _usage["count"] >= config.GEMINI_DAILY_LIMIT:
            return "daily AI limit reached"
        wait = config.GEMINI_MIN_INTERVAL_S - (time.time() - _usage["last"])
        if wait > 0:
            return f"please wait {wait:.0f}s and try again"
        _usage["count"] += 1
        _usage["last"] = time.time()
        return None


_PROMPTS = {
    # X-ray finding + care plan
    "xray": {
        "intro": "You help patients understand their bone X-ray result and their doctor's care plan.",
        "sections": '"What this means", "What to do every day", "Get help right away if"',
        "extra": "- If the finding came from AI and was not confirmed by a doctor, say the doctor will confirm it.",
    },
    # Signed clinic visit note
    "visit": {
        "intro": "You help patients understand the summary of their clinic visit, written by their doctor.",
        "sections": '"Why you came", "What the doctor found", "What to do next"',
        "extra": ("- For medicines, only say \"take your medicines exactly as written on your prescription\". "
                  "Never name a medicine or a dose.\n"
                  "- Medical terms must be explained in everyday words."),
    },
}


def build_prompt(content: str, lang: str, kind: str = "xray") -> str:
    language = LANG_NAMES.get(lang, "English")
    p = _PROMPTS.get(kind, _PROMPTS["xray"])
    return f"""{p['intro']}

Rewrite the information below for a patient, in simple {language} that a 12-year-old could follow.
Rules:
- Use exactly three short sections with these headings (translated to {language}):
  {p['sections']}.
- Keep it under 220 words. Use short bullet points.
- Do NOT add any new diagnosis, medicine names or doses.
- Do NOT contradict the doctor. If something is unclear, say "ask your doctor".
{p['extra']}

Information:
{content}
"""


def _call_gemini(prompt: str) -> str:
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{config.GEMINI_MODEL}:generateContent"
    headers = {"x-goog-api-key": config.GEMINI_API_KEY, "Content-Type": "application/json"}
    gen = {"temperature": 0.3, "maxOutputTokens": 800, "thinkingConfig": {"thinkingBudget": 0}}
    body = {"contents": [{"parts": [{"text": prompt}]}], "generationConfig": gen}
    with httpx.Client(timeout=config.GEMINI_TIMEOUT_S) as client:
        r = client.post(url, headers=headers, json=body)
        if r.status_code == 400 and "thinking" in r.text.lower():
            gen.pop("thinkingConfig")
            r = client.post(url, headers=headers, json=body)
        r.raise_for_status()
        data = r.json()
    parts = data["candidates"][0]["content"]["parts"]
    text = "".join(p.get("text", "") for p in parts).strip()
    if not text:
        raise ValueError("empty response")
    return text


def explain(content: str, lang: str, cache: dict, kind: str = "xray") -> tuple[dict, dict]:
    """Returns (result, updated_cache). result = {text, source, cached, notice}.

    kind selects the prompt: "xray" (finding + care plan) or "visit" (visit summary)."""
    key = cache_key(lang, content)
    if key in cache:
        return {**cache[key], "cached": True}, cache

    fallback = {"text": content, "source": "template", "cached": False, "lang": "en"}
    if not is_configured():
        return {**fallback, "notice": "AI explanation is not set up; showing the doctor's text."}, cache

    reason = _reserve_call()
    if reason:
        return {**fallback, "notice": f"AI explanation unavailable ({reason}); showing the doctor's text."}, cache

    try:
        text = _call_gemini(build_prompt(content, lang, kind))
    except Exception as e:
        log.warning("Gemini call failed: %s", e)
        return {**fallback, "notice": "AI explanation is temporarily unavailable; showing the doctor's text."}, cache

    entry = {"text": text, "source": "gemini", "lang": lang, "created": time.time()}
    new_cache = {**cache, key: entry}
    return {**entry, "cached": False}, new_cache

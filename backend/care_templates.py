"""Curated, doctor-editable care guidance. No medicines or doses anywhere."""
from copy import deepcopy

COMMON_RED_FLAGS = [
    "Numbness, tingling or pins-and-needles in the hand or fingers",
    "Fingers turning pale, blue or cold",
    "Severe pain, or pain that keeps getting worse despite rest and elevation",
    "Swelling that keeps increasing",
    "The arm or joint looks bent or out of shape",
]
CAST_RED_FLAGS = [
    "Cast or splint feels too tight, is cracked, or got soaked",
    "Fever, or a bad smell or discharge from under the cast",
]

TEMPLATES = {
    ("wrist", True): {
        "summary": "The X-ray suggests a possible break in a bone near the wrist.",
        "daily": [
            "Keep the splint or cast on and dry, exactly as advised",
            "Raise your hand above heart level (on pillows) when resting, especially for the first 2–3 days",
            "Use an ice pack wrapped in a cloth for 15–20 minutes, a few times a day, for the first 48 hours",
            "Gently move your fingers several times a day to reduce stiffness and swelling",
            "Remove rings, bangles and watches from the injured hand",
        ],
        "avoid": [
            "Lifting, carrying or pushing up with the injured hand",
            "Driving or riding a two-wheeler until your doctor says it is safe",
            "Getting the cast wet or putting objects inside it to scratch",
            "Removing or adjusting the splint yourself",
        ],
        "movement": [
            "Finger curls and thumb-to-finger touches (only if your doctor allows)",
            "Wrist bending and turning exercises only after the cast is removed and your doctor or physiotherapist approves",
        ],
        "red_flags": COMMON_RED_FLAGS + CAST_RED_FLAGS,
    },
    ("elbow", True): {
        "summary": "The X-ray suggests a possible break in a bone around the elbow.",
        "daily": [
            "Wear the sling or splint as advised",
            "Keep the arm raised on pillows when resting to reduce swelling",
            "Use an ice pack wrapped in a cloth for 15–20 minutes, a few times a day, for the first 48 hours",
            "Keep your fingers, wrist and shoulder gently moving so they do not get stiff",
        ],
        "avoid": [
            "Lifting or carrying anything with the injured arm",
            "Leaning on the elbow",
            "Forcing the elbow to straighten or bend",
            "Sleeping on the injured side",
        ],
        "movement": [
            "Gentle hand squeezes and finger movements",
            "Elbow bending and straightening only when your doctor allows — elbows stiffen easily, so follow the plan closely",
        ],
        "red_flags": COMMON_RED_FLAGS + CAST_RED_FLAGS,
    },
    ("shoulder", True): {
        "summary": "The X-ray suggests a possible break in a bone around the shoulder or upper arm.",
        "daily": [
            "Wear the sling as advised, including at night if told to",
            "Sleep propped up on pillows or in a reclining position — lying flat is often painful",
            "Use an ice pack wrapped in a cloth for 15–20 minutes, a few times a day, for the first 48 hours",
            "Keep your elbow, wrist and fingers moving gently a few times a day",
        ],
        "avoid": [
            "Raising the arm above shoulder level",
            "Carrying bags or lifting with the injured arm",
            "Sleeping on the injured side",
            "Removing the sling for long periods without advice",
        ],
        "movement": [
            "Gentle pendulum (arm-swing) exercises only when your doctor or physiotherapist allows",
            "Hand and wrist movements while in the sling",
        ],
        "red_flags": COMMON_RED_FLAGS + [
            "Weakness in the arm or hand",
            "Shortness of breath or chest pain — get emergency help",
        ],
    },
}

NO_FRACTURE = {
    "summary": "The AI did not detect a fracture. Pain may come from a sprain, strain or bruise — your doctor will confirm.",
    "daily": [
        "Rest the injured area for a few days",
        "Use an ice pack wrapped in a cloth for 15–20 minutes, a few times a day, for the first 48 hours",
        "Keep the area raised when resting to reduce swelling",
        "Use a support or bandage only if your doctor advised it",
    ],
    "avoid": [
        "Heavy lifting or sports until the pain settles",
        "Heat or massage on the area in the first 48 hours",
    ],
    "movement": [
        "Gentle, pain-free movement after a few days, increasing slowly",
    ],
    "red_flags": COMMON_RED_FLAGS + [
        "Pain that is not improving after 7–10 days — see your doctor again",
    ],
}
NO_FRACTURE_EXTRA = {
    "wrist": "Some wrist fractures (for example of the scaphoid bone near the thumb) do not show on the first X-ray. "
             "If pain near the base of the thumb continues, a follow-up X-ray in 10–14 days may be needed.",
}

GENERAL_NOTE = "Take only the medicines your doctor has prescribed. This guide supports, and does not replace, your doctor's advice."


def care_template(body_part: str, has_fracture: bool) -> dict:
    tpl = deepcopy(TEMPLATES.get((body_part, True)) if has_fracture else NO_FRACTURE)
    if tpl is None:
        tpl = deepcopy(NO_FRACTURE)
    note = GENERAL_NOTE
    if not has_fracture and body_part in NO_FRACTURE_EXTRA:
        note = NO_FRACTURE_EXTRA[body_part] + " " + GENERAL_NOTE
    tpl.update({"note": note, "approved": False, "edited": False, "source": "template"})
    return tpl


def care_plan_text(finding_label: str, plan: dict) -> str:
    """Plain-text version used as Gemini fallback and in prompts."""
    def block(title, items):
        return f"{title}:\n" + "\n".join(f"- {x}" for x in items) if items else ""
    parts = [
        f"What was found: {finding_label}",
        plan.get("summary", ""),
        block("Every day", plan.get("daily", [])),
        block("Avoid", plan.get("avoid", [])),
        block("Gentle movement", plan.get("movement", [])),
        block("Get help right away if", plan.get("red_flags", [])),
        plan.get("note", ""),
    ]
    return "\n\n".join(p for p in parts if p)

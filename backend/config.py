"""Central settings, read once from environment / .env."""
import os
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")


def _bool(name: str, default: bool) -> bool:
    return os.getenv(name, str(default)).strip().lower() in {"1", "true", "yes", "on"}


# --- auth ---
JWT_SECRET = os.getenv("JWT_SECRET", "dev-only-change-me")
JWT_EXPIRE_HOURS = int(os.getenv("JWT_EXPIRE_HOURS", "24"))
ALLOW_DOCTOR_SIGNUP = _bool("ALLOW_DOCTOR_SIGNUP", True)

# --- storage ---
SUPABASE_URL = os.getenv("SUPABASE_URL", "").strip()
SUPABASE_KEY = os.getenv("SUPABASE_SERVICE_KEY", "").strip()
SUPABASE_BUCKET = os.getenv("SUPABASE_BUCKET", "xrays")
STORE_BACKEND = os.getenv("STORE_BACKEND", "auto").lower()  # auto | local | supabase
LOCAL_DATA_DIR = Path(os.getenv("LOCAL_DATA_DIR", str(BASE_DIR / "data")))

# --- model ---
MODELS_DIR = Path(os.getenv("MODELS_DIR", str(BASE_DIR / "models")))
FRACTURE_WEIGHTS = MODELS_DIR / "fracture_best.pt"
FRACTURE_METRICS = MODELS_DIR / "fracture_metrics.json"
DEFAULT_THRESHOLD = float(os.getenv("DEFAULT_THRESHOLD", "0.25"))  # used only if metrics json missing
AI_DEMO_MODE = _bool("AI_DEMO_MODE", True)  # if weights are missing, return a clearly-labelled demo result
MAX_IMAGE_SIDE = int(os.getenv("MAX_IMAGE_SIDE", "2048"))
MAX_UPLOAD_MB = int(os.getenv("MAX_UPLOAD_MB", "15"))

# --- Gemini ---
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
GEMINI_DAILY_LIMIT = int(os.getenv("GEMINI_DAILY_LIMIT", "150"))
GEMINI_MIN_INTERVAL_S = float(os.getenv("GEMINI_MIN_INTERVAL_S", "4"))
GEMINI_TIMEOUT_S = float(os.getenv("GEMINI_TIMEOUT_S", "25"))

# --- web ---
CORS_ORIGINS = [o.strip() for o in os.getenv(
    "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",") if o.strip()]

BODY_PARTS = {
    "wrist": "Wrist",
    "elbow": "Elbow",
    "shoulder": "Shoulder / upper arm",
}

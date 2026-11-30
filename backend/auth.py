"""Password hashing (scrypt), JWT tokens and role-based FastAPI dependencies."""
import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

import config
from store import get_store

ALGORITHM = "HS256"
_bearer = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    derived = hashlib.scrypt(password.encode(), salt=salt, n=16384, r=8, p=1)
    return f"scrypt${salt.hex()}${derived.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, salt_hex, expected = stored.split("$", 2)
        if scheme != "scrypt":
            return False
        derived = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt_hex), n=16384, r=8, p=1)
        return hmac.compare_digest(derived.hex(), expected)
    except Exception:
        return False


def create_token(user: dict[str, Any]) -> str:
    now = datetime.now(timezone.utc)
    claims = {"sub": user["id"], "role": user["role"], "iat": now,
              "exp": now + timedelta(hours=config.JWT_EXPIRE_HOURS)}
    return jwt.encode(claims, config.JWT_SECRET, algorithm=ALGORITHM)


def public_user(user: dict[str, Any]) -> dict[str, Any]:
    return {k: user.get(k) for k in ("id", "email", "name", "role", "created_at")}


def current_user(creds: HTTPAuthorizationCredentials | None = Depends(_bearer)) -> dict[str, Any]:
    if not creds:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not signed in")
    try:
        claims = jwt.decode(creds.credentials, config.JWT_SECRET, algorithms=[ALGORITHM])
    except jwt.PyJWTError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session expired, please sign in again")
    user = get_store().get("users", claims["sub"])
    if not user:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Account not found")
    return user


def require_doctor(user: dict = Depends(current_user)) -> dict:
    if user["role"] != "doctor":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Doctors only")
    return user


def require_patient(user: dict = Depends(current_user)) -> dict:
    if user["role"] != "patient":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Patients only")
    return user

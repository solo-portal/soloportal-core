from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import re
import secrets

from passlib.context import CryptContext
from jose import jwt

from app.core.config import settings

# تنظیمات هش پسورد
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

# تنظیمات توکن JWT خوانده‌شده از متغیرهای محیطی (.env)
SECRET_KEY = settings.SECRET_KEY
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = settings.ACCESS_TOKEN_EXPIRE_MINUTES

ACCESS_COOKIE_NAME = "sp_access_token"
REFRESH_COOKIE_NAME = "sp_refresh_token"

_HAS_LETTER = re.compile(r"[A-Za-z]")
_HAS_DIGIT = re.compile(r"\d")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    return pwd_context.verify(plain_password, hashed_password)


def get_password_hash(password: str) -> str:
    return pwd_context.hash(password)


def validate_password_strength(password: str) -> str:
    if len(password) < 8:
        raise ValueError("رمز عبور باید حداقل ۸ کاراکتر باشد.")
    if not _HAS_LETTER.search(password) or not _HAS_DIGIT.search(password):
        raise ValueError("رمز عبور باید ترکیبی از حروف انگلیسی و عدد باشد.")
    return password


def create_access_token(data: dict, expires_delta: timedelta | None = None) -> str:
    now = datetime.now(timezone.utc)
    to_encode = data.copy()
    expire = now + (expires_delta or timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES))
    to_encode.update(
        {
            "exp": expire,
            "iat": now,
            "type": "access",
            "jti": secrets.token_hex(12),
        }
    )
    return jwt.encode(to_encode, settings.SECRET_KEY, algorithm=ALGORITHM)


def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def generate_refresh_token() -> tuple[str, str]:
    """تولید توکن تصادفی امن (opaque) و هش SHA-256 آن برای ذخیره در دیتابیس."""
    raw = secrets.token_urlsafe(48)
    return raw, hash_token(raw)


def generate_otp_code() -> str:
    """تولید کد تایید عددی ۶ رقمی امن با ماژول secrets."""
    return f"{secrets.randbelow(1_000_000):06d}"


def hash_otp_code(email: str, purpose: str, code: str) -> str:
    msg = f"{email.lower().strip()}:{purpose}:{code.strip()}".encode("utf-8")
    return hmac.new(settings.SECRET_KEY.encode("utf-8"), msg, hashlib.sha256).hexdigest()


def verify_otp_hash(email: str, purpose: str, code: str, expected_hash: str) -> bool:
    actual = hash_otp_code(email, purpose, code)
    return hmac.compare_digest(actual, expected_hash)

from datetime import datetime
import re
from urllib.parse import urlparse
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.core.email_guard import validate_real_email_domain
from app.core.security import validate_password_strength

SLUG_PATTERN = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
PHONE_PATTERN = re.compile(r"^09\d{9}$")
BANK_CARD_PATTERN = re.compile(r"^\d{16}$")
SAFE_DATA_IMAGE_PATTERN = re.compile(
    r"^data:image/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+\Z", re.IGNORECASE
)
_PERSIAN_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")

RESERVED_SLUGS: frozenset[str] = frozenset(
    {
        "about",
        "admin",
        "api",
        "auth",
        "book",
        "booking",
        "bookings",
        "contact",
        "dashboard",
        "docs",
        "health",
        "help",
        "home",
        "login",
        "logout",
        "mail",
        "me",
        "noreply",
        "notifications",
        "privacy",
        "profile",
        "prototype",
        "public",
        "register",
        "root",
        "settings",
        "signin",
        "signup",
        "static",
        "support",
        "system",
        "terms",
        "timeeno",
        "users",
        "www",
    }
)


def validate_slug_value(v: str | None) -> str | None:
    if v is None:
        return None
    normalized = v.lower().strip()
    if len(normalized) < 2 or not SLUG_PATTERN.match(normalized):
        raise ValueError(
            "شناسه صفحه اختصاصی باید حداقل ۲ کاراکتر و فقط شامل حروف کوچک انگلیسی، عدد و خط تیره (-) باشد."
        )
    if normalized in RESERVED_SLUGS:
        raise ValueError(
            "این شناسه صفحه جزو نشانی‌های رزروشده سامانه است. لطفاً نام دیگری انتخاب کنید."
        )
    return normalized


_validate_slug_value = validate_slug_value


def _validate_phone_value(v: str | None) -> str | None:
    if v is None:
        return None
    cleaned = v.translate(_PERSIAN_DIGITS).strip().replace(" ", "").replace("-", "")
    if not cleaned:
        return None
    if cleaned.startswith("+98"):
        cleaned = "0" + cleaned[3:]
    elif cleaned.startswith("98") and len(cleaned) == 12:
        cleaned = "0" + cleaned[2:]
    elif cleaned.startswith("9") and len(cleaned) == 10:
        cleaned = "0" + cleaned
    if not PHONE_PATTERN.match(cleaned):
        raise ValueError("شماره موبایل باید معتبر و ۱۱ رقمی باشد (مثلاً 09123456789).")
    return cleaned


def _validate_bank_card_value(v: str | None) -> str | None:
    if v is None:
        return None
    cleaned = v.translate(_PERSIAN_DIGITS).strip().replace(" ", "").replace("-", "")
    if not cleaned:
        return None
    if not BANK_CARD_PATTERN.match(cleaned):
        raise ValueError("شماره کارت بانکی جهت تسویه باید دقیقاً ۱۶ رقم باشد.")
    return "-".join(cleaned[i : i + 4] for i in range(0, 16, 4))


def _validate_avatar_url(v: str | None) -> str | None:
    if v is None:
        return None
    cleaned = v.strip()
    if not cleaned:
        return None
    if len(cleaned) > 1_500_000:
        raise ValueError("حجم تصویر پروفایل بیش از حد مجاز است (حداکثر حدود ۱ مگابایت).")
    if cleaned.lower().startswith(("https://", "http://")):
        if any(ch in cleaned for ch in ('"', "'", "<", ">", "\r", "\n", " ")):
            raise ValueError("نشانی تصویر پروفایل معتبر نیست.")
        parsed = urlparse(cleaned)
        if parsed.scheme in ("http", "https") and parsed.netloc and "." in parsed.netloc:
            return cleaned
        raise ValueError("نشانی تصویر پروفایل معتبر نیست.")
    # جلوگیری از ذخیره فایل SVG یا کد مخرب در data URI
    compact = re.sub(r"\s+", "", cleaned)
    if SAFE_DATA_IMAGE_PATTERN.match(compact):
        return compact
    raise ValueError("فرمت تصویر پروفایل معتبر نیست (فقط تصاویر JPG، PNG، WebP یا GIF مجاز است).")


class UserBase(BaseModel):
    email: EmailStr
    full_name: str = Field(..., min_length=2, max_length=150)
    slug: str = Field(..., min_length=2, max_length=100)
    headline: str | None = Field(default=None, max_length=200)
    bio: str | None = None
    avatar_url: str | None = None
    phone_number: str | None = None
    birth_date: str | None = Field(default=None, max_length=20)
    province: str | None = Field(default=None, max_length=100)
    city: str | None = Field(default=None, max_length=100)
    education: str | None = Field(default=None, max_length=200)
    experience_years: int | None = Field(default=None, ge=0, le=70)
    bank_card_number: str | None = Field(default=None, max_length=25)
    bank_card_holder: str | None = Field(default=None, max_length=150)

    @field_validator("full_name", mode="before")
    @classmethod
    def strip_full_name(cls, v: object) -> object:
        return v.strip() if isinstance(v, str) else v

    @field_validator("avatar_url")
    @classmethod
    def validate_avatar(cls, v: str | None) -> str | None:
        return _validate_avatar_url(v)


class UserCreate(UserBase):
    password: str = Field(..., min_length=8, max_length=128)
    verification_code: str | None = Field(default=None, max_length=12)

    @field_validator("email")
    @classmethod
    def check_email_domain(cls, v: EmailStr) -> str:
        return validate_real_email_domain(str(v))

    @field_validator("password")
    @classmethod
    def check_password_strength(cls, v: str) -> str:
        return validate_password_strength(v)

    @field_validator("slug")
    @classmethod
    def validate_slug(cls, v: str) -> str:
        res = _validate_slug_value(v)
        assert res is not None
        return res

    @field_validator("phone_number")
    @classmethod
    def validate_phone(cls, v: str | None) -> str | None:
        return _validate_phone_value(v)

    @field_validator("bank_card_number")
    @classmethod
    def validate_bank_card(cls, v: str | None) -> str | None:
        return _validate_bank_card_value(v)


class UserUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=150)
    slug: str | None = Field(default=None, min_length=2, max_length=100)
    headline: str | None = Field(default=None, max_length=200)
    bio: str | None = None
    avatar_url: str | None = None
    phone_number: str | None = Field(default=None, max_length=20)
    birth_date: str | None = Field(default=None, max_length=20)
    province: str | None = Field(default=None, max_length=100)
    city: str | None = Field(default=None, max_length=100)
    education: str | None = Field(default=None, max_length=200)
    experience_years: int | None = Field(default=None, ge=0, le=70)
    bank_card_number: str | None = Field(default=None, max_length=25)
    bank_card_holder: str | None = Field(default=None, max_length=150)

    @field_validator("full_name", mode="before")
    @classmethod
    def strip_full_name(cls, v: object) -> object:
        return v.strip() if isinstance(v, str) else v

    @field_validator("slug")
    @classmethod
    def normalize_slug(cls, v: str | None) -> str | None:
        if v is None:
            return None
        return v.lower().strip()

    @field_validator("phone_number")
    @classmethod
    def validate_phone(cls, v: str | None) -> str | None:
        return _validate_phone_value(v)

    @field_validator("bank_card_number")
    @classmethod
    def validate_bank_card(cls, v: str | None) -> str | None:
        return _validate_bank_card_value(v)

    @field_validator("avatar_url")
    @classmethod
    def validate_avatar(cls, v: str | None) -> str | None:
        return _validate_avatar_url(v)


class UserPublicRead(BaseModel):
    """نمای عمومی متخصص بدون افشای اطلاعات خصوصی (ایمیل، موبایل، تاریخ تولد و کارت بانکی)."""

    id: int
    full_name: str
    slug: str
    headline: str | None = None
    bio: str | None = None
    avatar_url: str | None = None
    province: str | None = None
    city: str | None = None
    education: str | None = None
    experience_years: int | None = None
    is_email_verified: bool = False
    is_active: bool
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class UserRead(UserBase):
    id: int
    role: str = "user"
    is_email_verified: bool = False
    is_active: bool
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class UserDirectoryRead(UserPublicRead):
    available_slots_count: int = 0
    active_services_count: int = 0
    next_available_slot: datetime | None = None
    average_rating: float = 0.0
    total_reviews: int = 0

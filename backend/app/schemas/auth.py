from datetime import datetime
import re
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.core.email_guard import validate_real_email_domain
from app.core.security import validate_password_strength
from app.schemas.user import _PERSIAN_DIGITS, _validate_slug_value, UserRead

_OTP_PATTERN = re.compile(r"^\d{6}$")


def _normalize_otp_code(v: str) -> str:
    cleaned = v.translate(_PERSIAN_DIGITS).strip().replace(" ", "")
    if not _OTP_PATTERN.match(cleaned):
        raise ValueError("کد تایید باید دقیقاً ۶ رقم عددی باشد.")
    return cleaned


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int | None = None
    user: UserRead | None = None


class RegisterRequestCodeSchema(BaseModel):
    """گام اول ثبت‌نام: اعتبارسنجی مشخصات و ارسال کد ۶ رقمی به ایمیل واقعی پیش از ساخت حساب."""

    full_name: str = Field(..., min_length=2, max_length=150)
    email: EmailStr
    slug: str = Field(..., min_length=2, max_length=100)
    password: str = Field(..., min_length=8, max_length=128)

    @field_validator("full_name", mode="before")
    @classmethod
    def strip_name(cls, v: object) -> object:
        return v.strip() if isinstance(v, str) else v

    @field_validator("email")
    @classmethod
    def check_email(cls, v: EmailStr) -> str:
        return validate_real_email_domain(str(v))

    @field_validator("slug")
    @classmethod
    def check_slug(cls, v: str) -> str:
        res = _validate_slug_value(v)
        assert res is not None
        return res

    @field_validator("password")
    @classmethod
    def check_password(cls, v: str) -> str:
        return validate_password_strength(v)


class RegisterCompleteSchema(RegisterRequestCodeSchema):
    """گام دوم ثبت‌نام: تایید کد ۶ رقمی ایمیل، ساخت قطعی حساب تاییدشده و ورود خودکار."""

    code: str

    @field_validator("code")
    @classmethod
    def check_code(cls, v: str) -> str:
        return _normalize_otp_code(v)


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str = Field(..., min_length=8, max_length=128)

    @field_validator("new_password")
    @classmethod
    def check_new_password(cls, v: str) -> str:
        return validate_password_strength(v)


class OTPRequestSchema(BaseModel):
    email: EmailStr
    purpose: str = Field(default="email_verify", pattern="^(email_verify|login_otp|password_reset)$")


class OTPVerifyEmailSchema(BaseModel):
    email: EmailStr
    code: str

    @field_validator("code")
    @classmethod
    def check_code(cls, v: str) -> str:
        return _normalize_otp_code(v)


class OTPLoginVerifySchema(BaseModel):
    email: EmailStr
    code: str

    @field_validator("code")
    @classmethod
    def check_code(cls, v: str) -> str:
        return _normalize_otp_code(v)


class PasswordResetRequestSchema(BaseModel):
    email: EmailStr


class PasswordResetConfirmSchema(BaseModel):
    email: EmailStr
    code: str
    new_password: str = Field(..., min_length=8, max_length=128)

    @field_validator("code")
    @classmethod
    def check_code(cls, v: str) -> str:
        return _normalize_otp_code(v)

    @field_validator("new_password")
    @classmethod
    def check_new_password(cls, v: str) -> str:
        return validate_password_strength(v)


class SessionInfoRead(BaseModel):
    id: int
    ip_address: str | None = None
    user_agent: str | None = None
    created_at: datetime
    expires_at: datetime

    model_config = ConfigDict(from_attributes=True)

from datetime import datetime
from urllib.parse import urlparse
from pydantic import BaseModel, ConfigDict, Field, field_validator


def _validate_meeting_link(v: str | None) -> str | None:
    if v is None:
        return None
    cleaned = v.strip()
    if not cleaned:
        return None
    if any(ch in cleaned for ch in ('"', "'", "<", ">", "\r", "\n", " ")):
        raise ValueError("نشانی لینک جلسه معتبر نیست (نباید شامل فاصله یا کاراکتر غیرمجاز باشد).")
    parsed = urlparse(cleaned)
    if parsed.scheme.lower() not in ("http", "https") or not parsed.netloc or "." not in parsed.netloc:
        raise ValueError("لینک جلسه آنلاین باید یک نشانی وب معتبر (مانند https://meet.google.com/...) باشد.")
    return cleaned


class ServiceBase(BaseModel):
    title: str = Field(..., min_length=2, max_length=150)
    description: str | None = None
    duration_minutes: int = Field(default=30, ge=5, le=480)
    price: int = Field(default=0, ge=0, le=2_000_000_000)
    meeting_link: str | None = Field(default=None, max_length=500)
    is_active: bool = True

    @field_validator("title", mode="before")
    @classmethod
    def strip_title(cls, v: object) -> object:
        return v.strip() if isinstance(v, str) else v

    @field_validator("meeting_link")
    @classmethod
    def validate_link(cls, v: str | None) -> str | None:
        return _validate_meeting_link(v)


class ServiceCreate(ServiceBase):
    pass


class ServiceUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=150)
    description: str | None = None
    duration_minutes: int | None = Field(default=None, ge=5, le=480)
    price: int | None = Field(default=None, ge=0, le=2_000_000_000)
    meeting_link: str | None = Field(default=None, max_length=500)
    is_active: bool | None = None

    @field_validator("title", mode="before")
    @classmethod
    def strip_title(cls, v: object) -> object:
        return v.strip() if isinstance(v, str) else v

    @field_validator("meeting_link")
    @classmethod
    def validate_link(cls, v: str | None) -> str | None:
        return _validate_meeting_link(v)


class ServicePublicRead(BaseModel):
    """نمای عمومی خدمت بدون افشای لینک خصوصی جلسه آنلاین پیش از پرداخت."""

    id: int
    user_id: int
    title: str
    description: str | None = None
    duration_minutes: int
    price: int
    is_active: bool
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ServiceRead(ServiceBase):
    id: int
    user_id: int
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)

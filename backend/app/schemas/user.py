from datetime import datetime
import re
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

SLUG_PATTERN = re.compile(r"^[a-z0-9-]+$")


def _validate_slug_value(v: str | None) -> str | None:
    if v is None:
        return None
    normalized = v.lower().strip()
    if len(normalized) < 2 or not SLUG_PATTERN.match(normalized):
        raise ValueError("Slug must contain only lowercase English letters, numbers, and hyphens.")
    return normalized


class UserBase(BaseModel):
    email: EmailStr
    full_name: str
    slug: str = Field(..., min_length=2, max_length=100)
    headline: str | None = Field(default=None, max_length=200)
    bio: str | None = None
    avatar_url: str | None = None
    phone_number: str | None = None


class UserCreate(UserBase):
    password: str = Field(..., min_length=6, max_length=128)

    @field_validator("slug")
    @classmethod
    def validate_slug(cls, v: str) -> str:
        res = _validate_slug_value(v)
        assert res is not None
        return res


class UserUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=150)
    slug: str | None = Field(default=None, min_length=2, max_length=100)
    headline: str | None = Field(default=None, max_length=200)
    bio: str | None = None
    avatar_url: str | None = None
    phone_number: str | None = Field(default=None, max_length=20)

    @field_validator("slug")
    @classmethod
    def validate_slug(cls, v: str | None) -> str | None:
        return _validate_slug_value(v)


class UserRead(UserBase):
    id: int
    is_active: bool
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class UserDirectoryRead(UserRead):
    available_slots_count: int = 0
    active_services_count: int = 0
    next_available_slot: datetime | None = None
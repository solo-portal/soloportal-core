from datetime import datetime
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.schemas.service import _validate_meeting_link
from app.schemas.time_slot import TimeSlotRead
from app.schemas.user import _validate_phone_value


class BookingCreate(BaseModel):
    slot_id: int
    service_id: int
    client_name: str = Field(..., min_length=2, max_length=150)
    client_email: EmailStr
    client_phone: str = Field(..., min_length=5, max_length=30)
    notes: str | None = None

    @field_validator("client_name", "client_phone", mode="before")
    @classmethod
    def strip_text(cls, v: object) -> object:
        return v.strip() if isinstance(v, str) else v

    @field_validator("client_phone")
    @classmethod
    def validate_client_phone(cls, v: str) -> str:
        normalized = _validate_phone_value(v)
        if not normalized:
            raise ValueError("شماره موبایل باید معتبر و ۱۱ رقمی باشد (مثلاً 09123456789).")
        return normalized


class ClientAccountSummary(BaseModel):
    id: int
    full_name: str
    email: str
    slug: str

    model_config = ConfigDict(from_attributes=True)


class BookingMeetingLinkUpdate(BaseModel):
    meeting_link: str | None = Field(default=None, max_length=500)

    @field_validator("meeting_link")
    @classmethod
    def validate_link(cls, v: str | None) -> str | None:
        return _validate_meeting_link(v)


class BookingRead(BaseModel):
    id: int
    slot_id: int
    service_id: int
    client_id: int | None = None
    client_name: str
    client_email: str
    client_phone: str
    notes: str | None = None
    meeting_link: str | None = None
    payment_status: str = "FREE"
    amount_paid: int = 0
    has_review: bool = False
    status: str
    created_at: datetime
    slot: TimeSlotRead | None = None
    client: ClientAccountSummary | None = None

    model_config = ConfigDict(from_attributes=True)
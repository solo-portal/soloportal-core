from datetime import datetime
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.schemas.service import _validate_meeting_link
from app.schemas.time_slot import TimeSlotRead
from app.schemas.user import _PERSIAN_DIGITS, _validate_bank_card_value, _validate_phone_value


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


def normalize_tracking_code_key(code: str) -> str:
    """نرمال‌سازی کد پیگیری برای مقایسه بدون حساسیت به حروف کوچک/بزرگ، فاصله و خط تیره."""
    return (
        code.translate(_PERSIAN_DIGITS)
        .strip()
        .upper()
        .replace(" ", "")
        .replace("-", "")
    )


class BookingPaymentRequest(BaseModel):
    tracking_code: str | None = Field(default=None, max_length=100)
    payer_card_last4: str | None = Field(default=None, max_length=10)
    payment_method: str | None = Field(default="CARD_TO_CARD", max_length=50)

    @field_validator("tracking_code")
    @classmethod
    def validate_tracking_code(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.translate(_PERSIAN_DIGITS).strip()
        if not cleaned:
            return None
        if len(cleaned) < 4:
            raise ValueError("کد پیگیری بانکی باید حداقل ۴ کاراکتر باشد.")
        return cleaned

    @field_validator("payer_card_last4")
    @classmethod
    def validate_payer_card_last4(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = "".join(ch for ch in v.translate(_PERSIAN_DIGITS) if ch.isdigit())
        if not cleaned:
            return None
        if len(cleaned) != 4:
            raise ValueError("۴ رقم آخر کارت مبدا باید دقیقاً ۴ رقم عددی باشد.")
        return cleaned

    @field_validator("payment_method")
    @classmethod
    def normalize_payment_method(cls, v: str | None) -> str:
        if not v or not v.strip():
            return "CARD_TO_CARD"
        return v.strip().upper()


class BookingCancelRequest(BaseModel):
    reason: str | None = Field(default=None, max_length=500)
    refund_card: str | None = Field(default=None, max_length=25)

    @field_validator("refund_card")
    @classmethod
    def validate_refund_card(cls, v: str | None) -> str | None:
        return _validate_bank_card_value(v)


class BookingRescheduleRequest(BaseModel):
    new_slot_id: int


class AdminSettlementRequest(BaseModel):
    settlement_reference: str = Field(..., min_length=3, max_length=120)

    @field_validator("settlement_reference")
    @classmethod
    def normalize_ref(cls, v: str) -> str:
        cleaned = v.translate(_PERSIAN_DIGITS).strip()
        if len(cleaned) < 3:
            raise ValueError("کد پیگیری تسویه باید حداقل ۳ کاراکتر باشد.")
        return cleaned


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
    price_snapshot: int = 0
    amount_paid: int = 0
    tracking_code: str | None = None
    payer_card_last4: str | None = None
    paid_at: datetime | None = None
    payment_method: str | None = None
    penalty_amount: int = 0
    refund_amount: int = 0
    client_refund_card: str | None = None
    cancel_reason: str | None = None
    expires_at: datetime | None = None
    completed_at: datetime | None = None
    settled_at: datetime | None = None
    settlement_reference: str | None = None
    rescheduled_count: int = 0
    has_review: bool = False
    status: str
    created_at: datetime
    slot: TimeSlotRead | None = None
    client: ClientAccountSummary | None = None

    model_config = ConfigDict(from_attributes=True)

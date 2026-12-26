from datetime import date, datetime, time, timezone
from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schemas.service import ServicePublicRead


class TimeSlotBase(BaseModel):
    start_time: datetime
    end_time: datetime

    @model_validator(mode="after")
    def check_time_order(self) -> "TimeSlotBase":
        self.start_time = (
            self.start_time.replace(tzinfo=timezone.utc)
            if self.start_time.tzinfo is None
            else self.start_time.astimezone(timezone.utc)
        )
        self.end_time = (
            self.end_time.replace(tzinfo=timezone.utc)
            if self.end_time.tzinfo is None
            else self.end_time.astimezone(timezone.utc)
        )
        if self.end_time <= self.start_time:
            raise ValueError("ساعت پایان باید بعد از ساعت شروع باشد.")
        return self


class TimeSlotCreate(TimeSlotBase):
    service_id: int


class HostSummary(BaseModel):
    """خلاصه سبک میزبان بدون ارسال تصاویر حجیم در لیست بازه‌های زمانی."""

    id: int
    full_name: str
    slug: str
    headline: str | None = None

    model_config = ConfigDict(from_attributes=True)


class TimeSlotRead(TimeSlotBase):
    id: int
    user_id: int
    service_id: int
    is_booked: bool
    created_at: datetime
    service: ServicePublicRead | None = None
    user: HostSummary | None = None

    model_config = ConfigDict(from_attributes=True)


class TimeSlotBulkCreate(BaseModel):
    service_id: int
    start_date: date
    end_date: date
    weekdays: list[int] = Field(..., min_length=1)
    daily_start_time: time
    daily_end_time: time
    break_minutes: int = Field(default=0, ge=0, le=120)
    timezone_offset_minutes: int = Field(default=210, ge=-720, le=840)

    @model_validator(mode="after")
    def validate_bulk_range(self) -> "TimeSlotBulkCreate":
        if self.end_date < self.start_date:
            raise ValueError("تاریخ پایان باید برابر یا بعد از تاریخ شروع باشد.")
        if (self.end_date - self.start_date).days > 60:
            raise ValueError("بازه ساخت خودکار نمی‌تواند بیشتر از ۶۰ روز باشد.")
        if self.daily_end_time <= self.daily_start_time:
            raise ValueError("ساعت پایان روزانه باید بعد از ساعت شروع باشد.")
        if any(day < 0 or day > 6 for day in self.weekdays):
            raise ValueError("روزهای هفته انتخاب‌شده معتبر نیستند.")
        return self


class TimeSlotBulkResult(BaseModel):
    created_count: int
    skipped_overlap_count: int
    skipped_past_count: int = 0
    slots: list[TimeSlotRead]

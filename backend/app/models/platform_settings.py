from datetime import datetime
from sqlalchemy import DateTime, Integer, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base

DEFAULT_ESCROW_CARD_NUMBER = "6037-6976-4456-7411"
DEFAULT_ESCROW_CARD_HOLDER = "حساب واسط پلتفرم سولوپورتال"
DEFAULT_COMMISSION_PERCENT = 5


class PlatformSettings(Base):
    """تنظیمات کلان مالی پلتفرم (شماره کارت حساب واسط و نرخ کارمزد)."""

    __tablename__ = "platform_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    escrow_card_number: Mapped[str] = mapped_column(
        String(25),
        nullable=False,
        default=DEFAULT_ESCROW_CARD_NUMBER,
        server_default=DEFAULT_ESCROW_CARD_NUMBER,
    )
    escrow_card_holder: Mapped[str] = mapped_column(
        String(150),
        nullable=False,
        default=DEFAULT_ESCROW_CARD_HOLDER,
        server_default=DEFAULT_ESCROW_CARD_HOLDER,
    )
    commission_percent: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=DEFAULT_COMMISSION_PERCENT,
        server_default=str(DEFAULT_COMMISSION_PERCENT),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

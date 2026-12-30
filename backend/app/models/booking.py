from datetime import datetime
from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, String, Text, func, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class Booking(Base):
    __tablename__ = "bookings"
    __table_args__ = (
        # ایندکس یکتای شرطی: هر اسلات فقط یک رزرو فعال (غیر از CANCELLED) می‌تواند داشته باشد،
        # اما تاریخچه رزروهای لغوشده (CANCELLED) برای همان اسلات حفظ می‌شود.
        Index(
            "uq_bookings_active_slot",
            "slot_id",
            unique=True,
            postgresql_where=text("status != 'CANCELLED'"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    slot_id: Mapped[int] = mapped_column(
        ForeignKey("time_slots.id", ondelete="CASCADE"), nullable=False, index=True
    )
    service_id: Mapped[int] = mapped_column(
        ForeignKey("services.id", ondelete="CASCADE"), nullable=False, index=True
    )
    client_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True
    )
    client_name: Mapped[str] = mapped_column(String(150), nullable=False)
    client_email: Mapped[str] = mapped_column(String(255), nullable=False)
    client_phone: Mapped[str] = mapped_column(String(30), nullable=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    meeting_link: Mapped[str | None] = mapped_column(String(500), nullable=True)
    payment_status: Mapped[str] = mapped_column(
        String(30), default="FREE", server_default="FREE", nullable=False
    )
    price_snapshot: Mapped[int] = mapped_column(
        Integer, default=0, server_default="0", nullable=False
    )
    amount_paid: Mapped[int] = mapped_column(
        Integer, default=0, server_default="0", nullable=False
    )
    tracking_code: Mapped[str | None] = mapped_column(String(100), nullable=True)
    payer_card_last4: Mapped[str | None] = mapped_column(String(4), nullable=True)
    paid_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    payment_method: Mapped[str | None] = mapped_column(String(50), nullable=True)
    penalty_amount: Mapped[int] = mapped_column(
        Integer, default=0, server_default="0", nullable=False
    )
    refund_amount: Mapped[int] = mapped_column(
        Integer, default=0, server_default="0", nullable=False
    )
    client_refund_card: Mapped[str | None] = mapped_column(String(25), nullable=True)
    cancel_reason: Mapped[str | None] = mapped_column(String(500), nullable=True)
    expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, index=True
    )
    completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    settled_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    settlement_reference: Mapped[str | None] = mapped_column(String(120), nullable=True)
    rescheduled_count: Mapped[int] = mapped_column(
        Integer, default=0, server_default="0", nullable=False
    )
    hidden_by_host: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default="false", nullable=False
    )
    hidden_by_client: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default="false", nullable=False
    )
    status: Mapped[str] = mapped_column(String(50), default="CONFIRMED", nullable=False)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    # روابط با سایر جداول
    slot: Mapped["TimeSlot"] = relationship("TimeSlot", back_populates="bookings")
    service: Mapped["Service"] = relationship("Service")
    client: Mapped["User | None"] = relationship(
        "User", foreign_keys=[client_id], back_populates="bookings_made"
    )
    review: Mapped["Review | None"] = relationship(
        "Review", back_populates="booking", uselist=False, cascade="all, delete-orphan"
    )

    @property
    def has_review(self) -> bool:
        return self.review is not None

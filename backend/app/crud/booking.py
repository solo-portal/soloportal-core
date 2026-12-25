from datetime import datetime, timedelta, timezone
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.core.config import settings
from app.crud.time_slot import ensure_utc
from app.models.booking import Booking
from app.models.time_slot import TimeSlot
from app.schemas.booking import BookingCreate


def release_expired_pending_bookings(
    db: Session,
    *,
    slot_id: int | None = None,
    host_user_id: int | None = None,
    client_id: int | None = None,
) -> int:
    """آزادسازی تنبل (Lazy Expiration) نوبت‌های در انتظار پرداخت که مهلت TTL آن‌ها به پایان رسیده است."""
    now = datetime.now(timezone.utc)
    stmt = (
        select(Booking)
        .options(joinedload(Booking.slot))
        .where(
            Booking.status == "CONFIRMED",
            Booking.payment_status == "PENDING",
            Booking.expires_at.is_not(None),
            Booking.expires_at <= now,
        )
    )
    if slot_id is not None:
        stmt = stmt.where(Booking.slot_id == slot_id)
    if client_id is not None:
        stmt = stmt.where(Booking.client_id == client_id)
    if host_user_id is not None:
        stmt = stmt.join(TimeSlot, Booking.slot_id == TimeSlot.id).where(
            TimeSlot.user_id == host_user_id
        )

    expired_bookings = list(db.scalars(stmt).all())
    if not expired_bookings:
        return 0

    for b in expired_bookings:
        b.status = "CANCELLED"
        b.payment_status = "EXPIRED"
        b.expires_at = None
        if b.slot is not None:
            b.slot.is_booked = False
            db.add(b.slot)
        db.add(b)
    db.commit()
    return len(expired_bookings)


def create_booking(
    db: Session, client_id: int | None, booking_in: BookingCreate
) -> Booking | None:
    # ۰. آزادسازی خودکار رزروهای PENDING منقضی‌شده روی همین اسلات پیش از قفل
    release_expired_pending_bookings(db, slot_id=booking_in.slot_id)

    # ۱. پیدا کردن بازه زمانی همراه با قفل سطر برای جلوگیری از رزرو همزمان (Concurrency Control)
    stmt = select(TimeSlot).where(TimeSlot.id == booking_in.slot_id).with_for_update()
    slot = db.scalar(stmt)
    if not slot or slot.is_booked:
        return None  # بازه وجود ندارد یا قبلاً رزرو شده است

    # ۲. بررسی تطابق خدمت و فعال بودن خدمت و میزبان
    if slot.service_id != booking_in.service_id:
        return None
    if not slot.service or not slot.service.is_active:
        return None
    if not slot.user or not slot.user.is_active:
        return None

    # ۳. بررسی منقضی نشدن زمان شروع بازه
    now = datetime.now(timezone.utc)
    if ensure_utc(slot.start_time) <= now:
        raise ValueError("EXPIRED_SLOT")

    # ۴. کاربر لاگین‌شده نمی‌تواند بازه زمانی تعریف‌شده توسط خودش را رزرو کند
    if client_id is not None and slot.user_id == client_id:
        raise ValueError("SELF_BOOKING")

    # ۵. ثبت رزرو با Price Snapshot و مهلت TTL برای نوبت‌های پولی
    default_meeting_link = slot.service.meeting_link if slot.service else None
    service_price = int(slot.service.price) if slot.service else 0
    initial_payment_status = "PENDING" if service_price > 0 else "FREE"
    expires_at = (
        now + timedelta(minutes=settings.PENDING_BOOKING_TTL_MINUTES)
        if initial_payment_status == "PENDING"
        else None
    )
    db_booking = Booking(
        slot_id=booking_in.slot_id,
        service_id=booking_in.service_id,
        client_id=client_id,
        client_name=booking_in.client_name.strip(),
        client_email=str(booking_in.client_email).lower().strip(),
        client_phone=booking_in.client_phone.strip(),
        notes=booking_in.notes.strip() if booking_in.notes else None,
        meeting_link=default_meeting_link if initial_payment_status == "FREE" else None,
        payment_status=initial_payment_status,
        price_snapshot=service_price,
        amount_paid=0,
        expires_at=expires_at,
        status="CONFIRMED",
    )

    # ۶. غیرفعال کردن بازه زمانی (پر شدن وقت)
    slot.is_booked = True

    db.add(db_booking)
    db.commit()
    db.refresh(db_booking)
    return db_booking


def get_user_bookings(db: Session, client_id: int) -> list[Booking]:
    """رزروهایی که کاربر به عنوان مراجع (مشتری) ثبت کرده و از تاریخچه خود پنهان نکرده است."""
    release_expired_pending_bookings(db, client_id=client_id)
    stmt = (
        select(Booking)
        .options(
            joinedload(Booking.slot).joinedload(TimeSlot.service),
            joinedload(Booking.slot).joinedload(TimeSlot.user),
            joinedload(Booking.client),
            joinedload(Booking.review),
        )
        .where(
            Booking.client_id == client_id,
            Booking.hidden_by_client.is_(False),
        )
        .order_by(Booking.created_at.desc())
    )
    return list(db.scalars(stmt).all())


def get_host_bookings(
    db: Session, host_user_id: int, include_hidden: bool = False
) -> list[Booking]:
    """رزروهایی که مشتریان برای بازه‌های زمانی این فریلنسر ثبت کرده‌اند."""
    release_expired_pending_bookings(db, host_user_id=host_user_id)
    stmt = (
        select(Booking)
        .join(TimeSlot, Booking.slot_id == TimeSlot.id)
        .options(
            joinedload(Booking.slot).joinedload(TimeSlot.service),
            joinedload(Booking.slot).joinedload(TimeSlot.user),
            joinedload(Booking.client),
            joinedload(Booking.review),
        )
        .where(TimeSlot.user_id == host_user_id)
    )
    if not include_hidden:
        stmt = stmt.where(Booking.hidden_by_host.is_(False))
    stmt = stmt.order_by(TimeSlot.start_time.asc())
    return list(db.scalars(stmt).all())


def request_cancel_booking(db: Session, booking: Booking, requested_by: str) -> Booking:
    """ثبت درخواست لغو در انتظار تایید طرف مقابل (بدون آزادسازی فوری اسلات)."""
    booking.status = (
        "CANCEL_PENDING_HOST" if requested_by == "client" else "CANCEL_PENDING_CLIENT"
    )
    db.add(booking)
    db.commit()
    db.refresh(booking)
    return booking


def withdraw_cancel_request(db: Session, booking: Booking) -> Booking:
    """بازگشت از درخواست لغو (انصراف یا رد درخواست) و بازگرداندن وضعیت به CONFIRMED."""
    booking.status = "CONFIRMED"
    db.add(booking)
    db.commit()
    db.refresh(booking)
    return booking


def cancel_booking(db: Session, booking: Booking) -> Booking:
    """لغو نهایی نرم (Soft Cancel): تغییر وضعیت به CANCELLED، پاک کردن TTL و آزادسازی اسلات."""
    booking.status = "CANCELLED"
    booking.expires_at = None
    slot = db.get(TimeSlot, booking.slot_id)
    if slot:
        slot.is_booked = False
        db.add(slot)
    db.add(booking)
    db.commit()
    db.refresh(booking)
    return booking


def delete_cancelled_booking(db: Session, booking: Booking) -> None:
    """حذف فیزیکی یک رزرو لغوشده از تاریخچه (اسلات قبلاً آزاد شده است)."""
    db.delete(booking)
    db.commit()

from datetime import datetime, timedelta, timezone
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.core.config import settings
from app.crud.time_slot import ensure_utc
from app.models.booking import Booking
from app.models.time_slot import TimeSlot
from app.schemas.booking import BookingCreate

MAX_ACTIVE_PENDING_BOOKINGS = 2
MAX_ACTIVE_FREE_BOOKINGS_PER_HOST = 3


def release_expired_pending_bookings(
    db: Session,
    *,
    slot_id: int | None = None,
    host_user_id: int | None = None,
    client_id: int | None = None,
) -> int:
    """آزادسازی تنبل (Lazy Expiration) و ایمن نوبت‌های در انتظار پرداخت پس از پایان مهلت ۱۵ دقیقه‌ای."""
    now = datetime.now(timezone.utc)
    stmt = (
        select(Booking)
        .where(
            Booking.status == "CONFIRMED",
            Booking.payment_status == "PENDING",
            Booking.expires_at.is_not(None),
            Booking.expires_at <= now,
        )
        .with_for_update(skip_locked=True)
    )
    if slot_id is not None:
        stmt = stmt.where(Booking.slot_id == slot_id)
    if client_id is not None:
        stmt = stmt.where(Booking.client_id == client_id)
    if host_user_id is not None:
        stmt = stmt.where(
            Booking.slot_id.in_(
                select(TimeSlot.id).where(TimeSlot.user_id == host_user_id)
            )
        )

    expired_bookings = list(db.scalars(stmt).all())
    if not expired_bookings:
        return 0

    for b in expired_bookings:
        b.status = "CANCELLED"
        b.payment_status = "EXPIRED"
        b.expires_at = None
        db.add(b)
        other_active = db.scalar(
            select(Booking.id).where(
                Booking.slot_id == b.slot_id,
                Booking.id != b.id,
                Booking.status.in_(
                    ("CONFIRMED", "CANCEL_PENDING_HOST", "CANCEL_PENDING_CLIENT")
                ),
            ).limit(1)
        )
        if other_active is None:
            slot = db.get(TimeSlot, b.slot_id)
            if slot is not None and slot.is_booked:
                slot.is_booked = False
                db.add(slot)
    db.commit()
    return len(expired_bookings)


def has_client_overlapping_booking(
    db: Session,
    *,
    client_id: int,
    start_time: datetime,
    end_time: datetime,
    exclude_booking_id: int | None = None,
) -> bool:
    """بررسی تداخل زمانی نوبت جدید با نوبت‌های فعال دیگر همین مراجع."""
    stmt = (
        select(Booking.id)
        .join(TimeSlot, Booking.slot_id == TimeSlot.id)
        .where(
            Booking.client_id == client_id,
            Booking.status.in_(
                ("CONFIRMED", "CANCEL_PENDING_HOST", "CANCEL_PENDING_CLIENT")
            ),
            TimeSlot.start_time < end_time,
            TimeSlot.end_time > start_time,
        )
        .limit(1)
    )
    if exclude_booking_id is not None:
        stmt = stmt.where(Booking.id != exclude_booking_id)
    return db.scalar(stmt) is not None


def create_booking(
    db: Session, client_id: int | None, booking_in: BookingCreate
) -> Booking | None:
    # ۰. آزادسازی خودکار رزروهای در انتظار پرداخت منقضی‌شده پیش از قفل
    release_expired_pending_bookings(db, slot_id=booking_in.slot_id)
    if client_id is not None:
        release_expired_pending_bookings(db, client_id=client_id)

    # ۱. پیدا کردن بازه زمانی همراه با قفل سطر برای جلوگیری از رزرو همزمان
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
    slot_start = ensure_utc(slot.start_time)
    slot_end = ensure_utc(slot.end_time)
    if slot_start <= now:
        raise ValueError("EXPIRED_SLOT")

    # ۴. جلوگیری از رزرو پورتال خود شخص (بر اساس شناسه یا ایمیل میزبان)
    normalized_client_email = str(booking_in.client_email).lower().strip()
    if (client_id is not None and slot.user_id == client_id) or (
        slot.user.email and slot.user.email.lower().strip() == normalized_client_email
    ):
        raise ValueError("SELF_BOOKING")

    # ۵. جلوگیری از تداخل زمانی با نوبت‌های فعال دیگر همین کاربر و جلوگیری از قفل کردن تقویم
    default_meeting_link = slot.service.meeting_link if slot.service else None
    service_price = int(slot.service.price) if slot.service else 0
    initial_payment_status = "PENDING" if service_price > 0 else "FREE"

    if client_id is not None:
        if has_client_overlapping_booking(
            db, client_id=client_id, start_time=slot_start, end_time=slot_end
        ):
            raise ValueError("CLIENT_TIME_OVERLAP")

        if initial_payment_status == "PENDING":
            active_pending = (
                db.scalar(
                    select(func.count(Booking.id)).where(
                        Booking.client_id == client_id,
                        Booking.status == "CONFIRMED",
                        Booking.payment_status == "PENDING",
                    )
                )
                or 0
            )
            if active_pending >= MAX_ACTIVE_PENDING_BOOKINGS:
                raise ValueError("TOO_MANY_PENDING_BOOKINGS")
        else:
            active_free_for_host = (
                db.scalar(
                    select(func.count(Booking.id))
                    .join(TimeSlot, Booking.slot_id == TimeSlot.id)
                    .where(
                        Booking.client_id == client_id,
                        TimeSlot.user_id == slot.user_id,
                        Booking.status == "CONFIRMED",
                        Booking.payment_status == "FREE",
                        TimeSlot.start_time > now,
                    )
                )
                or 0
            )
            if active_free_for_host >= MAX_ACTIVE_FREE_BOOKINGS_PER_HOST:
                raise ValueError("TOO_MANY_FREE_BOOKINGS")

    # ۶. ثبت رزرو با قفل قیمت لحظه‌ای و محدود کردن مهلت پرداخت به حداکثر زمان شروع جلسه
    raw_expiry = now + timedelta(minutes=settings.PENDING_BOOKING_TTL_MINUTES)
    expires_at = min(raw_expiry, slot_start) if initial_payment_status == "PENDING" else None

    db_booking = Booking(
        slot_id=booking_in.slot_id,
        service_id=booking_in.service_id,
        client_id=client_id,
        client_name=booking_in.client_name.strip(),
        client_email=normalized_client_email,
        client_phone=booking_in.client_phone.strip(),
        notes=booking_in.notes.strip() if booking_in.notes and booking_in.notes.strip() else None,
        meeting_link=default_meeting_link if initial_payment_status == "FREE" else None,
        payment_status=initial_payment_status,
        price_snapshot=service_price,
        amount_paid=0,
        expires_at=expires_at,
        status="CONFIRMED",
    )

    # ۷. غیرفعال کردن بازه زمانی (پر شدن وقت)
    slot.is_booked = True

    db.add(db_booking)
    db.commit()
    db.refresh(db_booking)
    return db_booking


def get_user_bookings(db: Session, client_id: int) -> list[Booking]:
    """رزروهایی که کاربر به عنوان مراجع ثبت کرده و از تاریخچه خود پنهان نکرده است."""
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
    """رزروهایی که مراجعان برای بازه‌های زمانی این متخصص ثبت کرده‌اند."""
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
    """ثبت درخواست لغو در انتظار تایید طرف مقابل (بدون آزادسازی فوری بازه)."""
    booking.status = (
        "CANCEL_PENDING_HOST" if requested_by == "client" else "CANCEL_PENDING_CLIENT"
    )
    db.add(booking)
    db.commit()
    db.refresh(booking)
    return booking


def withdraw_cancel_request(db: Session, booking: Booking) -> Booking:
    """بازگشت از درخواست لغو و بازگرداندن وضعیت به CONFIRMED."""
    booking.status = "CONFIRMED"
    db.add(booking)
    db.commit()
    db.refresh(booking)
    return booking


def cancel_booking(db: Session, booking: Booking) -> Booking:
    """لغو نهایی نرم (Soft Cancel): تغییر وضعیت به CANCELLED، پاک کردن مهلت و آزادسازی بازه."""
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
    """حذف فیزیکی یک رزرو لغوشده از تاریخچه (بازه قبلاً آزاد شده است)."""
    db.delete(booking)
    db.commit()

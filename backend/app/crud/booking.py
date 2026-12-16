from datetime import datetime, timezone
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.crud.time_slot import ensure_utc
from app.models.booking import Booking
from app.models.time_slot import TimeSlot
from app.schemas.booking import BookingCreate


def create_booking(
    db: Session, client_id: int | None, booking_in: BookingCreate
) -> Booking | None:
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
    if ensure_utc(slot.start_time) <= datetime.now(timezone.utc):
        raise ValueError("EXPIRED_SLOT")

    # ۴. کاربر لاگین‌شده نمی‌تواند بازه زمانی تعریف‌شده توسط خودش را رزرو کند
    if client_id is not None and slot.user_id == client_id:
        raise ValueError("SELF_BOOKING")

    # ۵. ثبت رزرو (لینک جلسه فقط پس از پرداخت یا برای خدمات رایگان نمایش داده می‌شود)
    default_meeting_link = slot.service.meeting_link if slot.service else None
    service_price = slot.service.price if slot.service else 0
    initial_payment_status = "PENDING" if service_price > 0 else "FREE"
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
        amount_paid=0,
        status="CONFIRMED",
    )

    # ۵. غیرفعال کردن بازه زمانی (پر شدن وقت)
    slot.is_booked = True

    db.add(db_booking)
    db.commit()
    db.refresh(db_booking)
    return db_booking


def get_user_bookings(db: Session, client_id: int) -> list[Booking]:
    """رزروهایی که کاربر به عنوان مراجع (مشتری) ثبت کرده و از تاریخچه خود پنهان نکرده است."""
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
    """لغو رزرو با حفظ تاریخچه (تغییر وضعیت به CANCELLED) و آزاد کردن بازه زمانی."""
    booking.status = "CANCELLED"
    slot = db.scalar(
        select(TimeSlot).where(TimeSlot.id == booking.slot_id).with_for_update()
    )
    if slot:
        slot.is_booked = False

    db.add(booking)
    db.commit()
    db.refresh(booking)
    return booking


def delete_cancelled_booking(db: Session, booking: Booking) -> None:
    """حذف فیزیکی یک رزرو لغوشده یا تاریخ‌گذشته از تاریخچه (و پاکسازی اسلات منقضی بدون سابقه دیگر)."""
    slot_id = booking.slot_id
    db.delete(booking)
    db.flush()

    slot = db.get(TimeSlot, slot_id)
    if slot and ensure_utc(slot.start_time) <= datetime.now(timezone.utc):
        remaining = db.scalar(
            select(Booking.id).where(Booking.slot_id == slot_id).limit(1)
        )
        if remaining is None:
            db.delete(slot)
    db.commit()
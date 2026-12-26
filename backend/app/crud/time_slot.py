from datetime import datetime, timedelta, timezone
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.models.service import Service
from app.models.time_slot import TimeSlot
from app.schemas.time_slot import TimeSlotBulkCreate, TimeSlotCreate

MAX_BULK_SLOTS_PER_REQUEST = 250


def ensure_utc(dt: datetime) -> datetime:
    """تضمین می‌کند شیء datetime دارای منطقه زمانی UTC باشد."""
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


def has_overlapping_slot(
    db: Session, user_id: int, start_time: datetime, end_time: datetime
) -> bool:
    stmt = select(TimeSlot).where(
        TimeSlot.user_id == user_id,
        TimeSlot.start_time < end_time,
        TimeSlot.end_time > start_time,
    )
    return db.scalar(stmt) is not None


def create_user_time_slot(
    db: Session, user_id: int, slot_in: TimeSlotCreate
) -> TimeSlot:
    db_slot = TimeSlot(
        user_id=user_id,
        service_id=slot_in.service_id,
        start_time=slot_in.start_time,
        end_time=slot_in.end_time,
        is_booked=False,
    )
    db.add(db_slot)
    db.commit()
    db.refresh(db_slot)
    return db_slot


def get_available_slots_by_user_id(
    db: Session,
    user_id: int,
    service_id: int | None = None,
    only_available: bool = True,
) -> list[TimeSlot]:
    from app.crud.booking import release_expired_pending_bookings

    release_expired_pending_bookings(db, host_user_id=user_id)
    stmt = (
        select(TimeSlot)
        .options(joinedload(TimeSlot.service), joinedload(TimeSlot.user))
        .where(TimeSlot.user_id == user_id)
    )
    if service_id is not None:
        stmt = stmt.where(TimeSlot.service_id == service_id)
    if only_available:
        stmt = stmt.join(Service, TimeSlot.service_id == Service.id).where(
            TimeSlot.is_booked == False,
            TimeSlot.start_time > datetime.now(timezone.utc),
            Service.is_active == True,
        )
    stmt = stmt.order_by(TimeSlot.start_time.asc())
    return list(db.scalars(stmt).all())


def delete_time_slot(db: Session, slot: TimeSlot) -> None:
    db.delete(slot)
    db.commit()


def create_bulk_time_slots(
    db: Session,
    *,
    user_id: int,
    duration_minutes: int,
    bulk_in: TimeSlotBulkCreate,
) -> tuple[list[TimeSlot], int, int]:
    """تولید دسته‌ای بازه‌های زمانی بر اساس بازه تاریخ و روزهای هفته؛ بازه‌های تداخلی و گذشته رد می‌شوند."""
    tz = timezone(timedelta(minutes=bulk_in.timezone_offset_minutes))
    weekday_set = set(bulk_in.weekdays)
    step = timedelta(minutes=duration_minutes + bulk_in.break_minutes)
    duration_delta = timedelta(minutes=duration_minutes)

    created_slots: list[TimeSlot] = []
    skipped_overlap_count = 0
    skipped_past_count = 0
    now_utc = datetime.now(timezone.utc)

    # پیش‌بارگذاری یک‌باره اسلات‌های موجود در بازه تاریخ برای حذف کوئری‌های N+1
    range_start_utc = datetime.combine(bulk_in.start_date, bulk_in.daily_start_time, tzinfo=tz).astimezone(timezone.utc)
    range_end_utc = datetime.combine(bulk_in.end_date, bulk_in.daily_end_time, tzinfo=tz).astimezone(timezone.utc)
    existing_intervals: list[tuple[datetime, datetime]] = [
        (ensure_utc(s_start), ensure_utc(s_end))
        for s_start, s_end in db.execute(
            select(TimeSlot.start_time, TimeSlot.end_time).where(
                TimeSlot.user_id == user_id,
                TimeSlot.start_time < range_end_utc,
                TimeSlot.end_time > range_start_utc,
            )
        ).all()
    ]

    current_day = bulk_in.start_date
    while current_day <= bulk_in.end_date:
        if current_day.weekday() in weekday_set:
            cursor_local = datetime.combine(current_day, bulk_in.daily_start_time, tzinfo=tz)
            day_end_local = datetime.combine(current_day, bulk_in.daily_end_time, tzinfo=tz)

            while cursor_local + duration_delta <= day_end_local:
                utc_start = cursor_local.astimezone(timezone.utc)
                utc_end = (cursor_local + duration_delta).astimezone(timezone.utc)
                overlaps = any(s_start < utc_end and s_end > utc_start for s_start, s_end in existing_intervals)
                if utc_start <= now_utc:
                    skipped_past_count += 1
                elif overlaps:
                    skipped_overlap_count += 1
                else:
                    if len(created_slots) >= MAX_BULK_SLOTS_PER_REQUEST:
                        raise ValueError("BULK_SLOT_LIMIT_EXCEEDED")
                    slot = TimeSlot(
                        user_id=user_id,
                        service_id=bulk_in.service_id,
                        start_time=utc_start,
                        end_time=utc_end,
                        is_booked=False,
                    )
                    db.add(slot)
                    created_slots.append(slot)
                    existing_intervals.append((utc_start, utc_end))
                cursor_local += step
        current_day += timedelta(days=1)

    if created_slots:
        db.commit()
        created_ids = [s.id for s in created_slots]
        created_slots = list(
            db.scalars(
                select(TimeSlot)
                .options(joinedload(TimeSlot.service), joinedload(TimeSlot.user))
                .where(TimeSlot.id.in_(created_ids))
                .order_by(TimeSlot.start_time.asc())
            ).all()
        )

    return created_slots, skipped_overlap_count, skipped_past_count

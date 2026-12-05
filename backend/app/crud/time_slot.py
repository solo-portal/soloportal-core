from datetime import datetime, timedelta, timezone
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.models.time_slot import TimeSlot
from app.schemas.time_slot import TimeSlotBulkCreate, TimeSlotCreate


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
    stmt = (
        select(TimeSlot)
        .options(joinedload(TimeSlot.service))
        .where(TimeSlot.user_id == user_id)
    )
    if service_id is not None:
        stmt = stmt.where(TimeSlot.service_id == service_id)
    if only_available:
        stmt = stmt.where(TimeSlot.is_booked == False)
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
) -> tuple[list[TimeSlot], int]:
    """تولید دسته‌ای بازه‌های زمانی بر اساس بازه تاریخ و روزهای هفته؛ بازه‌های تداخلی رد می‌شوند."""
    tz = timezone(timedelta(minutes=bulk_in.timezone_offset_minutes))
    weekday_set = set(bulk_in.weekdays)
    step = timedelta(minutes=duration_minutes + bulk_in.break_minutes)
    duration_delta = timedelta(minutes=duration_minutes)

    created_slots: list[TimeSlot] = []
    skipped_overlap_count = 0

    current_day = bulk_in.start_date
    while current_day <= bulk_in.end_date:
        if current_day.weekday() in weekday_set:
            cursor_local = datetime.combine(current_day, bulk_in.daily_start_time, tzinfo=tz)
            day_end_local = datetime.combine(current_day, bulk_in.daily_end_time, tzinfo=tz)

            while cursor_local + duration_delta <= day_end_local:
                utc_start = cursor_local.astimezone(timezone.utc)
                utc_end = (cursor_local + duration_delta).astimezone(timezone.utc)
                if has_overlapping_slot(db, user_id, utc_start, utc_end):
                    skipped_overlap_count += 1
                else:
                    slot = TimeSlot(
                        user_id=user_id,
                        service_id=bulk_in.service_id,
                        start_time=utc_start,
                        end_time=utc_end,
                        is_booked=False,
                    )
                    db.add(slot)
                    created_slots.append(slot)
                cursor_local += step
        current_day += timedelta(days=1)

    if created_slots:
        db.commit()
        for s in created_slots:
            db.refresh(s)

    return created_slots, skipped_overlap_count
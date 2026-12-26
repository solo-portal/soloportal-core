from datetime import datetime, timezone
from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import get_password_hash
from app.models.booking import Booking
from app.models.review import Review
from app.models.service import Service
from app.models.time_slot import TimeSlot
from app.models.user import User
from app.schemas.user import UserCreate, UserDirectoryRead, UserUpdate


def get_user_by_email(db: Session, email: str) -> User | None:
    return db.scalar(select(User).where(func.lower(User.email) == email.lower().strip()))


def get_user_by_slug(db: Session, slug: str) -> User | None:
    return db.scalar(select(User).where(User.slug == slug))


def search_users(db: Session, query: str | None = None, limit: int = 50) -> list[User]:
    """جستجوی متخصصان فعال (دارای حداقل یک خدمت فعال) بر اساس نام، شناسه صفحه، عنوان، استان، شهر یا خدمت."""
    stmt = select(User).where(
        User.is_active == True,
        User.services.any(Service.is_active == True),
    )
    # در محیط واقعی فقط متخصصانی که نشانی ایمیل خود را تایید کرده‌اند در فهرست عمومی نمایش داده می‌شوند
    if settings.is_production:
        stmt = stmt.where(User.is_email_verified.is_(True))

    if query and query.strip():
        pattern = f"%{query.strip()}%"
        stmt = stmt.where(
            or_(
                User.full_name.ilike(pattern),
                User.slug.ilike(pattern),
                User.headline.ilike(pattern),
                User.province.ilike(pattern),
                User.city.ilike(pattern),
                User.services.any(
                    and_(Service.is_active == True, Service.title.ilike(pattern))
                ),
            )
        )
    stmt = stmt.order_by(User.id.desc()).limit(limit)
    return list(db.scalars(stmt).all())


def search_users_with_stats(
    db: Session, query: str | None = None, limit: int = 50
) -> list[UserDirectoryRead]:
    """جستجوی متخصصان فعال به همراه تعداد خدمات فعال، وقت‌های آزاد، نزدیک‌ترین زمان خالی و میانگین امتیاز."""
    from app.crud.booking import release_expired_pending_bookings

    release_expired_pending_bookings(db)
    users = search_users(db, query=query, limit=limit)
    if not users:
        return []

    user_ids = [u.id for u in users]

    service_rows = db.execute(
        select(Service.user_id, func.count(Service.id))
        .where(Service.user_id.in_(user_ids), Service.is_active == True)
        .group_by(Service.user_id)
    ).all()
    service_counts = {uid: count for uid, count in service_rows}

    slot_rows = db.execute(
        select(
            TimeSlot.user_id,
            func.count(TimeSlot.id),
            func.min(TimeSlot.start_time),
        )
        .join(Service, TimeSlot.service_id == Service.id)
        .where(
            TimeSlot.user_id.in_(user_ids),
            TimeSlot.is_booked == False,
            TimeSlot.start_time > datetime.now(timezone.utc),
            Service.is_active == True,
        )
        .group_by(TimeSlot.user_id)
    ).all()
    slot_stats = {uid: (count, next_slot) for uid, count, next_slot in slot_rows}

    review_rows = db.execute(
        select(
            Review.host_id,
            func.count(Review.id),
            func.avg(Review.rating),
        )
        .join(Booking, Review.booking_id == Booking.id)
        .where(Review.host_id.in_(user_ids), Booking.status != "CANCELLED")
        .group_by(Review.host_id)
    ).all()
    review_stats = {
        uid: (int(cnt), round(float(avg_val), 1) if avg_val is not None else 0.0)
        for uid, cnt, avg_val in review_rows
    }

    results: list[UserDirectoryRead] = []
    for user in users:
        slots_count, next_slot = slot_stats.get(user.id, (0, None))
        total_reviews, avg_rating = review_stats.get(user.id, (0, 0.0))
        results.append(
            UserDirectoryRead.model_validate(user).model_copy(
                update={
                    "active_services_count": service_counts.get(user.id, 0),
                    "available_slots_count": slots_count,
                    "next_available_slot": next_slot,
                    "average_rating": avg_rating,
                    "total_reviews": total_reviews,
                }
            )
        )
    return results


def create_user(
    db: Session, user_in: UserCreate, *, is_email_verified: bool = False
) -> User:
    normalized_email = str(user_in.email).lower().strip()
    assigned_role = "admin" if normalized_email in settings.admin_emails_set else "user"
    db_user = User(
        email=normalized_email,
        hashed_password=get_password_hash(user_in.password),
        full_name=user_in.full_name.strip(),
        slug=user_in.slug.lower().strip(),
        headline=user_in.headline.strip() if user_in.headline else None,
        bio=user_in.bio,
        avatar_url=user_in.avatar_url,
        phone_number=user_in.phone_number,
        birth_date=user_in.birth_date.strip() if user_in.birth_date else None,
        province=user_in.province.strip() if user_in.province else None,
        city=user_in.city.strip() if user_in.city else None,
        education=user_in.education.strip() if user_in.education else None,
        experience_years=user_in.experience_years,
        bank_card_number=user_in.bank_card_number,
        bank_card_holder=user_in.bank_card_holder.strip() if user_in.bank_card_holder else None,
        role=assigned_role,
        is_email_verified=is_email_verified,
    )
    db.add(db_user)
    db.commit()
    db.refresh(db_user)
    return db_user


def update_user(db: Session, user: User, user_in: UserUpdate) -> User:
    update_data = user_in.model_dump(exclude_unset=True)
    for field, value in update_data.items():
        if field == "slug" and isinstance(value, str):
            value = value.lower().strip()
        elif field in ("full_name", "headline", "province", "city", "education", "birth_date", "bank_card_holder") and isinstance(value, str):
            value = value.strip() or None if field == "bank_card_holder" else value.strip()
        setattr(user, field, value)
    db.add(user)
    db.commit()
    db.refresh(user)
    return user

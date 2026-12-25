from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.core.deps import get_client_ip, get_current_user, get_optional_current_user
from app.core.rate_limit import rate_limiter
from app.services.audit import log_audit_event
from app.services.otp import issue_otp
from app.crud.service import (
    create_user_service,
    delete_service,
    get_services_by_user_id,
    update_service,
)
from app.crud.time_slot import (
    create_bulk_time_slots,
    create_user_time_slot,
    delete_time_slot,
    ensure_utc,
    get_available_slots_by_user_id,
    has_overlapping_slot,
)
from app.crud.user import (
    create_user,
    get_user_by_email,
    get_user_by_slug,
    search_users_with_stats,
    update_user,
)
from app.db.session import get_db
from app.models.booking import Booking
from app.models.review import Review
from app.models.service import Service
from app.models.time_slot import TimeSlot
from app.models.user import User
from app.schemas.review import ReviewSummaryResponse
from app.schemas.service import ServiceCreate, ServiceRead, ServiceUpdate
from app.schemas.time_slot import (
    TimeSlotBulkCreate,
    TimeSlotBulkResult,
    TimeSlotCreate,
    TimeSlotRead,
)
from app.schemas.user import UserCreate, UserDirectoryRead, UserPublicRead, UserRead, UserUpdate

router = APIRouter(prefix="/users", tags=["users"])


@router.get("", response_model=list[UserDirectoryRead])
def list_or_search_users(
    q: str | None = None,
    db: Session = Depends(get_db),
):
    """جستجو و دریافت لیست متخصصان فعال به همراه آمار خدمات و وقت‌های آزاد."""
    return search_users_with_stats(db, query=q)


@router.post("", response_model=UserRead, status_code=status.HTTP_201_CREATED)
def register_user(user_in: UserCreate, request: Request, db: Session = Depends(get_db)):
    ip = get_client_ip(request)
    rate_limiter.check(f"register:ip:{ip}", max_requests=20, window_seconds=300)

    if get_user_by_email(db, email=str(user_in.email).lower().strip()):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="User with this email already exists.",
        )

    if get_user_by_slug(db, slug=user_in.slug.lower().strip()):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="User with this slug already exists.",
        )

    try:
        user = create_user(db, user_in=user_in)
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="User with this email or slug already exists.",
        ) from exc

    # صدور کد تایید ایمیل (OTP) در پس‌زمینه ثبت‌نام بدون مسدود کردن پاسخ ثبت‌نام
    try:
        issue_otp(db, email=user.email, purpose="email_verify", enforce_cooldown=False)
    except Exception:
        pass
    log_audit_event(
        db,
        actor_id=user.id,
        action="user.registered",
        entity_type="user",
        entity_id=user.id,
        details={"slug": user.slug, "role": user.role},
        ip_address=ip,
    )
    return user


@router.put("/me", response_model=UserRead)
def update_my_profile(
    user_in: UserUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """ویرایش پروفایل کاربر لاگین‌شده (نام، عنوان تخصصی، بیوگرافی، اسلاگ و شماره تماس)."""
    if user_in.slug is not None:
        normalized_slug = user_in.slug.lower().strip()
        existing = get_user_by_slug(db, slug=normalized_slug)
        if existing and existing.id != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="User with this slug already exists.",
            )
    try:
        return update_user(db, user=current_user, user_in=user_in)
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="User with this slug already exists.",
        ) from exc


@router.get("/{slug}", response_model=UserPublicRead)
def read_user_profile(slug: str, db: Session = Depends(get_db)):
    user = get_user_by_slug(db, slug=slug.lower().strip())
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found.",
        )
    return user


@router.post(
    "/{slug}/services",
    response_model=ServiceRead,
    status_code=status.HTTP_201_CREATED,
)
def create_service_for_user(
    slug: str,
    service_in: ServiceCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    user = get_user_by_slug(db, slug=slug.lower().strip())
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found.",
        )
    if user.id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not enough permissions to add service to this profile.",
        )
    return create_user_service(db, user_id=user.id, service_in=service_in)


@router.get("/{slug}/services", response_model=list[ServiceRead])
def list_user_services(
    slug: str,
    include_inactive: bool = False,
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_optional_current_user),
):
    user = get_user_by_slug(db, slug=slug.lower().strip())
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found.",
        )
    if include_inactive and (current_user is None or current_user.id != user.id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not enough permissions to view inactive services.",
        )
    return get_services_by_user_id(db, user_id=user.id, only_active=not include_inactive)


@router.post(
    "/{slug}/slots",
    response_model=TimeSlotRead,
    status_code=status.HTTP_201_CREATED,
)
def create_slot_for_user(
    slug: str,
    slot_in: TimeSlotCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    user = get_user_by_slug(db, slug=slug.lower().strip())
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found.",
        )
    if user.id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not enough permissions to add time slots to this profile.",
        )

    # 1. بررسی وجود سرویس و تعلق آن به همین فریلنسر
    service = db.get(Service, slot_in.service_id)
    if not service or service.user_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Service not found or does not belong to this user.",
        )
    if not service.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot create a time slot for an inactive service.",
        )

    # 2. اعتبارسنجی گذشته نبودن زمان شروع اسلات
    if ensure_utc(slot_in.start_time) <= datetime.now(timezone.utc):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="نمی‌توانید بازه زمانی را در تاریخ یا ساعت گذشته ثبت کنید.",
        )

    # 3. اعتبارسنجی همخوانی دقیق مدت زمان اسلات با مدت زمان سرویس
    expected_delta = timedelta(minutes=service.duration_minutes)
    actual_delta = slot_in.end_time - slot_in.start_time
    if actual_delta != expected_delta:
        slot_duration = int(actual_delta.total_seconds() // 60)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Slot duration ({slot_duration} minutes) does not match service duration ({service.duration_minutes} minutes).",
        )

    # 3. قفل سطری روی کاربر جهت جلوگیری از ثبت همزمان دو اسلات هم‌پوشان در کلیک‌های سریع
    db.scalar(select(User).where(User.id == user.id).with_for_update())
    if has_overlapping_slot(db, user.id, slot_in.start_time, slot_in.end_time):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This time slot overlaps with an existing slot.",
        )

    return create_user_time_slot(db, user_id=user.id, slot_in=slot_in)


@router.post(
    "/{slug}/slots/bulk",
    response_model=TimeSlotBulkResult,
    status_code=status.HTTP_201_CREATED,
)
def create_bulk_slots_for_user(
    slug: str,
    bulk_in: TimeSlotBulkCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """ساخت دسته‌ای و تکرارشونده بازه‌های زمانی بر اساس برنامه هفتگی و خدمت انتخابی."""
    user = get_user_by_slug(db, slug=slug.lower().strip())
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found.",
        )
    if user.id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not enough permissions to add time slots to this profile.",
        )

    service = db.get(Service, bulk_in.service_id)
    if not service or service.user_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Service not found or does not belong to this user.",
        )
    if not service.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot create time slots for an inactive service.",
        )

    created_slots, skipped_overlap, skipped_past = create_bulk_time_slots(
        db,
        user_id=user.id,
        duration_minutes=service.duration_minutes,
        bulk_in=bulk_in,
    )
    return {
        "created_count": len(created_slots),
        "skipped_overlap_count": skipped_overlap,
        "skipped_past_count": skipped_past,
        "slots": created_slots,
    }


@router.get("/{slug}/slots", response_model=list[TimeSlotRead])
def list_user_available_slots(
    slug: str,
    service_id: int | None = None,
    only_available: bool = True,
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_optional_current_user),
):
    user = get_user_by_slug(db, slug=slug.lower().strip())
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found.",
        )
    if not only_available and (current_user is None or current_user.id != user.id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not enough permissions to view all time slots.",
        )
    return get_available_slots_by_user_id(
        db, user_id=user.id, service_id=service_id, only_available=only_available
    )


@router.put("/{slug}/services/{service_id}", response_model=ServiceRead)
def update_user_service(
    slug: str,
    service_id: int,
    service_in: ServiceUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    user = get_user_by_slug(db, slug=slug.lower().strip())
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
    if user.id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not enough permissions to update this service.",
        )
    service = db.get(Service, service_id)
    if not service or service.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Service not found.")
    return update_service(db, service=service, service_in=service_in)


@router.delete("/{slug}/services/{service_id}", status_code=status.HTTP_200_OK)
def delete_user_service(
    slug: str,
    service_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    user = get_user_by_slug(db, slug=slug.lower().strip())
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
    if user.id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not enough permissions to delete this service.",
        )
    service = db.get(Service, service_id)
    if not service or service.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Service not found.")

    any_booking_history = db.scalar(
        select(Booking.id).where(Booking.service_id == service.id).limit(1)
    )
    booked_slot = db.scalar(
        select(TimeSlot.id).where(
            TimeSlot.service_id == service.id,
            TimeSlot.is_booked == True,
        ).limit(1)
    )
    if any_booking_history is not None or booked_slot is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="این خدمت دارای سابقه رزرو یا نوبت فعال است؛ برای حفظ تاریخچه مالی به‌جای حذف از دکمه «توقف موقت» استفاده کنید.",
        )

    delete_service(db, service=service)
    return {"message": "Service deleted successfully."}


@router.delete("/{slug}/slots/expired", status_code=status.HTTP_200_OK)
def delete_expired_user_slots(
    slug: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """حذف یک‌جای بازه‌های زمانی منقضی‌شده و رزرو نشده (با حفظ بازه‌های دارای تاریخچه رزرو)."""
    user = get_user_by_slug(db, slug=slug.lower().strip())
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
    if user.id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not enough permissions to delete expired time slots.",
        )

    now = datetime.now(timezone.utc)
    stmt = select(TimeSlot).where(
        TimeSlot.user_id == user.id,
        TimeSlot.is_booked.is_(False),
        TimeSlot.start_time <= now,
        ~TimeSlot.bookings.any(),
    )
    expired_slots = list(db.scalars(stmt).all())
    deleted_ids = [s.id for s in expired_slots]
    for slot in expired_slots:
        db.delete(slot)
    if deleted_ids:
        db.commit()

    return {
        "deleted_count": len(deleted_ids),
        "deleted_ids": deleted_ids,
    }


@router.delete("/{slug}/slots/{slot_id}", status_code=status.HTTP_200_OK)
def delete_user_slot(
    slug: str,
    slot_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    user = get_user_by_slug(db, slug=slug.lower().strip())
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
    if user.id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not enough permissions to delete this time slot.",
        )
    slot = db.get(TimeSlot, slot_id)
    if not slot or slot.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Time slot not found.")
    if slot.is_booked:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot delete a time slot that is already booked.",
        )
    has_booking_history = db.scalar(
        select(Booking.id).where(Booking.slot_id == slot.id).limit(1)
    )
    if has_booking_history is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="امکان حذف بازه‌ای که دارای سابقه رزرو است وجود ندارد (برای حفظ تاریخچه رزروها).",
        )
    delete_time_slot(db, slot=slot)
    return {"message": "Time slot deleted successfully."}


@router.get("/{slug}/reviews", response_model=ReviewSummaryResponse)
def list_user_reviews(slug: str, db: Session = Depends(get_db)):
    """دریافت میانگین امتیاز و لیست نظرات ثبت‌شده برای یک متخصص."""
    user = get_user_by_slug(db, slug=slug.lower().strip())
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    stmt = (
        select(Review)
        .join(Booking, Review.booking_id == Booking.id)
        .options(joinedload(Review.booking), joinedload(Review.client))
        .where(Review.host_id == user.id, Booking.status != "CANCELLED")
        .order_by(Review.created_at.desc(), Review.id.desc())
    )
    reviews = list(db.scalars(stmt).all())
    total = len(reviews)
    avg = round(sum(r.rating for r in reviews) / total, 1) if total > 0 else 0.0
    items = [
        {
            "id": r.id,
            "booking_id": r.booking_id,
            "host_id": r.host_id,
            "client_id": r.client_id,
            "client_name": (
                r.booking.client_name
                if r.booking and r.booking.client_name
                else (r.client.full_name if r.client else "کاربر")
            ),
            "rating": r.rating,
            "comment": r.comment,
            "created_at": r.created_at,
        }
        for r in reviews
    ]
    return {"average_rating": avg, "total_reviews": total, "items": items}
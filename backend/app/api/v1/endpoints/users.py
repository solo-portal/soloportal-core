from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.core.config import settings
from app.core.deps import get_client_ip, get_current_user, get_optional_current_user
from app.core.rate_limit import rate_limiter
from app.crud.service import (
    create_user_service,
    delete_service,
    get_services_by_user_id,
    update_service,
)
from app.crud.time_slot import (
    MAX_BULK_SLOTS_PER_REQUEST,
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
from app.schemas.user import UserCreate, UserDirectoryRead, UserPublicRead, UserRead, UserUpdate, validate_slug_value
from app.services.audit import log_audit_event
from app.services.otp import issue_otp, verify_otp

router = APIRouter(prefix="/users", tags=["users"])


@router.get("", response_model=list[UserDirectoryRead])
def list_or_search_users(
    q: str | None = None,
    db: Session = Depends(get_db),
):
    """جستجو و دریافت فهرست متخصصان فعال به همراه آمار خدمات و وقت‌های آزاد."""
    return search_users_with_stats(db, query=q)


@router.post("", response_model=UserRead, status_code=status.HTTP_201_CREATED)
def register_user(
    user_in: UserCreate,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    ip = get_client_ip(request)
    normalized_email = str(user_in.email).lower().strip()
    normalized_slug = user_in.slug.lower().strip()

    if settings.is_production:
        rate_limiter.check(f"register:ip:{ip}", max_requests=5, window_seconds=3600)
    else:
        rate_limiter.check(f"register:ip:{ip}", max_requests=20, window_seconds=300)

    if get_user_by_email(db, email=normalized_email):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="حساب کاربری دیگری با این نشانی ایمیل ثبت شده است.",
        )

    if get_user_by_slug(db, slug=normalized_slug):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="این شناسه صفحه اختصاصی قبلاً انتخاب شده است.",
        )

    # در محیط واقعی (Production) ساخت حساب مستقیم بدون کد تایید ایمیل مسدود است تا از ساخت حساب‌های جعلی جلوگیری شود
    verified_on_create = False
    if settings.is_production:
        if not user_in.verification_code or not user_in.verification_code.strip():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="برای ثبت‌نام لازم است ابتدا کد تایید ۶ رقمی ارسال‌شده به ایمیل خود را وارد کنید.",
            )
        verify_otp(
            db,
            email=normalized_email,
            purpose="register_verify",
            code=user_in.verification_code.strip(),
        )
        verified_on_create = True
    elif user_in.verification_code and user_in.verification_code.strip():
        verify_otp(
            db,
            email=normalized_email,
            purpose="register_verify",
            code=user_in.verification_code.strip(),
        )
        verified_on_create = True

    try:
        user = create_user(db, user_in=user_in, is_email_verified=verified_on_create)
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="این نشانی ایمیل یا شناسه صفحه اختصاصی قبلاً ثبت شده است.",
        ) from exc

    if not verified_on_create:
        try:
            issue_otp(
                db,
                email=user.email,
                purpose="email_verify",
                enforce_cooldown=False,
                background_tasks=background_tasks,
            )
        except Exception:
            pass

    log_audit_event(
        db,
        actor_id=user.id,
        action="user.registered",
        entity_type="user",
        entity_id=user.id,
        details={"slug": user.slug, "role": user.role, "verified": verified_on_create},
        ip_address=ip,
    )
    return user


@router.put("/me", response_model=UserRead)
def update_my_profile(
    user_in: UserUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """ویرایش پروفایل کاربر لاگین‌شده."""
    if user_in.slug is not None:
        normalized_slug = user_in.slug.lower().strip()
        # فقط هنگام تغییر شناسه صفحه، الگوی جدید و شناسه‌های رزروشده بررسی می‌شوند تا حساب‌های قدیمی مسدود نشوند
        if normalized_slug != current_user.slug:
            try:
                normalized_slug = validate_slug_value(normalized_slug) or normalized_slug
            except ValueError as exc:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail=str(exc),
                ) from exc
            existing = get_user_by_slug(db, slug=normalized_slug)
            if existing and existing.id != current_user.id:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="این شناسه صفحه اختصاصی قبلاً توسط کاربر دیگری انتخاب شده است.",
                )
        user_in.slug = normalized_slug
    try:
        return update_user(db, user=current_user, user_in=user_in)
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="این شناسه صفحه اختصاصی قبلاً انتخاب شده است.",
        ) from exc


@router.get("/{slug}", response_model=UserPublicRead)
def read_user_profile(slug: str, db: Session = Depends(get_db)):
    user = get_user_by_slug(db, slug=slug.lower().strip())
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="صفحه متخصص مورد نظر یافت نشد.",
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
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="کاربر مورد نظر یافت نشد.",
        )
    if user.id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="شما مجوز افزودن خدمت به این صفحه را ندارید.",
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
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="کاربر مورد نظر یافت نشد.",
        )
    is_owner = current_user is not None and current_user.id == user.id
    if include_inactive and not is_owner:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="شما مجوز مشاهده خدمات متوقف‌شده این صفحه را ندارید.",
        )
    services = get_services_by_user_id(db, user_id=user.id, only_active=not include_inactive)
    if is_owner:
        return services
    # حفظ محرمانگی لینک جلسه آنلاین: لینک خصوصی جلسه فقط پس از رزرو و پرداخت قطعی در اختیار مراجع قرار می‌گیرد
    return [
        ServiceRead.model_validate(s).model_copy(update={"meeting_link": None})
        for s in services
    ]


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
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="کاربر مورد نظر یافت نشد.",
        )
    if user.id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="شما مجوز افزودن بازه زمانی به این صفحه را ندارید.",
        )

    service = db.get(Service, slot_in.service_id)
    if not service or service.user_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="خدمت انتخاب‌شده یافت نشد یا متعلق به شما نیست.",
        )
    if not service.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="امکان تعریف بازه زمانی برای خدمت متوقف‌شده وجود ندارد. ابتدا خدمت را فعال کنید.",
        )

    if ensure_utc(slot_in.start_time) <= datetime.now(timezone.utc):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="نمی‌توانید بازه زمانی را در تاریخ یا ساعت گذشته ثبت کنید.",
        )

    expected_delta = timedelta(minutes=service.duration_minutes)
    actual_delta = slot_in.end_time - slot_in.start_time
    if actual_delta != expected_delta:
        slot_duration = int(actual_delta.total_seconds() // 60)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"مدت بازه زمانی ({slot_duration} دقیقه) با مدت خدمت ({service.duration_minutes} دقیقه) همخوانی ندارد.",
        )

    db.scalar(select(User).where(User.id == user.id).with_for_update())
    if has_overlapping_slot(db, user.id, slot_in.start_time, slot_in.end_time):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="این بازه زمانی با یکی از ساعات ثبت‌شده قبلی تداخل دارد.",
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
    rate_limiter.check(f"bulk_slots:user:{current_user.id}", max_requests=15, window_seconds=300)

    user = get_user_by_slug(db, slug=slug.lower().strip())
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="کاربر مورد نظر یافت نشد.",
        )
    if user.id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="شما مجوز افزودن بازه زمانی به این صفحه را ندارید.",
        )

    service = db.get(Service, bulk_in.service_id)
    if not service or service.user_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="خدمت انتخاب‌شده یافت نشد یا متعلق به شما نیست.",
        )
    if not service.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="امکان تعریف بازه زمانی برای خدمت متوقف‌شده وجود ندارد.",
        )

    # قفل سطری روی کاربر جهت جلوگیری از تداخل در ساخت همزمان بازه‌ها
    db.scalar(select(User).where(User.id == user.id).with_for_update())
    try:
        created_slots, skipped_overlap, skipped_past = create_bulk_time_slots(
            db,
            user_id=user.id,
            duration_minutes=service.duration_minutes,
            bulk_in=bulk_in,
        )
    except ValueError as exc:
        if str(exc) == "BULK_SLOT_LIMIT_EXCEEDED":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"در هر مرحله حداکثر {MAX_BULK_SLOTS_PER_REQUEST} بازه زمانی قابل ایجاد است. لطفاً بازه تاریخ کوتاه‌تری انتخاب کنید.",
            ) from exc
        raise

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
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="کاربر مورد نظر یافت نشد.",
        )
    if not only_available and (current_user is None or current_user.id != user.id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="شما مجوز مشاهده تمام بازه‌های زمانی این صفحه را ندارید.",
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
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="کاربر مورد نظر یافت نشد.")
    if user.id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="شما مجوز ویرایش این خدمت را ندارید.",
        )
    service = db.get(Service, service_id)
    if not service or service.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="خدمت مورد نظر یافت نشد.")
    return update_service(db, service=service, service_in=service_in)


@router.delete("/{slug}/services/{service_id}", status_code=status.HTTP_200_OK)
def delete_user_service(
    slug: str,
    service_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    user = get_user_by_slug(db, slug=slug.lower().strip())
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="کاربر مورد نظر یافت نشد.")
    if user.id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="شما مجوز حذف این خدمت را ندارید.",
        )
    service = db.scalar(select(Service).where(Service.id == service_id).with_for_update())
    if not service or service.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="خدمت مورد نظر یافت نشد.")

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
    return {"message": "خدمت با موفقیت حذف شد."}


@router.delete("/{slug}/slots/expired", status_code=status.HTTP_200_OK)
def delete_expired_user_slots(
    slug: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """حذف یک‌جای بازه‌های زمانی منقضی‌شده و رزرو نشده (با حفظ بازه‌های دارای تاریخچه رزرو)."""
    user = get_user_by_slug(db, slug=slug.lower().strip())
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="کاربر مورد نظر یافت نشد.")
    if user.id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="شما مجوز پاکسازی ساعات این صفحه را ندارید.",
        )

    now = datetime.now(timezone.utc)
    stmt = (
        select(TimeSlot)
        .where(
            TimeSlot.user_id == user.id,
            TimeSlot.is_booked.is_(False),
            TimeSlot.start_time <= now,
            ~TimeSlot.bookings.any(),
        )
        .with_for_update(skip_locked=True)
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
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="کاربر مورد نظر یافت نشد.")
    if user.id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="شما مجوز حذف این بازه زمانی را ندارید.",
        )
    slot = db.scalar(select(TimeSlot).where(TimeSlot.id == slot_id).with_for_update())
    if not slot or slot.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="بازه زمانی مورد نظر یافت نشد.")
    if slot.is_booked:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="بازه زمانی رزروشده قابل حذف نیست.",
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
    return {"message": "بازه زمانی با موفقیت حذف شد."}


@router.get("/{slug}/reviews", response_model=ReviewSummaryResponse)
def list_user_reviews(slug: str, db: Session = Depends(get_db)):
    """دریافت میانگین امتیاز و فهرست نظرات ثبت‌شده برای یک متخصص."""
    user = get_user_by_slug(db, slug=slug.lower().strip())
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="متخصص مورد نظر یافت نشد.")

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

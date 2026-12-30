from datetime import datetime, timezone
from fastapi import APIRouter, BackgroundTasks, Body, Depends, HTTPException, Request, Response, status
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.core.deps import get_client_ip, get_current_user
from app.core.rate_limit import rate_limiter
from app.crud.booking import (
    MAX_ACTIVE_FREE_BOOKINGS_PER_HOST,
    MAX_ACTIVE_PENDING_BOOKINGS,
    cancel_booking,
    create_booking,
    get_host_bookings,
    get_user_bookings,
    has_client_overlapping_booking,
    release_expired_pending_bookings,
    withdraw_cancel_request,
)
from app.crud.time_slot import ensure_utc
from app.db.session import get_db
from app.models.booking import Booking
from app.models.review import Review
from app.models.time_slot import TimeSlot
from app.models.user import User
from app.schemas.booking import (
    BookingCancelRequest,
    BookingCreate,
    BookingMeetingLinkUpdate,
    BookingPaymentRequest,
    BookingRead,
    BookingRescheduleRequest,
    normalize_tracking_code_key,
)
from app.schemas.review import ReviewCreate, ReviewRead
from app.services.audit import log_audit_event
from app.services.notifications import create_notification, notify_all_admins, send_email_safe

router = APIRouter(prefix="/bookings", tags=["bookings"])


def _get_booking_for_update(db: Session, booking_id: int) -> Booking | None:
    return db.scalar(select(Booking).where(Booking.id == booking_id).with_for_update())


def _safe_client_email(booking: Booking, current_user: User | None = None) -> str | None:
    """برای جلوگیری از سوءاستفاده ارسال ایمیل به اشخاص ثالث، ایمیل‌های خودکار به ایمیل ثبت‌شده حساب ارسال می‌شود."""
    if booking.client and booking.client.email:
        return booking.client.email
    if current_user and booking.client_id == current_user.id and current_user.email:
        return current_user.email
    return booking.client_email


def _calculate_cancellation_financials(booking: Booking, requested_by: str) -> tuple[int, int]:
    """محاسبه مبلغ جریمه و عودت بر اساس زمان ثبت رزرو، زمان باقی‌مانده تا جلسه و درخواست‌کننده لغو."""
    ps = (booking.payment_status or "").upper()
    if ps not in ("PAID", "PAID_HELD") or booking.amount_paid <= 0:
        return 0, 0
    # لغو از سمت متخصص: ۰٪ جریمه (عودت ۱۰۰٪ مبلغ به مراجع)
    if requested_by == "host":
        return 0, booking.amount_paid

    now = datetime.now(timezone.utc)
    hours_remaining = 0.0
    if booking.slot and booking.slot.start_time:
        hours_remaining = max(
            0.0,
            (ensure_utc(booking.slot.start_time) - now).total_seconds() / 3600.0,
        )

    # لغو توسط مراجع:
    # - کمتر از ۲۴ ساعت تا جلسه: ۲۵٪ جریمه (عودت ۷۵٪) — حتی داخل ۶ ساعت اول پس از رزرو
    # - ۲۴ ساعت یا بیشتر تا جلسه و حداکثر تا ۶ ساعت پس از ثبت رزرو: ۰٪ جریمه (عودت ۱۰۰٪)
    # - ۲۴ ساعت یا بیشتر تا جلسه و پس از ۶ ساعت از ثبت رزرو: ۱۰٪ جریمه (عودت ۹۰٪)
    if hours_remaining < 24:
        penalty_percent = 25
    else:
        hours_since_booking = float("inf")
        if booking.created_at is not None:
            hours_since_booking = max(
                0.0,
                (now - ensure_utc(booking.created_at)).total_seconds() / 3600.0,
            )
        penalty_percent = 0 if hours_since_booking <= 6 else 10

    penalty_amount = round(booking.amount_paid * penalty_percent / 100)
    refund_amount = max(0, booking.amount_paid - penalty_amount)
    return penalty_amount, refund_amount


@router.post("", response_model=BookingRead, status_code=status.HTTP_201_CREATED)
def book_time_slot(
    booking_in: BookingCreate,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """ثبت رزرو جلسه برای کاربران واردشده با کنترل همزمانی و ضدسوءاستفاده."""
    ip = get_client_ip(request)
    rate_limiter.check(f"book:ip:{ip}", max_requests=25, window_seconds=600)
    rate_limiter.check(f"book:user:{current_user.id}", max_requests=15, window_seconds=600)

    try:
        booking = create_booking(db, client_id=current_user.id, booking_in=booking_in)
    except ValueError as exc:
        code = str(exc)
        if code == "SELF_BOOKING":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="شما نمی‌توانید نوبت‌های صفحه خودتان را رزرو کنید.",
            ) from exc
        if code == "EXPIRED_SLOT":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="این بازه زمانی منقضی شده و دیگر قابل رزرو نیست.",
            ) from exc
        if code == "CLIENT_TIME_OVERLAP":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="شما در همین بازه زمانی نوبت فعال دیگری دارید. لطفاً ساعت دیگری انتخاب کنید.",
            ) from exc
        if code == "TOO_MANY_PENDING_BOOKINGS":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"حداکثر می‌توانید همزمان {MAX_ACTIVE_PENDING_BOOKINGS} نوبت در انتظار پرداخت داشته باشید. لطفاً ابتدا نوبت‌های قبلی را پرداخت یا لغو کنید.",
            ) from exc
        if code == "TOO_MANY_FREE_BOOKINGS":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"حداکثر {MAX_ACTIVE_FREE_BOOKINGS_PER_HOST} نوبت رایگان فعال نزد هر متخصص مجاز است.",
            ) from exc
        raise
    if not booking:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="این بازه زمانی هم‌اکنون رزرو شده، نامعتبر است یا دیگر در دسترس نیست.",
        )

    service_title = booking.slot.service.title if booking.slot and booking.slot.service else "جلسه مشاوره"
    if booking.slot and booking.slot.user_id:
        is_pending_pay = booking.payment_status == "PENDING"
        create_notification(
            db,
            user_id=booking.slot.user_id,
            title="رزرو جدید در انتظار پرداخت" if is_pending_pay else "رزرو جدید ثبت شد",
            message=(
                f"{booking.client_name} نوبت جدیدی برای «{service_title}» ثبت کرد (در انتظار پرداخت)."
                if is_pending_pay
                else f"{booking.client_name} نوبت جدیدی برای «{service_title}» ثبت کرد."
            ),
            notif_type="booking_new",
            booking_id=booking.id,
        )
        if not is_pending_pay and booking.slot.user and booking.slot.user.email:
            background_tasks.add_task(
                send_email_safe,
                booking.slot.user.email,
                f"رزرو جدید در سولوپورتال: {service_title}",
                f"سلام {booking.slot.user.full_name}،\nرزرو جدیدی توسط {booking.client_name} برای «{service_title}» ثبت شد.",
            )

    if booking.payment_status == "FREE":
        create_notification(
            db,
            user_id=current_user.id,
            title="نوبت شما با موفقیت ثبت شد",
            message=f"رزرو شما برای «{service_title}» با کد پیگیری SP-{booking.id} ثبت گردید.",
            notif_type="booking_confirmed",
            booking_id=booking.id,
        )
        client_mail = _safe_client_email(booking, current_user)
        if client_mail:
            background_tasks.add_task(
                send_email_safe,
                client_mail,
                f"تایید رزرو نوبت (SP-{booking.id})",
                f"سلام {booking.client_name}،\nرزرو شما برای «{service_title}» با موفقیت ثبت شد."
                + (f"\nلینک جلسه آنلاین: {booking.meeting_link}" if booking.meeting_link else ""),
            )
    else:
        create_notification(
            db,
            user_id=current_user.id,
            title="نوبت در انتظار پرداخت ثبت شد",
            message=f"رزرو «{service_title}» با کد پیگیری SP-{booking.id} ثبت شد؛ پس از ثبت پرداخت، لینک جلسه در دسترس خواهد بود.",
            notif_type="booking_pending",
            booking_id=booking.id,
        )
    return booking


@router.get("/mine", response_model=list[BookingRead])
def list_my_bookings(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """فهرست رزروهایی که کاربر جاری به عنوان مراجع ثبت کرده است."""
    return get_user_bookings(db, client_id=current_user.id)


@router.get("/host", response_model=list[BookingRead])
def list_host_bookings(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """فهرست تمام رزروهایی که مراجعان برای جلسات این متخصص ثبت کرده‌اند (بدون افشای کارت عودت مراجع)."""
    rows = get_host_bookings(db, host_user_id=current_user.id)
    results: list[BookingRead] = []
    for b in rows:
        item = BookingRead.model_validate(b)
        item.client_refund_card = None
        results.append(item)
    return results


@router.get("/host/stats")
def get_host_dashboard_stats(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """آمار تجمیعی داشبورد متخصص."""
    bookings = get_host_bookings(db, host_user_id=current_user.id, include_hidden=True)
    now = datetime.now(timezone.utc)
    active_statuses = ("CONFIRMED", "COMPLETED", "CANCEL_PENDING_HOST", "CANCEL_PENDING_CLIENT")
    confirmed = [b for b in bookings if b.status in active_statuses]
    upcoming = [
        b
        for b in confirmed
        if b.status != "COMPLETED" and b.slot and ensure_utc(b.slot.start_time) >= now
    ]
    completed_count = sum(1 for b in bookings if b.status == "COMPLETED")
    total_revenue = sum(
        b.amount_paid
        for b in confirmed
        if (b.payment_status or "").upper() in ("PAID", "PAID_HELD", "RELEASED")
    )
    held_revenue = sum(
        b.amount_paid
        for b in confirmed
        if (b.payment_status or "").upper() == "PAID_HELD"
    )
    released_revenue = sum(
        b.amount_paid
        for b in confirmed
        if (b.payment_status or "").upper() == "RELEASED"
    )
    penalty_income = sum(
        b.penalty_amount
        for b in bookings
        if b.status == "CANCELLED" and b.penalty_amount > 0
    )
    pending_refunds_count = sum(
        1 for b in bookings if (b.payment_status or "").upper() == "REFUND_PENDING"
    )
    platform_fee = round(total_revenue * 0.05)
    net_revenue = total_revenue - platform_fee
    unique_clients = len({b.client_email for b in confirmed})
    return {
        "total_bookings": len(confirmed),
        "upcoming_bookings": len(upcoming),
        "completed_bookings": completed_count,
        "total_revenue": total_revenue,
        "held_revenue": held_revenue,
        "released_revenue": released_revenue,
        "penalty_income": penalty_income,
        "pending_refunds_count": pending_refunds_count,
        "platform_fee": platform_fee,
        "net_revenue": net_revenue,
        "active_clients": unique_clients,
    }


@router.delete("/{booking_id}", status_code=status.HTTP_200_OK)
def delete_booking(
    booking_id: int,
    request: Request,
    background_tasks: BackgroundTasks,
    payload: BookingCancelRequest | None = Body(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """لغو رزرو توسط مراجع یا متخصص میزبان همراه با جریمه پلکانی و ثبت علت و کارت عودت."""
    rate_limiter.check(f"cancel:user:{current_user.id}", max_requests=20, window_seconds=600)

    booking = _get_booking_for_update(db, booking_id)
    if not booking:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="رزرو مورد نظر یافت نشد.",
        )

    is_client = booking.client_id == current_user.id
    is_host = booking.slot is not None and booking.slot.user_id == current_user.id
    if not (is_client or is_host):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="شما مجوز لغو این رزرو را ندارید.",
        )

    if booking.status == "CANCELLED":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="این رزرو قبلاً لغو شده است.",
        )

    if booking.status == "COMPLETED":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="امکان لغو نوبت انجام‌شده وجود ندارد.",
        )

    if booking.status in ("CANCEL_PENDING_HOST", "CANCEL_PENDING_CLIENT"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="درخواست لغو این رزرو هم‌اکنون در حال بررسی است.",
        )

    now = datetime.now(timezone.utc)
    if booking.slot and ensure_utc(booking.slot.start_time) <= now:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="زمان این نوبت گذشته است و دیگر امکان لغو آن وجود ندارد.",
        )

    was_unpaid = (booking.payment_status or "").upper() == "PENDING"
    was_expired_pending = bool(
        was_unpaid and booking.expires_at is not None and ensure_utc(booking.expires_at) <= now
    )

    requested_by = "client" if is_client else "host"
    penalty_amount, refund_amount = _calculate_cancellation_financials(booking, requested_by)
    booking.penalty_amount = penalty_amount
    booking.refund_amount = refund_amount
    if payload:
        if payload.reason and payload.reason.strip():
            booking.cancel_reason = payload.reason.strip()
        # تنها مراجع مجاز به ثبت شماره کارت عودت وجه خود است (جلوگیری از تغییر کارت توسط میزبان)
        if payload.refund_card and is_client:
            booking.client_refund_card = payload.refund_card
    if was_expired_pending:
        booking.payment_status = "EXPIRED"
    elif (booking.payment_status or "").upper() in ("PAID", "PAID_HELD") and booking.amount_paid > 0:
        booking.payment_status = "REFUND_PENDING"
    cancelled = cancel_booking(db, booking)

    log_audit_event(
        db,
        actor_id=current_user.id,
        action="booking.cancelled",
        entity_type="booking",
        entity_id=cancelled.id,
        details={
            "requested_by": requested_by,
            "penalty_amount": cancelled.penalty_amount,
            "refund_amount": cancelled.refund_amount,
            "reason": cancelled.cancel_reason,
        },
        ip_address=get_client_ip(request),
    )

    if not was_unpaid:
        target_user_id = (
            booking.slot.user_id if (requested_by == "client" and booking.slot) else booking.client_id
        )
        if target_user_id:
            create_notification(
                db,
                user_id=target_user_id,
                title="نوبت لغو شد",
                message=f"نوبت SP-{booking.id} توسط {'مراجع' if requested_by == 'client' else 'متخصص'} لغو شد و بازه زمانی آزاد گردید.",
                notif_type="cancel_approved",
                booking_id=booking.id,
            )
        target_email = (
            booking.slot.user.email
            if (requested_by == "client" and booking.slot and booking.slot.user)
            else _safe_client_email(booking)
        )
        if target_email:
            background_tasks.add_task(
                send_email_safe,
                target_email,
                f"لغو نوبت (SP-{booking.id})",
                f"نوبت SP-{booking.id} توسط {'مراجع' if requested_by == 'client' else 'متخصص'} لغو شد و بازه زمانی آزاد گردید.",
            )

    if cancelled.payment_status == "REFUND_PENDING" and cancelled.amount_paid > 0:
        host_name = booking.slot.user.full_name if booking.slot and booking.slot.user else "نامشخص"
        refund_card_label = cancelled.client_refund_card or "ثبت نشده (تماس با مراجع)"
        payer_last4_label = f"****-{cancelled.payer_card_last4}" if cancelled.payer_card_last4 else "ثبت نشده"
        actor_fa = "مراجع" if requested_by == "client" else "متخصص"
        reason_line = f"\nعلت لغو: {cancelled.cancel_reason}" if cancelled.cancel_reason else ""
        notify_all_admins(
            db,
            background_tasks,
            title=f"[صف بازگشت وجه] لغو نوبت پولی SP-{cancelled.id}",
            message=(
                f"نوبت SP-{cancelled.id} توسط {actor_fa} لغو شد. مبلغ قابل بازگشت به {cancelled.client_name}: "
                f"{cancelled.refund_amount:,} تومان (جریمه: {cancelled.penalty_amount:,} تومان) | "
                f"کارت بازگشت: {refund_card_label}"
            ),
            email_subject=f"[مدیریت مالی] بازگشت وجه نوبت لغوشده SP-{cancelled.id} ({cancelled.refund_amount:,} تومان)",
            email_body=(
                f"گزارش صف بازگشت وجه برای ادمین:\n"
                f"کد نوبت: SP-{cancelled.id}\n"
                f"لغوشده توسط: {actor_fa}\n"
                f"متخصص: {host_name}\n"
                f"مراجع (دریافت‌کننده بازگشت وجه): {cancelled.client_name} | موبایل: {cancelled.client_phone}\n"
                f"کد پیگیری واریز اولیه: {cancelled.tracking_code or '—'} | کارت مبدا: {payer_last4_label}\n"
                f"مبلغ کل واریزی: {cancelled.amount_paid:,} تومان\n"
                f"جریمه کسرشده: {cancelled.penalty_amount:,} تومان\n"
                f"مبلغ دقیق قابل بازگشت به مراجع: {cancelled.refund_amount:,} تومان\n"
                f"شماره کارت بازگشت وجه مراجع: {refund_card_label}{reason_line}\n"
                f"برای ثبت مرجع واریز، به پنل مدیریت (/admin) مراجعه کنید."
            ),
            notif_type="admin_refund_pending",
            booking_id=cancelled.id,
        )

    return {
        "message": "رزرو با موفقیت لغو شد و بازه زمانی آزاد گردید.",
        "booking_id": cancelled.id,
        "status": cancelled.status,
        "payment_status": cancelled.payment_status,
        "penalty_amount": cancelled.penalty_amount,
        "refund_amount": cancelled.refund_amount,
    }


@router.post("/{booking_id}/cancel/approve", status_code=status.HTTP_200_OK)
def approve_booking_cancellation(
    booking_id: int,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """تایید نهایی درخواست لغو توسط طرف مقابل و آزادسازی بازه زمانی."""
    booking = _get_booking_for_update(db, booking_id)
    if not booking:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="رزرو مورد نظر یافت نشد.",
        )

    is_client = booking.client_id == current_user.id
    is_host = booking.slot is not None and booking.slot.user_id == current_user.id

    if booking.status == "CANCEL_PENDING_HOST":
        if not is_host:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="فقط متخصص میزبان می‌تواند این درخواست لغو را تایید کند.",
            )
    elif booking.status == "CANCEL_PENDING_CLIENT":
        if not is_client:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="فقط مراجع می‌تواند این درخواست لغو را تایید کند.",
            )
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="درخواست لغو در انتظار تایید برای این رزرو یافت نشد.",
        )

    if booking.slot and ensure_utc(booking.slot.start_time) <= datetime.now(timezone.utc):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="زمان این نوبت گذشته است و دیگر امکان تایید لغو آن وجود ندارد.",
        )

    prev_status = booking.status
    requested_by = "client" if prev_status == "CANCEL_PENDING_HOST" else "host"
    if (booking.payment_status or "").upper() in ("PAID", "PAID_HELD") and booking.amount_paid > 0:
        if booking.penalty_amount == 0 and booking.refund_amount == 0:
            penalty_amount, refund_amount = _calculate_cancellation_financials(
                booking, requested_by
            )
            booking.penalty_amount = penalty_amount
            booking.refund_amount = refund_amount
        booking.payment_status = "REFUND_PENDING"
    cancelled = cancel_booking(db, booking)

    log_audit_event(
        db,
        actor_id=current_user.id,
        action="booking.cancel_approved",
        entity_type="booking",
        entity_id=cancelled.id,
        ip_address=get_client_ip(request),
    )

    requester_id = (
        booking.client_id
        if prev_status == "CANCEL_PENDING_HOST"
        else (booking.slot.user_id if booking.slot else None)
    )
    if requester_id:
        create_notification(
            db,
            user_id=requester_id,
            title="درخواست لغو تایید شد",
            message=f"درخواست لغو نوبت SP-{booking.id} توسط طرف مقابل تایید شد.",
            notif_type="cancel_approved",
            booking_id=booking.id,
        )
    requester_email = (
        _safe_client_email(booking)
        if prev_status == "CANCEL_PENDING_HOST"
        else (booking.slot.user.email if booking.slot and booking.slot.user else None)
    )
    if requester_email:
        background_tasks.add_task(
            send_email_safe,
            requester_email,
            f"تایید لغو نوبت (SP-{booking.id})",
            f"درخواست لغو نوبت SP-{booking.id} تایید نهایی شد.",
        )

    if cancelled.payment_status == "REFUND_PENDING" and cancelled.amount_paid > 0:
        refund_card_label = cancelled.client_refund_card or "ثبت نشده"
        notify_all_admins(
            db,
            background_tasks,
            title=f"[صف بازگشت وجه] تایید لغو نوبت SP-{cancelled.id}",
            message=(
                f"لغو نوبت پولی SP-{cancelled.id} نهایی شد. مبلغ قابل بازگشت به {cancelled.client_name}: "
                f"{cancelled.refund_amount:,} تومان | کارت بازگشت: {refund_card_label}"
            ),
            email_subject=f"[مدیریت مالی] بازگشت وجه نوبت SP-{cancelled.id} ({cancelled.refund_amount:,} تومان)",
            email_body=(
                f"نوبت پولی SP-{cancelled.id} لغو و وارد صف بازگشت وجه شد.\n"
                f"مراجع: {cancelled.client_name} ({cancelled.client_phone})\n"
                f"مبلغ قابل بازگشت: {cancelled.refund_amount:,} تومان (جریمه: {cancelled.penalty_amount:,} تومان)\n"
                f"شماره کارت بازگشت وجه: {refund_card_label}"
            ),
            notif_type="admin_refund_pending",
            booking_id=cancelled.id,
        )

    return {
        "message": "درخواست لغو تایید شد و بازه زمانی آزاد گردید.",
        "booking_id": cancelled.id,
        "status": cancelled.status,
        "payment_status": cancelled.payment_status,
        "penalty_amount": cancelled.penalty_amount,
        "refund_amount": cancelled.refund_amount,
    }


@router.post("/{booking_id}/cancel/withdraw", status_code=status.HTTP_200_OK)
def withdraw_booking_cancellation(
    booking_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """بازگشت از درخواست لغو و بازگرداندن نوبت به حالت تاییدشده."""
    booking = _get_booking_for_update(db, booking_id)
    if not booking:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="رزرو مورد نظر یافت نشد.",
        )

    is_client = booking.client_id == current_user.id
    is_host = booking.slot is not None and booking.slot.user_id == current_user.id
    if not (is_client or is_host):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="شما مجوز تغییر وضعیت این رزرو را ندارید.",
        )

    if booking.status not in ("CANCEL_PENDING_HOST", "CANCEL_PENDING_CLIENT"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="درخواست لغو فعالی برای انصراف وجود ندارد.",
        )

    booking.penalty_amount = 0
    booking.refund_amount = 0
    restored = withdraw_cancel_request(db, booking)
    other_user_id = (
        booking.slot.user_id if (is_client and booking.slot) else booking.client_id
    )
    if other_user_id and other_user_id != current_user.id:
        create_notification(
            db,
            user_id=other_user_id,
            title="درخواست لغو نوبت منتفی شد",
            message=f"درخواست لغو نوبت SP-{booking.id} پس گرفته یا رد شد و نوبت تاییدشده باقی ماند.",
            notif_type="cancel_withdrawn",
            booking_id=booking.id,
        )
    return {
        "message": "درخواست لغو منتفی شد و نوبت شما همچنان معتبر است.",
        "booking_id": restored.id,
        "status": restored.status,
    }


@router.delete("/{booking_id}/history", status_code=status.HTTP_200_OK)
def remove_cancelled_booking_from_history(
    booking_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """پنهان‌سازی رزرو لغوشده، انجام‌شده یا تاریخ‌گذشته از تاریخچه کاربر جاری."""
    booking = db.get(Booking, booking_id)
    if not booking:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="رزرو مورد نظر یافت نشد.",
        )

    is_client = booking.client_id == current_user.id
    is_host = booking.slot is not None and booking.slot.user_id == current_user.id
    if not (is_client or is_host):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="شما مجوز حذف این رزرو از تاریخچه را ندارید.",
        )

    is_past_booking = bool(
        booking.slot and ensure_utc(booking.slot.start_time) <= datetime.now(timezone.utc)
    )
    if booking.status not in ("CANCELLED", "COMPLETED") and not is_past_booking:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="فقط رزروهای لغوشده، انجام‌شده یا تاریخ‌گذشته قابل حذف از تاریخچه هستند.",
        )

    if is_host:
        booking.hidden_by_host = True
    if is_client:
        booking.hidden_by_client = True
    db.add(booking)
    db.commit()
    return {"message": "رزرو با موفقیت از تاریخچه شما حذف شد.", "booking_id": booking_id}


@router.patch("/{booking_id}/meeting-link", response_model=BookingRead)
def update_booking_meeting_link(
    booking_id: int,
    payload: BookingMeetingLinkUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """ثبت یا ویرایش لینک جلسه آنلاین برای یک رزرو توسط متخصص میزبان."""
    booking = db.get(Booking, booking_id)
    if not booking:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="رزرو مورد نظر یافت نشد.",
        )

    is_host = booking.slot is not None and booking.slot.user_id == current_user.id
    if not is_host:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="فقط متخصص میزبان می‌تواند لینک جلسه را ویرایش کند.",
        )

    booking.meeting_link = payload.meeting_link.strip() if payload.meeting_link else None
    db.add(booking)
    db.commit()
    db.refresh(booking)
    return booking


@router.post("/{booking_id}/pay", response_model=BookingRead)
def pay_booking_sandbox(
    booking_id: int,
    background_tasks: BackgroundTasks,
    payload: BookingPaymentRequest | None = Body(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """ثبت پرداخت کارت‌به‌کارت امانی با اعتبارسنجی یکتایی کد پیگیری و قفل اتمی."""
    rate_limiter.check(f"pay:user:{current_user.id}", max_requests=20, window_seconds=600)

    booking = _get_booking_for_update(db, booking_id)
    if not booking:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="رزرو مورد نظر یافت نشد.",
        )

    if booking.client_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="فقط مراجع ثبت‌کننده نوبت می‌تواند پرداخت آن را تکمیل کند.",
        )

    if booking.status != "CONFIRMED":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="امکان پرداخت برای رزرو لغوشده یا در حال لغو وجود ندارد.",
        )

    if booking.payment_status != "PENDING":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="این نوبت قبلاً پرداخت شده یا رایگان است.",
        )

    if not booking.slot or not booking.slot.user or not booking.slot.user.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="متاسفانه حساب متخصص در حال حاضر غیرفعال است و امکان پرداخت وجود ندارد.",
        )

    now = datetime.now(timezone.utc)
    if booking.expires_at is not None and ensure_utc(booking.expires_at) <= now:
        booking.payment_status = "EXPIRED"
        cancel_booking(db, booking)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="مهلت ۱۵ دقیقه‌ای پرداخت این رزرو به پایان رسیده و بازه زمانی آزاد شده است.",
        )

    if ensure_utc(booking.slot.start_time) <= now:
        booking.payment_status = "EXPIRED"
        cancel_booking(db, booking)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="زمان شروع این بازه گذشته است و دیگر قابل پرداخت نیست.",
        )

    tracking_code = payload.tracking_code if payload else None
    payment_method = (payload.payment_method if payload and payload.payment_method else "CARD_TO_CARD")

    if not tracking_code:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="وارد کردن کد پیگیری بانکی (حداقل ۴ کاراکتر) برای ثبت پرداخت الزامی است.",
        )

    # قفل تراکنشی بر اساس کد پیگیری نرمال‌شده جهت جلوگیری از ثبت همزمان یک رسید برای دو نوبت
    norm_key = normalize_tracking_code_key(tracking_code)
    db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:k))"), {"k": f"trk:{norm_key}"})
    existing_codes = db.execute(
        select(Booking.id, Booking.tracking_code).where(
            Booking.tracking_code.is_not(None),
            Booking.id != booking.id,
        )
    ).all()
    for _, existing_code in existing_codes:
        if existing_code and normalize_tracking_code_key(existing_code) == norm_key:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="این کد پیگیری بانکی قبلاً در سامانه ثبت شده و قابل استفاده مجدد نیست.",
            )

    price = (
        booking.price_snapshot
        if booking.price_snapshot and booking.price_snapshot > 0
        else (booking.slot.service.price if booking.slot and booking.slot.service else 0)
    )
    booking.payment_status = "PAID_HELD"
    booking.amount_paid = price
    booking.expires_at = None
    booking.tracking_code = tracking_code
    booking.payer_card_last4 = payload.payer_card_last4 if payload else None
    booking.paid_at = now
    booking.payment_method = payment_method
    if not booking.meeting_link and booking.slot.service and booking.slot.service.meeting_link:
        booking.meeting_link = booking.slot.service.meeting_link
    db.add(booking)
    db.commit()
    db.refresh(booking)

    service_title = booking.slot.service.title if booking.slot.service else "جلسه مشاوره"
    tracking_suffix = f" (کد پیگیری: {tracking_code})"
    if booking.slot.user_id:
        create_notification(
            db,
            user_id=booking.slot.user_id,
            title="پرداخت نوبت در حساب واسط ثبت شد",
            message=f"پرداخت نوبت SP-{booking.id} توسط {booking.client_name} ثبت و در حساب واسط امن قرار گرفت{tracking_suffix}.",
            notif_type="payment_paid",
            booking_id=booking.id,
        )
        if booking.slot.user and booking.slot.user.email:
            background_tasks.add_task(
                send_email_safe,
                booking.slot.user.email,
                f"رزرو پرداخت و قطعی شد: {service_title}",
                f"سلام {booking.slot.user.full_name}،\nرزرو {booking.client_name} برای «{service_title}» (SP-{booking.id}) پرداخت و در حساب واسط امن ثبت شد{tracking_suffix}.",
            )

    client_mail = _safe_client_email(booking, current_user)
    if client_mail:
        background_tasks.add_task(
            send_email_safe,
            client_mail,
            f"تایید پرداخت و رزرو نوبت (SP-{booking.id})",
            f"سلام {booking.client_name}،\nپرداخت شما برای «{service_title}» با کد SP-{booking.id} در حساب واسط امن ثبت شد{tracking_suffix}."
            + (f"\nلینک جلسه آنلاین: {booking.meeting_link}" if booking.meeting_link else ""),
        )

    # اطلاع‌رسانی آنی (اعلان + ایمیل) به ادمین‌ها همراه با مشخصات کامل مبدا و مقصد وجه
    platform_fee = round(price * 0.05)
    host_net_payout = max(0, price - platform_fee)
    host_user = booking.slot.user if booking.slot else None
    host_name = host_user.full_name if host_user else "نامشخص"
    host_card = (
        f"{host_user.bank_card_number} ({host_user.bank_card_holder or host_name})"
        if host_user and host_user.bank_card_number
        else "هنوز توسط متخصص ثبت نشده"
    )
    payer_last4_text = f"****-{booking.payer_card_last4}" if booking.payer_card_last4 else "ثبت نشده"
    notify_all_admins(
        db,
        background_tasks,
        title=f"[واریز جدید به حساب واسط] نوبت SP-{booking.id}",
        message=(
            f"مبلغ {price:,} تومان از {booking.client_name} (کارت مبدا: {payer_last4_text} | فیش: {tracking_code}) "
            f"بابت «{service_title}» ثبت شد. مقصد تسویه: {host_name} ({host_card}) | سهم متخصص: {host_net_payout:,} تومان"
        ),
        email_subject=f"[مدیریت مالی] واریز جدید به حساب واسط — SP-{booking.id} ({price:,} تومان)",
        email_body=(
            f"گزارش واریز جدید به حساب واسط (مبدا ← مقصد):\n"
            f"کد نوبت: SP-{booking.id}\n"
            f"خدمت: {service_title}\n"
            f"--- مبدا (پرداخت‌کننده) ---\n"
            f"نام مراجع: {booking.client_name}\n"
            f"موبایل: {booking.client_phone} | ایمیل: {booking.client_email}\n"
            f"۴ رقم آخر کارت مبدا: {payer_last4_text}\n"
            f"کد پیگیری بانکی: {tracking_code}\n"
            f"مبلغ واریزی: {price:,} تومان\n"
            f"--- مقصد (متخصص) ---\n"
            f"نام متخصص: {host_name}\n"
            f"شماره کارت تسویه متخصص: {host_card}\n"
            f"سهم خالص متخصص (۹۵٪): {host_net_payout:,} تومان\n"
            f"کارمزد پلتفرم (۵٪): {platform_fee:,} تومان\n"
            f"برای بررسی و تسویه پس از برگزاری جلسه، به پنل مدیریت (/admin) مراجعه کنید."
        ),
        notif_type="admin_payment_received",
        booking_id=booking.id,
    )

    return booking


@router.post("/{booking_id}/pay/cancel", status_code=status.HTTP_200_OK)
def cancel_unpaid_booking_sandbox(
    booking_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """انصراف از پرداخت: لغو فوری رزرو پرداخت‌نشده و آزادسازی بازه زمانی."""
    booking = _get_booking_for_update(db, booking_id)
    if not booking:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="رزرو مورد نظر یافت نشد.",
        )

    if booking.client_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="فقط مراجع ثبت‌کننده نوبت می‌تواند از پرداخت انصراف دهد.",
        )

    if booking.payment_status != "PENDING" or booking.status != "CONFIRMED":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="فقط نوبت‌های در انتظار پرداخت قابل انصراف هستند.",
        )

    if booking.expires_at is not None and ensure_utc(booking.expires_at) <= datetime.now(timezone.utc):
        booking.payment_status = "EXPIRED"

    cancelled = cancel_booking(db, booking)
    return {
        "message": "رزرو پرداخت‌نشده لغو شد و بازه زمانی آزاد گردید.",
        "booking_id": cancelled.id,
        "status": cancelled.status,
    }


@router.post("/{booking_id}/review", response_model=ReviewRead, status_code=status.HTTP_201_CREATED)
def submit_booking_review(
    booking_id: int,
    payload: ReviewCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """ثبت امتیاز (۱ تا ۵) و نظر مراجع پس از برگزاری جلسه."""
    rate_limiter.check(f"review:user:{current_user.id}", max_requests=15, window_seconds=600)

    booking = _get_booking_for_update(db, booking_id)
    if not booking:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="رزرو مورد نظر یافت نشد.",
        )

    if booking.client_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="فقط مراجع ثبت‌کننده نوبت می‌تواند امتیاز و نظر ثبت کند.",
        )

    if booking.status not in ("CONFIRMED", "COMPLETED"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="برای نوبت لغوشده امکان ثبت نظر وجود ندارد.",
        )

    if booking.payment_status == "PENDING":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="پس از تکمیل پرداخت می‌توانید امتیاز و نظر ثبت کنید.",
        )

    if booking.slot and ensure_utc(booking.slot.start_time) > datetime.now(timezone.utc):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="ثبت امتیاز و نظر پس از شروع یا پایان زمان جلسه امکان‌پذیر است.",
        )

    if booking.review is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="شما قبلاً برای این جلسه امتیاز و نظر ثبت کرده‌اید.",
        )

    host_id = booking.slot.user_id if booking.slot else None
    if not host_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="اطلاعات متخصص برای این رزرو یافت نشد.",
        )

    cleaned_comment = payload.comment.strip() if payload.comment and payload.comment.strip() else None
    review = Review(
        booking_id=booking.id,
        host_id=host_id,
        client_id=current_user.id,
        rating=payload.rating,
        comment=cleaned_comment,
    )
    db.add(review)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="شما قبلاً برای این جلسه امتیاز و نظر ثبت کرده‌اید.",
        ) from exc
    db.refresh(review)

    create_notification(
        db,
        user_id=host_id,
        title="امتیاز و نظر جدید ثبت شد",
        message=f"{booking.client_name} برای نوبت SP-{booking.id} امتیاز {payload.rating} ستاره ثبت کرد.",
        notif_type="review_new",
        booking_id=booking.id,
    )

    return {
        "id": review.id,
        "booking_id": review.booking_id,
        "host_id": review.host_id,
        "client_id": review.client_id,
        "client_name": booking.client_name,
        "rating": review.rating,
        "comment": review.comment,
        "created_at": review.created_at,
    }


@router.post("/{booking_id}/complete", response_model=BookingRead)
def mark_booking_completed(
    booking_id: int,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """ثبت پایان موفقیت‌آمیز جلسه توسط متخصص میزبان پس از شروع زمان جلسه."""
    booking = _get_booking_for_update(db, booking_id)
    if not booking:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="رزرو مورد نظر یافت نشد.")

    is_host = booking.slot is not None and booking.slot.user_id == current_user.id
    if not is_host:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="فقط متخصص میزبان می‌تواند وضعیت جلسه را انجام‌شده ثبت کند.",
        )
    if booking.status == "COMPLETED":
        return booking
    if booking.status != "CONFIRMED":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="فقط نوبت‌های تاییدشده قابل ثبت به عنوان انجام‌شده هستند.",
        )
    if (booking.payment_status or "").upper() not in ("FREE", "PAID", "PAID_HELD", "RELEASED"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="نوبت در انتظار پرداخت را نمی‌توان به عنوان انجام‌شده ثبت کرد.",
        )
    now = datetime.now(timezone.utc)
    if booking.slot and ensure_utc(booking.slot.start_time) > now:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="ثبت انجام جلسه تنها پس از فرا رسیدن زمان شروع جلسه ممکن است.",
        )

    booking.status = "COMPLETED"
    booking.completed_at = now
    db.add(booking)
    db.commit()
    db.refresh(booking)

    service_title = booking.slot.service.title if booking.slot and booking.slot.service else "جلسه مشاوره"
    if booking.client_id:
        create_notification(
            db,
            user_id=booking.client_id,
            title="جلسه با موفقیت برگزار شد",
            message=f"جلسه «{service_title}» (SP-{booking.id}) توسط متخصص انجام‌شده ثبت شد. خوشحال می‌شویم امتیاز و نظر خود را ثبت کنید.",
            notif_type="session_completed",
            booking_id=booking.id,
        )
    client_mail = _safe_client_email(booking)
    if client_mail:
        background_tasks.add_task(
            send_email_safe,
            client_mail,
            f"تکمیل جلسه (SP-{booking.id})",
            f"سلام {booking.client_name}،\nجلسه «{service_title}» شما به عنوان انجام‌شده ثبت شد. می‌توانید در داشبورد خود امتیاز و نظر ثبت کنید.",
        )
    if (booking.payment_status or "").upper() == "PAID_HELD" and booking.amount_paid > 0:
        platform_fee = round(booking.amount_paid * 0.05)
        host_net_payout = max(0, booking.amount_paid - platform_fee)
        host_user = booking.slot.user if booking.slot else None
        host_name = host_user.full_name if host_user else "نامشخص"
        host_card = (
            f"{host_user.bank_card_number} ({host_user.bank_card_holder or host_name})"
            if host_user and host_user.bank_card_number
            else "هنوز توسط متخصص ثبت نشده"
        )
        notify_all_admins(
            db,
            background_tasks,
            title=f"[آماده تسویه] اتمام جلسه SP-{booking.id}",
            message=(
                f"جلسه «{service_title}» (SP-{booking.id}) توسط {host_name} انجام‌شده ثبت شد. "
                f"مبلغ خالص آماده واریز (۹۵٪): {host_net_payout:,} تومان به کارت {host_card}"
            ),
            email_subject=f"[مدیریت مالی] جلسه SP-{booking.id} برگزار شد — آماده تسویه ({host_net_payout:,} تومان)",
            email_body=(
                f"جلسه پولی SP-{booking.id} توسط متخصص انجام‌شده ثبت شد و آماده آزادسازی و تسویه است:\n"
                f"خدمت: {service_title}\n"
                f"متخصص (مقصد تسویه): {host_name}\n"
                f"شماره کارت تسویه متخصص: {host_card}\n"
                f"مبلغ کل امانی: {booking.amount_paid:,} تومان\n"
                f"سهم خالص متخصص (۹۵٪): {host_net_payout:,} تومان\n"
                f"کارمزد پلتفرم (۵٪): {platform_fee:,} تومان\n"
                f"برای آزادسازی وجه و ثبت کد مرجع بانکی، وارد پنل مدیریت (/admin) شوید."
            ),
            notif_type="admin_ready_for_settlement",
            booking_id=booking.id,
        )

    log_audit_event(
        db,
        actor_id=current_user.id,
        action="booking.completed",
        entity_type="booking",
        entity_id=booking.id,
        ip_address=get_client_ip(request),
    )
    return booking


@router.post("/{booking_id}/reschedule", response_model=BookingRead)
def reschedule_booking(
    booking_id: int,
    payload: BookingRescheduleRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """جابه‌جایی زمان نوبت آینده به یک بازه آزاد دیگر از همان خدمت بدون نیاز به پرداخت مجدد."""
    rate_limiter.check(f"reschedule:user:{current_user.id}", max_requests=15, window_seconds=600)
    release_expired_pending_bookings(db, slot_id=payload.new_slot_id)

    booking = _get_booking_for_update(db, booking_id)
    if not booking:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="رزرو مورد نظر یافت نشد.")

    # آزادسازی خودکار در صورت منقضی شدن مهلت پرداخت همین رزرو
    now = datetime.now(timezone.utc)
    if (
        booking.status == "CONFIRMED"
        and booking.payment_status == "PENDING"
        and booking.expires_at is not None
        and ensure_utc(booking.expires_at) <= now
    ):
        booking.payment_status = "EXPIRED"
        cancel_booking(db, booking)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="مهلت پرداخت این نوبت منقضی شده و دیگر قابل جابه‌جایی نیست.",
        )

    is_client = booking.client_id == current_user.id
    is_host = booking.slot is not None and booking.slot.user_id == current_user.id
    if not (is_client or is_host):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="شما مجوز جابه‌جایی این نوبت را ندارید.",
        )

    if booking.status != "CONFIRMED":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="فقط نوبت‌های تاییدشده قابل جابه‌جایی هستند.",
        )

    if (booking.payment_status or "").upper() == "PENDING":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="نوبت در انتظار پرداخت قابل جابه‌جایی نیست. می‌توانید آن را لغو کرده و زمان جدیدی رزرو کنید.",
        )

    if (booking.rescheduled_count or 0) >= 2:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="حداکثر سقف مجاز جابه‌جایی زمان برای هر نوبت (۲ مرتبه) تکمیل شده است.",
        )

    if booking.slot and ensure_utc(booking.slot.start_time) <= now:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="زمان این نوبت گذشته است و امکان جابه‌جایی آن وجود ندارد.",
        )

    # جلوگیری از دور زدن قانون جریمه ۲۵٪ لغو توسط مراجع در کمتر از ۲۴ ساعت مانده به جلسه پولی
    if is_client and (booking.payment_status or "").upper() in ("PAID", "PAID_HELD") and booking.slot:
        hours_left = (ensure_utc(booking.slot.start_time) - now).total_seconds() / 3600.0
        if hours_left < 24:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="جابه‌جایی زمان نوبت‌های پولی توسط مراجع تنها تا ۲۴ ساعت پیش از شروع جلسه امکان‌پذیر است.",
            )

    if payload.new_slot_id == booking.slot_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="بازه جدید نمی‌تواند با بازه فعلی یکسان باشد.",
        )

    # قفل مرتب‌شده دو بازه زمانی (به ترتیب شناسه) برای جلوگیری از بن‌بست (Deadlock)
    slot_ids_ordered = sorted([booking.slot_id, payload.new_slot_id])
    locked_slots = {
        s.id: s
        for s in db.scalars(
            select(TimeSlot).where(TimeSlot.id.in_(slot_ids_ordered)).with_for_update()
        ).all()
    }
    old_slot = locked_slots.get(booking.slot_id)
    new_slot = locked_slots.get(payload.new_slot_id)

    if not old_slot or not new_slot:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="بازه زمانی مورد نظر یافت نشد.")
    if new_slot.is_booked:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="بازه زمانی جدید هم‌اکنون رزرو شده است.",
        )
    if new_slot.user_id != old_slot.user_id or new_slot.service_id != booking.service_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="بازه جدید باید متعلق به همان متخصص و همان خدمت باشد.",
        )
    if not new_slot.service or not new_slot.service.is_active or not new_slot.user or not new_slot.user.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="خدمت یا حساب متخصص در حال حاضر غیرفعال است.",
        )
    if ensure_utc(new_slot.start_time) <= now:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="بازه جدید منقضی شده و قابل انتخاب نیست.",
        )
    if booking.client_id is not None and has_client_overlapping_booking(
        db,
        client_id=booking.client_id,
        start_time=ensure_utc(new_slot.start_time),
        end_time=ensure_utc(new_slot.end_time),
        exclude_booking_id=booking.id,
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="بازه زمانی جدید با نوبت فعال دیگری در تقویم مراجع تداخل دارد.",
        )

    old_slot.is_booked = False
    new_slot.is_booked = True
    booking.slot_id = new_slot.id
    booking.rescheduled_count = int(booking.rescheduled_count or 0) + 1
    db.add_all([old_slot, new_slot, booking])
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="بازه زمانی جدید هم‌اکنون توسط شخص دیگری رزرو شده است.",
        ) from exc

    refreshed = db.scalar(
        select(Booking)
        .options(
            joinedload(Booking.slot).joinedload(TimeSlot.service),
            joinedload(Booking.slot).joinedload(TimeSlot.user),
            joinedload(Booking.client),
            joinedload(Booking.review),
        )
        .where(Booking.id == booking.id)
    )
    assert refreshed is not None

    actor_label = "مراجع" if is_client else "متخصص"
    other_user_id = new_slot.user_id if is_client else booking.client_id
    other_email = (
        refreshed.slot.user.email
        if (is_client and refreshed.slot and refreshed.slot.user)
        else _safe_client_email(refreshed)
    )
    if other_user_id:
        create_notification(
            db,
            user_id=other_user_id,
            title="زمان نوبت جابه‌جا شد",
            message=f"زمان نوبت SP-{booking.id} توسط {actor_label} به بازه جدید تغییر یافت.",
            notif_type="booking_rescheduled",
            booking_id=booking.id,
        )
    if other_email:
        background_tasks.add_task(
            send_email_safe,
            other_email,
            f"تغییر زمان نوبت (SP-{booking.id})",
            f"زمان نوبت SP-{booking.id} توسط {actor_label} جابه‌جا شد. لطفاً زمان جدید را در داشبورد خود مشاهده کنید.",
        )

    log_audit_event(
        db,
        actor_id=current_user.id,
        action="booking.rescheduled",
        entity_type="booking",
        entity_id=booking.id,
        details={"old_slot_id": old_slot.id, "new_slot_id": new_slot.id, "by": actor_label},
        ip_address=get_client_ip(request),
    )
    return refreshed


def _escape_ics_text(text_val: str) -> str:
    return (
        text_val.replace("\\", "\\\\")
        .replace(";", "\\;")
        .replace(",", "\\,")
        .replace("\r\n", "\\n")
        .replace("\n", "\\n")
    )


@router.get("/{booking_id}/calendar.ics")
def download_booking_ics(
    booking_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """خروجی استاندارد تقویم برای افزودن نوبت به تقویم گوشی، گوگل یا اوت‌لوک."""
    booking = db.scalar(
        select(Booking)
        .options(
            joinedload(Booking.slot).joinedload(TimeSlot.service),
            joinedload(Booking.slot).joinedload(TimeSlot.user),
        )
        .where(Booking.id == booking_id)
    )
    if not booking or not booking.slot:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="رزرو مورد نظر یافت نشد.")

    is_client = booking.client_id == current_user.id
    is_host = booking.slot.user_id == current_user.id
    if not (is_client or is_host):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="دسترسی به فایل تقویم این نوبت فقط برای متخصص و مراجع مجاز است.",
        )

    if booking.status == "CANCELLED":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="برای نوبت لغوشده فایل تقویم صادر نمی‌شود.",
        )
    if (booking.payment_status or "").upper() == "PENDING":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="پس از تکمیل پرداخت می‌توانید نوبت را به تقویم خود اضافه کنید.",
        )

    dt_start = ensure_utc(booking.slot.start_time).strftime("%Y%m%dT%H%M%SZ")
    dt_end = ensure_utc(booking.slot.end_time).strftime("%Y%m%dT%H%M%SZ")
    dt_stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    service_title = booking.slot.service.title if booking.slot.service else "جلسه مشاوره"
    host_name = booking.slot.user.full_name if booking.slot.user else "متخصص"
    summary = _escape_ics_text(f"{service_title} — {host_name} (SP-{booking.id})")
    desc_parts = [f"کد رزرو: SP-{booking.id}", f"متخصص: {host_name}", f"مراجع: {booking.client_name}"]
    if booking.meeting_link:
        desc_parts.append(f"لینک جلسه آنلاین: {booking.meeting_link}")
    if booking.notes:
        desc_parts.append(f"توضیحات: {booking.notes}")
    description = _escape_ics_text("\n".join(desc_parts))
    location = _escape_ics_text(booking.meeting_link or "جلسه آنلاین — timeeno.ir")

    ics_content = "\r\n".join(
        [
            "BEGIN:VCALENDAR",
            "VERSION:2.0",
            "PRODID:-//Timeeno SoloPortal//Booking Calendar//FA",
            "CALSCALE:GREGORIAN",
            "METHOD:PUBLISH",
            "BEGIN:VEVENT",
            f"UID:booking-{booking.id}@timeeno.ir",
            f"DTSTAMP:{dt_stamp}",
            f"DTSTART:{dt_start}",
            f"DTEND:{dt_end}",
            f"SUMMARY:{summary}",
            f"DESCRIPTION:{description}",
            f"LOCATION:{location}",
            "STATUS:CONFIRMED",
            "END:VEVENT",
            "END:VCALENDAR",
            "",
        ]
    )
    return Response(
        content=ics_content.encode("utf-8"),
        media_type="text/calendar; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="timeeno-SP-{booking.id}.ics"'
        },
    )

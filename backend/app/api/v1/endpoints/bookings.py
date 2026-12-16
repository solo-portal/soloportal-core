from datetime import datetime, timezone
from fastapi import APIRouter, BackgroundTasks, Body, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.crud.booking import (
    cancel_booking,
    create_booking,
    delete_cancelled_booking,
    get_host_bookings,
    get_user_bookings,
    request_cancel_booking,
    withdraw_cancel_request,
)
from app.crud.time_slot import ensure_utc
from app.db.session import get_db
from app.models.booking import Booking
from app.models.review import Review
from app.models.user import User
from app.schemas.booking import (
    BookingCreate,
    BookingMeetingLinkUpdate,
    BookingPaymentRequest,
    BookingRead,
)
from app.schemas.review import ReviewCreate, ReviewRead
from app.services.notifications import create_notification, send_email_safe

router = APIRouter(prefix="/bookings", tags=["bookings"])


def _get_booking_for_update(db: Session, booking_id: int) -> Booking | None:
    return db.scalar(select(Booking).where(Booking.id == booking_id).with_for_update())


def _calculate_cancellation_financials(booking: Booking, requested_by: str) -> tuple[int, int]:
    """محاسبه مبلغ جریمه و عودت بر اساس زمان باقی‌مانده تا شروع جلسه و درخواست‌کننده لغو."""
    ps = (booking.payment_status or "").upper()
    if ps not in ("PAID", "PAID_HELD") or booking.amount_paid <= 0:
        return 0, 0
    # لغو از سمت متخصص: ۰٪ جریمه (عودت ۱۰۰٪ مبلغ به مراجع)
    if requested_by == "host":
        return 0, booking.amount_paid
    # لغو از سمت مراجع: بیش از ۲۴ ساعت ۱۰٪ جریمه | کمتر از ۲۴ ساعت ۵۰٪ جریمه
    hours_remaining = 0.0
    if booking.slot and booking.slot.start_time:
        hours_remaining = max(
            0.0,
            (ensure_utc(booking.slot.start_time) - datetime.now(timezone.utc)).total_seconds()
            / 3600.0,
        )
    penalty_percent = 10 if hours_remaining >= 24 else 50
    penalty_amount = round(booking.amount_paid * penalty_percent / 100)
    refund_amount = max(0, booking.amount_paid - penalty_amount)
    return penalty_amount, refund_amount


@router.post("", response_model=BookingRead, status_code=status.HTTP_201_CREATED)
def book_time_slot(
    booking_in: BookingCreate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """ثبت رزرو جلسه (فقط برای کاربران احراز هویت شده مجاز است)."""
    try:
        booking = create_booking(db, client_id=current_user.id, booking_in=booking_in)
    except ValueError as exc:
        if str(exc) == "SELF_BOOKING":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="شما نمی‌توانید نوبت‌های پورتال خودتان را رزرو کنید.",
            ) from exc
        if str(exc) == "EXPIRED_SLOT":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="این بازه زمانی منقضی شده و دیگر قابل رزرو نیست.",
            ) from exc
        raise
    if not booking:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This time slot is already booked, invalid for this service, or does not exist.",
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
        background_tasks.add_task(
            send_email_safe,
            booking.client_email,
            f"تایید رزرو نوبت (SP-{booking.id})",
            f"سلام {booking.client_name}،\nرزرو شما برای «{service_title}» با موفقیت ثبت شد."
            + (f"\nلینک جلسه آنلاین: {booking.meeting_link}" if booking.meeting_link else ""),
        )
    else:
        create_notification(
            db,
            user_id=current_user.id,
            title="نوبت در انتظار پرداخت ثبت شد",
            message=f"رزرو «{service_title}» با کد پیگیری SP-{booking.id} ثبت شد؛ پس از پرداخت، لینک جلسه در دسترس خواهد بود.",
            notif_type="booking_pending",
            booking_id=booking.id,
        )
    return booking


@router.get("/mine", response_model=list[BookingRead])
def list_my_bookings(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """لیست رزروهایی که کاربر جاری به عنوان مشتری ثبت کرده است."""
    return get_user_bookings(db, client_id=current_user.id)


@router.get("/host", response_model=list[BookingRead])
def list_host_bookings(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """لیست تمام رزروهایی که مشتریان برای جلسات این فریلنسر ثبت کرده‌اند."""
    return get_host_bookings(db, host_user_id=current_user.id)


@router.get("/host/stats")
def get_host_dashboard_stats(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """آمار تجمیعی داشبورد فریلنسر (مجموع رزروها، جلسات پیش‌رو، درآمد کل و مراجعان یکتا)."""
    bookings = get_host_bookings(db, host_user_id=current_user.id, include_hidden=True)
    now = datetime.now(timezone.utc)
    active_statuses = ("CONFIRMED", "CANCEL_PENDING_HOST", "CANCEL_PENDING_CLIENT")
    confirmed = [b for b in bookings if b.status in active_statuses]
    upcoming = [b for b in confirmed if b.slot and ensure_utc(b.slot.start_time) >= now]
    total_revenue = sum(
        b.amount_paid
        for b in confirmed
        if (b.payment_status or "").upper() in ("PAID", "PAID_HELD", "RELEASED")
    )
    platform_fee = round(total_revenue * 0.05)
    net_revenue = total_revenue - platform_fee
    unique_clients = len({b.client_email for b in confirmed})
    return {
        "total_bookings": len(confirmed),
        "upcoming_bookings": len(upcoming),
        "total_revenue": total_revenue,
        "platform_fee": platform_fee,
        "net_revenue": net_revenue,
        "active_clients": unique_clients,
    }


@router.delete("/{booking_id}", status_code=status.HTTP_200_OK)
def delete_booking(
    booking_id: int,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """لغو رزرو توسط مشتری ثبت‌کننده یا فریلنسر صاحب بازه زمانی."""
    booking = _get_booking_for_update(db, booking_id)
    if not booking:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Booking not found.",
        )

    is_client = booking.client_id == current_user.id
    is_host = booking.slot is not None and booking.slot.user_id == current_user.id
    if not (is_client or is_host):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not enough permissions to cancel this booking.",
        )

    if booking.status == "CANCELLED":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Booking is already cancelled.",
        )

    if booking.status in ("CANCEL_PENDING_HOST", "CANCEL_PENDING_CLIENT"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cancellation request is already pending approval.",
        )

    if booking.slot and ensure_utc(booking.slot.start_time) <= datetime.now(timezone.utc):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="زمان این نوبت گذشته است و دیگر امکان لغو آن وجود ندارد.",
        )

    requested_by = "client" if is_client else "host"
    penalty_amount, refund_amount = _calculate_cancellation_financials(booking, requested_by)
    booking.penalty_amount = penalty_amount
    booking.refund_amount = refund_amount
    if (booking.payment_status or "").upper() in ("PAID", "PAID_HELD") and booking.amount_paid > 0:
        booking.payment_status = "REFUND_PENDING"
    cancelled = cancel_booking(db, booking)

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
        else booking.client_email
    )
    if target_email:
        background_tasks.add_task(
            send_email_safe,
            target_email,
            f"لغو نوبت (SP-{booking.id})",
            f"نوبت SP-{booking.id} توسط {'مراجع' if requested_by == 'client' else 'متخصص'} لغو شد و بازه زمانی آزاد گردید.",
        )

    return {
        "message": "Booking cancelled and time slot released.",
        "booking_id": cancelled.id,
        "status": cancelled.status,
        "payment_status": cancelled.payment_status,
        "penalty_amount": cancelled.penalty_amount,
        "refund_amount": cancelled.refund_amount,
    }


@router.post("/{booking_id}/cancel/approve", status_code=status.HTTP_200_OK)
def approve_booking_cancellation(
    booking_id: int,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """تایید نهایی درخواست لغو توسط طرف مقابل و آزادسازی بازه زمانی."""
    booking = _get_booking_for_update(db, booking_id)
    if not booking:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Booking not found.",
        )

    is_client = booking.client_id == current_user.id
    is_host = booking.slot is not None and booking.slot.user_id == current_user.id

    if booking.status == "CANCEL_PENDING_HOST":
        if not is_host:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only the host can approve this cancellation request.",
            )
    elif booking.status == "CANCEL_PENDING_CLIENT":
        if not is_client:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only the client can approve this cancellation request.",
            )
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No pending cancellation request found for this booking.",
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
        booking.client_email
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

    return {
        "message": "Cancellation approved and time slot released.",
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
    """بازگشت از درخواست لغو (انصراف درخواست‌دهنده یا رد درخواست توسط طرف مقابل)."""
    booking = _get_booking_for_update(db, booking_id)
    if not booking:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Booking not found.",
        )

    is_client = booking.client_id == current_user.id
    is_host = booking.slot is not None and booking.slot.user_id == current_user.id
    if not (is_client or is_host):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not enough permissions for this booking.",
        )

    if booking.status not in ("CANCEL_PENDING_HOST", "CANCEL_PENDING_CLIENT"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No pending cancellation request to withdraw.",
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
        "message": "Cancellation request withdrawn and booking restored.",
        "booking_id": restored.id,
        "status": restored.status,
    }


@router.delete("/{booking_id}/history", status_code=status.HTTP_200_OK)
def remove_cancelled_booking_from_history(
    booking_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """حذف دائمی یک رزرو لغوشده از تاریخچه توسط مراجع یا فریلنسر."""
    booking = db.get(Booking, booking_id)
    if not booking:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Booking not found.",
        )

    is_client = booking.client_id == current_user.id
    is_host = booking.slot is not None and booking.slot.user_id == current_user.id
    if not (is_client or is_host):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not enough permissions to delete this booking.",
        )

    is_past_booking = bool(
        booking.slot and ensure_utc(booking.slot.start_time) <= datetime.now(timezone.utc)
    )
    if booking.status != "CANCELLED" and not is_past_booking:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="فقط رزروهای لغوشده یا تاریخ‌گذشته قابل حذف از تاریخچه هستند.",
        )

    if is_host:
        booking.hidden_by_host = True
    if is_client:
        booking.hidden_by_client = True
    db.add(booking)
    db.commit()
    return {"message": "Booking removed from your history.", "booking_id": booking_id}


@router.patch("/{booking_id}/meeting-link", response_model=BookingRead)
def update_booking_meeting_link(
    booking_id: int,
    payload: BookingMeetingLinkUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """ثبت یا ویرایش لینک جلسه آنلاین برای یک رزرو توسط فریلنسر میزبان."""
    booking = db.get(Booking, booking_id)
    if not booking:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Booking not found.",
        )

    is_host = booking.slot is not None and booking.slot.user_id == current_user.id
    if not is_host:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the host can update the meeting link.",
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
    """ثبت پرداخت کارت‌به‌کارت امانی (Escrow) یا آزمایشی برای رزروهای غیررایگان."""
    booking = _get_booking_for_update(db, booking_id)
    if not booking:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Booking not found.",
        )

    if booking.client_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the booking client can complete payment.",
        )

    if booking.status != "CONFIRMED":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot pay for a cancelled or cancel-pending booking.",
        )

    if booking.payment_status != "PENDING":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Booking is already paid or free.",
        )

    if booking.slot and ensure_utc(booking.slot.start_time) <= datetime.now(timezone.utc):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="این بازه زمانی منقضی شده و دیگر قابل پرداخت نیست.",
        )

    tracking_code = payload.tracking_code if payload else None
    payment_method = (payload.payment_method if payload and payload.payment_method else "CARD_TO_CARD")

    if tracking_code:
        duplicate = db.scalar(
            select(Booking).where(
                Booking.tracking_code == tracking_code,
                Booking.id != booking.id,
                Booking.status != "CANCELLED",
            )
        )
        if duplicate:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="این کد پیگیری بانکی قبلاً برای رزرو دیگری ثبت شده است.",
            )

    price = booking.slot.service.price if booking.slot and booking.slot.service else 0
    booking.payment_status = "PAID_HELD"
    booking.amount_paid = price
    booking.tracking_code = tracking_code
    booking.payment_method = payment_method
    if not booking.meeting_link and booking.slot and booking.slot.service and booking.slot.service.meeting_link:
        booking.meeting_link = booking.slot.service.meeting_link
    db.add(booking)
    db.commit()
    db.refresh(booking)

    service_title = booking.slot.service.title if booking.slot and booking.slot.service else "جلسه مشاوره"
    tracking_suffix = f" (کد پیگیری: {tracking_code})" if tracking_code else ""
    if booking.slot and booking.slot.user_id:
        create_notification(
            db,
            user_id=booking.slot.user_id,
            title="پرداخت نوبت در حساب واسط ثبت شد",
            message=f"پرداخت نوبت SP-{booking.id} توسط {booking.client_name} ثبت و در امانت پلتفرم قرار گرفت{tracking_suffix}.",
            notif_type="payment_paid",
            booking_id=booking.id,
        )
        if booking.slot.user and booking.slot.user.email:
            background_tasks.add_task(
                send_email_safe,
                booking.slot.user.email,
                f"رزرو پرداخت و قطعی شد: {service_title}",
                f"سلام {booking.slot.user.full_name}،\nرزرو {booking.client_name} برای «{service_title}» (SP-{booking.id}) پرداخت و در حساب واسط پلتفرم ثبت شد{tracking_suffix}.",
            )

    background_tasks.add_task(
        send_email_safe,
        booking.client_email,
        f"تایید پرداخت و رزرو نوبت (SP-{booking.id})",
        f"سلام {booking.client_name}،\nپرداخت شما برای «{service_title}» با کد SP-{booking.id} در حساب واسط ثبت شد{tracking_suffix}."
        + (f"\nلینک جلسه آنلاین: {booking.meeting_link}" if booking.meeting_link else ""),
    )

    return booking


@router.post("/{booking_id}/pay/cancel", status_code=status.HTTP_200_OK)
def cancel_unpaid_booking_sandbox(
    booking_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """انصراف از پرداخت در درگاه آزمایشی: لغو فوری رزرو پرداخت‌نشده و آزادسازی بازه زمانی."""
    booking = _get_booking_for_update(db, booking_id)
    if not booking:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Booking not found.",
        )

    if booking.client_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the booking client can cancel unpaid checkout.",
        )

    if booking.payment_status != "PENDING" or booking.status != "CONFIRMED":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only pending unpaid bookings can be aborted at checkout.",
        )

    cancelled = cancel_booking(db, booking)
    return {
        "message": "Unpaid booking aborted and time slot released.",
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
    """ثبت امتیاز (۱ تا ۵) و نظر مراجع برای یک رزرو فعال/انجام‌شده."""
    booking = db.get(Booking, booking_id)
    if not booking:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Booking not found.",
        )

    if booking.client_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the booking client can submit a review.",
        )

    if booking.status != "CONFIRMED":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot review a cancelled booking.",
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
            detail="Review already submitted for this booking.",
        )

    host_id = booking.slot.user_id if booking.slot else None
    if not host_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Host not found for this booking.",
        )

    review = Review(
        booking_id=booking.id,
        host_id=host_id,
        client_id=current_user.id,
        rating=payload.rating,
        comment=payload.comment.strip() if payload.comment else None,
    )
    db.add(review)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Review already submitted for this booking.",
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
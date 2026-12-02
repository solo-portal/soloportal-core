from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status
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
from app.db.session import get_db
from app.models.booking import Booking
from app.models.user import User
from app.schemas.booking import BookingCreate, BookingRead

router = APIRouter(prefix="/bookings", tags=["bookings"])


@router.post("", response_model=BookingRead, status_code=status.HTTP_201_CREATED)
def book_time_slot(
    booking_in: BookingCreate,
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
        raise
    if not booking:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This time slot is already booked, invalid for this service, or does not exist.",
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
    bookings = get_host_bookings(db, host_user_id=current_user.id)
    now = datetime.now(timezone.utc)
    active_statuses = ("CONFIRMED", "CANCEL_PENDING_HOST", "CANCEL_PENDING_CLIENT")
    confirmed = [b for b in bookings if b.status in active_statuses]
    upcoming = [b for b in confirmed if b.slot and b.slot.start_time >= now]
    total_revenue = sum(b.slot.service.price for b in confirmed if b.slot and b.slot.service)
    unique_clients = len({b.client_email for b in confirmed})
    return {
        "total_bookings": len(confirmed),
        "upcoming_bookings": len(upcoming),
        "total_revenue": total_revenue,
        "active_clients": unique_clients,
    }


@router.delete("/{booking_id}", status_code=status.HTTP_200_OK)
def delete_booking(
    booking_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """لغو رزرو توسط مشتری ثبت‌کننده یا فریلنسر صاحب بازه زمانی."""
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

    requested_by = "client" if is_client else "host"
    pending = request_cancel_booking(db, booking, requested_by=requested_by)
    return {
        "message": "Cancellation requested and waiting for the other party's approval.",
        "booking_id": pending.id,
        "status": pending.status,
    }


@router.post("/{booking_id}/cancel/approve", status_code=status.HTTP_200_OK)
def approve_booking_cancellation(
    booking_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """تایید نهایی درخواست لغو توسط طرف مقابل و آزادسازی بازه زمانی."""
    booking = db.get(Booking, booking_id)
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

    cancelled = cancel_booking(db, booking)
    return {
        "message": "Cancellation approved and time slot released.",
        "booking_id": cancelled.id,
        "status": cancelled.status,
    }


@router.post("/{booking_id}/cancel/withdraw", status_code=status.HTTP_200_OK)
def withdraw_booking_cancellation(
    booking_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """بازگشت از درخواست لغو (انصراف درخواست‌دهنده یا رد درخواست توسط طرف مقابل)."""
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
            detail="Not enough permissions for this booking.",
        )

    if booking.status not in ("CANCEL_PENDING_HOST", "CANCEL_PENDING_CLIENT"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No pending cancellation request to withdraw.",
        )

    restored = withdraw_cancel_request(db, booking)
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

    if booking.status != "CANCELLED":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only cancelled bookings can be deleted from history.",
        )

    delete_cancelled_booking(db, booking)
    return {"message": "Cancelled booking deleted from history.", "booking_id": booking_id}
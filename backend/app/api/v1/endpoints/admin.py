from datetime import datetime, timezone
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, joinedload

from app.core.config import settings
from app.core.deps import get_client_ip, get_current_admin_user
from app.core.rate_limit import rate_limiter
from app.crud.booking import release_expired_pending_bookings
from app.crud.time_slot import ensure_utc
from app.db.session import get_db
from app.models.auth_security import AuditLog
from app.models.booking import Booking
from app.models.platform_settings import (
    DEFAULT_COMMISSION_PERCENT,
    DEFAULT_ESCROW_CARD_HOLDER,
    DEFAULT_ESCROW_CARD_NUMBER,
    PlatformSettings,
)
from app.models.service import Service
from app.models.time_slot import TimeSlot
from app.models.user import User
from app.schemas.booking import AdminSettlementRequest
from app.schemas.user import _validate_bank_card_value
from app.services.audit import log_audit_event
from app.services.notifications import (
    create_notification,
    fetch_bale_recent_chats,
    send_bale_message_with_error,
    send_email_safe,
)

router = APIRouter(prefix="/admin", tags=["admin"])
platform_router = APIRouter(prefix="/platform", tags=["platform"])


class AdminUserUpdateRequest(BaseModel):
    role: str | None = Field(default=None, pattern="^(user|admin)$")
    is_active: bool | None = None
    is_email_verified: bool | None = None


class PlatformPaymentSettingsUpdate(BaseModel):
    escrow_card_number: str = Field(..., min_length=16, max_length=25)
    escrow_card_holder: str = Field(..., min_length=2, max_length=150)

    def normalized(self) -> tuple[str, str]:
        card = _validate_bank_card_value(self.escrow_card_number)
        if not card:
            raise ValueError("شماره کارت حساب واسط باید دقیقاً ۱۶ رقم باشد.")
        holder = self.escrow_card_holder.strip()
        if len(holder) < 2:
            raise ValueError("نام صاحب حساب واسط باید حداقل ۲ کاراکتر باشد.")
        return card, holder


def _get_or_create_platform_settings(db: Session) -> PlatformSettings:
    row = db.get(PlatformSettings, 1)
    if row is None:
        row = PlatformSettings(
            id=1,
            escrow_card_number=DEFAULT_ESCROW_CARD_NUMBER,
            escrow_card_holder=DEFAULT_ESCROW_CARD_HOLDER,
            commission_percent=DEFAULT_COMMISSION_PERCENT,
        )
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


@platform_router.get("/payment-info")
def get_public_platform_payment_info(db: Session = Depends(get_db)):
    """دریافت مشخصات زنده حساب واسط پلتفرم برای نمایش در فرم پرداخت مراجعان."""
    cfg = _get_or_create_platform_settings(db)
    return {
        "escrow_card_number": cfg.escrow_card_number,
        "escrow_card_holder": cfg.escrow_card_holder,
        "commission_percent": cfg.commission_percent,
    }


class BaleTestRequest(BaseModel):
    chat_id: str | None = Field(default=None, max_length=64)


@router.get("/settings/payment")
def admin_get_payment_settings(
    db: Session = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
):
    """مشاهده تنظیمات حساب واسط و وضعیت اتصال بازوی بله در پنل مدیریت."""
    cfg = _get_or_create_platform_settings(db)
    return {
        "escrow_card_number": cfg.escrow_card_number,
        "escrow_card_holder": cfg.escrow_card_holder,
        "commission_percent": cfg.commission_percent,
        "updated_at": cfg.updated_at,
        "bale_token_configured": settings.bale_token_configured,
        "bale_configured": settings.bale_configured,
        "bale_chat_ids_count": len(settings.bale_admin_chat_ids),
    }


@router.get("/settings/bale/chats")
def admin_discover_bale_chats(
    request: Request,
    admin_user: User = Depends(get_current_admin_user),
):
    """شناسایی خودکار شناسه چت‌ها و گروه‌هایی که اخیراً به بات بله پیام داده‌اند."""
    rate_limiter.check(f"bale_chats:admin:{admin_user.id}", max_requests=15, window_seconds=60)
    try:
        chats = fetch_bale_recent_chats()
    except (ValueError, RuntimeError) as exc:
        # بازگشت کد 400 (نه 502) تا پراکسی/اینگرس رانفلر بدنه پیام فارسی خطا را جایگزین نکند
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"خطای غیرمنتظره هنگام بررسی چت‌های بله ({type(exc).__name__}).",
        ) from exc
    return {"chats": chats}


@router.post("/settings/bale/test")
def admin_send_bale_test(
    request: Request,
    payload: BaleTestRequest | None = None,
    admin_user: User = Depends(get_current_admin_user),
):
    """ارسال پیام آزمایشی برای اطمینان از اتصال صحیح بات بله به پنل مدیریت."""
    rate_limiter.check(f"bale_test:admin:{admin_user.id}", max_requests=10, window_seconds=60)
    if not settings.bale_token_configured:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="متغیر BALE_BOT_TOKEN روی سرور تنظیم نشده است. ابتدا توکن @botfather را در رانفلر ثبت کنید.",
        )

    custom_chat = (payload.chat_id or "").strip() if payload else ""
    targets = [custom_chat] if custom_chat else settings.bale_admin_chat_ids
    if not targets:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="شناسه چت (BALE_ADMIN_CHAT_ID) هنوز تنظیم نشده است. ابتدا دکمه «شناسایی خودکار چت‌ها» را بزنید.",
        )

    admin_url = f"{(settings.APP_PUBLIC_URL or 'https://timeeno.ir').rstrip('/')}/admin"
    test_text = (
        "✅ اتصال بات مالی تایمینو (سولوپورتال) با موفقیت برقرار شد!\n\n"
        "از این پس گزارش آنی واریزها، لغو نوبت‌های پولی (صف بازگشت وجه) و جلسات آماده تسویه "
        "بلافاصله به این گفتگو ارسال خواهد شد.\n\n"
        f"🔗 پنل مدیریت: {admin_url}"
    )
    sent = 0
    failed = 0
    last_err: str | None = None
    for cid in targets:
        ok, err_msg = send_bale_message_with_error(cid, test_text)
        if ok:
            sent += 1
        else:
            failed += 1
            if err_msg:
                last_err = err_msg

    if sent == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=last_err
            or "ارسال پیام تست به بله ناموفق بود. مطمئن شوید قبلاً به بات /start زده‌اید یا بات عضو گروه است و شناسه چت صحیح می‌باشد.",
        )

    return {
        "message": f"پیام تست با موفقیت به {sent} گفتگوی بله ارسال شد.",
        "sent_count": sent,
        "failed_count": failed,
    }


@router.put("/settings/payment")
def admin_update_payment_settings(
    payload: PlatformPaymentSettingsUpdate,
    request: Request,
    db: Session = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
):
    """به‌روزرسانی شماره کارت و نام صاحب حساب واسط توسط مدیر سیستم."""
    try:
        card, holder = payload.normalized()
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc

    cfg = _get_or_create_platform_settings(db)
    cfg.escrow_card_number = card
    cfg.escrow_card_holder = holder
    cfg.updated_at = datetime.now(timezone.utc)
    db.add(cfg)
    db.commit()
    db.refresh(cfg)

    log_audit_event(
        db,
        actor_id=admin_user.id,
        action="admin.payment_settings_updated",
        entity_type="platform_settings",
        entity_id=1,
        details={"escrow_card_last4": card[-4:], "escrow_card_holder": holder},
        ip_address=get_client_ip(request),
    )
    return {
        "message": "مشخصات حساب واسط با موفقیت ذخیره شد.",
        "escrow_card_number": cfg.escrow_card_number,
        "escrow_card_holder": cfg.escrow_card_holder,
        "commission_percent": cfg.commission_percent,
        "updated_at": cfg.updated_at,
    }


@router.get("/overview")
def admin_platform_overview(
    db: Session = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
):
    """آمار کلان سامانه، حجم وجوه در حساب واسط، صف بازگشت وجه و کاربران."""
    release_expired_pending_bookings(db)
    total_users = db.scalar(select(func.count(User.id))) or 0
    verified_users = db.scalar(select(func.count(User.id)).where(User.is_email_verified.is_(True))) or 0
    active_specialists = (
        db.scalar(
            select(func.count(User.id)).where(
                User.is_active.is_(True), User.services.any(Service.is_active.is_(True))
            )
        )
        or 0
    )
    total_bookings = db.scalar(select(func.count(Booking.id))) or 0
    held_amount = (
        db.scalar(
            select(func.coalesce(func.sum(Booking.amount_paid), 0)).where(
                Booking.payment_status == "PAID_HELD", Booking.status != "CANCELLED"
            )
        )
        or 0
    )
    held_count = (
        db.scalar(
            select(func.count(Booking.id)).where(
                Booking.payment_status == "PAID_HELD", Booking.status != "CANCELLED"
            )
        )
        or 0
    )
    released_amount = (
        db.scalar(
            select(func.coalesce(func.sum(Booking.amount_paid), 0)).where(
                Booking.payment_status == "RELEASED"
            )
        )
        or 0
    )
    refund_pending_amount = (
        db.scalar(
            select(func.coalesce(func.sum(Booking.refund_amount), 0)).where(
                Booking.payment_status == "REFUND_PENDING"
            )
        )
        or 0
    )
    refund_pending_count = (
        db.scalar(
            select(func.count(Booking.id)).where(Booking.payment_status == "REFUND_PENDING")
        )
        or 0
    )
    refunded_amount = (
        db.scalar(
            select(func.coalesce(func.sum(Booking.refund_amount), 0)).where(
                Booking.payment_status == "REFUNDED"
            )
        )
        or 0
    )
    total_penalty_income = (
        db.scalar(
            select(func.coalesce(func.sum(Booking.penalty_amount), 0)).where(
                Booking.status == "CANCELLED",
                Booking.penalty_amount > 0,
            )
        )
        or 0
    )
    held_fee_estimate = round(int(held_amount) * 0.05)
    released_fee_earned = round(int(released_amount) * 0.05)
    total_gross = int(held_amount) + int(released_amount)
    platform_fee_estimate = round(total_gross * 0.05)

    return {
        "total_users": int(total_users),
        "verified_users": int(verified_users),
        "active_specialists": int(active_specialists),
        "total_bookings": int(total_bookings),
        "held_amount": int(held_amount),
        "held_count": int(held_count),
        "held_fee_estimate": int(held_fee_estimate),
        "released_amount": int(released_amount),
        "released_fee_earned": int(released_fee_earned),
        "refund_pending_amount": int(refund_pending_amount),
        "refund_pending_count": int(refund_pending_count),
        "refunded_amount": int(refunded_amount),
        "total_penalty_income": int(total_penalty_income),
        "platform_fee_estimate": int(platform_fee_estimate),
    }


@router.get("/bookings")
def admin_list_bookings(
    payment_status: str | None = None,
    q: str | None = None,
    limit: int = Query(default=100, ge=1, le=200),
    db: Session = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
):
    """فهرست تراکنش‌ها و رزروهای مالی برای آزادسازی وجه امانی یا بازگشت وجه."""
    release_expired_pending_bookings(db)
    stmt = (
        select(Booking)
        .options(
            joinedload(Booking.slot).joinedload(TimeSlot.user),
            joinedload(Booking.slot).joinedload(TimeSlot.service),
            joinedload(Booking.client),
        )
        .order_by(Booking.created_at.desc())
        .limit(limit)
    )
    if payment_status and payment_status.strip():
        stmt = stmt.where(Booking.payment_status == payment_status.strip().upper())
    if q and q.strip():
        pat = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Booking.client_name.ilike(pat),
                Booking.client_email.ilike(pat),
                Booking.client_phone.ilike(pat),
                Booking.tracking_code.ilike(pat),
                Booking.payer_card_last4.ilike(pat),
                Booking.settlement_reference.ilike(pat),
                Booking.slot.has(TimeSlot.user.has(User.full_name.ilike(pat))),
            )
        )
    rows = list(db.scalars(stmt).all())
    result = []
    for b in rows:
        gross = int(b.amount_paid or 0)
        is_paid_escrow = (b.payment_status or "").upper() in ("PAID", "PAID_HELD", "RELEASED") and gross > 0
        commission_amount = round(gross * 0.05) if is_paid_escrow else 0
        host_net_payout = max(0, gross - commission_amount) if is_paid_escrow else 0
        result.append(
            {
                "id": b.id,
                "code": f"SP-{b.id}",
                "status": b.status,
                "payment_status": b.payment_status,
                "price_snapshot": b.price_snapshot,
                "amount_paid": b.amount_paid,
                "commission_amount": commission_amount,
                "host_net_payout": host_net_payout,
                "penalty_amount": b.penalty_amount,
                "refund_amount": b.refund_amount,
                "tracking_code": b.tracking_code,
                "payer_card_last4": b.payer_card_last4,
                "paid_at": b.paid_at,
                "payment_method": b.payment_method,
                "client_name": b.client_name,
                "client_email": b.client_email,
                "client_phone": b.client_phone,
                "client_refund_card": b.client_refund_card,
                "cancel_reason": b.cancel_reason,
                "host_id": b.slot.user.id if b.slot and b.slot.user else None,
                "host_name": b.slot.user.full_name if b.slot and b.slot.user else "—",
                "host_slug": b.slot.user.slug if b.slot and b.slot.user else "",
                "host_bank_card_number": b.slot.user.bank_card_number if b.slot and b.slot.user else None,
                "host_bank_card_holder": b.slot.user.bank_card_holder if b.slot and b.slot.user else None,
                "service_title": b.slot.service.title if b.slot and b.slot.service else "—",
                "start_time": b.slot.start_time if b.slot else None,
                "completed_at": b.completed_at,
                "settled_at": b.settled_at,
                "settlement_reference": b.settlement_reference,
                "created_at": b.created_at,
            }
        )
    return result


@router.post("/bookings/{booking_id}/release")
def admin_release_escrow(
    booking_id: int,
    payload: AdminSettlementRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
):
    """آزادسازی و تسویه وجه امانی به حساب بانکی متخصص پس از فرا رسیدن زمان جلسه."""
    booking = db.scalar(
        select(Booking).where(Booking.id == booking_id).with_for_update()
    )
    if not booking:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="رزرو مورد نظر یافت نشد.")
    if booking.status not in ("CONFIRMED", "COMPLETED"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="امکان آزادسازی وجه برای نوبت لغوشده یا در حال لغو وجود ندارد.",
        )
    if booking.payment_status != "PAID_HELD":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="فقط نوبت‌هایی که مبلغ آن‌ها در حساب واسط است قابل آزادسازی و تسویه هستند.",
        )

    now = datetime.now(timezone.utc)
    if booking.slot and ensure_utc(booking.slot.start_time) > now:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="آزادسازی و تسویه وجه تنها پس از فرا رسیدن زمان برگزاری جلسه امکان‌پذیر است.",
        )

    booking.payment_status = "RELEASED"
    booking.settled_at = now
    booking.settlement_reference = payload.settlement_reference
    if booking.status == "CONFIRMED":
        booking.status = "COMPLETED"
        booking.completed_at = booking.completed_at or now
    db.add(booking)
    db.commit()
    db.refresh(booking)

    net_payout = booking.amount_paid - round(booking.amount_paid * 0.05)
    if booking.slot and booking.slot.user_id:
        create_notification(
            db,
            user_id=booking.slot.user_id,
            title="تسویه وجه نوبت انجام شد",
            message=f"مبلغ خالص {net_payout:,} تومان بابت نوبت SP-{booking.id} به کارت شما واریز شد (مرجع: {payload.settlement_reference}).",
            notif_type="escrow_released",
            booking_id=booking.id,
        )
        if booking.slot.user and booking.slot.user.email:
            background_tasks.add_task(
                send_email_safe,
                booking.slot.user.email,
                f"تایید واریز تسویه حساب (SP-{booking.id})",
                f"سلام {booking.slot.user.full_name}،\nوجه نوبت SP-{booking.id} به مبلغ خالص {net_payout:,} تومان تسویه شد.\nکد مرجع بانکی: {payload.settlement_reference}",
            )

    log_audit_event(
        db,
        actor_id=admin_user.id,
        action="admin.escrow_released",
        entity_type="booking",
        entity_id=booking.id,
        details={"amount_paid": booking.amount_paid, "net_payout": net_payout, "ref": payload.settlement_reference},
        ip_address=get_client_ip(request),
    )
    return {
        "message": "وجه با موفقیت آزاد و تسویه شد.",
        "booking_id": booking.id,
        "status": booking.status,
        "payment_status": booking.payment_status,
        "settled_at": booking.settled_at,
        "settlement_reference": booking.settlement_reference,
    }


@router.post("/bookings/{booking_id}/refund")
def admin_complete_refund(
    booking_id: int,
    payload: AdminSettlementRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
):
    """ثبت واریز بازگشت وجه به مراجع."""
    booking = db.scalar(
        select(Booking).where(Booking.id == booking_id).with_for_update()
    )
    if not booking:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="رزرو مورد نظر یافت نشد.")
    if booking.payment_status != "REFUND_PENDING":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="فقط نوبت‌های در صف بازگشت وجه قابل ثبت تسویه هستند.",
        )

    now = datetime.now(timezone.utc)
    booking.payment_status = "REFUNDED"
    booking.settled_at = now
    booking.settlement_reference = payload.settlement_reference
    db.add(booking)
    db.commit()
    db.refresh(booking)

    if booking.client_id:
        create_notification(
            db,
            user_id=booking.client_id,
            title="وجه نوبت لغوشده بازگردانده شد",
            message=f"مبلغ {booking.refund_amount:,} تومان بابت نوبت لغوشده SP-{booking.id} بازگردانده شد (مرجع: {payload.settlement_reference}).",
            notif_type="refund_completed",
            booking_id=booking.id,
        )
    client_email = booking.client.email if booking.client and booking.client.email else booking.client_email
    if client_email:
        background_tasks.add_task(
            send_email_safe,
            client_email,
            f"تایید بازگشت وجه (SP-{booking.id})",
            f"سلام {booking.client_name}،\nمبلغ {booking.refund_amount:,} تومان بابت نوبت لغوشده SP-{booking.id} به حساب شما بازگردانده شد.\nکد مرجع: {payload.settlement_reference}",
        )

    log_audit_event(
        db,
        actor_id=admin_user.id,
        action="admin.refund_completed",
        entity_type="booking",
        entity_id=booking.id,
        details={"refund_amount": booking.refund_amount, "penalty_amount": booking.penalty_amount, "ref": payload.settlement_reference},
        ip_address=get_client_ip(request),
    )
    return {
        "message": "بازگشت وجه با موفقیت ثبت شد.",
        "booking_id": booking.id,
        "payment_status": booking.payment_status,
        "settled_at": booking.settled_at,
        "settlement_reference": booking.settlement_reference,
    }


@router.get("/users")
def admin_list_users(
    q: str | None = None,
    limit: int = Query(default=100, ge=1, le=200),
    db: Session = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
):
    stmt = select(User).order_by(User.id.desc()).limit(limit)
    if q and q.strip():
        pat = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(User.full_name.ilike(pat), User.email.ilike(pat), User.slug.ilike(pat))
        )
    users = list(db.scalars(stmt).all())
    return [
        {
            "id": u.id,
            "full_name": u.full_name,
            "email": u.email,
            "slug": u.slug,
            "role": u.role,
            "is_active": u.is_active,
            "is_email_verified": u.is_email_verified,
            "bank_card_number": u.bank_card_number,
            "created_at": u.created_at,
        }
        for u in users
    ]


@router.patch("/users/{user_id}")
def admin_update_user(
    user_id: int,
    payload: AdminUserUpdateRequest,
    request: Request,
    db: Session = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
):
    target = db.get(User, user_id)
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="کاربر مورد نظر یافت نشد.")
    if target.id == admin_user.id and (payload.is_active is False or payload.role == "user"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="امکان غیرفعالسازی یا تغییر نقش حساب مدیر جاری وجود ندارد.",
        )

    changes: dict = {}
    if payload.role is not None:
        target.role = payload.role
        changes["role"] = payload.role
    if payload.is_active is not None:
        target.is_active = payload.is_active
        changes["is_active"] = payload.is_active
        if not payload.is_active:
            target.token_version = int(target.token_version or 0) + 1
    if payload.is_email_verified is not None:
        target.is_email_verified = payload.is_email_verified
        changes["is_email_verified"] = payload.is_email_verified

    db.add(target)
    db.commit()
    db.refresh(target)
    log_audit_event(
        db,
        actor_id=admin_user.id,
        action="admin.user_updated",
        entity_type="user",
        entity_id=target.id,
        details=changes,
        ip_address=get_client_ip(request),
    )
    return {
        "id": target.id,
        "role": target.role,
        "is_active": target.is_active,
        "is_email_verified": target.is_email_verified,
    }


@router.get("/audit-logs")
def admin_list_audit_logs(
    limit: int = Query(default=80, ge=1, le=200),
    db: Session = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
):
    rows = list(
        db.scalars(
            select(AuditLog).order_by(AuditLog.created_at.desc(), AuditLog.id.desc()).limit(limit)
        ).all()
    )
    return [
        {
            "id": r.id,
            "actor_id": r.actor_id,
            "action": r.action,
            "entity_type": r.entity_type,
            "entity_id": r.entity_id,
            "details": r.details,
            "ip_address": r.ip_address,
            "created_at": r.created_at,
        }
        for r in rows
    ]

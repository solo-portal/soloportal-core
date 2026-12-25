from datetime import datetime, timedelta, timezone
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import generate_otp_code, hash_otp_code, verify_otp_hash
from app.crud.time_slot import ensure_utc
from app.models.auth_security import OTPCode
from app.services.notifications import send_email_safe

MAX_OTP_ATTEMPTS = 5

_PURPOSE_SUBJECTS = {
    "email_verify": "کد تایید ایمیل در سولوپورتال",
    "login_otp": "کد ورود یک‌بارمصرف سولوپورتال",
    "password_reset": "کد بازیابی رمز عبور در سولوپورتال",
}


def issue_otp(
    db: Session,
    *,
    email: str,
    purpose: str,
    enforce_cooldown: bool = True,
) -> tuple[str, datetime]:
    """صدور کد ۶ رقمی OTP، ابطال کدهای قبلی همان هدف و ارسال از طریق SMTP/لاگ."""
    normalized_email = email.lower().strip()
    now = datetime.now(timezone.utc)

    # بررسی فاصله مجاز بین دو درخواست ارسال مجدد (Cooldown)
    if enforce_cooldown and settings.OTP_RESEND_COOLDOWN_SECONDS > 0:
        recent = db.scalar(
            select(OTPCode)
            .where(
                OTPCode.email == normalized_email,
                OTPCode.purpose == purpose,
                OTPCode.used_at.is_(None),
            )
            .order_by(OTPCode.created_at.desc())
            .limit(1)
        )
        if recent is not None:
            elapsed = (now - ensure_utc(recent.created_at)).total_seconds()
            if elapsed < settings.OTP_RESEND_COOLDOWN_SECONDS:
                wait_sec = max(1, int(settings.OTP_RESEND_COOLDOWN_SECONDS - elapsed))
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=f"لطفاً {wait_sec} ثانیه دیگر برای ارسال مجدد کد صبر کنید.",
                    headers={"Retry-After": str(wait_sec)},
                )

    # ابطال کدهای مصرف‌نشده قبلی برای همین ایمیل و هدف
    old_codes = list(
        db.scalars(
            select(OTPCode).where(
                OTPCode.email == normalized_email,
                OTPCode.purpose == purpose,
                OTPCode.used_at.is_(None),
            )
        ).all()
    )
    for old in old_codes:
        old.used_at = now
        db.add(old)

    raw_code = generate_otp_code()
    expires_at = now + timedelta(minutes=settings.OTP_EXPIRE_MINUTES)
    otp_row = OTPCode(
        email=normalized_email,
        purpose=purpose,
        code_hash=hash_otp_code(normalized_email, purpose, raw_code),
        attempts=0,
        expires_at=expires_at,
    )
    db.add(otp_row)
    db.commit()

    subject = _PURPOSE_SUBJECTS.get(purpose, "کد تایید سولوپورتال")
    body = (
        f"کد تایید ۶ رقمی شما در سولوپورتال: {raw_code}\n"
        f"این کد تا {settings.OTP_EXPIRE_MINUTES} دقیقه معتبر است و فقط یک بار قابل استفاده می‌باشد.\n"
        "اگر این درخواست از سوی شما نبوده است، این پیام را نادیده بگیرید."
    )
    send_email_safe(normalized_email, subject, body)
    return raw_code, expires_at


def verify_otp(db: Session, *, email: str, purpose: str, code: str) -> None:
    """اعتبارسنجی کد OTP با بررسی انقضا، تعداد تلاش و مقایسه زمان‌ثابت."""
    normalized_email = email.lower().strip()
    now = datetime.now(timezone.utc)

    otp_row = db.scalar(
        select(OTPCode)
        .where(
            OTPCode.email == normalized_email,
            OTPCode.purpose == purpose,
            OTPCode.used_at.is_(None),
        )
        .order_by(OTPCode.created_at.desc())
        .limit(1)
    )
    if otp_row is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="کد تایید معتبری یافت نشد یا قبلاً استفاده شده است.",
        )

    if ensure_utc(otp_row.expires_at) <= now:
        otp_row.used_at = now
        db.add(otp_row)
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="کد تایید منقضی شده است. لطفاً کد جدید دریافت کنید.",
        )

    if otp_row.attempts >= MAX_OTP_ATTEMPTS:
        otp_row.used_at = now
        db.add(otp_row)
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="تعداد تلاش‌های ناموفق بیش از حد مجاز بود. لطفاً کد جدید درخواست کنید.",
        )

    if not verify_otp_hash(normalized_email, purpose, code, otp_row.code_hash):
        otp_row.attempts += 1
        if otp_row.attempts >= MAX_OTP_ATTEMPTS:
            otp_row.used_at = now
        db.add(otp_row)
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="کد تایید واردشده اشتباه است.",
        )

    otp_row.used_at = now
    db.add(otp_row)
    db.commit()

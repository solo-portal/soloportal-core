from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.deps import get_client_ip, get_current_user, get_optional_current_user
from app.core.rate_limit import rate_limiter
from app.core.security import (
    ACCESS_COOKIE_NAME,
    REFRESH_COOKIE_NAME,
    create_access_token,
    generate_refresh_token,
    get_password_hash,
    hash_token,
    verify_password,
)
from app.crud.time_slot import ensure_utc
from app.crud.user import get_user_by_email
from app.db.session import get_db
from app.models.auth_security import RefreshToken
from app.models.user import User
from app.schemas.auth import (
    ChangePasswordRequest,
    LoginRequest,
    OTPLoginVerifySchema,
    OTPRequestSchema,
    OTPVerifyEmailSchema,
    PasswordResetConfirmSchema,
    PasswordResetRequestSchema,
    SessionInfoRead,
    TokenResponse,
)
from app.schemas.user import UserRead
from app.services.audit import log_audit_event
from app.services.otp import issue_otp, verify_otp


router = APIRouter(prefix="/auth", tags=["auth"])


def _set_auth_cookies(response: Response, *, access_token: str, refresh_token: str) -> None:
    secure = settings.effective_cookie_secure
    samesite = settings.COOKIE_SAMESITE.lower()
    if samesite not in ("lax", "strict", "none"):
        samesite = "lax"
    response.set_cookie(
        key=ACCESS_COOKIE_NAME,
        value=access_token,
        httponly=True,
        secure=secure,
        samesite=samesite,
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        path="/",
    )
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=refresh_token,
        httponly=True,
        secure=secure,
        samesite=samesite,
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400,
        path="/",
    )


def _clear_auth_cookies(response: Response) -> None:
    response.delete_cookie(key=ACCESS_COOKIE_NAME, path="/")
    response.delete_cookie(key=REFRESH_COOKIE_NAME, path="/")


def _issue_session(
    *,
    db: Session,
    user: User,
    request: Request,
    response: Response,
) -> dict:
    access_token = create_access_token(
        data={
            "sub": user.email,
            "uid": user.id,
            "role": user.role,
            "tv": user.token_version,
        }
    )
    raw_refresh, refresh_hash = generate_refresh_token()
    now = datetime.now(timezone.utc)
    refresh_row = RefreshToken(
        user_id=user.id,
        token_hash=refresh_hash,
        ip_address=get_client_ip(request),
        user_agent=(request.headers.get("user-agent") or "")[:300] or None,
        expires_at=now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
    )
    db.add(refresh_row)
    db.commit()

    _set_auth_cookies(response, access_token=access_token, refresh_token=raw_refresh)
    return {
        "access_token": access_token,
        "token_type": "bearer",
        "expires_in": settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        "user": UserRead.model_validate(user),
    }


def _revoke_all_user_sessions(db: Session, user: User) -> None:
    now = datetime.now(timezone.utc)
    active_tokens = list(
        db.scalars(
            select(RefreshToken).where(
                RefreshToken.user_id == user.id,
                RefreshToken.revoked_at.is_(None),
            )
        ).all()
    )
    for tok in active_tokens:
        tok.revoked_at = now
        db.add(tok)
    user.token_version = int(user.token_version or 0) + 1
    db.add(user)
    db.commit()


@router.post("/login", response_model=TokenResponse)
def login_access_token(
    form_data: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    ip = get_client_ip(request)
    normalized_email = form_data.email.lower().strip()
    rate_limiter.check(f"login:ip:{ip}", max_requests=30, window_seconds=60)
    rate_limiter.check(f"login:email:{normalized_email}", max_requests=10, window_seconds=60)

    user = get_user_by_email(db, email=normalized_email)
    if not user or not verify_password(form_data.password, user.hashed_password):
        log_audit_event(
            db,
            actor_id=user.id if user else None,
            action="auth.login_failed",
            entity_type="user",
            entity_id=user.id if user else None,
            details={"email": normalized_email},
            ip_address=ip,
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Inactive user account.",
        )

    if settings.REQUIRE_EMAIL_VERIFICATION and not user.is_email_verified:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="نشانی ایمیل شما هنوز تایید نشده است. لطفاً ابتدا کد تایید ۶ رقمی را ثبت کنید.",
        )

    session_data = _issue_session(db=db, user=user, request=request, response=response)
    log_audit_event(
        db,
        actor_id=user.id,
        action="auth.login_success",
        entity_type="user",
        entity_id=user.id,
        ip_address=ip,
    )
    return session_data


@router.post("/refresh", response_model=TokenResponse)
def refresh_access_token(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    """تازه‌سازی نشست با الگوی Refresh Token Rotation (ابطال توکن قبلی و صدور جفت کوکی جدید)."""
    raw_refresh = request.cookies.get(REFRESH_COOKIE_NAME)
    if not raw_refresh:
        _clear_auth_cookies(response)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token missing.",
        )

    token_hash = hash_token(raw_refresh)
    row = db.scalar(select(RefreshToken).where(RefreshToken.token_hash == token_hash))
    if row is None:
        _clear_auth_cookies(response)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid refresh token.",
        )

    user = db.get(User, row.user_id)
    if user is None or not user.is_active:
        _clear_auth_cookies(response)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account is unavailable.",
        )

    now = datetime.now(timezone.utc)
    # شناسایی تلاش مجدد برای استفاده از توکن قبلاً باطل‌شده (احتمال سرقت نشست -> ابطال کل نشست‌ها)
    if row.revoked_at is not None:
        _revoke_all_user_sessions(db, user)
        _clear_auth_cookies(response)
        log_audit_event(
            db,
            actor_id=user.id,
            action="auth.refresh_reuse_detected",
            entity_type="user",
            entity_id=user.id,
            ip_address=get_client_ip(request),
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="نشست نامعتبر تشخیص داده شد. لطفاً دوباره وارد شوید.",
        )

    if ensure_utc(row.expires_at) <= now:
        row.revoked_at = now
        db.add(row)
        db.commit()
        _clear_auth_cookies(response)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="نشست شما منقضی شده است. لطفاً دوباره وارد شوید.",
        )

    # چرخش (Rotation): باطل کردن رفرش‌توکن فعلی و صدور جفت جدید
    row.revoked_at = now
    db.add(row)
    db.commit()
    return _issue_session(db=db, user=user, request=request, response=response)


@router.post("/logout", status_code=status.HTTP_200_OK)
def logout_current_session(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_optional_current_user),
):
    """خروج واقعی در سرور: ابطال Refresh Token در دیتابیس، افزایش نسخه توکن و پاک‌سازی کوکی‌های HttpOnly."""
    now = datetime.now(timezone.utc)
    raw_refresh = request.cookies.get(REFRESH_COOKIE_NAME)
    if raw_refresh:
        row = db.scalar(
            select(RefreshToken).where(RefreshToken.token_hash == hash_token(raw_refresh))
        )
        if row and row.revoked_at is None:
            row.revoked_at = now
            db.add(row)

    if current_user is not None:
        # افزایش token_version تضمین می‌کند توکن JWT فعلی حتی اگر کپی شده باشد فوراً باطل شود
        current_user.token_version = int(current_user.token_version or 0) + 1
        db.add(current_user)
        db.commit()
        log_audit_event(
            db,
            actor_id=current_user.id,
            action="auth.logout",
            entity_type="user",
            entity_id=current_user.id,
            ip_address=get_client_ip(request),
        )
    else:
        db.commit()

    _clear_auth_cookies(response)
    return {"message": "Logged out successfully."}


@router.post("/logout-all", status_code=status.HTTP_200_OK)
def logout_all_sessions(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """خروج از تمامی دستگاه‌ها و باطل کردن همه نشست‌های فعال کاربر."""
    _revoke_all_user_sessions(db, current_user)
    _clear_auth_cookies(response)
    log_audit_event(
        db,
        actor_id=current_user.id,
        action="auth.logout_all",
        entity_type="user",
        entity_id=current_user.id,
        ip_address=get_client_ip(request),
    )
    return {"message": "All active sessions have been revoked."}


@router.get("/sessions", response_model=list[SessionInfoRead])
def list_active_sessions(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """نمایش نشست‌های فعال کاربر جاری."""
    now = datetime.now(timezone.utc)
    rows = list(
        db.scalars(
            select(RefreshToken)
            .where(
                RefreshToken.user_id == current_user.id,
                RefreshToken.revoked_at.is_(None),
                RefreshToken.expires_at > now,
            )
            .order_by(RefreshToken.created_at.desc())
        ).all()
    )
    return rows


@router.get("/me", response_model=UserRead)
def read_users_me(current_user: User = Depends(get_current_user)):
    return current_user


@router.post("/change-password", status_code=status.HTTP_200_OK)
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """تغییر رمز عبور کاربر لاگین‌شده، ابطال توکن‌های قدیمی و صدور نشست تازه."""
    if not verify_password(payload.current_password, current_user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="رمز عبور فعلی اشتباه است.",
        )
    current_user.hashed_password = get_password_hash(payload.new_password)
    _revoke_all_user_sessions(db, current_user)
    session_data = _issue_session(db=db, user=current_user, request=request, response=response)
    log_audit_event(
        db,
        actor_id=current_user.id,
        action="auth.password_changed",
        entity_type="user",
        entity_id=current_user.id,
        ip_address=get_client_ip(request),
    )
    return {
        "message": "Password updated successfully.",
        "access_token": session_data["access_token"],
        "token_type": "bearer",
    }


@router.post("/otp/request", status_code=status.HTTP_200_OK)
def request_email_otp(
    payload: OTPRequestSchema,
    request: Request,
    db: Session = Depends(get_db),
):
    """ارسال کد تایید ۶ رقمی یک‌بارمصرف (OTP) برای تایید ایمیل، ورود بدون رمز یا بازیابی رمز عبور."""
    ip = get_client_ip(request)
    normalized_email = payload.email.lower().strip()
    rate_limiter.check(f"otp:ip:{ip}", max_requests=15, window_seconds=300)
    rate_limiter.check(f"otp:email:{normalized_email}:{payload.purpose}", max_requests=5, window_seconds=300)

    user = get_user_by_email(db, email=normalized_email)
    # جلوگیری از افشای وجود یا عدم وجود ایمیل در حالت بازیابی رمز و ورود OTP
    if not user or not user.is_active:
        return {
            "message": "در صورت وجود حساب کاربری با این ایمیل، کد تایید ۶ رقمی ارسال شد.",
            "expires_in_seconds": settings.OTP_EXPIRE_MINUTES * 60,
        }

    if payload.purpose == "email_verify" and user.is_email_verified:
        return {
            "message": "نشانی ایمیل شما قبلاً تایید شده است.",
            "already_verified": True,
        }

    raw_code, _ = issue_otp(db, email=normalized_email, purpose=payload.purpose)
    log_audit_event(
        db,
        actor_id=user.id,
        action=f"auth.otp_requested.{payload.purpose}",
        entity_type="user",
        entity_id=user.id,
        ip_address=ip,
    )

    resp: dict = {
        "message": "کد تایید ۶ رقمی به نشانی ایمیل شما ارسال شد.",
        "expires_in_seconds": settings.OTP_EXPIRE_MINUTES * 60,
        "delivery": "smtp" if settings.smtp_configured else "console",
    }
    # فقط در محیط توسعه (و نبود SMTP) کد برای تست مستقیم نمایش داده می‌شود؛ در Production هرگز ارسال نمی‌شود!
    if not settings.is_production and not settings.smtp_configured:
        resp["dev_otp_preview"] = raw_code
    return resp


@router.post("/otp/verify-email", status_code=status.HTTP_200_OK)
def verify_email_otp(
    payload: OTPVerifyEmailSchema,
    request: Request,
    db: Session = Depends(get_db),
):
    """تایید مالکیت ایمیل با کد ۶ رقمی OTP."""
    ip = get_client_ip(request)
    normalized_email = payload.email.lower().strip()
    rate_limiter.check(f"otp_verify:ip:{ip}", max_requests=25, window_seconds=300)

    user = get_user_by_email(db, email=normalized_email)
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="کد تایید معتبر نیست.",
        )

    verify_otp(db, email=normalized_email, purpose="email_verify", code=payload.code)
    user.is_email_verified = True
    db.add(user)
    db.commit()
    db.refresh(user)
    log_audit_event(
        db,
        actor_id=user.id,
        action="auth.email_verified",
        entity_type="user",
        entity_id=user.id,
        ip_address=ip,
    )
    return {
        "message": "نشانی ایمیل شما با موفقیت تایید شد.",
        "is_email_verified": True,
    }


@router.post("/otp/login", response_model=TokenResponse)
def login_with_otp(
    payload: OTPLoginVerifySchema,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    """ورود بدون رمز عبور با کد ۶ رقمی یک‌بارمصرف (Passwordless Email OTP)."""
    ip = get_client_ip(request)
    normalized_email = payload.email.lower().strip()
    rate_limiter.check(f"otp_login:ip:{ip}", max_requests=20, window_seconds=300)

    user = get_user_by_email(db, email=normalized_email)
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="کد تایید یا ایمیل معتبر نیست.",
        )

    verify_otp(db, email=normalized_email, purpose="login_otp", code=payload.code)
    if not user.is_email_verified:
        user.is_email_verified = True
        db.add(user)
        db.commit()
        db.refresh(user)

    session_data = _issue_session(db=db, user=user, request=request, response=response)
    log_audit_event(
        db,
        actor_id=user.id,
        action="auth.otp_login_success",
        entity_type="user",
        entity_id=user.id,
        ip_address=ip,
    )
    return session_data


@router.post("/password-reset/request", status_code=status.HTTP_200_OK)
def request_password_reset(
    payload: PasswordResetRequestSchema,
    request: Request,
    db: Session = Depends(get_db),
):
    """درخواست کد ۶ رقمی بازیابی رمز عبور."""
    return request_email_otp(
        OTPRequestSchema(email=payload.email, purpose="password_reset"),
        request=request,
        db=db,
    )


@router.post("/password-reset/confirm", status_code=status.HTTP_200_OK)
def confirm_password_reset(
    payload: PasswordResetConfirmSchema,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    """تایید کد بازیابی، تنظیم رمز عبور جدید و ابطال تمامی نشست‌های قبلی."""
    ip = get_client_ip(request)
    normalized_email = payload.email.lower().strip()
    rate_limiter.check(f"pw_reset:ip:{ip}", max_requests=15, window_seconds=300)

    user = get_user_by_email(db, email=normalized_email)
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="کد بازیابی معتبر نیست.",
        )

    verify_otp(db, email=normalized_email, purpose="password_reset", code=payload.code)
    user.hashed_password = get_password_hash(payload.new_password)
    user.is_email_verified = True
    _revoke_all_user_sessions(db, user)
    _clear_auth_cookies(response)
    log_audit_event(
        db,
        actor_id=user.id,
        action="auth.password_reset_completed",
        entity_type="user",
        entity_id=user.id,
        ip_address=ip,
    )
    return {"message": "رمز عبور شما با موفقیت تغییر کرد. اکنون می‌توانید با رمز جدید وارد شوید."}

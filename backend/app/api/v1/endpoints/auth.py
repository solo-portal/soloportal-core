from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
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
from app.crud.user import create_user, get_user_by_email, get_user_by_slug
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
    RegisterCompleteSchema,
    RegisterRequestCodeSchema,
    SessionInfoRead,
    TokenResponse,
)
from app.schemas.user import UserCreate, UserRead
from app.services.audit import log_audit_event
from app.services.otp import issue_otp, verify_otp


router = APIRouter(prefix="/auth", tags=["auth"])


def _cookie_security_params() -> tuple[bool, str]:
    secure = settings.effective_cookie_secure
    samesite = settings.COOKIE_SAMESITE.lower()
    if samesite not in ("lax", "strict", "none"):
        samesite = "lax"
    return secure, samesite


def _set_auth_cookies(response: Response, *, access_token: str, refresh_token: str) -> None:
    secure, samesite = _cookie_security_params()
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
    secure, samesite = _cookie_security_params()
    response.delete_cookie(
        key=ACCESS_COOKIE_NAME,
        path="/",
        httponly=True,
        secure=secure,
        samesite=samesite,
    )
    response.delete_cookie(
        key=REFRESH_COOKIE_NAME,
        path="/",
        httponly=True,
        secure=secure,
        samesite=samesite,
    )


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


@router.post("/register/request-code", status_code=status.HTTP_200_OK)
def request_registration_code(
    payload: RegisterRequestCodeSchema,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    """گام اول ثبت‌نام واقعی: بررسی یکتایی ایمیل و شناسه صفحه و ارسال کد ۶ رقمی پیش از ایجاد حساب."""
    ip = get_client_ip(request)
    normalized_email = str(payload.email).lower().strip()
    normalized_slug = payload.slug.lower().strip()

    rate_limiter.check(f"reg_req:ip:{ip}", max_requests=10, window_seconds=600)
    rate_limiter.check(f"reg_req:email:{normalized_email}", max_requests=4, window_seconds=600)

    if get_user_by_email(db, email=normalized_email):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="حساب کاربری دیگری با این نشانی ایمیل ثبت شده است. لطفاً وارد شوید.",
        )

    if get_user_by_slug(db, slug=normalized_slug):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="این شناسه صفحه اختصاصی قبلاً انتخاب شده است. لطفاً نام دیگری وارد کنید.",
        )

    raw_code, _ = issue_otp(
        db,
        email=normalized_email,
        purpose="register_verify",
        background_tasks=background_tasks,
    )
    resp: dict = {
        "message": "کد تایید ۶ رقمی به ایمیل شما ارسال شد. برای تکمیل ثبت‌نام کد را وارد کنید.",
        "expires_in_seconds": settings.OTP_EXPIRE_MINUTES * 60,
    }
    if not settings.is_production and not settings.smtp_configured:
        resp["dev_otp_preview"] = raw_code
    return resp


@router.post("/register/complete", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def complete_verified_registration(
    payload: RegisterCompleteSchema,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    """گام دوم ثبت‌نام: تایید کد ۶ رقمی ایمیل، ساخت قطعی حساب تاییدشده و ورود خودکار."""
    ip = get_client_ip(request)
    normalized_email = str(payload.email).lower().strip()
    normalized_slug = payload.slug.lower().strip()

    rate_limiter.check(f"reg_done:ip:{ip}", max_requests=15, window_seconds=600)

    if get_user_by_email(db, email=normalized_email):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="حساب کاربری دیگری با این نشانی ایمیل ثبت شده است.",
        )

    if get_user_by_slug(db, slug=normalized_slug):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="این شناسه صفحه اختصاصی قبلاً انتخاب شده است. لطفاً نام دیگری وارد کنید.",
        )

    verify_otp(db, email=normalized_email, purpose="register_verify", code=payload.code)

    user_create = UserCreate(
        email=normalized_email,
        full_name=payload.full_name,
        slug=normalized_slug,
        password=payload.password,
    )
    try:
        user = create_user(db, user_in=user_create, is_email_verified=True)
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="این ایمیل یا شناسه صفحه اختصاصی قبلاً ثبت شده است.",
        ) from exc

    session_data = _issue_session(db=db, user=user, request=request, response=response)
    log_audit_event(
        db,
        actor_id=user.id,
        action="user.registered_verified",
        entity_type="user",
        entity_id=user.id,
        details={"slug": user.slug, "role": user.role},
        ip_address=ip,
    )
    return session_data


@router.post("/login", response_model=TokenResponse)
def login_access_token(
    form_data: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    ip = get_client_ip(request)
    normalized_email = str(form_data.email).lower().strip()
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
            detail="ایمیل یا رمز عبور اشتباه است.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="این حساب کاربری غیرفعال شده است.",
        )

    if settings.REQUIRE_EMAIL_VERIFICATION and not user.is_email_verified:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="نشانی ایمیل شما هنوز تایید نشده است. لطفاً با گزینه «ورود با ایمیل» کد تایید ۶ رقمی دریافت کنید.",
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
    """تازه‌سازی نشست با چرخش ایمن نشست و قفل سطری برای جلوگیری از تداخل همزمانی."""
    ip = get_client_ip(request)
    rate_limiter.check(f"refresh:ip:{ip}", max_requests=30, window_seconds=300)

    raw_refresh = request.cookies.get(REFRESH_COOKIE_NAME)
    if not raw_refresh:
        _clear_auth_cookies(response)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="نشست کاربری یافت نشد. لطفاً دوباره وارد شوید.",
        )

    token_hash = hash_token(raw_refresh)
    row = db.scalar(
        select(RefreshToken).where(RefreshToken.token_hash == token_hash).with_for_update()
    )
    if row is None:
        _clear_auth_cookies(response)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="نشست شما معتبر نیست. لطفاً دوباره وارد شوید.",
        )

    user = db.get(User, row.user_id)
    if user is None or not user.is_active:
        _clear_auth_cookies(response)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="حساب کاربری در دسترس نیست.",
        )

    now = datetime.now(timezone.utc)
    # شناسایی تلاش مجدد برای استفاده از نشست قبلاً باطل‌شده (احتمال سرقت نشست -> ابطال کل نشست‌ها)
    if row.revoked_at is not None:
        _revoke_all_user_sessions(db, user)
        _clear_auth_cookies(response)
        log_audit_event(
            db,
            actor_id=user.id,
            action="auth.refresh_reuse_detected",
            entity_type="user",
            entity_id=user.id,
            ip_address=ip,
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="نشست نامعتبر تشخیص داده شد. برای امنیت حساب، لطفاً دوباره وارد شوید.",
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

    # چرخش ایمن: باطل کردن نشست فعلی و صدور نشست تازه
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
    """خروج واقعی در سرور: ابطال نشست در دیتابیس و پاک‌سازی کوکی‌ها."""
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
    return {"message": "خروج از حساب کاربری با موفقیت انجام شد."}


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
    return {"message": "خروج از تمامی دستگاه‌ها با موفقیت انجام شد."}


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
    """تغییر رمز عبور کاربر لاگین‌شده، ابطال نشست‌های قدیمی و صدور نشست تازه."""
    rate_limiter.check(f"change_pw:user:{current_user.id}", max_requests=10, window_seconds=600)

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
        "message": "رمز عبور شما با موفقیت تغییر کرد.",
        "access_token": session_data["access_token"],
        "token_type": "bearer",
    }


@router.post("/otp/request", status_code=status.HTTP_200_OK)
def request_email_otp(
    payload: OTPRequestSchema,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    """ارسال کد تایید ۶ رقمی برای تایید ایمیل، ورود با ایمیل یا بازیابی رمز عبور."""
    ip = get_client_ip(request)
    normalized_email = str(payload.email).lower().strip()
    rate_limiter.check(f"otp:ip:{ip}", max_requests=15, window_seconds=300)
    rate_limiter.check(f"otp:email:{normalized_email}:{payload.purpose}", max_requests=5, window_seconds=300)

    uniform_msg = "در صورت وجود حساب کاربری با این ایمیل، کد تایید ۶ رقمی ارسال شد."
    user = get_user_by_email(db, email=normalized_email)
    if not user or not user.is_active:
        return {
            "message": uniform_msg,
            "expires_in_seconds": settings.OTP_EXPIRE_MINUTES * 60,
        }

    if payload.purpose == "email_verify" and user.is_email_verified:
        return {
            "message": "نشانی ایمیل شما قبلاً تایید شده است.",
            "already_verified": True,
        }

    raw_code, _ = issue_otp(
        db,
        email=normalized_email,
        purpose=payload.purpose,
        background_tasks=background_tasks,
    )
    log_audit_event(
        db,
        actor_id=user.id,
        action=f"auth.otp_requested.{payload.purpose}",
        entity_type="user",
        entity_id=user.id,
        ip_address=ip,
    )

    resp: dict = {
        "message": uniform_msg if payload.purpose != "email_verify" else "کد تایید ۶ رقمی به نشانی ایمیل شما ارسال شد.",
        "expires_in_seconds": settings.OTP_EXPIRE_MINUTES * 60,
    }
    # فقط در محیط توسعه بدون سرور ایمیل، کد برای تست نمایش داده می‌شود
    if not settings.is_production and not settings.smtp_configured:
        resp["dev_otp_preview"] = raw_code
    return resp


@router.post("/otp/verify-email", status_code=status.HTTP_200_OK)
def verify_email_otp(
    payload: OTPVerifyEmailSchema,
    request: Request,
    db: Session = Depends(get_db),
):
    """تایید مالکیت ایمیل با کد ۶ رقمی."""
    ip = get_client_ip(request)
    normalized_email = str(payload.email).lower().strip()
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
    """ورود سریع بدون رمز عبور با کد تایید ایمیل."""
    ip = get_client_ip(request)
    normalized_email = str(payload.email).lower().strip()
    rate_limiter.check(f"otp_login:ip:{ip}", max_requests=20, window_seconds=300)

    user = get_user_by_email(db, email=normalized_email)
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="کد تایید یا نشانی ایمیل معتبر نیست.",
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
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    """درخواست کد ۶ رقمی بازیابی رمز عبور."""
    return request_email_otp(
        OTPRequestSchema(email=payload.email, purpose="password_reset"),
        request=request,
        background_tasks=background_tasks,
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
    normalized_email = str(payload.email).lower().strip()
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

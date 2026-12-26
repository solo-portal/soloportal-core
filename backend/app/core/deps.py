import ipaddress
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import ACCESS_COOKIE_NAME, ALGORITHM
from app.crud.user import get_user_by_email
from app.db.session import get_db
from app.models.user import User

# استفاده از HTTPBearer با auto_error=False تا هم هدر Bearer و هم کوکی امن نشست پشتیبانی شوند
optional_security_scheme = HTTPBearer(auto_error=False)


def _is_non_public_ip(raw_ip: str) -> bool:
    try:
        ip_obj = ipaddress.ip_address(raw_ip)
        return (
            ip_obj.is_private
            or ip_obj.is_loopback
            or ip_obj.is_link_local
            or ip_obj.is_reserved
            or ip_obj.is_multicast
        )
    except ValueError:
        return True


def get_client_ip(request: Request) -> str:
    """استخراج ایمن نشانی IP واقعی کاربر (مقاوم در برابر جعل هدر X-Forwarded-For)."""
    real_ip = (request.headers.get("x-real-ip") or "").strip()
    if real_ip and not _is_non_public_ip(real_ip):
        return real_ip[:64]

    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        # پراکسی‌های معکوس (مثل Traefik/Nginx) نشانی واقعی کلاینت را در انتهای لیست اضافه می‌کنند؛
        # انتخاب آخرین IP عمومی از سمت راست مانع دور زدن Rate Limit با هدر جعلی X-Forwarded-For می‌شود.
        parts = [p.strip() for p in forwarded.split(",") if p.strip()]
        for candidate in reversed(parts):
            if not _is_non_public_ip(candidate):
                return candidate[:64]
        if parts:
            return parts[-1][:64]

    if real_ip:
        return real_ip[:64]
    if request.client and request.client.host:
        return request.client.host[:64]
    return "unknown"


def _extract_access_token(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None,
) -> str | None:
    if credentials and credentials.credentials:
        return credentials.credentials
    cookie_token = request.cookies.get(ACCESS_COOKIE_NAME)
    if cookie_token:
        return cookie_token
    return None


def _resolve_user_from_token(token: str, db: Session) -> User | None:
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[ALGORITHM])
        email: str | None = payload.get("sub")
        token_type: str | None = payload.get("type")
        token_tv = payload.get("tv")
        if not email or token_type != "access" or token_tv is None:
            return None
    except JWTError:
        return None

    user = get_user_by_email(db, email=email)
    if user is None or not user.is_active:
        return None

    # بررسی نسخه توکن برای ابطال فوری نشست‌های قبلی پس از خروج یا تغییر رمز عبور
    try:
        if int(token_tv) != int(user.token_version):
            return None
    except (TypeError, ValueError):
        return None
    return user


def get_optional_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(optional_security_scheme),
    db: Session = Depends(get_db),
) -> User | None:
    token = _extract_access_token(request, credentials)
    if not token:
        return None
    return _resolve_user_from_token(token, db)


def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(optional_security_scheme),
    db: Session = Depends(get_db),
) -> User:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="نشست شما معتبر نیست یا منقضی شده است. لطفاً دوباره وارد شوید.",
        headers={"WWW-Authenticate": "Bearer"},
    )
    token = _extract_access_token(request, credentials)
    if not token:
        raise credentials_exception

    user = _resolve_user_from_token(token, db)
    if user is None:
        raise credentials_exception
    return user


def get_current_admin_user(
    current_user: User = Depends(get_current_user),
) -> User:
    if (current_user.role or "user").lower() != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="دسترسی به این بخش فقط برای مدیر سیستم مجاز است.",
        )
    return current_user

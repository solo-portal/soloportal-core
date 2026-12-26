from fastapi import Depends, FastAPI, HTTPException, Request, status
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.orm import Session

import app.models
from app.api.v1.api import api_router
from app.core.config import settings
from app.db.session import get_db

app = FastAPI(
    title="Solo Portal API",
    description="سامانه جامع زمان‌بندی و رزرو آنلاین جلسات (Timeeno / SoloPortal)",
    version="1.2.0",
)

# تنظیمات CORS محدودشده برای اتصال امن فرانت‌اند به بک‌اند با پشتیبانی از نشست امن
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Requested-With"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    if settings.is_production:
        response.headers.setdefault(
            "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
        )
    return response


# اتصال روت‌های نسخه ۱ با پیشوند /api/v1
app.include_router(api_router, prefix="/api/v1")


@app.get("/api/health")
def health_check(db: Session = Depends(get_db)):
    try:
        db.execute(text("SELECT 1"))
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="امکان برقراری ارتباط با پایگاه داده وجود ندارد.",
        ) from exc
    return {
        "status": "ok",
        "database": "connected",
        "project": "Solo Portal",
        "environment": settings.ENVIRONMENT,
    }

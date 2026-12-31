from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import URL, make_url


BACKEND_DIR = Path(__file__).resolve().parents[2]
_DEFAULT_DEV_SECRET = "soloportal_super_secret_key_change_in_production"


class Settings(BaseSettings):
    ENVIRONMENT: str = "development"  # development | production

    DATABASE_URL: str | None = None
    DATABASE_HOST: str | None = None
    DATABASE_PORT: int = 5432
    DATABASE_NAME: str | None = None
    DATABASE_USER: str | None = None
    DATABASE_PASSWORD: str | None = None

    # تنظیمات امنیت، JWT و نشست کوکی (Access کوتاه‌مدت + Refresh چرخشی)
    SECRET_KEY: str = _DEFAULT_DEV_SECRET
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60
    REFRESH_TOKEN_EXPIRE_DAYS: int = 14
    OTP_EXPIRE_MINUTES: int = 5
    OTP_RESEND_COOLDOWN_SECONDS: int = 45
    REQUIRE_EMAIL_VERIFICATION: bool = False
    COOKIE_SECURE: bool | None = None
    COOKIE_SAMESITE: str = "lax"

    # ایمیل‌های مدیر سیستم (با کاما جدا شوند) برای دسترسی به پنل تسویه /admin
    ADMIN_EMAILS: str = "bagherikasr@gmail.com"

    # مهلت تکمیل پرداخت برای نوبت‌های PENDING (دقیقه)
    PENDING_BOOKING_TTL_MINUTES: int = 15

    # محدودیت نرخ درخواست برای مقابله با Brute-Force
    RATE_LIMIT_ENABLED: bool = True

    # دامنه‌های مجاز CORS (با کاما جدا شوند)
    CORS_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000"

    # تنظیمات اختیاری ایمیل (در صورت خالی بودن، ایمیل‌ها در لاگ ثبت می‌شوند)
    SMTP_HOST: str | None = None
    SMTP_PORT: int = 587
    SMTP_USER: str | None = None
    SMTP_PASSWORD: str | None = None
    SMTP_FROM: str | None = None

    # تنظیمات اختیاری بازو (بات) پیام‌رسان بله برای اطلاع‌رسانی آنی مالی به ادمین (رایگان)
    BALE_BOT_TOKEN: str | None = None
    BALE_ADMIN_CHAT_ID: str | None = None
    BALE_API_BASE_URL: str = "https://tapi.bale.ai"
    APP_PUBLIC_URL: str = "https://timeeno.ir"

    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def is_production(self) -> bool:
        return self.ENVIRONMENT.strip().lower() == "production"

    @property
    def effective_cookie_secure(self) -> bool:
        if self.COOKIE_SECURE is not None:
            return self.COOKIE_SECURE
        return self.is_production

    @property
    def smtp_configured(self) -> bool:
        return bool(self.SMTP_HOST and self.SMTP_USER and self.SMTP_PASSWORD)

    @property
    def bale_token_configured(self) -> bool:
        return bool((self.BALE_BOT_TOKEN or "").strip())

    @property
    def bale_admin_chat_ids(self) -> list[str]:
        return [
            cid.strip()
            for cid in (self.BALE_ADMIN_CHAT_ID or "").split(",")
            if cid.strip()
        ]

    @property
    def bale_configured(self) -> bool:
        return bool(self.bale_token_configured and self.bale_admin_chat_ids)

    @property
    def admin_emails_set(self) -> set[str]:
        return {e.strip().lower() for e in self.ADMIN_EMAILS.split(",") if e.strip()}

    @property
    def cors_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]

    @property
    def sqlalchemy_database_url(self) -> URL:
        if self.DATABASE_URL:
            raw_url = self.DATABASE_URL.strip()
            if raw_url.startswith("postgres://"):
                raw_url = raw_url.replace("postgres://", "postgresql+psycopg://", 1)
            elif raw_url.startswith("postgresql://"):
                raw_url = raw_url.replace("postgresql://", "postgresql+psycopg://", 1)
            return make_url(raw_url)
        return URL.create(
            drivername="postgresql+psycopg",
            username=self.DATABASE_USER,
            password=self.DATABASE_PASSWORD,
            host=self.DATABASE_HOST,
            port=self.DATABASE_PORT,
            database=self.DATABASE_NAME,
        )


settings = Settings()

if settings.is_production and (
    not settings.SECRET_KEY
    or settings.SECRET_KEY == _DEFAULT_DEV_SECRET
    or len(settings.SECRET_KEY) < 32
):
    raise RuntimeError(
        "SECRET_KEY must be set to a strong random value (>=32 chars) in production!"
    )

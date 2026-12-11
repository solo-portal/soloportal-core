from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import URL, make_url


BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    DATABASE_URL: str | None = None
    DATABASE_HOST: str | None = None
    DATABASE_PORT: int = 5432
    DATABASE_NAME: str | None = None
    DATABASE_USER: str | None = None
    DATABASE_PASSWORD: str | None = None

    # تنظیمات امنیت و JWT (اعتبار پیش‌فرض توکن: ۷ روز)
    SECRET_KEY: str = "soloportal_super_secret_key_change_in_production"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 7

    # دامنه‌های مجاز CORS (با کاما جدا شوند)
    CORS_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000"

    # تنظیمات اختیاری ایمیل (در صورت خالی بودن، ایمیل‌ها در لاگ ثبت می‌شوند)
    SMTP_HOST: str | None = None
    SMTP_PORT: int = 587
    SMTP_USER: str | None = None
    SMTP_PASSWORD: str | None = None
    SMTP_FROM: str | None = None

    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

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
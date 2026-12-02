from email.message import EmailMessage
import logging
import smtplib
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.notification import Notification

logger = logging.getLogger("soloportal.notifications")


def create_notification(
    db: Session,
    *,
    user_id: int,
    title: str,
    message: str,
    notif_type: str = "info",
    booking_id: int | None = None,
) -> Notification:
    """ثبت اعلان درون‌برنامه‌ای برای کاربر در دیتابیس."""
    notif = Notification(
        user_id=user_id,
        title=title,
        message=message,
        type=notif_type,
        booking_id=booking_id,
    )
    db.add(notif)
    db.commit()
    db.refresh(notif)
    return notif


def send_email_safe(to_email: str, subject: str, body: str) -> None:
    """ارسال امن ایمیل از طریق SMTP در صورت تنظیم شدن در .env (در غیر این صورت ثبت در لاگ)."""
    if not settings.SMTP_HOST or not settings.SMTP_USER or not settings.SMTP_PASSWORD:
        logger.info("[Email Preview] To=%s | Subject=%s | Body=%s", to_email, subject, body)
        return

    msg = EmailMessage()
    msg["From"] = settings.SMTP_FROM or settings.SMTP_USER
    msg["To"] = to_email
    msg["Subject"] = subject
    msg.set_content(body)

    try:
        with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=10) as server:
            server.starttls()
            server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
            server.send_message(msg)
    except Exception as exc:
        logger.warning("Failed to send email to %s: %s", to_email, exc)

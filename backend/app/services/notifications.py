from email.message import EmailMessage
from email.utils import formataddr, formatdate, make_msgid
import html
import logging
import smtplib
import httpx
from fastapi import BackgroundTasks
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.notification import Notification
from app.models.user import User

logger = logging.getLogger("soloportal.notifications")

_BALE_NOTIF_ICONS = {
    "admin_payment_received": "💰",
    "admin_refund_pending": "🔴",
    "admin_ready_for_settlement": "✅",
}


def send_bale_message_safe(chat_id: str, text: str) -> bool:
    """ارسال امن و غیرمسدودکننده پیام متنی به بازو (بات) بله بدون افشای توکن در لاگ."""
    token = (settings.BALE_BOT_TOKEN or "").strip()
    clean_chat_id = (chat_id or "").strip()
    if not token or not clean_chat_id:
        return False

    base_url = (settings.BALE_API_BASE_URL or "https://tapi.bale.ai").rstrip("/")
    url = f"{base_url}/bot{token}/sendMessage"
    try:
        resp = httpx.post(
            url,
            json={"chat_id": clean_chat_id, "text": text},
            timeout=6.0,
        )
        if resp.status_code == 200:
            data = resp.json()
            if isinstance(data, dict) and data.get("ok") is True:
                return True
            logger.warning(
                "Bale sendMessage rejected for chat_id=%s (desc=%s)",
                clean_chat_id,
                data.get("description") if isinstance(data, dict) else "unknown",
            )
            return False
        logger.warning(
            "Bale sendMessage HTTP %s for chat_id=%s",
            resp.status_code,
            clean_chat_id,
        )
        return False
    except Exception as exc:
        logger.warning(
            "Failed to send Bale message to chat_id=%s: %s",
            clean_chat_id,
            type(exc).__name__,
        )
        return False


def fetch_bale_recent_chats() -> list[dict]:
    """خواندن چت‌ها و گروه‌های اخیر که به بات پیام داده‌اند تا ادمین Chat ID خود را پیدا کند."""
    token = (settings.BALE_BOT_TOKEN or "").strip()
    if not token:
        raise ValueError("متغیر BALE_BOT_TOKEN روی سرور تنظیم نشده است.")

    base_url = (settings.BALE_API_BASE_URL or "https://tapi.bale.ai").rstrip("/")
    url = f"{base_url}/bot{token}/getUpdates"
    try:
        resp = httpx.get(url, params={"limit": 30}, timeout=6.0)
        resp.raise_for_status()
        payload = resp.json()
    except Exception as exc:
        raise RuntimeError(
            "برقراری ارتباط با سرور پیام‌رسان بله ناموفق بود. لطفاً صحت BALE_BOT_TOKEN را بررسی کنید."
        ) from exc

    if not isinstance(payload, dict) or not payload.get("ok"):
        raise RuntimeError(
            "توکن بازوی بله معتبر نیست یا توسط سرور بله رد شد. لطفاً توکن @botfather را بررسی کنید."
        )

    chats_by_id: dict[str, dict] = {}
    for update in payload.get("result") or []:
        if not isinstance(update, dict):
            continue
        chat_obj = None
        for key in ("message", "edited_message", "channel_post", "my_chat_member"):
            container = update.get(key)
            if isinstance(container, dict) and isinstance(container.get("chat"), dict):
                chat_obj = container["chat"]
                break
        if not chat_obj or chat_obj.get("id") is None:
            continue
        cid = str(chat_obj["id"])
        chat_type = str(chat_obj.get("type") or "private")
        title = (
            chat_obj.get("title")
            or " ".join(
                p
                for p in (chat_obj.get("first_name"), chat_obj.get("last_name"))
                if isinstance(p, str) and p.strip()
            )
            or chat_obj.get("username")
            or f"چت {cid}"
        )
        chats_by_id[cid] = {
            "chat_id": cid,
            "type": chat_type,
            "title": str(title).strip(),
            "username": chat_obj.get("username"),
        }

    return list(chats_by_id.values())


def _build_admin_bale_text(title: str, email_body: str, notif_type: str) -> str:
    icon = _BALE_NOTIF_ICONS.get(notif_type, "🔔")
    admin_url = f"{(settings.APP_PUBLIC_URL or 'https://timeeno.ir').rstrip('/')}/admin"
    clean_body = "\n".join(line.strip() for line in email_body.splitlines() if line.strip())
    return f"{icon} {title}\n\n{clean_body}\n\n🔗 پنل مدیریت: {admin_url}"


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


def notify_all_admins(
    db: Session,
    background_tasks: BackgroundTasks | None,
    *,
    title: str,
    message: str,
    email_subject: str,
    email_body: str,
    notif_type: str = "admin_finance",
    booking_id: int | None = None,
) -> int:
    """ارسال اعلان درون‌برنامه‌ای و ایمیل آنی به تمامی مدیران فعال سامانه در رویدادهای مالی."""
    admins = list(
        db.scalars(
            select(User).where(
                User.is_active.is_(True),
                func.lower(User.role) == "admin",
            )
        ).all()
    )
    admin_emails: set[str] = set()
    for admin in admins:
        db.add(
            Notification(
                user_id=admin.id,
                title=title,
                message=message,
                type=notif_type,
                booking_id=booking_id,
            )
        )
        if admin.email:
            admin_emails.add(admin.email.lower().strip())
    if admins:
        db.commit()

    # اطمینان از ارسال ایمیل به ایمیل‌های تعریف‌شده در ADMIN_EMAILS حتی اگر مدیر ثبت‌نام نکرده باشد
    for configured_email in settings.admin_emails_set:
        if configured_email:
            admin_emails.add(configured_email)

    for target_email in sorted(admin_emails):
        if background_tasks is not None:
            background_tasks.add_task(send_email_safe, target_email, email_subject, email_body)
        else:
            send_email_safe(target_email, email_subject, email_body)

    if settings.bale_configured:
        bale_text = _build_admin_bale_text(title, email_body, notif_type)
        for chat_id in settings.bale_admin_chat_ids:
            if background_tasks is not None:
                background_tasks.add_task(send_bale_message_safe, chat_id, bale_text)
            else:
                send_bale_message_safe(chat_id, bale_text)

    return len(admins)


def _build_rtl_html_email(subject: str, body: str) -> str:
    safe_subject = html.escape(subject)
    paragraphs = "".join(
        f'<p style="margin:0 0 12px;line-height:1.9;color:#1e293b;font-size:14px;">{html.escape(line)}</p>'
        for line in body.splitlines()
        if line.strip()
    )
    return f"""<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head><meta charset="utf-8" /></head>
<body style="margin:0;padding:24px;background-color:#f1f5f9;font-family:Tahoma,Arial,sans-serif;direction:rtl;text-align:right;">
  <div style="max-width:540px;margin:0 auto;background:#ffffff;border-radius:16px;border:1px solid #cbd5e1;overflow:hidden;">
    <div style="background:linear-gradient(135deg,#04222B,#1D8B94);padding:20px 24px;color:#ffffff;">
      <div style="font-size:18px;font-weight:bold;">سولوپورتال | Timeeno</div>
      <div style="font-size:12px;opacity:0.9;margin-top:4px;">{safe_subject}</div>
    </div>
    <div style="padding:24px;">
      {paragraphs}
    </div>
    <div style="padding:14px 24px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;text-align:center;">
      ارسال خودکار از سامانه نوبت‌دهی آنلاین — <a href="https://timeeno.ir" style="color:#1D8B94;text-decoration:none;">timeeno.ir</a>
    </div>
  </div>
</body>
</html>"""


def send_email_safe(to_email: str, subject: str, body: str) -> bool:
    """ارسال امن ایمیل از طریق سرور SMTP (پشتیبانی از پورت ۴۶۵ SSL و ۵۸۷ STARTTLS)."""
    if not settings.SMTP_HOST or not settings.SMTP_USER or not settings.SMTP_PASSWORD:
        logger.info("[Email Preview] To=%s | Subject=%s | Body=%s", to_email, subject, body)
        return False

    from_addr = (settings.SMTP_FROM or settings.SMTP_USER).strip()
    msg = EmailMessage()
    msg["From"] = formataddr(("سولوپورتال (Timeeno)", from_addr)) if "<" not in from_addr else from_addr
    msg["To"] = to_email
    msg["Subject"] = subject
    msg["Date"] = formatdate(localtime=True)
    msg["Message-ID"] = make_msgid(domain="timeeno.ir")
    msg.set_content(body, subtype="plain", charset="utf-8")
    msg.add_alternative(_build_rtl_html_email(subject, body), subtype="html", charset="utf-8")

    try:
        if int(settings.SMTP_PORT) == 465:
            with smtplib.SMTP_SSL(settings.SMTP_HOST, 465, timeout=12) as server:
                server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
                server.send_message(msg)
        else:
            with smtplib.SMTP(settings.SMTP_HOST, int(settings.SMTP_PORT), timeout=12) as server:
                server.ehlo()
                if server.has_extn("starttls"):
                    server.starttls()
                    server.ehlo()
                server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
                server.send_message(msg)
        return True
    except Exception as exc:
        logger.warning("Failed to send email to %s: %s", to_email, exc)
        return False

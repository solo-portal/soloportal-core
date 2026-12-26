from email.message import EmailMessage
from email.utils import formataddr, formatdate, make_msgid
import html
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

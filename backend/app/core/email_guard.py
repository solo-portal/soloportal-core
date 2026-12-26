import logging
from functools import lru_cache

from app.core.config import settings

logger = logging.getLogger("soloportal.email_guard")

# لیست دامنه‌های ایمیل موقت و یک‌بارمصرف رایج برای جلوگیری از ثبت‌نام‌های اسپم
DISPOSABLE_EMAIL_DOMAINS: frozenset[str] = frozenset(
    {
        "10minutemail.com",
        "10minutemail.net",
        "20minutemail.com",
        "burnermail.io",
        "discard.email",
        "dispostable.com",
        "dropmail.me",
        "emailondeck.com",
        "fakeinbox.com",
        "fakemail.net",
        "fakemailgenerator.com",
        "getairmail.com",
        "getnada.com",
        "guerrillamail.biz",
        "guerrillamail.com",
        "guerrillamail.de",
        "guerrillamail.info",
        "guerrillamail.net",
        "guerrillamail.org",
        "guerrillamailblock.com",
        "harakirimail.com",
        "inboxkitten.com",
        "mailcatch.com",
        "maildrop.cc",
        "mailinator.com",
        "mailinator.net",
        "mailnesia.com",
        "mailsac.com",
        "mintemail.com",
        "mohmal.com",
        "moakt.com",
        "mytemp.email",
        "nada.email",
        "sharklasers.com",
        "spam4.me",
        "spamgourmet.com",
        "temp-mail.io",
        "temp-mail.org",
        "tempmail.com",
        "tempmail.net",
        "tempmailo.com",
        "tempr.email",
        "throwawaymail.com",
        "tmpmail.net",
        "tmpmail.org",
        "trashmail.com",
        "trashmail.de",
        "trashmail.me",
        "trashmail.net",
        "yopmail.com",
        "yopmail.fr",
        "yopmail.net",
    }
)

# دامنه‌های آزمایشی و ساختگی که در محیط واقعی (Production) نباید پذیرفته شوند
PRODUCTION_BLOCKED_DUMMY_DOMAINS: frozenset[str] = frozenset(
    {
        "example.com",
        "example.org",
        "example.net",
        "example.ir",
        "test.com",
        "test.ir",
        "test.local",
        "invalid",
        "localhost",
        "fake.com",
        "asdf.com",
        "aaa.com",
    }
)


@lru_cache(maxsize=512)
def _domain_has_mail_dns(domain: str) -> bool:
    """بررسی سریع وجود رکورد MX یا A برای دامنه ایمیل در محیط واقعی با تایم‌اوت کوتاه."""
    try:
        import dns.resolver  # type: ignore[import-untyped]
    except Exception:
        return True

    resolver = dns.resolver.Resolver()
    resolver.lifetime = 2.0
    resolver.timeout = 1.5
    try:
        answers = resolver.resolve(domain, "MX")
        if answers:
            return True
    except dns.resolver.NXDOMAIN:
        return False
    except dns.resolver.NoAnswer:
        try:
            a_answers = resolver.resolve(domain, "A")
            return bool(a_answers)
        except (dns.resolver.NXDOMAIN, dns.resolver.NoAnswer):
            return False
        except Exception:
            return True
    except Exception as exc:
        logger.debug("DNS MX check skipped for %s due to transient error: %s", domain, exc)
        return True
    return False


def validate_real_email_domain(email: str) -> str:
    """اعتبارسنجی غیرموقت و واقعی بودن دامنه ایمیل برای جلوگیری از حساب‌های جعلی و اسپم."""
    normalized = email.lower().strip()
    if "@" not in normalized:
        raise ValueError("لطفاً یک نشانی ایمیل معتبر وارد کنید.")
    domain = normalized.rsplit("@", 1)[1]

    if domain in DISPOSABLE_EMAIL_DOMAINS or any(
        domain.endswith(f".{d}") for d in DISPOSABLE_EMAIL_DOMAINS
    ):
        raise ValueError(
            "استفاده از ایمیل‌های موقت یا یک‌بارمصرف مجاز نیست. لطفاً ایمیل واقعی خود را وارد کنید."
        )

    if settings.is_production:
        if domain in PRODUCTION_BLOCKED_DUMMY_DOMAINS or domain.endswith(".local") or domain.endswith(".invalid"):
            raise ValueError(
                "لطفاً از یک نشانی ایمیل واقعی (مانند جیمیل یا ایمیل سازمانی معتبر) استفاده کنید."
            )
        if not _domain_has_mail_dns(domain):
            raise ValueError(
                "دامنه این نشانی ایمیل معتبر نیست یا قابلیت دریافت ایمیل ندارد. لطفاً املای ایمیل را بررسی کنید."
            )

    return normalized

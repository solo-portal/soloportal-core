import uuid
from fastapi.testclient import TestClient

from app.core.rate_limit import rate_limiter
from app.core.security import ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME
from app.db.session import SessionLocal
from app.main import app
from app.models.auth_security import AuditLog, OTPCode
from app.models.user import User


def _create_temp_user_email():
    uid = uuid.uuid4().hex[:8]
    return f"sec_{uid}@example.com", f"sec-{uid}", "SecurePass123!"


def _cleanup_user(email: str):
    db = SessionLocal()
    try:
        u = db.query(User).filter(User.email == email).first()
        if u:
            db.query(AuditLog).filter(AuditLog.actor_id == u.id).delete()
            db.delete(u)
        db.query(OTPCode).filter(OTPCode.email == email).delete()
        db.commit()
    finally:
        db.close()


def test_httponly_cookie_refresh_rotation_and_server_logout():
    email, slug, password = _create_temp_user_email()
    c = TestClient(app)
    try:
        reg = c.post(
            "/api/v1/users",
            json={"email": email, "full_name": "کاربر امنیت", "slug": slug, "password": password},
        )
        assert reg.status_code == 201
        assert reg.json()["role"] == "user"
        assert reg.json()["is_email_verified"] is False

        # لاگین و دریافت کوکی‌های HttpOnly
        login = c.post("/api/v1/auth/login", json={"email": email, "password": password})
        assert login.status_code == 200
        copied_bearer = login.json()["access_token"]
        set_cookie_headers = login.headers.get_list("set-cookie")
        assert any(ACCESS_COOKIE_NAME in h and "HttpOnly" in h for h in set_cookie_headers)
        assert any(REFRESH_COOKIE_NAME in h and "HttpOnly" in h for h in set_cookie_headers)
        assert login.headers.get("x-content-type-options") == "nosniff"
        assert login.headers.get("x-frame-options") == "DENY"

        # احراز هویت صرفاً با کوکی HttpOnly (بدون هدر Authorization)
        me_cookie = c.get("/api/v1/auth/me")
        assert me_cookie.status_code == 200
        assert me_cookie.json()["email"] == email

        # مشاهده نشست‌های فعال
        sessions = c.get("/api/v1/auth/sessions")
        assert sessions.status_code == 200
        assert len(sessions.json()) >= 1

        # Refresh Token Rotation: ذخیره کوکی قدیمی قبل از چرخش
        old_refresh_cookie = c.cookies.get(REFRESH_COOKIE_NAME)
        assert old_refresh_cookie

        refreshed = c.post("/api/v1/auth/refresh")
        assert refreshed.status_code == 200
        new_refresh_cookie = c.cookies.get(REFRESH_COOKIE_NAME)
        assert new_refresh_cookie and new_refresh_cookie != old_refresh_cookie

        # خروج واقعی در سرور -> ابطال کوکی‌ها و ابطال فوری توکن Bearer کپی‌شده
        logout = c.post("/api/v1/auth/logout")
        assert logout.status_code == 200

        # هم کوکی و هم توکن کپی‌شده باید فوراً 401 برگردانند
        assert c.get("/api/v1/auth/me").status_code == 401
        assert (
            c.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {copied_bearer}"}).status_code
            == 401
        )
        # استفاده مجدد از رفرش‌توکن قدیمی باید رد شود (401)
        c.cookies.set(REFRESH_COOKIE_NAME, old_refresh_cookie)
        assert c.post("/api/v1/auth/refresh").status_code == 401
    finally:
        c.cookies.clear()
        _cleanup_user(email)


def test_email_otp_verify_passwordless_login_and_password_reset():
    email, slug, password = _create_temp_user_email()
    c = TestClient(app)
    try:
        reg = c.post(
            "/api/v1/users",
            json={"email": email, "full_name": "کاربر او‌تی‌پی", "slug": slug, "password": password},
        )
        assert reg.status_code == 201

        # درخواست کد تایید ایمیل (پاکسازی OTP خودکار ثبت‌نام جهت عدم برخورد با cooldown)
        db = SessionLocal()
        try:
            db.query(OTPCode).filter(OTPCode.email == email).delete()
            db.commit()
        finally:
            db.close()

        otp_req = c.post("/api/v1/auth/otp/request", json={"email": email, "purpose": "email_verify"})
        assert otp_req.status_code == 200
        code = otp_req.json().get("dev_otp_preview")
        assert code and len(code) == 6

        # درخواست فوری مجدد باید با 429 (Cooldown) رد شود
        cooldown_hit = c.post("/api/v1/auth/otp/request", json={"email": email, "purpose": "email_verify"})
        assert cooldown_hit.status_code == 429

        # کد اشتباه باید 400 بدهد
        wrong = c.post("/api/v1/auth/otp/verify-email", json={"email": email, "code": "000000" if code != "000000" else "999999"})
        assert wrong.status_code == 400

        # تایید ایمیل با ارقام فارسی
        persian_code = code.translate(str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹"))
        ok_verify = c.post("/api/v1/auth/otp/verify-email", json={"email": email, "code": persian_code})
        assert ok_verify.status_code == 200
        assert ok_verify.json()["is_email_verified"] is True

        # ورود بدون رمز عبور با کد یک‌بارمصرف (Passwordless OTP Login)
        login_otp_req = c.post("/api/v1/auth/otp/request", json={"email": email, "purpose": "login_otp"})
        assert login_otp_req.status_code == 200
        login_code = login_otp_req.json()["dev_otp_preview"]

        otp_login = c.post("/api/v1/auth/otp/login", json={"email": email, "code": login_code})
        assert otp_login.status_code == 200
        old_token = otp_login.json()["access_token"]
        assert c.get("/api/v1/auth/me").status_code == 200

        # بازیابی رمز عبور با OTP و ابطال نشست‌های قبلی
        reset_req = c.post("/api/v1/auth/password-reset/request", json={"email": email})
        assert reset_req.status_code == 200
        reset_code = reset_req.json()["dev_otp_preview"]

        reset_ok = c.post(
            "/api/v1/auth/password-reset/confirm",
            json={"email": email, "code": reset_code, "new_password": "BrandNewPass456!"},
        )
        assert reset_ok.status_code == 200

        # توکن قبلی باید باطل شده باشد و ورود با رمز جدید موفق باشد
        c.cookies.clear()
        assert c.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {old_token}"}).status_code == 401
        assert c.post("/api/v1/auth/login", json={"email": email, "password": "BrandNewPass456!"}).status_code == 200
    finally:
        c.cookies.clear()
        _cleanup_user(email)


def test_password_strength_svg_xss_guard_and_login_rate_limit():
    email, slug, password = _create_temp_user_email()
    c = TestClient(app)
    try:
        # رمز ضعیف (کمتر از ۸ کاراکتر یا بدون حرف) باید رد شود -> 422
        weak = c.post(
            "/api/v1/users",
            json={"email": email, "full_name": "کاربر تست", "slug": slug, "password": "123456"},
        )
        assert weak.status_code == 422

        # تصویر SVG در data URI (ریسک XSS) باید رد شود -> 422
        svg_xss = c.post(
            "/api/v1/users",
            json={
                "email": email,
                "full_name": "کاربر تست",
                "slug": slug,
                "password": password,
                "avatar_url": "data:image/svg+xml;base64,PHN2Zz48c2NyaXB0PmFsZXJ0KDEpPC9zY3JpcHQ+PC9zdmc+",
            },
        )
        assert svg_xss.status_code == 422

        # تست Rate Limiting روی ورود ناموفق (پس از ۱۰ تلاش -> 429)
        rate_limiter.reset()
        got_429 = False
        for _ in range(12):
            r = c.post("/api/v1/auth/login", json={"email": email, "password": "WrongPassword1!"})
            if r.status_code == 429:
                got_429 = True
                break
        assert got_429
    finally:
        rate_limiter.reset()
        _cleanup_user(email)

from datetime import datetime, timedelta, timezone
import uuid
from fastapi.testclient import TestClient

from app.core.security import ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME
from app.db.session import SessionLocal
from app.main import app
from app.models.auth_security import AuditLog, OTPCode
from app.models.user import User


def _cleanup_email(email: str) -> None:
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


def test_two_step_verified_registration_and_anti_spam_guards():
    uid = uuid.uuid4().hex[:8]
    email = f"verified_{uid}@example.com"
    slug = f"verified-{uid}"
    password = "VerifiedPass123!"
    c = TestClient(app)
    try:
        # ۱. مسدود شدن ایمیل‌های موقت (Disposable)
        for bad_email in (f"spam_{uid}@mailinator.com", f"fake_{uid}@yopmail.com"):
            r = c.post(
                "/api/v1/auth/register/request-code",
                json={
                    "full_name": "کاربر اسپم",
                    "email": bad_email,
                    "slug": f"spam-{uid}",
                    "password": password,
                },
            )
            assert r.status_code == 422

        # ۲. مسدود شدن شناسه‌های رزروشده سیستم
        for reserved in ("admin", "login", "dashboard", "api"):
            r = c.post(
                "/api/v1/auth/register/request-code",
                json={
                    "full_name": "کاربر رزرو",
                    "email": email,
                    "slug": reserved,
                    "password": password,
                },
            )
            assert r.status_code == 422

        # ۳. گام اول ثبت‌نام: ارسال کد بدون ایجاد حساب کاربری در دیتابیس
        req = c.post(
            "/api/v1/auth/register/request-code",
            json={
                "full_name": "کاربر واقعی تاییدشده",
                "email": email,
                "slug": slug,
                "password": password,
            },
        )
        assert req.status_code == 200
        code = req.json().get("dev_otp_preview")
        assert code and len(code) == 6

        # تایید اینکه کاربر پیش از تایید کد در دیتابیس ساخته نشده است
        with SessionLocal() as db:
            assert db.query(User).filter(User.email == email).first() is None

        # کد اشتباه -> 400 و همچنان حسابی ساخته نمی‌شود
        bad_complete = c.post(
            "/api/v1/auth/register/complete",
            json={
                "full_name": "کاربر واقعی تاییدشده",
                "email": email,
                "slug": slug,
                "password": password,
                "code": "000000" if code != "000000" else "999999",
            },
        )
        assert bad_complete.status_code == 400

        # ۴. گام دوم: تکمیل ثبت‌نام با کد صحیح -> ساخت حساب تاییدشده و صدور کوکی نشست
        ok_complete = c.post(
            "/api/v1/auth/register/complete",
            json={
                "full_name": "کاربر واقعی تاییدشده",
                "email": email,
                "slug": slug,
                "password": password,
                "code": code,
            },
        )
        assert ok_complete.status_code == 201
        body = ok_complete.json()
        assert body["user"]["email"] == email
        assert body["user"]["is_email_verified"] is True
        set_cookies = ok_complete.headers.get_list("set-cookie")
        assert any(ACCESS_COOKIE_NAME in h and "HttpOnly" in h for h in set_cookies)
        assert any(REFRESH_COOKIE_NAME in h and "HttpOnly" in h for h in set_cookies)
        assert c.get("/api/v1/auth/me").status_code == 200
    finally:
        c.cookies.clear()
        _cleanup_email(email)


def test_meeting_link_privacy_hoarding_overlap_and_tracking_replay(client, two_users):
    slug = two_users["host"]["slug"]
    host_h = two_users["host_headers"]
    client_h = two_users["client_headers"]

    # ساخت خدمت با لینک خصوصی جلسه
    srv = client.post(
        f"/api/v1/users/{slug}/services",
        json={
            "title": "جلسه محرمانه",
            "duration_minutes": 30,
            "price": 300_000,
            "meeting_link": "https://meet.google.com/secret-room-123",
        },
        headers=host_h,
    ).json()

    now = datetime.now(timezone.utc)
    slots = []
    for day_offset in (3, 4, 5):
        st = now + timedelta(days=day_offset)
        s = client.post(
            f"/api/v1/users/{slug}/slots",
            json={
                "service_id": srv["id"],
                "start_time": st.isoformat(),
                "end_time": (st + timedelta(minutes=30)).isoformat(),
            },
            headers=host_h,
        ).json()
        slots.append(s)

    # ۱. لینک جلسه در لیست عمومی خدمات و بازه‌ها برای غیرمالک افشا نمی‌شود
    pub_services = client.get(f"/api/v1/users/{slug}/services").json()
    assert pub_services[0]["meeting_link"] is None
    owner_services = client.get(f"/api/v1/users/{slug}/services", headers=host_h).json()
    assert owner_services[0]["meeting_link"] == "https://meet.google.com/secret-room-123"

    pub_slots = client.get(f"/api/v1/users/{slug}/slots").json()
    assert "meeting_link" not in (pub_slots[0].get("service") or {})
    assert "avatar_url" not in (pub_slots[0].get("user") or {})

    # ۲. محدودیت حداکثر ۲ رزرو همزمان در انتظار پرداخت (جلوگیری از قفل تقویم متخصص)
    base_payload = {
        "service_id": srv["id"],
        "client_name": "مراجع",
        "client_email": two_users["client"]["email"],
        "client_phone": "09123456789",
    }
    b1 = client.post("/api/v1/bookings", json={**base_payload, "slot_id": slots[0]["id"]}, headers=client_h)
    b2 = client.post("/api/v1/bookings", json={**base_payload, "slot_id": slots[1]["id"]}, headers=client_h)
    b3 = client.post("/api/v1/bookings", json={**base_payload, "slot_id": slots[2]["id"]}, headers=client_h)
    assert b1.status_code == 201
    assert b2.status_code == 201
    assert b3.status_code == 400  # سقف ۲ نوبت در انتظار پرداخت!

    b1_id = b1.json()["id"]
    b2_id = b2.json()["id"]

    # فایل تقویم .ics قبل از پرداخت مجاز نیست و پرداخت بدون کد پیگیری رد می‌شود
    assert client.get(f"/api/v1/bookings/{b1_id}/calendar.ics", headers=client_h).status_code == 400
    assert client.post(f"/api/v1/bookings/{b1_id}/pay", json={}, headers=client_h).status_code == 422
    # جابه‌جایی نوبت در انتظار پرداخت مجاز نیست
    assert (
        client.post(
            f"/api/v1/bookings/{b1_id}/reschedule",
            json={"new_slot_id": slots[2]["id"]},
            headers=client_h,
        ).status_code
        == 400
    )

    # ۳. پرداخت b1 و سپس لغو توسط میزبان (با تلاش میزبان برای تزریق کارت عودت خود!)
    assert (
        client.post(
            f"/api/v1/bookings/{b1_id}/pay",
            json={"tracking_code": "REPLAY-7788"},
            headers=client_h,
        ).status_code
        == 200
    )
    # فایل .ics پس از پرداخت با دامنه timeeno.ir صادر می‌شود
    ics_ok = client.get(f"/api/v1/bookings/{b1_id}/calendar.ics", headers=client_h)
    assert ics_ok.status_code == 200
    assert "@timeeno.ir" in ics_ok.text

    # میزبان نمی‌تواند هنگام لغو، شماره کارت عودت مراجع را جایگزین کند
    host_cancel = client.request(
        "DELETE",
        f"/api/v1/bookings/{b1_id}",
        json={"reason": "تست امنیت", "refund_card": "6037997500001111"},
        headers=host_h,
    )
    assert host_cancel.status_code == 200
    mine = client.get("/api/v1/bookings/mine", headers=client_h).json()
    b1_after = next(x for x in mine if x["id"] == b1_id)
    assert b1_after["client_refund_card"] is None

    # ۴. استفاده مجدد از کد پیگیری نوبت لغوشده (حتی با حروف کوچک و بدون خط تیره) مسدود است
    replay = client.post(
        f"/api/v1/bookings/{b2_id}/pay",
        json={"tracking_code": "replay 7788"},
        headers=client_h,
    )
    assert replay.status_code == 400

    # ۵. پرداخت b2 با کد جدید و تست جلوگیری از دور زدن جریمه ۲۵٪ در کمتر از ۲۴ ساعت با جابه‌جایی
    assert (
        client.post(
            f"/api/v1/bookings/{b2_id}/pay",
            json={"tracking_code": "VALID-9911"},
            headers=client_h,
        ).status_code
        == 200
    )
    from app.models.time_slot import TimeSlot

    with SessionLocal() as db:
        s2 = db.get(TimeSlot, slots[1]["id"])
        assert s2 is not None
        s2.start_time = now + timedelta(hours=5)
        s2.end_time = now + timedelta(hours=5, minutes=30)
        db.commit()

    # کمتر از ۲۴ ساعت مانده به جلسه پولی -> مراجع نمی‌تواند جابه‌جا کند تا جریمه ۲۵٪ را دور بزند
    bypass_attempt = client.post(
        f"/api/v1/bookings/{b2_id}/reschedule",
        json={"new_slot_id": slots[2]["id"]},
        headers=client_h,
    )
    assert bypass_attempt.status_code == 400


def test_inactive_host_subroutes_and_client_overlap_blocked(client, two_users):
    slug = two_users["host"]["slug"]
    host_h = two_users["host_headers"]
    client_h = two_users["client_headers"]

    # ساخت دومین متخصص برای تست تداخل تقویم مراجع در یک ساعت مشترک
    uid = uuid.uuid4().hex[:8]
    host2_email = f"host2_{uid}@example.com"
    host2_slug = f"host2-{uid}"
    pw = "HostTwoPass123!"
    try:
        assert (
            client.post(
                "/api/v1/users",
                json={"email": host2_email, "full_name": "متخصص دوم", "slug": host2_slug, "password": pw},
            ).status_code
            == 201
        )
        tok2 = client.post("/api/v1/auth/login", json={"email": host2_email, "password": pw}).json()["access_token"]
        client.cookies.clear()
        host2_h = {"Authorization": f"Bearer {tok2}"}

        srv1 = client.post(
            f"/api/v1/users/{slug}/services",
            json={"title": "مشاوره ۱", "duration_minutes": 30, "price": 0},
            headers=host_h,
        ).json()
        srv2 = client.post(
            f"/api/v1/users/{host2_slug}/services",
            json={"title": "مشاوره ۲", "duration_minutes": 30, "price": 0},
            headers=host2_h,
        ).json()

        shared_start = datetime.now(timezone.utc) + timedelta(days=6)
        slot1 = client.post(
            f"/api/v1/users/{slug}/slots",
            json={
                "service_id": srv1["id"],
                "start_time": shared_start.isoformat(),
                "end_time": (shared_start + timedelta(minutes=30)).isoformat(),
            },
            headers=host_h,
        ).json()
        slot2 = client.post(
            f"/api/v1/users/{host2_slug}/slots",
            json={
                "service_id": srv2["id"],
                "start_time": (shared_start + timedelta(minutes=15)).isoformat(),
                "end_time": (shared_start + timedelta(minutes=45)).isoformat(),
            },
            headers=host2_h,
        ).json()

        # مراجع جلسه اول را رزرو می‌کند؛ رزرو جلسه دوم هم‌زمان (تداخل ۱۵ دقیقه‌ای) باید 409 بدهد
        r1 = client.post(
            "/api/v1/bookings",
            json={
                "slot_id": slot1["id"],
                "service_id": srv1["id"],
                "client_name": "مراجع",
                "client_email": two_users["client"]["email"],
                "client_phone": "09123456789",
            },
            headers=client_h,
        )
        assert r1.status_code == 201
        r2 = client.post(
            "/api/v1/bookings",
            json={
                "slot_id": slot2["id"],
                "service_id": srv2["id"],
                "client_name": "مراجع",
                "client_email": two_users["client"]["email"],
                "client_phone": "09123456789",
            },
            headers=client_h,
        )
        assert r2.status_code == 409

        # غیرفعال شدن متخصص -> تمام مسیرهای عمومی او 404 برمی‌گردانند
        with SessionLocal() as db:
            u2 = db.query(User).filter(User.email == host2_email).first()
            assert u2 is not None
            u2.is_active = False
            db.add(u2)
            db.commit()

        assert client.get(f"/api/v1/users/{host2_slug}").status_code == 404
        assert client.get(f"/api/v1/users/{host2_slug}/services").status_code == 404
        assert client.get(f"/api/v1/users/{host2_slug}/slots").status_code == 404
        assert client.get(f"/api/v1/users/{host2_slug}/reviews").status_code == 404
    finally:
        _cleanup_email(host2_email)


def test_admin_financial_alerts_payer_card_last4_and_escrow_settings(client, two_users):
    """پوشش اعلان‌های مالی ادمین (واریز/لغو/اتمام)، ۴ رقم آخر کارت مبدا و تنظیمات کارت واسط."""
    from app.models.notification import Notification
    from app.models.platform_settings import (
        DEFAULT_ESCROW_CARD_HOLDER,
        DEFAULT_ESCROW_CARD_NUMBER,
        PlatformSettings,
    )
    from app.models.time_slot import TimeSlot

    slug = two_users["host"]["slug"]
    host_h = two_users["host_headers"]
    client_h = two_users["client_headers"]

    uid = uuid.uuid4().hex[:8]
    admin_email = f"admin_fin_{uid}@example.com"
    admin_slug = f"admin-fin-{uid}"
    pw = "AdminFinPass123!"
    try:
        assert (
            client.post(
                "/api/v1/users",
                json={"email": admin_email, "full_name": "مدیر مالی تست", "slug": admin_slug, "password": pw},
            ).status_code
            == 201
        )
        with SessionLocal() as db:
            adm = db.query(User).filter(User.email == admin_email).first()
            assert adm is not None
            adm.role = "admin"
            adm.is_email_verified = True
            db.commit()
            admin_id = adm.id

        admin_token = client.post(
            "/api/v1/auth/login", json={"email": admin_email, "password": pw}
        ).json()["access_token"]
        admin_h = {"Authorization": f"Bearer {admin_token}"}

        # ۱. بررسی اطلاعات عمومی کارت واسط و ویرایش آن فقط توسط ادمین
        pub_info = client.get("/api/v1/platform/payment-info")
        assert pub_info.status_code == 200
        assert pub_info.json()["escrow_card_number"] == DEFAULT_ESCROW_CARD_NUMBER

        assert (
            client.put(
                "/api/v1/admin/settings/payment",
                json={"escrow_card_number": "6219861011223344", "escrow_card_holder": "کارت تستی"},
                headers=client_h,
            ).status_code
            == 403
        )
        upd = client.put(
            "/api/v1/admin/settings/payment",
            json={"escrow_card_number": "6219861011223344", "escrow_card_holder": "کسرا باقری"},
            headers=admin_h,
        )
        assert upd.status_code == 200
        assert upd.json()["escrow_card_number"] == "6219-8610-1122-3344"
        assert client.get("/api/v1/platform/payment-info").json()["escrow_card_holder"] == "کسرا باقری"

        # ۲. رزرو و پرداخت همراه با ۴ رقم آخر کارت مبدا + بررسی اعلان مالی ادمین و تفکیک ۹۵٪/۵٪
        srv = client.post(
            f"/api/v1/users/{slug}/services",
            json={"title": "مشاوره مالی", "duration_minutes": 30, "price": 200000},
            headers=host_h,
        ).json()
        now = datetime.now(timezone.utc)
        slot1 = client.post(
            f"/api/v1/users/{slug}/slots",
            json={
                "service_id": srv["id"],
                "start_time": (now + timedelta(hours=30)).isoformat(),
                "end_time": (now + timedelta(hours=30, minutes=30)).isoformat(),
            },
            headers=host_h,
        ).json()
        slot2 = client.post(
            f"/api/v1/users/{slug}/slots",
            json={
                "service_id": srv["id"],
                "start_time": (now + timedelta(hours=40)).isoformat(),
                "end_time": (now + timedelta(hours=40, minutes=30)).isoformat(),
            },
            headers=host_h,
        ).json()

        b1 = client.post(
            "/api/v1/bookings",
            json={
                "slot_id": slot1["id"],
                "service_id": srv["id"],
                "client_name": "مراجع مالی",
                "client_email": two_users["client"]["email"],
                "client_phone": "09123334455",
            },
            headers=client_h,
        ).json()
        b2 = client.post(
            "/api/v1/bookings",
            json={
                "slot_id": slot2["id"],
                "service_id": srv["id"],
                "client_name": "مراجع مالی",
                "client_email": two_users["client"]["email"],
                "client_phone": "09123334455",
            },
            headers=client_h,
        ).json()

        bad_last4 = client.post(
            f"/api/v1/bookings/{b1['id']}/pay",
            json={"tracking_code": f"FIN1-{uid}", "payer_card_last4": "12"},
            headers=client_h,
        )
        assert bad_last4.status_code == 422

        pay1 = client.post(
            f"/api/v1/bookings/{b1['id']}/pay",
            json={"tracking_code": f"FIN1-{uid}", "payer_card_last4": "۸۸۴۲"},
            headers=client_h,
        )
        assert pay1.status_code == 200
        assert pay1.json()["payer_card_last4"] == "8842"
        assert pay1.json()["paid_at"] is not None

        pay2 = client.post(
            f"/api/v1/bookings/{b2['id']}/pay",
            json={"tracking_code": f"FIN2-{uid}", "payer_card_last4": "1905"},
            headers=client_h,
        )
        assert pay2.status_code == 200

        adm_list = client.get("/api/v1/admin/bookings?q=8842", headers=admin_h)
        assert adm_list.status_code == 200
        rows = adm_list.json()
        assert len(rows) == 1
        assert rows[0]["payer_card_last4"] == "8842"
        assert rows[0]["commission_amount"] == 10_000
        assert rows[0]["host_net_payout"] == 190_000

        # ۳. لغو b1 -> اعلان admin_refund_pending برای ادمین
        cancel_res = client.request(
            "DELETE",
            f"/api/v1/bookings/{b1['id']}",
            json={"reason": "تست اعلان ادمین", "refund_card": "6037991122334455"},
            headers=client_h,
        )
        assert cancel_res.status_code == 200

        # ۴. ثبت اتمام جلسه b2 -> اعلان admin_ready_for_settlement برای ادمین
        with SessionLocal() as db:
            s2 = db.get(TimeSlot, slot2["id"])
            assert s2 is not None
            s2.start_time = now - timedelta(hours=1)
            s2.end_time = now - timedelta(minutes=30)
            db.commit()
        comp_res = client.post(f"/api/v1/bookings/{b2['id']}/complete", headers=host_h)
        assert comp_res.status_code == 200

        with SessionLocal() as db:
            types = {
                n.type
                for n in db.query(Notification).filter(Notification.user_id == admin_id).all()
            }
        assert "admin_payment_received" in types
        assert "admin_refund_pending" in types
        assert "admin_ready_for_settlement" in types
    finally:
        with SessionLocal() as db:
            cfg = db.get(PlatformSettings, 1)
            if cfg:
                cfg.escrow_card_number = DEFAULT_ESCROW_CARD_NUMBER
                cfg.escrow_card_holder = DEFAULT_ESCROW_CARD_HOLDER
                db.add(cfg)
                db.commit()
        _cleanup_email(admin_email)


def test_bale_bot_admin_alert_discovery_and_test_endpoint(client, two_users, monkeypatch):
    """پوشش ارسال پیام بله در notify_all_admins، شناسایی خودکار Chat ID و اندپوینت تست ادمین."""
    from app.core.config import settings
    from app.services import notifications as notif_mod

    sent_calls: list[tuple[str, str]] = []

    class _FakeResp:
        def __init__(self, status_code: int, payload: dict):
            self.status_code = status_code
            self._payload = payload

        def raise_for_status(self):
            if self.status_code >= 400:
                raise RuntimeError("http error")

        def json(self):
            return self._payload

    def _fake_post(url: str, json: dict, timeout: float = 6.0):
        assert "/botTEST_TOKEN_123/sendMessage" in url
        sent_calls.append((str(json["chat_id"]), str(json["text"])))
        return _FakeResp(200, {"ok": True, "result": {"message_id": 1}})

    def _fake_get(url: str, params: dict | None = None, timeout: float = 6.0):
        assert "/botTEST_TOKEN_123/getUpdates" in url
        return _FakeResp(
            200,
            {
                "ok": True,
                "result": [
                    {
                        "update_id": 10,
                        "message": {
                            "chat": {
                                "id": 987654321,
                                "type": "private",
                                "first_name": "کسرا",
                                "last_name": "باقری",
                                "username": "kasra",
                            }
                        },
                    },
                    {
                        "update_id": 11,
                        "message": {
                            "chat": {
                                "id": -100112233,
                                "type": "group",
                                "title": "گروه مالی تایمینو",
                            }
                        },
                    },
                ],
            },
        )

    monkeypatch.setattr(notif_mod.httpx, "post", _fake_post)
    monkeypatch.setattr(notif_mod.httpx, "get", _fake_get)
    monkeypatch.setattr(settings, "BALE_BOT_TOKEN", "TEST_TOKEN_123")
    monkeypatch.setattr(settings, "BALE_ADMIN_CHAT_ID", "987654321,-100112233")

    uid = uuid.uuid4().hex[:8]
    admin_email = f"admin_bale_{uid}@example.com"
    admin_slug = f"admin-bale-{uid}"
    pw = "AdminBalePass123!"
    try:
        assert (
            client.post(
                "/api/v1/users",
                json={"email": admin_email, "full_name": "مدیر بله", "slug": admin_slug, "password": pw},
            ).status_code
            == 201
        )
        with SessionLocal() as db:
            adm = db.query(User).filter(User.email == admin_email).first()
            assert adm is not None
            adm.role = "admin"
            adm.is_email_verified = True
            db.commit()

        admin_token = client.post(
            "/api/v1/auth/login", json={"email": admin_email, "password": pw}
        ).json()["access_token"]
        admin_h = {"Authorization": f"Bearer {admin_token}"}

        # ۱. وضعیت اتصال بله در settings/payment
        st = client.get("/api/v1/admin/settings/payment", headers=admin_h)
        assert st.status_code == 200
        assert st.json()["bale_token_configured"] is True
        assert st.json()["bale_configured"] is True
        assert st.json()["bale_chat_ids_count"] == 2

        # ۲. شناسایی خودکار چت‌ها (کاربر عادی 403 می‌گیرد)
        assert client.get("/api/v1/admin/settings/bale/chats", headers=two_users["client_headers"]).status_code == 403
        chats_res = client.get("/api/v1/admin/settings/bale/chats", headers=admin_h)
        assert chats_res.status_code == 200
        chats = chats_res.json()["chats"]
        assert len(chats) == 2
        assert {c["chat_id"] for c in chats} == {"987654321", "-100112233"}

        # ۳. ارسال پیام تست به همه چت‌های تنظیم‌شده
        test_res = client.post("/api/v1/admin/settings/bale/test", json={}, headers=admin_h)
        assert test_res.status_code == 200
        assert test_res.json()["sent_count"] == 2
        assert len(sent_calls) == 2

        # ۴. فراخوانی مستقیم notify_all_admins -> ارسال پیام بله با لینک /admin
        sent_calls.clear()
        with SessionLocal() as db:
            notif_mod.notify_all_admins(
                db,
                None,
                title="[واریز جدید به حساب واسط] نوبت SP-99",
                message="مبلغ ۱۵۰,۰۰۰ تومان ثبت شد",
                email_subject="واریز جدید",
                email_body="مبلغ ۱۵۰,۰۰۰ تومان از کارت ****-7411 واریز شد.",
                notif_type="admin_payment_received",
            )
        assert len(sent_calls) == 2
        assert "💰" in sent_calls[0][1]
        assert "https://timeeno.ir/admin" in sent_calls[0][1]
    finally:
        _cleanup_email(admin_email)

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import uuid
from fastapi.testclient import TestClient

from app.db.session import SessionLocal
from app.main import app
from app.models.auth_security import AuditLog, OTPCode
from app.models.booking import Booking
from app.models.time_slot import TimeSlot
from app.models.user import User


def _create_admin_headers() -> tuple[dict[str, str], str]:
    uid = uuid.uuid4().hex[:8]
    email = f"admin_{uid}@example.com"
    slug = f"admin-{uid}"
    pw = "AdminPass123!"
    c = TestClient(app)
    r = c.post(
        "/api/v1/users",
        json={"email": email, "full_name": "مدیر سیستم", "slug": slug, "password": pw},
    )
    assert r.status_code == 201
    db = SessionLocal()
    try:
        u = db.query(User).filter(User.email == email).first()
        assert u is not None
        u.role = "admin"
        u.is_email_verified = True
        db.add(u)
        db.commit()
    finally:
        db.close()

    tok = c.post("/api/v1/auth/login", json={"email": email, "password": pw}).json()["access_token"]
    return {"Authorization": f"Bearer {tok}"}, email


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


def test_pending_booking_ttl_lazy_expiration_and_price_snapshot(client, two_users):
    slug = two_users["host"]["slug"]
    host_h = two_users["host_headers"]
    client_h = two_users["client_headers"]

    srv = client.post(
        f"/api/v1/users/{slug}/services",
        json={"title": "مشاوره قیمت ثابت", "duration_minutes": 30, "price": 400_000},
        headers=host_h,
    ).json()
    start = datetime.now(timezone.utc) + timedelta(days=4)
    slot = client.post(
        f"/api/v1/users/{slug}/slots",
        json={
            "service_id": srv["id"],
            "start_time": start.isoformat(),
            "end_time": (start + timedelta(minutes=30)).isoformat(),
        },
        headers=host_h,
    ).json()

    # ثبت رزرو پولی -> دریافت price_snapshot و مهلت expires_at
    b1 = client.post(
        "/api/v1/bookings",
        json={
            "slot_id": slot["id"],
            "service_id": srv["id"],
            "client_name": "مراجع ۱",
            "client_email": two_users["client"]["email"],
            "client_phone": "09123456789",
        },
        headers=client_h,
    )
    assert b1.status_code == 201
    b1_data = b1.json()
    assert b1_data["price_snapshot"] == 400_000
    assert b1_data["expires_at"] is not None

    # تغییر قیمت سرویس توسط متخصص نباید قیمت نوبت PENDING قبلی را تغییر دهد
    upd_srv = client.put(
        f"/api/v1/users/{slug}/services/{srv['id']}",
        json={"price": 900_000},
        headers=host_h,
    )
    assert upd_srv.status_code == 200

    # شبیه‌سازی انقضای مهلت ۱۵ دقیقه‌ای روی b1
    with SessionLocal() as db:
        db_b = db.get(Booking, b1_data["id"])
        assert db_b is not None
        db_b.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
        db.commit()

    # تلاش برای پرداخت رزرو منقضی -> 400 و آزاد شدن اسلات
    pay_expired = client.post(
        f"/api/v1/bookings/{b1_data['id']}/pay",
        json={"tracking_code": "EXP-1111"},
        headers=client_h,
    )
    assert pay_expired.status_code == 400

    # حالا اسلات دوباره آزاد شده و قابل رزرو با قیمت جدید است
    b2 = client.post(
        "/api/v1/bookings",
        json={
            "slot_id": slot["id"],
            "service_id": srv["id"],
            "client_name": "مراجع ۲",
            "client_email": two_users["client"]["email"],
            "client_phone": "09123456789",
        },
        headers=client_h,
    )
    assert b2.status_code == 201
    b2_id = b2.json()["id"]
    assert b2.json()["price_snapshot"] == 900_000

    # متخصص دوباره قیمت را به ۱,۲۰۰,۰۰۰ تغییر می‌دهد -> پرداخت باید با همان snapshot (۹۰۰,۰۰۰) ثبت شود
    assert (
        client.put(
            f"/api/v1/users/{slug}/services/{srv['id']}",
            json={"price": 1_200_000},
            headers=host_h,
        ).status_code
        == 200
    )
    paid = client.post(
        f"/api/v1/bookings/{b2_id}/pay",
        json={"tracking_code": "SNAP-9000", "payment_method": "CARD_TO_CARD"},
        headers=client_h,
    )
    assert paid.status_code == 200
    assert paid.json()["amount_paid"] == 900_000
    assert paid.json()["expires_at"] is None


def test_reschedule_complete_ics_and_admin_escrow_settlement(client, two_users):
    slug = two_users["host"]["slug"]
    host_h = two_users["host_headers"]
    client_h = two_users["client_headers"]
    admin_h, admin_email = _create_admin_headers()

    try:
        # کاربر عادی به مسیرهای /admin دسترسی ندارد -> 403
        assert client.get("/api/v1/admin/overview", headers=host_h).status_code == 403
        assert client.get("/api/v1/admin/bookings", headers=client_h).status_code == 403
        assert client.get("/api/v1/admin/overview", headers=admin_h).status_code == 200

        srv = client.post(
            f"/api/v1/users/{slug}/services",
            json={
                "title": "جلسه استراتژی کامل",
                "duration_minutes": 45,
                "price": 600_000,
                "meeting_link": "https://meet.google.com/phase3-room",
            },
            headers=host_h,
        ).json()

        now = datetime.now(timezone.utc)
        slot1 = client.post(
            f"/api/v1/users/{slug}/slots",
            json={
                "service_id": srv["id"],
                "start_time": (now + timedelta(days=3)).isoformat(),
                "end_time": (now + timedelta(days=3, minutes=45)).isoformat(),
            },
            headers=host_h,
        ).json()
        slot2 = client.post(
            f"/api/v1/users/{slug}/slots",
            json={
                "service_id": srv["id"],
                "start_time": (now + timedelta(days=4)).isoformat(),
                "end_time": (now + timedelta(days=4, minutes=45)).isoformat(),
            },
            headers=host_h,
        ).json()

        # رزرو + پرداخت
        b = client.post(
            "/api/v1/bookings",
            json={
                "slot_id": slot1["id"],
                "service_id": srv["id"],
                "client_name": "مراجع تست",
                "client_email": two_users["client"]["email"],
                "client_phone": "09123456789",
            },
            headers=client_h,
        ).json()
        b_id = b["id"]

        pay = client.post(
            f"/api/v1/bookings/{b_id}/pay",
            json={"tracking_code": "ESC-6001"},
            headers=client_h,
        )
        assert pay.status_code == 200
        assert pay.json()["payment_status"] == "PAID_HELD"

        # جابه‌جایی زمان نوبت (Reschedule) از slot1 به slot2
        resched = client.post(
            f"/api/v1/bookings/{b_id}/reschedule",
            json={"new_slot_id": slot2["id"]},
            headers=client_h,
        )
        assert resched.status_code == 200
        assert resched.json()["slot_id"] == slot2["id"]
        assert resched.json()["rescheduled_count"] == 1

        # دانلود فایل تقویم .ics برای مراجع مجاز و برای ادمین غیرمرتبط رد می‌شود
        ics = client.get(f"/api/v1/bookings/{b_id}/calendar.ics", headers=client_h)
        assert ics.status_code == 200
        assert "text/calendar" in ics.headers.get("content-type", "")
        assert "BEGIN:VCALENDAR" in ics.text and f"SP-{b_id}" in ics.text
        assert client.get(f"/api/v1/bookings/{b_id}/calendar.ics", headers=admin_h).status_code == 403

        # ثبت انجام جلسه پیش از فرا رسیدن زمان -> 400
        early_done = client.post(f"/api/v1/bookings/{b_id}/complete", headers=host_h)
        assert early_done.status_code == 400

        # انتقال زمان اسلات به گذشته و ثبت اتمام جلسه توسط متخصص -> COMPLETED
        with SessionLocal() as db:
            s2 = db.get(TimeSlot, slot2["id"])
            assert s2 is not None
            s2.start_time = now - timedelta(hours=2)
            s2.end_time = now - timedelta(hours=1, minutes=15)
            db.commit()

        assert client.post(f"/api/v1/bookings/{b_id}/complete", headers=client_h).status_code == 403
        done = client.post(f"/api/v1/bookings/{b_id}/complete", headers=host_h)
        assert done.status_code == 200
        assert done.json()["status"] == "COMPLETED"
        assert done.json()["completed_at"] is not None

        # آزادسازی وجه امانی توسط ادمین (PAID_HELD -> RELEASED)
        rel = client.post(
            f"/api/v1/admin/bookings/{b_id}/release",
            json={"settlement_reference": "PAYOUT-2026-01"},
            headers=admin_h,
        )
        assert rel.status_code == 200
        assert rel.json()["payment_status"] == "RELEASED"
        assert rel.json()["settlement_reference"] == "PAYOUT-2026-01"

        # ساخت نوبت دوم روی slot1 (آزاد شده بعد از reschedule)، پرداخت، لغو با علت و کارت عودت، و تسویه عودت توسط ادمین
        b_ref = client.post(
            "/api/v1/bookings",
            json={
                "slot_id": slot1["id"],
                "service_id": srv["id"],
                "client_name": "مراجع عودت",
                "client_email": two_users["client"]["email"],
                "client_phone": "09123456789",
            },
            headers=client_h,
        ).json()
        assert (
            client.post(
                f"/api/v1/bookings/{b_ref['id']}/pay",
                json={"tracking_code": "ESC-6002"},
                headers=client_h,
            ).status_code
            == 200
        )
        cancel_res = client.request(
            "DELETE",
            f"/api/v1/bookings/{b_ref['id']}",
            json={"reason": "تغییر برنامه کاری", "refund_card": "6037997511223344"},
            headers=client_h,
        )
        assert cancel_res.status_code == 200
        assert cancel_res.json()["payment_status"] == "REFUND_PENDING"

        # محرمانگی شماره کارت عودت مراجع: میزبان نباید آن را ببیند، ولی مراجع و ادمین می‌بینند
        host_bookings_view = client.get("/api/v1/bookings/host", headers=host_h).json()
        b_ref_host = next(x for x in host_bookings_view if x["id"] == b_ref["id"])
        assert b_ref_host["client_refund_card"] is None

        client_bookings_view = client.get("/api/v1/bookings/mine", headers=client_h).json()
        b_ref_client = next(x for x in client_bookings_view if x["id"] == b_ref["id"])
        assert b_ref_client["client_refund_card"] == "6037-9975-1122-3344"

        # حذف خدمتی که حتی فقط سابقه رزرو لغوشده/عودتی دارد باید مسدود شود (حفظ تاریخچه مالی)
        assert client.delete(f"/api/v1/users/{slug}/services/{srv['id']}", headers=host_h).status_code == 400

        ref_done = client.post(
            f"/api/v1/admin/bookings/{b_ref['id']}/refund",
            json={"settlement_reference": "REFUND-2026-09"},
            headers=admin_h,
        )
        assert ref_done.status_code == 200
        assert ref_done.json()["payment_status"] == "REFUNDED"

        # بررسی ثبت وقایع در لاگ ممیزی ادمین
        logs = client.get("/api/v1/admin/audit-logs", headers=admin_h)
        assert logs.status_code == 200
        actions = {row["action"] for row in logs.json()}
        assert "admin.escrow_released" in actions
        assert "admin.refund_completed" in actions

        # غیرفعال کردن خدمت و بررسی include_inactive برای مالک
        pause_srv = client.put(
            f"/api/v1/users/{slug}/services/{srv['id']}",
            json={"is_active": False},
            headers=host_h,
        )
        assert pause_srv.status_code == 200
        assert client.get(f"/api/v1/users/{slug}/services").json() == []
        assert (
            client.get(f"/api/v1/users/{slug}/services?include_inactive=true").status_code == 403
        )
        owner_all = client.get(
            f"/api/v1/users/{slug}/services?include_inactive=true", headers=host_h
        )
        assert owner_all.status_code == 200
        assert len(owner_all.json()) == 1
    finally:
        _cleanup_email(admin_email)


def test_real_multithreaded_double_booking_prevented(client, two_users):
    """تست همزمانی واقعی با ۵ ترد موازی روی یک اسلات در PostgreSQL (دقیقاً ۱ موفق و ۴ خطای 409)."""
    slug = two_users["host"]["slug"]
    host_h = two_users["host_headers"]
    client_h = two_users["client_headers"]

    srv = client.post(
        f"/api/v1/users/{slug}/services",
        json={"title": "تست همزمانی واقعی", "duration_minutes": 30, "price": 0},
        headers=host_h,
    ).json()
    start = datetime.now(timezone.utc) + timedelta(days=9)
    slot = client.post(
        f"/api/v1/users/{slug}/slots",
        json={
            "service_id": srv["id"],
            "start_time": start.isoformat(),
            "end_time": (start + timedelta(minutes=30)).isoformat(),
        },
        headers=host_h,
    ).json()

    payload = {
        "slot_id": slot["id"],
        "service_id": srv["id"],
        "client_name": "مراجع موازی",
        "client_email": two_users["client"]["email"],
        "client_phone": "09123456789",
    }

    def attempt_book(_idx: int) -> int:
        local_client = TestClient(app)
        res = local_client.post("/api/v1/bookings", json=payload, headers=client_h)
        return res.status_code

    with ThreadPoolExecutor(max_workers=5) as pool:
        statuses = list(pool.map(attempt_book, range(5)))

    assert statuses.count(201) == 1
    assert statuses.count(409) == 4

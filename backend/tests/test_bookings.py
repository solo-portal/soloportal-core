from datetime import datetime, timedelta, timezone
import uuid
import pytest

from app.db.session import SessionLocal
from app.models.user import User


def test_booking_auth_conflict_and_soft_cancel_history(client, two_users):
    slug = two_users["host"]["slug"]
    host_h = two_users["host_headers"]
    client_h = two_users["client_headers"]

    srv = client.post(
        f"/api/v1/users/{slug}/services",
        json={
            "title": "مشاوره استراتژی",
            "duration_minutes": 45,
            "price": 800000,
            "meeting_link": "https://meet.google.com/abc-defg-hij",
        },
        headers=host_h,
    ).json()
    srv_id = srv["id"]

    start = datetime.now(timezone.utc) + timedelta(days=7)
    slot = client.post(
        f"/api/v1/users/{slug}/slots",
        json={
            "service_id": srv_id,
            "start_time": start.isoformat(),
            "end_time": (start + timedelta(minutes=45)).isoformat(),
        },
        headers=host_h,
    ).json()
    slot_id = slot["id"]

    payload = {
        "slot_id": slot_id,
        "service_id": srv_id,
        "client_name": two_users["client"]["full_name"],
        "client_email": two_users["client"]["email"],
        "client_phone": "09123456789",
        "notes": "بررسی معماری پروژه",
    }

    # ۱. بدون احراز هویت -> رد می‌شود
    unauth = client.post("/api/v1/bookings", json=payload)
    assert unauth.status_code in (401, 403)

    # ۱.5 شماره موبایل نامعتبر رد می‌شود -> 422 و ارقام فارسی نرمالایز می‌شوند
    bad_phone = client.post(
        "/api/v1/bookings",
        json={**payload, "client_phone": "12345"},
        headers=client_h,
    )
    assert bad_phone.status_code == 422

    # ۲. خود فریلنسر نمی‌تواند اسلات خودش را رزرو کند
    self_book = client.post("/api/v1/bookings", json=payload, headers=host_h)
    assert self_book.status_code == 400

    # ۳. رزرو موفق توسط مراجع احراز هویت شده (با تبدیل خودکار ارقام فارسی شماره موبایل)
    persian_payload = {**payload, "client_phone": "۰۹۱۲۳۴۵۶۷۸۹"}
    b1 = client.post("/api/v1/bookings", json=persian_payload, headers=client_h)
    assert b1.status_code == 201
    b1_id = b1.json()["id"]
    assert b1.json()["client_phone"] == "09123456789"
    assert b1.json()["status"] == "CONFIRMED"
    assert b1.json()["payment_status"] == "PENDING"
    # تا قبل از پرداخت، لینک جلسه محرمانه می‌ماند
    assert b1.json()["meeting_link"] is None

    # تا قبل از پرداخت، درآمد واقعی صفر است
    pre_pay_stats = client.get("/api/v1/bookings/host/stats", headers=host_h).json()
    assert pre_pay_stats["total_revenue"] == 0

    # کد پیگیری کوتاه‌تر از ۴ کاراکتر باید با 422 رد شود
    bad_pay = client.post(
        f"/api/v1/bookings/{b1_id}/pay",
        json={"tracking_code": "123", "payment_method": "CARD_TO_CARD"},
        headers=client_h,
    )
    assert bad_pay.status_code == 422

    # پرداخت کارت‌به‌کارت امانی (Escrow) با کد پیگیری فارسی -> تبدیل به انگلیسی و وضعیت PAID_HELD
    paid = client.post(
        f"/api/v1/bookings/{b1_id}/pay",
        json={"tracking_code": "۹۸۷۶۵۴", "payment_method": "CARD_TO_CARD"},
        headers=client_h,
    )
    assert paid.status_code == 200
    assert paid.json()["payment_status"] == "PAID_HELD"
    assert paid.json()["tracking_code"] == "987654"
    assert paid.json()["payment_method"] == "CARD_TO_CARD"
    assert paid.json()["amount_paid"] == 800000
    assert paid.json()["meeting_link"] == "https://meet.google.com/abc-defg-hij"

    # ویرایش لینک جلسه توسط میزبان
    patched_link = client.patch(
        f"/api/v1/bookings/{b1_id}/meeting-link",
        json={"meeting_link": "https://skyroom.online/ch/soloportal/room1"},
        headers=host_h,
    )
    assert patched_link.status_code == 200
    assert patched_link.json()["meeting_link"] == "https://skyroom.online/ch/soloportal/room1"

    # ۴. جلوگیری از رزرو دوگانه (409 Conflict)
    dup = client.post("/api/v1/bookings", json=payload, headers=client_h)
    assert dup.status_code == 409

    # ۵. بررسی آمار و لیست رزروهای دریافتی فریلنسر
    stats = client.get("/api/v1/bookings/host/stats", headers=host_h).json()
    assert stats["total_bookings"] == 1
    assert stats["total_revenue"] == 800000
    assert stats["platform_fee"] == 40000
    assert stats["net_revenue"] == 760000
    assert stats["active_clients"] == 1

    # ۶. لغو یک‌طرفه فوری توسط میزبان (۰٪ جریمه / ۱۰۰٪ عودت) -> CANCELLED، REFUND_PENDING و آزاد شدن اسلات
    cancel_res = client.delete(f"/api/v1/bookings/{b1_id}", headers=host_h)
    assert cancel_res.status_code == 200
    assert cancel_res.json()["status"] == "CANCELLED"
    assert cancel_res.json()["payment_status"] == "REFUND_PENDING"
    assert cancel_res.json()["penalty_amount"] == 0
    assert cancel_res.json()["refund_amount"] == 800000

    # حذف دستی اسلاتی که سابقه رزرو لغوشده دارد باید رد شود (حفظ تاریخچه) -> 400
    del_slot_with_hist = client.delete(f"/api/v1/users/{slug}/slots/{slot['id']}", headers=host_h)
    assert del_slot_with_hist.status_code == 400

    # لغو مجدد همان رزرو -> 400
    double_cancel = client.delete(f"/api/v1/bookings/{b1_id}", headers=host_h)
    assert double_cancel.status_code == 400

    # ۷. رزرو مجدد همان اسلات آزادشده -> 201
    b2 = client.post("/api/v1/bookings", json=payload, headers=client_h)
    assert b2.status_code == 201
    b2_id = b2.json()["id"]

    # بررسی وجود هر دو رکورد CANCELLED و CONFIRMED در تاریخچه فریلنسر
    history = client.get("/api/v1/bookings/host", headers=host_h).json()
    statuses = {item["id"]: item["status"] for item in history}
    assert statuses.get(b1_id) == "CANCELLED"
    assert statuses.get(b2_id) == "CONFIRMED"

    # رزرو تاییدشده آینده قابل حذف از تاریخچه نیست، اما رزرو لغوشده فقط از نمای همان کاربر پنهان می‌شود
    del_confirmed = client.delete(f"/api/v1/bookings/{b2_id}/history", headers=client_h)
    assert del_confirmed.status_code == 400

    del_cancelled = client.delete(f"/api/v1/bookings/{b1_id}/history", headers=client_h)
    assert del_cancelled.status_code == 200

    mine_after = client.get("/api/v1/bookings/mine", headers=client_h).json()
    assert all(item["id"] != b1_id for item in mine_after)
    # تاریخچه میزبان همچنان دست‌نخورده باقی می‌ماند
    host_after = client.get("/api/v1/bookings/host", headers=host_h).json()
    assert any(item["id"] == b1_id for item in host_after)

    # بررسی اعلان‌های ثبت‌شده برای میزبان و مراجع
    host_notifs = client.get("/api/v1/notifications", headers=host_h)
    assert host_notifs.status_code == 200
    assert host_notifs.json()["unread_count"] >= 1
    mark_all = client.post("/api/v1/notifications/read-all", headers=host_h)
    assert mark_all.status_code == 200
    host_notifs_after = client.get("/api/v1/notifications", headers=host_h).json()
    assert host_notifs_after["unread_count"] == 0


@pytest.fixture()
def stranger_user(client):
    """ایجاد کاربر ثالث موقت برای تست کنترل دسترسی و پاکسازی خودکار پس از تست."""
    stranger_email = f"stranger_{uuid.uuid4().hex[:8]}@example.com"
    stranger_slug = f"stranger-{uuid.uuid4().hex[:8]}"
    reg = client.post(
        "/api/v1/users",
        json={
            "email": stranger_email,
            "full_name": "کاربر ثالث",
            "slug": stranger_slug,
            "password": "StrongPassword123!",
        },
    )
    assert reg.status_code == 201
    login = client.post(
        "/api/v1/auth/login",
        json={"email": stranger_email, "password": "StrongPassword123!"},
    )
    assert login.status_code == 200
    yield {"Authorization": f"Bearer {login.json()['access_token']}"}
    db = SessionLocal()
    try:
        u = db.query(User).filter(User.email == stranger_email).first()
        if u:
            db.delete(u)
        db.commit()
    finally:
        db.close()


def test_unauthorized_third_party_and_pay_cancel(client, two_users, stranger_user):
    slug = two_users["host"]["slug"]
    host_h = two_users["host_headers"]
    client_h = two_users["client_headers"]
    stranger_h = stranger_user

    # تعریف خدمت پولی و بازه زمانی توسط میزبان
    srv = client.post(
        f"/api/v1/users/{slug}/services",
        json={"title": "مشاوره تخصصی", "duration_minutes": 30, "price": 500000},
        headers=host_h,
    ).json()
    start = datetime.now(timezone.utc) + timedelta(days=10)
    slot = client.post(
        f"/api/v1/users/{slug}/slots",
        json={
            "service_id": srv["id"],
            "start_time": start.isoformat(),
            "end_time": (start + timedelta(minutes=30)).isoformat(),
        },
        headers=host_h,
    ).json()

    # رزرو توسط مراجع
    booking = client.post(
        "/api/v1/bookings",
        json={
            "slot_id": slot["id"],
            "service_id": srv["id"],
            "client_name": two_users["client"]["full_name"],
            "client_email": two_users["client"]["email"],
            "client_phone": "09120001122",
        },
        headers=client_h,
    )
    assert booking.status_code == 201
    b_id = booking.json()["id"]
    assert booking.json()["payment_status"] == "PENDING"

    # کاربر ثالث نباید بتواند روی رزرو یا اعلان‌های دیگران تغییری ایجاد کند
    assert client.delete(f"/api/v1/bookings/{b_id}", headers=stranger_h).status_code == 403
    assert client.post(f"/api/v1/bookings/{b_id}/pay", headers=stranger_h).status_code == 403
    assert (
        client.patch(
            f"/api/v1/bookings/{b_id}/meeting-link",
            json={"meeting_link": "https://meet.google.com/fake"},
            headers=stranger_h,
        ).status_code
        == 403
    )
    assert client.delete(f"/api/v1/bookings/{b_id}/history", headers=stranger_h).status_code == 403

    host_notifs = client.get("/api/v1/notifications", headers=host_h).json()["items"]
    assert len(host_notifs) >= 1
    notif_id = host_notifs[0]["id"]
    assert client.patch(f"/api/v1/notifications/{notif_id}/read", headers=stranger_h).status_code == 404

    # انصراف از پرداخت در درگاه آزمایشی -> لغو فوری و آزاد شدن اسلات
    abort_pay = client.post(f"/api/v1/bookings/{b_id}/pay/cancel", headers=client_h)
    assert abort_pay.status_code == 200
    assert abort_pay.json()["status"] == "CANCELLED"

    # رزرو مجدد (پرداخت‌نشده) -> لینک جلسه قبل از پرداخت افشا نمی‌شود و ثبت امتیاز هم رد می‌شود
    rebook = client.post(
        "/api/v1/bookings",
        json={
            "slot_id": slot["id"],
            "service_id": srv["id"],
            "client_name": two_users["client"]["full_name"],
            "client_email": two_users["client"]["email"],
            "client_phone": "09120001122",
        },
        headers=client_h,
    )
    assert rebook.status_code == 201
    rebook_id = rebook.json()["id"]
    assert rebook.json()["meeting_link"] is None

    # حذف خدمتی که رزرو فعال دارد باید با 400 رد شود
    del_srv = client.delete(f"/api/v1/users/{slug}/services/{srv['id']}", headers=host_h)
    assert del_srv.status_code == 400

    # ثبت نظر روی رزرو پرداخت‌نشده باید با 400 رد شود
    unpaid_rev = client.post(
        f"/api/v1/bookings/{rebook_id}/review",
        json={"rating": 5, "comment": "زودهنگام"},
        headers=client_h,
    )
    assert unpaid_rev.status_code == 400

    # پس از پرداخت موفق، ثبت نظر برای مراجع مجاز و برای شخص ثالث ممنوع است
    paid_rebook = client.post(
        f"/api/v1/bookings/{rebook_id}/pay",
        json={"tracking_code": "778899", "payment_method": "CARD_TO_CARD"},
        headers=client_h,
    )
    assert paid_rebook.status_code == 200
    assert paid_rebook.json()["payment_status"] == "PAID_HELD"
    assert paid_rebook.json()["tracking_code"] == "778899"

    # ثبت نظر پیش از فرا رسیدن زمان جلسه باید با 400 رد شود
    early_rev = client.post(
        f"/api/v1/bookings/{rebook_id}/review",
        json={"rating": 5, "comment": "زودهنگام"},
        headers=client_h,
    )
    assert early_rev.status_code == 400

    # انتقال زمان جلسه به گذشته برای ثبت امتیاز پس از برگزاری
    from app.db.session import SessionLocal
    from app.models.time_slot import TimeSlot

    with SessionLocal() as db:
        db_slot = db.get(TimeSlot, slot["id"])
        assert db_slot is not None
        now_utc = datetime.now(timezone.utc)
        db_slot.start_time = now_utc - timedelta(hours=2)
        db_slot.end_time = now_utc - timedelta(hours=1)
        db.commit()

    # ثبت امتیاز و نظر برای رزرو و بررسی جلوگیری از ثبت نظر تکراری یا توسط شخص ثالث
    assert (
        client.post(
            f"/api/v1/bookings/{rebook_id}/review",
            json={"rating": 5, "comment": "عالی بود"},
            headers=stranger_h,
        ).status_code
        == 403
    )
    rev = client.post(
        f"/api/v1/bookings/{rebook_id}/review",
        json={"rating": 5, "comment": "مشاوره بسیار دقیق و کاربردی بود"},
        headers=client_h,
    )
    assert rev.status_code == 201
    assert rev.json()["rating"] == 5

    dup_rev = client.post(
        f"/api/v1/bookings/{rebook_id}/review",
        json={"rating": 4, "comment": "تکراری"},
        headers=client_h,
    )
    assert dup_rev.status_code == 400

    summary = client.get(f"/api/v1/users/{slug}/reviews")
    assert summary.status_code == 200
    assert summary.json()["total_reviews"] == 1
    assert summary.json()["average_rating"] == 5.0


def test_escrow_duplicate_tracking_and_client_tiered_penalties(client, two_users):
    from app.db.session import SessionLocal
    from app.models.time_slot import TimeSlot

    host_h = two_users["host_headers"]
    client_h = two_users["client_headers"]
    slug = two_users["host"]["slug"]

    srv = client.post(
        f"/api/v1/users/{slug}/services",
        json={"title": "مشاوره مالی امانی", "duration_minutes": 60, "price": 1_000_000},
        headers=host_h,
    ).json()

    now = datetime.now(timezone.utc)
    slot_far = client.post(
        f"/api/v1/users/{slug}/slots",
        json={
            "service_id": srv["id"],
            "start_time": (now + timedelta(hours=48)).isoformat(),
            "end_time": (now + timedelta(hours=49)).isoformat(),
        },
        headers=host_h,
    ).json()
    slot_near = client.post(
        f"/api/v1/users/{slug}/slots",
        json={
            "service_id": srv["id"],
            "start_time": (now + timedelta(hours=6)).isoformat(),
            "end_time": (now + timedelta(hours=7)).isoformat(),
        },
        headers=host_h,
    ).json()

    b_far = client.post(
        "/api/v1/bookings",
        json={
            "slot_id": slot_far["id"],
            "service_id": srv["id"],
            "client_name": "مراجع تست",
            "client_email": two_users["client"]["email"],
            "client_phone": "09120001122",
        },
        headers=client_h,
    ).json()
    b_near = client.post(
        "/api/v1/bookings",
        json={
            "slot_id": slot_near["id"],
            "service_id": srv["id"],
            "client_name": "مراجع تست",
            "client_email": two_users["client"]["email"],
            "client_phone": "09120001122",
        },
        headers=client_h,
    ).json()

    # پرداخت اول با کد پیگیری معتبر -> PAID_HELD
    pay1 = client.post(
        f"/api/v1/bookings/{b_far['id']}/pay",
        json={"tracking_code": "TRK-112233", "payment_method": "CARD_TO_CARD"},
        headers=client_h,
    )
    assert pay1.status_code == 200
    assert pay1.json()["payment_status"] == "PAID_HELD"

    # تکرار همان کد پیگیری برای رزرو دیگر -> 400
    dup_pay = client.post(
        f"/api/v1/bookings/{b_near['id']}/pay",
        json={"tracking_code": "TRK-112233", "payment_method": "CARD_TO_CARD"},
        headers=client_h,
    )
    assert dup_pay.status_code == 400

    # پرداخت دوم با کد پیگیری جدید -> PAID_HELD
    pay2 = client.post(
        f"/api/v1/bookings/{b_near['id']}/pay",
        json={"tracking_code": "TRK-445566", "payment_method": "CARD_TO_CARD"},
        headers=client_h,
    )
    assert pay2.status_code == 200

    # ۱) لغو در مهلت ۶ ساعته پس از رزرو با بیش از ۲۴ ساعت تا جلسه -> ۰٪ جریمه و ۱۰۰٪ عودت (۱٬۰۰۰٬۰۰۰)
    cancel_grace = client.delete(f"/api/v1/bookings/{b_far['id']}", headers=client_h)
    assert cancel_grace.status_code == 200
    assert cancel_grace.json()["status"] == "CANCELLED"
    assert cancel_grace.json()["payment_status"] == "REFUND_PENDING"
    assert cancel_grace.json()["penalty_amount"] == 0
    assert cancel_grace.json()["refund_amount"] == 1_000_000

    # ۲) لغو پس از گذشت ۶ ساعت از رزرو با بیش از ۲۴ ساعت تا جلسه -> ۱۰٪ جریمه (۱۰۰٬۰۰۰) و ۹۰٪ عودت (۹۰۰٬۰۰۰)
    slot_far_old = client.post(
        f"/api/v1/users/{slug}/slots",
        json={
            "service_id": srv["id"],
            "start_time": (now + timedelta(hours=54)).isoformat(),
            "end_time": (now + timedelta(hours=55)).isoformat(),
        },
        headers=host_h,
    ).json()
    b_far_old = client.post(
        "/api/v1/bookings",
        json={
            "slot_id": slot_far_old["id"],
            "service_id": srv["id"],
            "client_name": "مراجع تست",
            "client_email": two_users["client"]["email"],
            "client_phone": "09120001122",
        },
        headers=client_h,
    ).json()
    assert (
        client.post(
            f"/api/v1/bookings/{b_far_old['id']}/pay",
            json={"tracking_code": "TRK-334455", "payment_method": "CARD_TO_CARD"},
            headers=client_h,
        ).status_code
        == 200
    )
    with SessionLocal() as db:
        from app.models.booking import Booking as BookingModel

        row_old = db.get(BookingModel, b_far_old["id"])
        assert row_old is not None
        row_old.created_at = now - timedelta(hours=7)
        db.commit()

    cancel_far_after_6h = client.delete(
        f"/api/v1/bookings/{b_far_old['id']}", headers=client_h
    )
    assert cancel_far_after_6h.status_code == 200
    assert cancel_far_after_6h.json()["status"] == "CANCELLED"
    assert cancel_far_after_6h.json()["payment_status"] == "REFUND_PENDING"
    assert cancel_far_after_6h.json()["penalty_amount"] == 100_000
    assert cancel_far_after_6h.json()["refund_amount"] == 900_000

    # ۳) لغو کمتر از ۲۴ ساعت تا جلسه (حتی داخل ۶ ساعت اول پس از رزرو) -> ۲۵٪ جریمه (۲۵۰٬۰۰۰) و ۷۵٪ عودت (۷۵۰٬۰۰۰)
    cancel_near = client.delete(f"/api/v1/bookings/{b_near['id']}", headers=client_h)
    assert cancel_near.status_code == 200
    assert cancel_near.json()["status"] == "CANCELLED"
    assert cancel_near.json()["payment_status"] == "REFUND_PENDING"
    assert cancel_near.json()["penalty_amount"] == 250_000
    assert cancel_near.json()["refund_amount"] == 750_000

    # نوبت پرداخت‌شده‌ای که زمانش گذشته: لغو رد می‌شود (400)، حذف از تاریخچه مراجع مجاز است (200) و درآمد میزبان حفظ می‌شود
    slot_past = client.post(
        f"/api/v1/users/{slug}/slots",
        json={
            "service_id": srv["id"],
            "start_time": (now + timedelta(hours=72)).isoformat(),
            "end_time": (now + timedelta(hours=73)).isoformat(),
        },
        headers=host_h,
    ).json()
    b_past = client.post(
        "/api/v1/bookings",
        json={
            "slot_id": slot_past["id"],
            "service_id": srv["id"],
            "client_name": "مراجع تست",
            "client_email": two_users["client"]["email"],
            "client_phone": "09120001122",
        },
        headers=client_h,
    ).json()
    assert (
        client.post(
            f"/api/v1/bookings/{b_past['id']}/pay",
            json={"tracking_code": "TRK-998877", "payment_method": "CARD_TO_CARD"},
            headers=client_h,
        ).status_code
        == 200
    )
    with SessionLocal() as db:
        db_slot = db.get(TimeSlot, slot_past["id"])
        assert db_slot is not None
        db_slot.start_time = now - timedelta(hours=2)
        db_slot.end_time = now - timedelta(hours=1)
        db.commit()

    assert client.delete(f"/api/v1/bookings/{b_past['id']}", headers=client_h).status_code == 400
    assert client.delete(f"/api/v1/bookings/{b_past['id']}/history", headers=client_h).status_code == 200
    host_stats = client.get("/api/v1/bookings/host/stats", headers=host_h).json()
    assert host_stats["total_revenue"] == 1_000_000

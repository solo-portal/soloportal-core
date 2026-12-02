from datetime import datetime, timedelta, timezone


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

    # ۲. خود فریلنسر نمی‌تواند اسلات خودش را رزرو کند
    self_book = client.post("/api/v1/bookings", json=payload, headers=host_h)
    assert self_book.status_code == 400

    # ۳. رزرو موفق توسط مراجع احراز هویت شده
    b1 = client.post("/api/v1/bookings", json=payload, headers=client_h)
    assert b1.status_code == 201
    b1_id = b1.json()["id"]
    assert b1.json()["status"] == "CONFIRMED"
    assert b1.json()["meeting_link"] == "https://meet.google.com/abc-defg-hij"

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
    assert stats["active_clients"] == 1

    # ۶. درخواست لغو دو مرحله‌ای با قابلیت بازگشت تا قبل از تایید طرف مقابل
    req_cancel = client.delete(f"/api/v1/bookings/{b1_id}", headers=host_h)
    assert req_cancel.status_code == 200
    assert req_cancel.json()["status"] == "CANCEL_PENDING_CLIENT"

    # تا قبل از تایید طرف مقابل، بازه هنوز آزاد نشده و قابل رزرو نیست
    still_locked = client.post("/api/v1/bookings", json=payload, headers=client_h)
    assert still_locked.status_code == 409

    # بازگشت از لغو (انصراف) -> برگشت به CONFIRMED
    withdraw = client.post(f"/api/v1/bookings/{b1_id}/cancel/withdraw", headers=host_h)
    assert withdraw.status_code == 200
    assert withdraw.json()["status"] == "CONFIRMED"

    # ثبت مجدد درخواست لغو و تایید نهایی توسط طرف مقابل (مراجع)
    req_cancel_again = client.delete(f"/api/v1/bookings/{b1_id}", headers=host_h)
    assert req_cancel_again.status_code == 200
    assert req_cancel_again.json()["status"] == "CANCEL_PENDING_CLIENT"

    # خود درخواست‌دهنده (میزبان) نمی‌تواند درخواست خودش را تایید نهایی کند -> 403
    self_approve = client.post(f"/api/v1/bookings/{b1_id}/cancel/approve", headers=host_h)
    assert self_approve.status_code == 403

    # تایید نهایی توسط طرف مقابل (مراجع) -> CANCELLED و آزاد شدن اسلات
    approve = client.post(f"/api/v1/bookings/{b1_id}/cancel/approve", headers=client_h)
    assert approve.status_code == 200
    assert approve.json()["status"] == "CANCELLED"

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

    # رزرو تاییدشده قابل حذف از تاریخچه نیست، اما رزرو لغوشده پاک می‌شود
    del_confirmed = client.delete(f"/api/v1/bookings/{b2_id}/history", headers=client_h)
    assert del_confirmed.status_code == 400

    del_cancelled = client.delete(f"/api/v1/bookings/{b1_id}/history", headers=client_h)
    assert del_cancelled.status_code == 200

    mine_after = client.get("/api/v1/bookings/mine", headers=client_h).json()
    assert all(item["id"] != b1_id for item in mine_after)

    # بررسی اعلان‌های ثبت‌شده برای میزبان و مراجع
    host_notifs = client.get("/api/v1/notifications", headers=host_h)
    assert host_notifs.status_code == 200
    assert host_notifs.json()["unread_count"] >= 1
    mark_all = client.post("/api/v1/notifications/read-all", headers=host_h)
    assert mark_all.status_code == 200
    host_notifs_after = client.get("/api/v1/notifications", headers=host_h).json()
    assert host_notifs_after["unread_count"] == 0

from datetime import datetime, timedelta, timezone


def test_service_crud_and_permissions(client, two_users):
    slug = two_users["host"]["slug"]
    host_h = two_users["host_headers"]
    client_h = two_users["client_headers"]

    # کاربر غیرمجاز نمی‌تواند برای فریلنسر سرویس بسازد
    forbidden = client.post(
        f"/api/v1/users/{slug}/services",
        json={"title": "غیرمجاز", "duration_minutes": 30, "price": 100000},
        headers=client_h,
    )
    assert forbidden.status_code == 403

    # تعرفه بیش از سقف مجاز -> 422
    too_high_price = client.post(
        f"/api/v1/users/{slug}/services",
        json={"title": "بیش از سقف", "duration_minutes": 30, "price": 2_500_000_000},
        headers=host_h,
    )
    assert too_high_price.status_code == 422

    # ایجاد سرویس توسط خود فریلنسر
    created = client.post(
        f"/api/v1/users/{slug}/services",
        json={"title": "مشاوره بک‌اند", "duration_minutes": 45, "price": 500000},
        headers=host_h,
    )
    assert created.status_code == 201
    srv_id = created.json()["id"]

    # ویرایش سرویس
    updated = client.put(
        f"/api/v1/users/{slug}/services/{srv_id}",
        json={"price": 750000},
        headers=host_h,
    )
    assert updated.status_code == 200
    assert updated.json()["price"] == 750000

    # حذف سرویس
    deleted = client.delete(f"/api/v1/users/{slug}/services/{srv_id}", headers=host_h)
    assert deleted.status_code == 200


def test_slot_duration_match_and_overlap_validation(client, two_users):
    slug = two_users["host"]["slug"]
    host_h = two_users["host_headers"]

    srv = client.post(
        f"/api/v1/users/{slug}/services",
        json={"title": "جلسه ۳۰ دقیقه‌ای", "duration_minutes": 30, "price": 300000},
        headers=host_h,
    ).json()
    srv_id = srv["id"]

    base = datetime.now(timezone.utc) + timedelta(days=5)

    # مدت‌زمان ناهماهنگ با سرویس (۶۰ دقیقه برای سرویس ۳۰ دقیقه‌ای) -> 400
    mismatch = client.post(
        f"/api/v1/users/{slug}/slots",
        json={
            "service_id": srv_id,
            "start_time": base.isoformat(),
            "end_time": (base + timedelta(minutes=60)).isoformat(),
        },
        headers=host_h,
    )
    assert mismatch.status_code == 400

    # اسلات معتبر ۳۰ دقیقه‌ای -> 201
    valid = client.post(
        f"/api/v1/users/{slug}/slots",
        json={
            "service_id": srv_id,
            "start_time": base.isoformat(),
            "end_time": (base + timedelta(minutes=30)).isoformat(),
        },
        headers=host_h,
    )
    assert valid.status_code == 201
    slot_id = valid.json()["id"]

    # اسلات هم‌پوشان -> 400
    overlap = client.post(
        f"/api/v1/users/{slug}/slots",
        json={
            "service_id": srv_id,
            "start_time": (base + timedelta(minutes=15)).isoformat(),
            "end_time": (base + timedelta(minutes=45)).isoformat(),
        },
        headers=host_h,
    )
    assert overlap.status_code == 400

    # فیلتر بر اساس service_id
    listed = client.get(f"/api/v1/users/{slug}/slots?service_id={srv_id}")
    assert listed.status_code == 200
    assert any(s["id"] == slot_id for s in listed.json())

    # حذف اسلات آزاد
    del_slot = client.delete(f"/api/v1/users/{slug}/slots/{slot_id}", headers=host_h)
    assert del_slot.status_code == 200


def test_bulk_recurring_slot_creation(client, two_users):
    slug = two_users["host"]["slug"]
    host_h = two_users["host_headers"]

    srv = client.post(
        f"/api/v1/users/{slug}/services",
        json={"title": "جلسه برنامه‌ریزی", "duration_minutes": 60, "price": 200000},
        headers=host_h,
    ).json()
    srv_id = srv["id"]

    start_date = (datetime.now(timezone.utc) + timedelta(days=14)).date()
    end_date = start_date + timedelta(days=6)  # یک هفته کامل -> دقیقا ۱ بار هر روز هفته
    target_weekday = start_date.weekday()

    # ایجاد ۱ اسلات از قبل در ساعت 09:00 برای تست رد شدن تداخل
    existing = client.post(
        f"/api/v1/users/{slug}/slots",
        json={
            "service_id": srv_id,
            "start_time": f"{start_date.isoformat()}T09:00:00+03:30",
            "end_time": f"{start_date.isoformat()}T10:00:00+03:30",
        },
        headers=host_h,
    )
    assert existing.status_code == 201

    bulk = client.post(
        f"/api/v1/users/{slug}/slots/bulk",
        json={
            "service_id": srv_id,
            "start_date": start_date.isoformat(),
            "end_date": end_date.isoformat(),
            "weekdays": [target_weekday],
            "daily_start_time": "09:00",
            "daily_end_time": "12:00",
            "break_minutes": 0,
            "timezone_offset_minutes": 210,
        },
        headers=host_h,
    )
    assert bulk.status_code == 201
    data = bulk.json()
    # 09-10 تداخل دارد (1 skipped) و 10-11 و 11-12 ساخته می‌شوند (2 created)
    assert data["created_count"] == 2
    assert data["skipped_overlap_count"] == 1
    assert len(data["slots"]) == 2


def test_expired_slot_rejected_from_public_list_and_booking(client, two_users):
    from app.db.session import SessionLocal
    from app.models.time_slot import TimeSlot

    slug = two_users["host"]["slug"]
    host_h = two_users["host_headers"]
    client_h = two_users["client_headers"]

    srv = client.post(
        f"/api/v1/users/{slug}/services",
        json={"title": "جلسه تست انقضا", "duration_minutes": 30, "price": 150000},
        headers=host_h,
    ).json()
    srv_id = srv["id"]

    # ساخت اسلات با ساعت شروع گذشته باید رد شود -> 400
    past_start = datetime.now(timezone.utc) - timedelta(hours=1)
    past_res = client.post(
        f"/api/v1/users/{slug}/slots",
        json={
            "service_id": srv_id,
            "start_time": past_start.isoformat(),
            "end_time": (past_start + timedelta(minutes=30)).isoformat(),
        },
        headers=host_h,
    )
    assert past_res.status_code == 400

    # درج یک اسلات منقضی‌شده در دیتابیس برای تست فیلتر نمایش و قفل رزرو
    db = SessionLocal()
    try:
        expired_slot = TimeSlot(
            user_id=two_users["host"]["id"],
            service_id=srv_id,
            start_time=datetime.now(timezone.utc) - timedelta(minutes=15),
            end_time=datetime.now(timezone.utc) + timedelta(minutes=15),
            is_booked=False,
        )
        db.add(expired_slot)
        db.commit()
        db.refresh(expired_slot)
        expired_slot_id = expired_slot.id
    finally:
        db.close()

    # در لیست عمومی مراجعان و آمار کارت‌ها نباید نمایش داده شود
    public_slots = client.get(f"/api/v1/users/{slug}/slots?service_id={srv_id}")
    assert public_slots.status_code == 200
    assert all(s["id"] != expired_slot_id for s in public_slots.json())

    directory = client.get(f"/api/v1/users?q={slug}")
    assert directory.status_code == 200
    assert directory.json()[0]["available_slots_count"] == 0

    # در لیست مدیریت میزبان (only_available=false) فقط با توکن میزبان دیده می‌شود
    host_slots = client.get(
        f"/api/v1/users/{slug}/slots?service_id={srv_id}&only_available=false",
        headers=host_h,
    )
    assert host_slots.status_code == 200
    assert any(s["id"] == expired_slot_id for s in host_slots.json())

    # تلاش برای رزرو اسلات منقضی‌شده باید با 400 رد شود
    book_expired = client.post(
        "/api/v1/bookings",
        json={
            "slot_id": expired_slot_id,
            "service_id": srv_id,
            "client_name": two_users["client"]["full_name"],
            "client_email": two_users["client"]["email"],
            "client_phone": "09120001122",
        },
        headers=client_h,
    )
    assert book_expired.status_code == 400

    # پاکسازی یک‌جای ساعات منقضی‌شده توسط شخص دیگر -> 403
    forbidden_cleanup = client.delete(f"/api/v1/users/{slug}/slots/expired", headers=client_h)
    assert forbidden_cleanup.status_code == 403

    # پاکسازی یک‌جای ساعات منقضی‌شده توسط صاحب پورتال -> حذف موفق اسلات منقضی‌شده بدون رزرو
    cleanup = client.delete(f"/api/v1/users/{slug}/slots/expired", headers=host_h)
    assert cleanup.status_code == 200
    assert cleanup.json()["deleted_count"] == 1
    assert expired_slot_id in cleanup.json()["deleted_ids"]

    host_slots_after = client.get(
        f"/api/v1/users/{slug}/slots?service_id={srv_id}&only_available=false",
        headers=host_h,
    )
    assert host_slots_after.status_code == 200
    assert all(s["id"] != expired_slot_id for s in host_slots_after.json())

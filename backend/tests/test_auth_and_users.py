def test_health_check(client):
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


def test_login_wrong_password_rejected(client, two_users):
    res = client.post(
        "/api/v1/auth/login",
        json={"email": two_users["host"]["email"], "password": "WrongPassword!"},
    )
    assert res.status_code == 401


def test_me_requires_authentication(client, two_users):
    unauth = client.get("/api/v1/auth/me")
    assert unauth.status_code in (401, 403)

    auth = client.get("/api/v1/auth/me", headers=two_users["host_headers"])
    assert auth.status_code == 200
    assert auth.json()["slug"] == two_users["host"]["slug"]


def test_duplicate_email_and_slug_rejected(client, two_users):
    dup_email = client.post(
        "/api/v1/users",
        json={
            "email": two_users["host"]["email"],
            "full_name": "تکراری",
            "slug": "unique-slug-xyz-999",
            "password": "TestPassword123!",
        },
    )
    assert dup_email.status_code == 400

    dup_slug = client.post(
        "/api/v1/users",
        json={
            "email": "unique_email_xyz_999@example.com",
            "full_name": "تکراری",
            "slug": two_users["host"]["slug"],
            "password": "TestPassword123!",
        },
    )
    assert dup_slug.status_code == 400


def test_update_profile_and_duplicate_slug_guard(client, two_users):
    res = client.put(
        "/api/v1/users/me",
        json={
            "headline": "معمار ارشد سیستم‌های توزیع‌شده",
            "bio": "بیوگرافی جدید",
            "birth_date": "1375/06/15",
            "province": "تهران",
            "city": "تهران",
            "education": "کارشناسی ارشد مهندسی نرم‌افزار",
            "experience_years": 6,
        },
        headers=two_users["host_headers"],
    )
    assert res.status_code == 200
    assert res.json()["headline"] == "معمار ارشد سیستم‌های توزیع‌شده"
    assert res.json()["bio"] == "بیوگرافی جدید"
    assert res.json()["birth_date"] == "1375/06/15"
    assert res.json()["province"] == "تهران"
    assert res.json()["city"] == "تهران"
    assert res.json()["education"] == "کارشناسی ارشد مهندسی نرم‌افزار"
    assert res.json()["experience_years"] == 6

    dup = client.put(
        "/api/v1/users/me",
        json={"slug": two_users["client"]["slug"]},
        headers=two_users["host_headers"],
    )
    assert dup.status_code == 400


def test_search_users_directory(client, two_users):
    host_slug = two_users["host"]["slug"]

    # کاربران بدون خدمت فعال (مثل مراجعان عادی) نباید در دایرکتوری متخصصان نمایش داده شوند
    all_before = client.get("/api/v1/users")
    assert all_before.status_code == 200
    assert all(u["slug"] != host_slug for u in all_before.json())

    # پروفایل عمومی مستقیم با اسلاگ همچنان بدون افشای ایمیل/موبایل قابل مشاهده است
    pub = client.get(f"/api/v1/users/{host_slug}")
    assert pub.status_code == 200
    assert "email" not in pub.json()
    assert "phone_number" not in pub.json()
    assert "birth_date" not in pub.json()

    # ثبت استان/شهر، خدمت فعال و اسلات برای متخصص
    assert (
        client.put(
            "/api/v1/users/me",
            json={"province": "تهران", "city": "تهران"},
            headers=two_users["host_headers"],
        ).status_code
        == 200
    )
    svc = client.post(
        f"/api/v1/users/{host_slug}/services",
        json={"title": "مشاوره معماری ابر", "duration_minutes": 30, "price": 100000},
        headers=two_users["host_headers"],
    )
    assert svc.status_code == 201
    slot = client.post(
        f"/api/v1/users/{host_slug}/slots",
        json={
            "service_id": svc.json()["id"],
            "start_time": "2027-01-10T10:00:00Z",
            "end_time": "2027-01-10T10:30:00Z",
        },
        headers=two_users["host_headers"],
    )
    assert slot.status_code == 201

    # پس از ثبت خدمت فعال، متخصص در دایرکتوری و جستجوی عنوان خدمت و شهر ظاهر می‌شود
    q_service = client.get("/api/v1/users?q=معماری ابر")
    assert q_service.status_code == 200
    assert any(item["slug"] == host_slug for item in q_service.json())

    q_city = client.get("/api/v1/users?q=تهران")
    assert q_city.status_code == 200
    assert any(item["slug"] == host_slug for item in q_city.json())

    q_after = client.get(f"/api/v1/users?q={host_slug}")
    assert q_after.status_code == 200
    host_item = q_after.json()[0]
    assert host_item["slug"] == host_slug
    assert "email" not in host_item
    assert "phone_number" not in host_item
    assert host_item["active_services_count"] == 1
    assert host_item["available_slots_count"] == 1
    assert host_item["next_available_slot"] is not None

    # مشاهده همه اسلات‌ها (only_available=false) فقط برای مالک پورتال مجاز است
    assert client.get(f"/api/v1/users/{host_slug}/slots?only_available=false").status_code == 403
    assert (
        client.get(
            f"/api/v1/users/{host_slug}/slots?only_available=false",
            headers=two_users["host_headers"],
        ).status_code
        == 200
    )


def test_change_password_and_avatar_url(client, two_users):
    host_h = two_users["host_headers"]
    host_email = two_users["host"]["email"]

    # ذخیره تصویر آواتار در پروفایل
    avatar_res = client.put(
        "/api/v1/users/me",
        json={"avatar_url": "data:image/png;base64,iVBORw0KGgo="},
        headers=host_h,
    )
    assert avatar_res.status_code == 200
    assert avatar_res.json()["avatar_url"] == "data:image/png;base64,iVBORw0KGgo="

    # رمز فعلی اشتباه -> 400
    bad_pw = client.post(
        "/api/v1/auth/change-password",
        json={"current_password": "WrongPassword!", "new_password": "NewPassword123!"},
        headers=host_h,
    )
    assert bad_pw.status_code == 400

    # تغییر موفق رمز عبور، ابطال توکن قبلی و ورود با رمز جدید
    ok_pw = client.post(
        "/api/v1/auth/change-password",
        json={"current_password": two_users["password"], "new_password": "NewPassword123!"},
        headers=host_h,
    )
    assert ok_pw.status_code == 200
    client.cookies.clear()

    # توکن قدیمی باید بلافاصله پس از تغییر رمز باطل شده باشد -> 401
    old_tok_check = client.get("/api/v1/auth/me", headers=host_h)
    assert old_tok_check.status_code == 401

    login_new = client.post(
        "/api/v1/auth/login",
        json={"email": host_email, "password": "NewPassword123!"},
    )
    assert login_new.status_code == 200
    host_h = {"Authorization": f"Bearer {login_new.json()['access_token']}"}
    client.cookies.clear()

    # اسلاگ نامعتبر (دارای فاصله یا حروف غیرمجاز) باید رد شود -> 422
    bad_slug = client.put(
        "/api/v1/users/me",
        json={"slug": "invalid slug!"},
        headers=host_h,
    )
    assert bad_slug.status_code == 422

    # ثبت شماره کارت بانکی نامعتبر (کمتر از ۱۶ رقم) -> 422
    bad_card = client.put(
        "/api/v1/users/me",
        json={"bank_card_number": "6037-9975"},
        headers=host_h,
    )
    assert bad_card.status_code == 422

    # ثبت شماره کارت بانکی معتبر با ارقام فارسی + نام صاحب حساب و عدم افشا در پروفایل عمومی
    ok_card = client.put(
        "/api/v1/users/me",
        json={
            "bank_card_number": "۶۰۳۷۹۹۷۵۹۹۱۲۳۴۵۶",
            "bank_card_holder": "سارا متخصص",
        },
        headers=host_h,
    )
    assert ok_card.status_code == 200
    assert ok_card.json()["bank_card_number"] == "6037-9975-9912-3456"
    assert ok_card.json()["bank_card_holder"] == "سارا متخصص"

    pub_profile = client.get(f"/api/v1/users/{ok_card.json()['slug']}")
    assert pub_profile.status_code == 200
    assert "bank_card_number" not in pub_profile.json()
    assert "bank_card_holder" not in pub_profile.json()

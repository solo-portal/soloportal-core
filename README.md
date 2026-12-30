# SoloPortal Lite 📅💳

A lightweight, streamlined booking and scheduling platform designed for freelancers, consultants, and independent professionals.

**خلاصه:** هدف این پروژه، ساده‌سازی فرایند رزرو وقت و مدیریت جلسات برای فریلنسرها و مشاوران مستقل است تا بدون درگیری با هماهنگی‌های دستی و پیام‌های رفت‌وبرگشتی طولانی در شبکه‌های اجتماعی، جلسات خود را مدیریت کنند.

🔗 **لینک پیش‌نمونه کلیک‌پذیر (Clickable Prototype در Figma):** [مشاهده پروتوتایپ تعاملی در Figma (نسخه بهینه‌شده موبایل و دسکتاپ)](https://www.figma.com/design/KiIDug8Ka6tQ4Zu3ZrCfv4?node-id=19-3&autoplay-code-preview=19-3)  
🔗 **لینک اجرای محلی پیش‌نمونه (Local Interactive Prototype):** `http://localhost:3000/prototype` (یا باز کردن مستقیم فایل `frontend/public/prototype/index.html` در مرورگر)  
🔗 **لینک نسخه مستقر شده (Live Demo - HTTPS):** [https://timeeno.ir](https://timeeno.ir) *(وضعیت سلامت سرویس و دیتابیس: [https://timeeno.ir/api/health](https://timeeno.ir/api/health))*

---

## 📌 ۱. تعریف مسئله و محدوده پروژه (Problem Statement & Scope)

متخصصان مستقل، مشاوران و فریلنسرها برای هماهنگی جلسات با مراجعان خود زمان زیادی را صرف پاسخگویی به پیام‌های تکراری، بررسی تقویم و جلوگیری از تداخل جلسات می‌کنند.  
**SoloPortal Lite** یک پورتال شخصی به هر فریلنسر (با آدرس اختصاصی `/book/{slug}`) می‌دهد تا پروفایل تخصصی، خدمات (`Service`) و بازه‌های زمانی خالی (`TimeSlot`) خود را روی تقویم شمسی (Jalali) تعریف کند و مشتریان بتوانند به‌صورت آنلاین وقت جلسه را رزرو کنند. این پلتفرم با قفل سطح ردیف در پایگاه داده (`SELECT FOR UPDATE`)، ایندکس یکتای شرطی (`uq_bookings_active_slot`) و آزادسازی تنبل مهلت پرداخت (`Lazy Expiration / expires_at`)، مشکل رزرو دوگانه (Double-booking) را بدون نیاز به صف‌های پیچیده پس‌زمینه حل می‌کند و قابلیت‌هایی مانند احراز هویت امن مبتنی بر کوکی `HttpOnly` با چرخش `Refresh Token`، کد یک‌بارمصرف ایمیلی (`Email OTP`)، کنترل نقش `RBAC` و کنسول تسویه امانی (`/admin`)، لغو یک‌طرفه فوری با جریمه پلکانی، جابه‌جایی زمان نوبت (`Reschedule`)، خروجی تقویم `.ics`، لینک جلسه آنلاین و اعلان‌های درون‌برنامه‌ای/SMTP را در اختیار می‌گذارد.

### اولویت‌بندی نیازمندی‌ها با چارچوب MoSCoW

| دسته اولویت | قابلیت‌های در نظر گرفته‌شده در SoloPortal Lite |
| :--- | :--- |
| **Must-Have (باید باشد - هسته اصلی MVP)** | ۱. ثبت‌نام، ورود و خروج واقعی در سرور همراه با نشست `HttpOnly Cookie`، چرخش `Refresh Token`، ابطال فوری توکن (`token_version`)، تایید ایمیل و ورود بدون رمز `Email OTP`، بازیابی رمز عبور، `Rate Limiting` و کنترل دسترسی `RBAC` (`user`/`admin`).<br>۲. ایجاد پروفایل عمومی فریلنسر با شناسه یکتا (`slug`)، عنوان تخصصی (`headline`)، جستجو و مرتب‌سازی متخصصان (بر اساس امتیاز و نزدیک‌ترین وقت) و مدیریت خدمات (`Service` همراه با توقف موقت `is_active`).<br>۳. تعریف بازه‌های زمانی خالی متصل به خدمت (`TimeSlot`) با تقویم شمسی (تکی و دسته‌ای هفتگی) توسط فریلنسر.<br>۴. مشاهده اوقات خالی و ثبت رزرو (`Booking`) توسط مشتری همراه با جلوگیری از رزرو هم‌زمان (خطای `409 Conflict`)، مهلت ۱۵ دقیقه‌ای پرداخت (`expires_at`)، تثبیت قیمت (`price_snapshot`) و جلوگیری از رزرو از پورتال شخصی خود (`400 Bad Request`).<br>۵. مشاهده لیست رزروها در داشبورد، ثبت اتمام جلسه (`COMPLETED`)، جابه‌جایی زمان نوبت (`Reschedule`)، لغو یک‌طرفه فوری با جریمه پلکانی و پنهان‌سازی مستقل تاریخچه. |
| **Should-Have (بهتر است باشد)** | ۱. چرخه کامل پرداخت کارت‌به‌کارت امانی به حساب واسط پلتفرم (Escrow: `FREE` / `PENDING` / `EXPIRED` / `PAID_HELD` / `RELEASED` / `REFUND_PENDING` / `REFUNDED`) همراه با کد پیگیری یکتا، کنسول تسویه ادمین (`/admin`) و لاگ ممیزی (`AuditLog`).<br>۲. پشتیبانی از نمایش تقویم شمسی (Jalali Calendar)، خروجی استاندارد تقویم (`.ics` و Google Calendar) و پاکسازی خودکار/دستی ساعات منقضی‌شده.<br>۳. لینک جلسه آنلاین روی خدمات و رزروها، سیستم اعلان‌های کلیکی درون‌برنامه‌ای به همراه ارسال امن ایمیل از طریق SMTP و تاریخچه CRM مشتریان. |
| **Could-Have (می‌تواند باشد)** | ۱. ویرایش مشخصات پروفایل (`headline`، `bio`، `slug`، `phone_number`) همراه با پیش‌نمایش زنده کارت عمومی.<br>۲. آمار عملکرد داشبورد و فهرست مشتریان یکتا. |
| **Won't-Have (فعلاً نخواهد بود - خارج از محدوده ترم)** | ۱. اتصال تجاری به شاپرک و تسویه حساب بانکی واقعی.<br>۲. همگام‌سازی دوطرفه با تقویم گوگل (Google Calendar) و سیستم چت زنده. |

---

## 👥 ۲. داستان‌های کاربر و معیارهای پذیرش (User Stories & Acceptance Criteria)

### US-01: ثبت‌نام و تعریف خدمات توسط فریلنسر
> **داستان کاربر:** «به عنوان یک فریلنسر، می‌خواهم در سامانه ثبت‌نام کنم و خدمات قابل ارائه خود (عنوان، مدت زمان و تعرفه) را تعریف کنم تا مراجعان بدانند چه نوع جلساتی را می‌توانند با من رزرو کنند.»
* **معیارهای پذیرش (Acceptance Criteria):**
  1. فریلنسر می‌تواند با ایمیل و اسلاگ یکتا ثبت‌نام کند و رمز عبور او به صورت هش‌شده (`bcrypt`) در دیتابیس ذخیره می‌شود.
  2. فریلنسر می‌تواند سرویس جدید ثبت کند (`201 Created`) و سرویس‌ها پس از بارگذاری مجدد صفحه (Refresh) در پروفایل عمومی او (`/users/{slug}/services`) ماندگار و قابل مشاهده هستند.
  3. کاربران غیرمجاز یا لاگین‌نشده قادر به ثبت یا تغییر سرویس برای پروفایل دیگران نیستند (`401 Unauthorized` / `403 Forbidden`).

### US-02: تعریف بازه‌های زمانی خالی (Time Slots)
> **داستان کاربر:** «به عنوان یک فریلنسر، می‌خواهم بازه‌های زمانی آزاد خود را ثبت کنم تا مشتریان فقط در ساعات مشخص‌شده توسط من قادر به رزرو وقت باشند.»
* **معیارهای پذیرش:**
  1. بازه زمانی با تاریخ و ساعت شروع و پایان معتبر در پایگاه داده ذخیره می‌شود.
  2. ثبت بازه زمانی در ساعات نامعتبر (زمان پایان قبل از زمان شروع) یا دارای تداخل با بازه‌های قبلی همان فریلنسر توسط بک‌اند رد می‌شود (`400 Bad Request`).

### US-03: مشاهده اوقات خالی و رزرو جلسه توسط مشتری
> **داستان کاربر:** «به عنوان یک مراجع (Client)، می‌خواهم بازه‌های زمانی خالی یک فریلنسر را مشاهده کرده و یکی را رزرو کنم تا بدون نیاز به ارسال پیام‌های رفت‌وبرگشتی، وقت جلسه من ثبت شود.»
* **معیارهای پذیرش:**
  1. مراجع می‌تواند بازه‌های خالی موجود را مشاهده کرده و یکی را به همراه سرویس مورد نظر رزرو نماید.
  2. رزرو در پایگاه داده ذخیره شده و پس از بارگذاری مجدد صفحه برای مراجع و در لیست فریلنسر نمایش داده می‌شود.
  3. آن بازه زمانی برای سایر مراجعان غیرقابل انتخاب می‌گردد و در صورت تلاش همزمان برای رزرو یک بازه، خطای واضح `409 Conflict` مبنی بر پر شدن وقت نمایش داده می‌شود.

### US-04: مشاهده و لغو رزرو (Cancel Booking)
> **داستان کاربر:** «به عنوان یک کاربر لاگین‌شده، می‌خواهم بتوانم رزرو خود را مشاهده یا لغو کنم تا در صورت تغییر برنامه، بازه زمانی آزاد شود.»
* **معیارهای پذیرش:**
  1. فقط صاحب رزرو یا فریلنسر مربوطه مجاز به لغو آن رکورد است (بررسی مالکیت در بک‌اند و بازگشت خطای `403 Forbidden` برای سایرین).
  2. پس از لغو موفق، وضعیت رزرو تغییر کرده و بازه زمانی مجدداً برای رزرو در دسترس قرار می‌گیرد.

---

## 🏗 ۳. معماری نرم‌افزار و توجیه انتخاب فناوری‌ها (Architecture & Tech Stack)

این سیستم بر پایه معماری **Monolithic لایه‌بندی‌شده (Client-Server)** طراحی شده است تا ضمن سادگی در استقرار و نگهداری طی یک ترم، تفکیک وظایف (Separation of Concerns) به صورت شفاف رعایت شود:

* **فرانت‌اند (`Next.js` + `React` + `Tailwind CSS`):**
  * **ساختار و توجیه معماری:** رابط کاربری از صفحات و کامپوننت‌های قابل استفاده مجدد (Reusable Components) تشکیل شده است. فراخوانی APIها در یک لایه مجزا سازماندهی شده تا مدیریت وضعیت صفحه (State)، داده‌های فرم‌ها، توکن احراز هویت و نمایش پیام‌های خطای سرور به صورت متمرکز و یکپارچه انجام شود.
* **بک‌اند (`Python` + `FastAPI` + `SQLAlchemy 2.0` + `Pydantic`):**
  * **ساختار و توجیه معماری:** بک‌اند به ۴ لایه اصلی تفکیک شده است:
    1. **لایه مسیرهای API (`app/api/v1/endpoints`):** مدیریت درخواست‌های HTTP، احراز هویت کاربر و بررسی مجوزهای دسترسی (Authorization).
    2. **لایه اعتبارسنجی (`app/schemas`):** بررسی صحت ساختار و قوانین داده‌های ورودی و خروجی با استفاده از `Pydantic`.
    3. **لایه منطق تجاری و دسترسی داده (`app/crud` و `app/models`):** اجرای قوانین تجاری، تراکنش‌ها و ارتباط با دیتابیس از طریق ORM (`SQLAlchemy`).
    4. **لایه هسته و امنیت (`app/core`):** مدیریت متغیرهای محیطی (`Environment Variables`)، هش رمز عبور با `passlib/bcrypt` و مدیریت توکن‌های `JWT`.
* **پایگاه داده (`PostgreSQL 17` + `Alembic`):**
  * **ساختار و توجیه معماری:** استفاده از پایگاه داده رابطه‌ای PostgreSQL برای تضمین ماندگاری داده‌ها (Persistence)، پشتیبانی از تراکنش‌های ACID و قفل سطح ردیف (`SELECT FOR UPDATE`) جهت جلوگیری از Race Condition در رزروهای همزمان. نسخه‌بندی اسکیما با `Alembic` مدیریت می‌شود.

### مسیر کامل یک اقدام از رابط کاربری تا دیتابیس (Feature Trace)
1. **رابط کاربری (UI):** کاربر روی دکمه «ثبت رزرو» کلیک می‌کند؛ فرانت‌اند یک درخواست `POST /api/v1/bookings` حاوی `slot_id` و `service_id` به همراه هدر `Authorization: Bearer <token>` ارسال می‌کند.
2. **لایه امنیت و مسیر بک‌اند:** سرور بک‌اند اعتبار توکن JWT را بررسی کرده و ورودی‌ها را با اسکیمای Pydantic اعتبارسنجی می‌کند.
3. **لایه منطق و دیتابیس:** تابع CRUD وضعیت بازه زمانی را در جدول `time_slots` چک می‌کند؛ اگر خالی بود، یک رکورد در جدول `bookings` ذخیره کرده و فیلد `is_booked` بازه را `True` می‌کند.
4. **پاسخ به کلاینت:** بک‌اند پاسخ `201 Created` به همراه جزئیات رزرو را برمی‌گرداند و فرانت‌اند وضعیت صفحه را به‌روزرسانی کرده و رسید رزرو را نمایش می‌دهد.

---

## 📊 ۴. نماهای طراحی چهارگانه (System Design Diagrams)

### ۱) نمودار مورد کاربرد (UML Use Case Diagram)
```mermaid
flowchart LR
    Freelancer((فریلنسر / متخصص))
    Client((مراجع / مشتری))

    subgraph SoloPortal_MVP ["مرز سیستم SoloPortal Lite (MVP)"]
        UC1(ثبت‌نام و ورود به سیستم)
        UC2(تعریف و مدیریت خدمات - Service)
        UC3(تعریف بازه‌های زمانی خالی - TimeSlot)
        UC4(مشاهده پروفایل عمومی و اوقات خالی)
        UC5(رزرو بازه زمانی - Booking)
        UC6(مشاهده و لغو رزرو)
    end

    Freelancer --> UC1
    Freelancer --> UC2
    Freelancer --> UC3
    Freelancer --> UC6

    Client --> UC1
    Client --> UC4
    Client --> UC5
    Client --> UC6
```

### ۲) نمودار فعالیت فرآیند رزرو (UML Activity Diagram)
```mermaid
flowchart TD
    Start([شروع: تلاش کاربر برای رزرو یک بازه زمانی]) --> Select[انتخاب سرویس و بازه زمانی و ارسال درخواست رزرو]
    Select --> AuthCheck{آیا کاربر لاگین است؟}
    AuthCheck -- "[خیر]" --> Err401[نمایش خطای 401 Unauthorized]
    AuthCheck -- "[بله]" --> SlotFree{آیا بازه زمانی خالی است؟}
    SlotFree -- "[خیر - پر شده]" --> Err409[نمایش خطای 409 Conflict:\nاین بازه قبلاً رزرو شده است]
    SlotFree -- "[بله - آزاد]" --> SaveBooking[ذخیره رزرو در دیتابیس، قفل کردن بازه\nو نمایش تاییدیه رزرو به کاربر]
    Err401 --> End([پایان])
    Err409 --> End
    SaveBooking --> End
```

### ۳) نمودار معماری سیستم (System Architecture Diagram)
```mermaid
flowchart LR
    UI["فرانت‌اند\n(Next.js / React UI)"] -- "HTTPS / JSON\n(REST API + JWT)" --> API["بک‌اند و مسیرهای API\n(FastAPI Server)"]
    subgraph Backend_Boundary ["لایه های داخلی بک‌اند"]
        API --> Logic["اعتبارسنجی و منطق تجاری\n(Pydantic + CRUD + Security)"]
        Logic --> ORM["لایه دسترسی داده\n(SQLAlchemy ORM)"]
    end
    ORM -- "TCP/IP Connection\n(ACID Transactions)" --> DB[("پایگاه داده رابطه‌ای\nPostgreSQL")]
```

### ۴) مدل داده و موجودیت‌ها (Entity-Relationship Diagram - ERD)
```mermaid
erDiagram
    USER ||--o{ SERVICE : "offers (1 to 0..*)"
    USER ||--o{ TIME_SLOT : "defines (1 to 0..*)"
    USER ||--o{ BOOKING : "makes (1 to 0..*)"
    USER ||--o{ NOTIFICATION : "receives (1 to 0..*)"
    USER ||--o{ REVIEW : "receives (1 to 0..*)"
    USER ||--o{ REVIEW : "writes (1 to 0..*)"
    USER ||--o{ REFRESH_TOKEN : "holds sessions (1 to 0..*)"
    USER ||--o{ AUDIT_LOG : "actors (1 to 0..*)"
    SERVICE ||--o{ TIME_SLOT : "bound to (1 to 0..*)"
    SERVICE ||--o{ BOOKING : "selected in (1 to 0..*)"
    TIME_SLOT ||--o{ BOOKING : "booking history (1 to 0..*)"
    BOOKING ||--o| REVIEW : "rated by (1 to 0..1)"

    USER {
        int id PK
        string email UK
        string full_name
        string slug UK
        string headline
        string bio
        string avatar_url
        string phone_number
        string birth_date
        string province
        string city
        string education
        int experience_years
        string bank_card_number
        string bank_card_holder
        string hashed_password
        string role "user | admin"
        boolean is_email_verified
        int token_version
        boolean is_active
        datetime created_at
        datetime updated_at
    }
    OTP_CODE {
        int id PK
        string email
        string purpose "email_verify | login_otp | password_reset"
        string code_hash
        int attempts
        datetime expires_at
        datetime used_at
        datetime created_at
    }
    REFRESH_TOKEN {
        int id PK
        int user_id FK
        string token_hash UK
        string user_agent
        string ip_address
        datetime expires_at
        datetime revoked_at
        datetime created_at
    }
    AUDIT_LOG {
        int id PK
        int actor_id FK
        string action
        string entity_type
        int entity_id
        string details
        string ip_address
        datetime created_at
    }
    SERVICE {
        int id PK
        int user_id FK
        string title
        string description
        int duration_minutes
        int price
        string meeting_link
        boolean is_active
        datetime created_at
        datetime updated_at
    }
    TIME_SLOT {
        int id PK
        int user_id FK
        int service_id FK
        datetime start_time
        datetime end_time
        boolean is_booked
        datetime created_at
    }
    BOOKING {
        int id PK
        int slot_id FK
        int service_id FK
        int client_id FK
        string client_name
        string client_email
        string client_phone
        string notes
        string meeting_link
        string payment_status "FREE | PENDING | EXPIRED | PAID | PAID_HELD | REFUND_PENDING | REFUNDED | RELEASED"
        int price_snapshot
        int amount_paid
        string tracking_code
        string payment_method
        int penalty_amount
        int refund_amount
        string client_refund_card
        string cancel_reason
        datetime expires_at
        datetime completed_at
        datetime settled_at
        string settlement_reference
        int rescheduled_count
        boolean hidden_by_host
        boolean hidden_by_client
        string status "CONFIRMED | COMPLETED | CANCEL_PENDING_HOST | CANCEL_PENDING_CLIENT | CANCELLED"
        datetime created_at
    }
    NOTIFICATION {
        int id PK
        int user_id FK
        string title
        string message
        string type
        int booking_id
        boolean is_read
        datetime created_at
    }
    REVIEW {
        int id PK
        int booking_id FK, UK
        int host_id FK
        int client_id FK
        int rating
        string comment
        datetime created_at
    }
```

---

## 🔌 ۵. مشخصات و قرارداد ارتباطی API (API Contract)

| عملیات / متد | مسیر (Path) | ورودی (Input) | پاسخ مورد انتظار (Output) | خطاهای محتمل |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | بدون ورودی | وضعیت سلامت سرویس و اتصال دیتابیس (`200 OK`) | `503` خطای اتصال پایگاه داده |
| `POST` | `/api/v1/users` | اطلاعات ثبت‌نام (`UserCreate`) در بدنه JSON | اطلاعات کاربر ایجادشده (`201 Created`) | `400` ایمیل یا اسلاگ تکراری / `422` خطای اعتبارسنجی |
| `POST` | `/api/v1/auth/login` | ایمیل و رمز عبور در بدنه JSON (`LoginRequest`) | صدور کوکی‌های `HttpOnly` (`access` + `refresh`) + توکن JWT (`200 OK`) | `401` نامعتبر / `429` محدودیت نرخ |
| `POST` | `/api/v1/auth/refresh` | کوکی `HttpOnly` (`sp_refresh_token`) | چرخش توکن (`Refresh Token Rotation`) و صدور نشست جدید (`200 OK`) | `401` منقضی یا سرقت نشست |
| `POST` | `/api/v1/auth/logout` | کوکی/توکن نشست جاری | ابطال فوری توکن در سرور (`token_version++`) و پاکسازی کوکی‌ها (`200 OK`) | — |
| `POST` | `/api/v1/auth/logout-all` | نشست معتبر | ابطال تمامی نشست‌های فعال کاربر در همه دستگاه‌ها (`200 OK`) | `401` عدم لاگین |
| `GET` | `/api/v1/auth/sessions` | نشست معتبر | لیست نشست‌های فعال کاربر (IP و زمان ورود) (`200 OK`) | `401` عدم لاگین |
| `POST` | `/api/v1/auth/otp/request` | ایمیل و هدف (`email_verify` / `login_otp` / `password_reset`) | ارسال کد ۶ رقمی OTP با مهلت ۵ دقیقه و Cooldown (`200 OK`) | `429` محدودیت نرخ |
| `POST` | `/api/v1/auth/otp/verify-email` | ایمیل و کد ۶ رقمی | تایید مالکیت ایمیل (`is_email_verified = true`) (`200 OK`) | `400` کد اشتباه یا منقضی |
| `POST` | `/api/v1/auth/otp/login` | ایمیل و کد ۶ رقمی | ورود بدون رمز عبور (Passwordless) و صدور کوکی `HttpOnly` (`200 OK`) | `400` / `401` کد نامعتبر |
| `POST` | `/api/v1/auth/password-reset/request` و `confirm` | ایمیل، کد OTP و رمز جدید قوی | بازیابی رمز عبور و ابطال کل نشست‌های قبلی (`200 OK`) | `400` / `422` / `429` |
| `GET` | `/api/v1/auth/me` | کوکی `HttpOnly` یا هدر Bearer | پروفایل کاربر جاری شامل `role` و `is_email_verified` (`200 OK`) | `401` احراز هویت نامعتبر |
| `POST` | `/api/v1/auth/change-password` | رمز فعلی و رمز جدید قوی (۸+ کاراکتر، حرف و عدد) | تغییر رمز، ابطال نشست‌های قدیمی و صدور نشست تازه (`200 OK`) | `400` رمز فعلی اشتباه / `422` رمز ضعیف |
| `PUT` | `/api/v1/users/me` | تغییرات نام، اسلاگ، عنوان، بیو، آواتار، تلفن، تاریخ تولد، استان، شهر، تحصیلات، سابقه، شماره کارت و نام صاحب حساب + توکن | پروفایل به‌روزشده (`200 OK`) | `400` اسلاگ تکراری / `422` فرمت نامعتبر / `401` عدم لاگین |
| `GET` | `/api/v1/users?q=...` | عبارت جستجوی اختیاری `q` | لیست عمومی متخصصان فعال (بدون ایمیل/موبایل) همراه با تعداد وقت آزاد، خدمات فعال و نزدیک‌ترین زمان (`200 OK`) | `422` خطای پارامتر |
| `GET` | `/api/v1/users/{slug}` | شناسه یکتای فریلنسر (`slug`) در URL | اطلاعات پروفایل عمومی فریلنسر (`UserPublicRead` — بدون ایمیل، موبایل و تاریخ تولد) (`200 OK`) | `404` کاربر یافت نشد |
| `POST` | `/api/v1/users/{slug}/services` | بدنه JSON (`ServiceCreate`) + توکن در Header | سرویس ایجادشده (`201 Created`) | `401` عدم لاگین / `403` عدم مالکیت پروفایل |
| `GET` | `/api/v1/users/{slug}/services` | شناسه `slug` در URL | لیست سرویس‌های فعال فریلنسر (`200 OK`) | `404` کاربر یافت نشد |
| `PUT` | `/api/v1/users/{slug}/services/{service_id}` | بدنه JSON (`ServiceUpdate`) + توکن در Header | سرویس ویرایش‌شده (`200 OK`) | `401` عدم لاگین / `403` عدم مالکیت / `404` یافت نشد |
| `DELETE` | `/api/v1/users/{slug}/services/{service_id}` | شناسه `slug` و `service_id` + توکن در Header | حذف/غیرفعالسازی سرویس (`200 OK`) | `400` دارای رزرو فعال / `403` عدم مالکیت / `404` یافت نشد |
| `POST` | `/api/v1/users/{slug}/slots` | زمان شروع، پایان و `service_id` + توکن در Header | بازه زمانی ایجادشده (`201 Created`) | `401` عدم لاگین / `403` عدم مالکیت / `400` زمان گذشته، تداخل یا عدم تطابق مدت |
| `POST` | `/api/v1/users/{slug}/slots/bulk` | بازه تاریخ، روزهای هفته، ساعت کار و استراحت + توکن | تعداد ساخته‌شده، تداخل‌های ردشده و اسلات‌ها (`201`) | `400` بازه نامعتبر / `403` عدم مالکیت |
| `GET` | `/api/v1/users/{slug}/slots` | شناسه `slug` + فیلترهای اختیاری `only_available` و `service_id` | لیست بازه‌های زمانی (`only_available=false` فقط برای مالک با توکن مجاز است) (`200 OK`) | `403` دسترسی غیرمجاز / `404` کاربر یافت نشد |
| `DELETE` | `/api/v1/users/{slug}/slots/expired` | شناسه `slug` + توکن مالک در Header | حذف یک‌جای بازه‌های منقضی‌شده بدون رزرو (`200 OK`) | `403` عدم مالکیت / `404` کاربر یافت نشد |
| `DELETE` | `/api/v1/users/{slug}/slots/{slot_id}` | شناسه `slug` و `slot_id` + توکن در Header | حذف بازه زمانی آزاد بدون سابقه رزرو (`200 OK`) | `400` بازه رزروشده یا دارای تاریخچه / `403` عدم مالکیت / `404` یافت نشد |
| `POST` | `/api/v1/bookings` | شناسه بازه، سرویس و مشخصات مراجع + توکن | رزرو ایجادشده با وضعیت پرداخت (`201 Created`) | `400` رزرو از خود یا اسلات منقضی‌شده / `401` عدم لاگین / `409` پر بودن وقت |
| `GET` | `/api/v1/bookings/mine` | توکن احراز هویت در Header | رزروهای ثبت‌شده توسط کاربر (`200 OK`) | `401` احراز هویت نامعتبر |
| `GET` | `/api/v1/bookings/host` | توکن احراز هویت در Header | رزروهای دریافتی فریلنسر (`200 OK`) | `401` احراز هویت نامعتبر |
| `GET` | `/api/v1/bookings/host/stats` | توکن احراز هویت در Header | آمار تجمیعی داشبورد میزبان (`200 OK`) | `401` احراز هویت نامعتبر |
| `PATCH` | `/api/v1/bookings/{id}/meeting-link` | `meeting_link` در بدنه JSON + توکن میزبان | رزرو به‌روزشده (`200 OK`) | `403` فقط میزبان مجاز است / `404` یافت نشد |
| `POST` | `/api/v1/bookings/{id}/pay` | `tracking_code` و `payment_method` در بدنه JSON (`BookingPaymentRequest`) + توکن مراجع | رزرو با وضعیت `PAID_HELD` و آزادسازی لینک جلسه (`200 OK`) | `400` کد پیگیری تکراری، وضعیت نامعتبر یا منقضی‌شده / `403` فقط مراجع / `422` کد کوتاه |
| `POST` | `/api/v1/bookings/{id}/pay/cancel` | شناسه رزرو در URL + توکن مراجع | لغو رزرو پرداخت‌نشده و آزادسازی اسلات (`200 OK`) | `400` وضعیت نامعتبر / `403` فقط مراجع مجاز است |
| `DELETE` | `/api/v1/bookings/{id}` | شناسه رزرو + بدنه اختیاری (`reason`, `refund_card`) | لغو یک‌طرفه فوری، آزادسازی اسلات و محاسبه جریمه/عودت (`REFUND_PENDING`) (`200 OK`) | `400` قبلاً لغو/انجام شده یا گذشته / `403` عدم دسترسی |
| `POST` | `/api/v1/bookings/{id}/complete` | شناسه رزرو + نشست میزبان | ثبت اتمام جلسه (`COMPLETED`) و ارسال اعلان ثبت امتیاز (`200 OK`) | `400` قبل از زمان جلسه یا پرداخت‌نشده / `403` فقط میزبان |
| `POST` | `/api/v1/bookings/{id}/reschedule` | `new_slot_id` + نشست میزبان یا مراجع | جابه‌جایی زمان نوبت به بازه آزاد دیگر با قفل بدون Deadlock (حداکثر ۲ بار) (`200 OK`) | `400` سقف مجاز یا خدمت ناهمسان / `409` پر بودن بازه |
| `GET` | `/api/v1/bookings/{id}/calendar.ics` | شناسه رزرو + نشست میزبان یا مراجع | دانلود فایل استاندارد تقویم RFC 5545 (`.ics`) (`200 OK`) | `403` فقط طرفین رزرو / `404` یافت نشد |
| `GET` | `/api/v1/admin/overview` و `/bookings` و `/users` و `/audit-logs` | نشست با نقش `admin` (`RBAC`) | آمار کلان Escrow، صف تسویه/عودت، مدیریت نقش‌ها و لاگ ممیزی (`200 OK`) | `403` فقط مدیر سیستم (`admin`) |
| `POST` | `/api/v1/admin/bookings/{id}/release` و `/refund` | `settlement_reference` + نشست `admin` | آزادسازی وجه (`PAID_HELD → RELEASED`) یا تکمیل عودت (`REFUND_PENDING → REFUNDED`) (`200 OK`) | `400` وضعیت نامعتبر / `403` فقط مدیر سیستم |
| `POST` | `/api/v1/bookings/{id}/cancel/approve` | شناسه رزرو در URL + توکن طرف مقابل | تایید لغو برای درخواست‌های معلق قدیمی (`200 OK`) | `400` درخواست معلق نیست یا گذشته / `403` عدم دسترسی |
| `POST` | `/api/v1/bookings/{id}/cancel/withdraw` | شناسه رزرو در URL + توکن | انصراف از درخواست لغو معلق (`200 OK`) | `400` درخواست فعالی نیست / `403` عدم دسترسی |
| `DELETE` | `/api/v1/bookings/{id}/history` | شناسه رزرو لغوشده یا تاریخ‌گذشته + توکن | پنهان‌سازی مستقل نوبت از تاریخچه همان کاربر (`hidden_by_host`/`client`) بدون حذف درآمد/تاریخچه طرف مقابل (`200 OK`) | `400` فقط رزرو لغوشده یا گذشته قابل حذف است / `403` عدم دسترسی |
| `GET` | `/api/v1/notifications` | توکن احراز هویت در Header | لیست اعلان‌ها و تعداد خوانده‌نشده (`200 OK`) | `401` احراز هویت نامعتبر |
| `PATCH` | `/api/v1/notifications/{id}/read` | شناسه اعلان + توکن | اعلان علامت‌گذاری‌شده به‌عنوان خوانده‌شده (`200 OK`) | `404` اعلان یافت نشد |
| `POST` | `/api/v1/notifications/read-all` | توکن احراز هویت در Header | خوانده شدن همه اعلان‌های کاربر (`200 OK`) | `401` احراز هویت نامعتبر |
| `POST` | `/api/v1/bookings/{id}/review` | امتیاز (`1..5`) و نظر متنی + توکن مراجع | نظر ثبت‌شده (`201 Created`) | `400` تکراری، لغوشده یا در انتظار پرداخت / `403` فقط مراجع مجاز است |
| `GET` | `/api/v1/users/{slug}/reviews` | شناسه `slug` متخصص در URL | میانگین امتیاز، تعداد و لیست نظرات (`200 OK`) | `404` کاربر یافت نشد |

---

## 🌐 ۶. معماری استقرار آنلاین، هزینه‌ها و محدودیت‌ها (Live Deployment — Runflare)

محصول نهایی هم‌اکنون به صورت زنده و تحت پروتکل امن **HTTPS** روی پلتفرم ابری ایرانی **رانفلر (Runflare — دیتاسنتر Respina IRAN)** و دامنه اختصاصی **[https://timeeno.ir](https://timeeno.ir)** با استقرار خودکار از گیت‌هاب (CI/CD) مستقر است:

* **پایگاه داده (`timeeno-db` — PostgreSQL 17.4):** سرویس مدیریت‌شده PostgreSQL روی شبکه خصوصی داخلی کلاستر (`ClusterIP` بدون دسترسی مستقیم از اینترنت) — منابع: `256 MB RAM` / `0.25 GHz CPU` / `1 GB Storage`.
* **بک‌اند (`timeeno-api` — FastAPI + Docker):** سرویس ابری Docker با فایل ریشه `Dockerfile.backend` (پورت داخلی `8000`، شبکه خصوصی `ClusterIP` بدون نیاز به افشای مستقیم روی اینترنت). هنگام اجرا ابتدا هر ۱۹ مایگریشن `alembic upgrade head` را اعمال کرده و سپس `uvicorn` را با `--proxy-headers` بالا می‌آورد — منابع: `512 MB RAM` / `0.25 GHz CPU` / `1 GB Storage`.
* **فرانت‌اند (`timeeno-web` — Next.js 16 Standalone + Docker):** سرویس ابری Docker با فایل ریشه `Dockerfile.frontend` (پورت داخلی `3000`، خروجی سبک `output: "standalone"`). تنها دروازه عمومی سامانه روی **`https://timeeno.ir`** با گواهی رایگان **Let's Encrypt SSL** است. تمام درخواست‌های `/api/*` از طریق Route Handler پویا در `frontend/app/api/[...path]/route.ts` در **زمان اجرا (Runtime)** روی شبکه خصوصی به `BACKEND_INTERNAL_URL` پروکسی می‌شوند تا کوکی‌های امن **`HttpOnly; Secure; SameSite=Lax`** به صورت First-Party عمل کنند — منابع: `768 MB RAM` / `0.25 GHz CPU` / `1 GB Storage`.
* **سرویس ایمیل واقعی (`noreply@timeeno.ir`):** سرویس ایمیل اختصاصی روی `smtp-ir-01.runflare.com` با رکوردهای DNS (SPF و MX) برای ارسال واقعی کدهای تایید ثبت‌نام، ورود با ایمیل، بازیابی رمز عبور و اعلان‌های رزرو/تسویه.
* **توجیه هزینه‌ها و محدودیت‌ها:** کل پلن ۳ آیتمه پروژه (`1.5 GB RAM` + `0.75 GHz CPU` + `3 GB Storage` + `60 GB ترافیک رایگان`) با مدل پرداخت ساعتی رانفلر حدود **۶۶۰ هزار تومان در ماه (~۲۲ هزار تومان در روز)** هزینه دارد و بدون Cold Start و بدون محدودیت تحریم/فیلترینگ روی دامنه `.ir` سرویس می‌دهد. محدودیت فعلی در ترافیک بسیار بالا، In-Memory بودن Rate Limiter در یک Worker واحد است که در مقیاس بزرگ‌تر به سادگی با Redis جایگزین می‌شود.

### گام‌های بازتولید استقرار روی رانفلر (Runflare Deployment Steps)
1. **پایگاه داده (`timeeno-db`):** ساخت دیتابیس PostgreSQL 17.4 و کپی رشته اتصال داخلی (`uri (internal)`).
2. **بک‌اند (`timeeno-api`):** ساخت سرویس Docker (پورت `8000`)، اتصال به مخزن GitHub با فایل `Dockerfile.backend` و تنظیم متغیرهای محیطی `ENVIRONMENT=production`، `DATABASE_URL`، `SECRET_KEY`، `CORS_ORIGINS=https://timeeno.ir,https://www.timeeno.ir`، `ADMIN_EMAILS`، `COOKIE_SECURE=true`، `COOKIE_SAMESITE=lax` و متغیرهای `SMTP_*` (`smtp-ir-01.runflare.com`).
3. **فرانت‌اند (`timeeno-web`):** ساخت سرویس Docker (پورت `3000`)، اتصال به مخزن GitHub با فایل `Dockerfile.frontend`، تنظیم `BACKEND_INTERNAL_URL` برابر آدرس شبکه خصوصی `timeeno-api` و اتصال دامنه `timeeno.ir` همراه با گواهی رایگان **SSL (HTTPS)**.

---

## 🚀 ۷. راهنمای راه‌اندازی، اجرا و آزمون (Getting Started & Testing)

### پیش‌نیازها (Prerequisites)
* **Git**
* **PostgreSQL 17** (در حال اجرا به صورت محلی یا ابری)
* **Python 3.11+** (برای اجرای بک‌اند)
* **Node.js 18+** و **npm** (برای اجرای فرانت‌اند)

### مراحل نصب و اجرا (Local Setup)

۱. **دریافت مخزن پروژه:**
```bash
git clone https://github.com/solo-portal/soloportal-core.git
cd soloportal-core
```

۲. **راه‌اندازی بک‌اند و پایگاه داده:**
```bash
cd backend
python -m venv .venv
# در ویندوز:
.\.venv\Scripts\activate
# در لینوکس/مک:
# source .venv/bin/activate

pip install -r requirements.txt
```
* فایل `.env` را در پوشه `backend` بر اساس مشخصات PostgreSQL سیستم خود تنظیم کنید (`DATABASE_URL`).
* اجرای مایگریشن‌های دیتابیس و بالا آوردن سرور:
```bash
python -m alembic upgrade head
python -m uvicorn app.main:app --reload --port 8001
```
* مستندات تعاملی API (Swagger UI) در آدرس `http://127.0.0.1:8001/docs` در دسترس خواهد بود.

۳. **راه‌اندازی فرانت‌اند:**
```bash
cd ../frontend
cp .env.example .env.local
npm install
npm run dev
```
* در فایل `frontend/.env.local` می‌توانید آدرس API (`NEXT_PUBLIC_API_URL`) و مشخصات کارت واسط پلتفرم (`NEXT_PUBLIC_PLATFORM_CARD_NUMBER` و `NEXT_PUBLIC_PLATFORM_CARD_HOLDER`) را تنظیم کنید.
* رابط کاربری در آدرس `http://localhost:3000` در دسترس خواهد بود.

### نحوه تست و اعتبارسنجی (Testing & Validation)
* **تست‌های خودکار بک‌اند (`pytest` — ۲۰ تست جامع شامل تست همزمانی چندتردی):** با دستور `.\.venv\Scripts\python.exe -m pytest -v tests` در پوشه `backend` اجرا می‌شوند و کل سناریوهای سلامت دیتابیس (`/api/health`)، احراز هویت `HttpOnly Cookie` و چرخش `Refresh Token`، خروج واقعی سروری (`token_version++`)، کد یک‌بارمصرف `Email OTP` (تایید ایمیل، ورود بدون رمز و بازیابی رمز)، `Rate Limiting (429)`، مسدودسازی XSS روی آواتار `SVG` و قدرت رمز عبور، تست همزمانی واقعی ۵ ترد موازی روی PostgreSQL (`1×201` و `4×409`)، مهلت ۱۵ دقیقه‌ای پرداخت (`Lazy Expiration / expires_at`) و `Price Snapshot`، جابه‌جایی نوبت (`Reschedule`)، ثبت اتمام جلسه (`COMPLETED`)، خروجی تقویم `.ics`، محرمانگی شماره کارت عودت، حفاظت از تاریخچه سرویس، و کنترل دسترسی `RBAC` کنسول `/admin` (`PAID_HELD → RELEASED` و `REFUND_PENDING → REFUNDED` + `AuditLog`) را پوشش می‌دهند.
* **تست و بررسی فرانت‌اند:** بررسی کامل تایپ‌ها (`npx tsc --noEmit`) و بیلد تولیدی کامل (`npm run build` — ۱۱ صفحه شامل `/admin`، `/not-found` و `Error Boundary`) در پوشه `frontend` بدون خطا انجام می‌شود.
* **تست تعاملی APIها (Swagger UI):** در آدرس `http://127.0.0.1:8001/docs` تمامی مسیرها به‌صورت زنده قابل بررسی هستند.

---

## 👥 ۸. اعضای تیم، مسئولیت‌ها و وضعیت پیشرفت (Team & Progress)

| نام و نام خانوادگی | نقش و مسئولیت‌های مهندسی در پروژه |
| :--- | :--- |
| **کسرا باقری** | **توسعه‌دهنده بک‌اند و پایگاه داده:** طراحی مدل‌های داده و ERD، پیاده‌سازی جداول و مایگریشن‌ها با PostgreSQL و Alembic، توسعه APIهای RESTful با FastAPI، پیاده‌سازی امنیت، هش رمز عبور (`bcrypt`) و احراز هویت JWT، و مدیریت همزمانی در رزروها. |
| **میبینا شاهکلایی** | **توسعه‌دهنده فرانت‌اند و رابط کاربری:** پیاده‌سازی پروتوتایپ کلیک‌پذیر، توسعه صفحات و کامپوننت‌ها با Next.js و Tailwind CSS، مدیریت وضعیت صفحه (State) و فرم‌ها، و اتصال صفحات به APIهای بک‌اند. |
| **شقایق خوبکار** | **توسعه‌دهنده فرانت‌اند و رابط کاربری:** طراحی و توسعه جریان‌های کاربری (User Journeys)، پیاده‌سازی تقویم شمسی (Jalali Calendar)، طراحی فرم‌های رزرو و همکاری در بهینه‌سازی تجربه کاربری (UI/UX) و اتصال داده‌های فرانت‌اند به سرور. |

> *تمامی اعضای تیم در تحلیل نیازمندی‌ها، نگارش داستان‌های کاربر (MoSCoW)، طراحی دیاگرام‌های معماری و UML، یکپارچه‌سازی لایه‌ها و تست سرتاسری (E2E) سیستم مشارکت فعال و مشترک دارند.*

### 📌 وضعیت فعلی (ارائه سوم — نسخه تولیدی مستقر روی HTTPS)
* **تکمیل‌شده و مستقر روی [https://timeeno.ir](https://timeeno.ir):**
  - **IAM، ضداسپم و امنیت پروداکشن:** ثبت‌نام ۲ مرحله‌ای با **تایید الزامی ایمیل پیش از ایجاد حساب** (`/auth/register/request-code` و `/register/complete`)، مسدودسازی ایمیل‌های موقت/جعلی و بررسی رکورد DNS MX در Production، مسدودسازی شناسه‌های رزروشده، نشست‌های `HttpOnly; Secure` + چرخش قفل‌شده `Refresh Token`، خروج واقعی در سرور (`token_version`)، ورود سریع با کد ایمیل، بازیابی رمز عبور، `Rate Limiting` مقاوم در برابر جعل `X-Forwarded-For`، کنترل نقش `RBAC` و هدرهای امنیتی شامل `HSTS`.
  - **حفاظت منطقی، مالی و تجربه کاربری در سطح Calendly:** جلوگیری از قفل کردن تقویم (حداکثر ۲ نوبت معلق هم‌زمان)، جلوگیری از تداخل تقویم مراجع، محرمانگی کامل لینک جلسه تا پیش از پرداخت، قفل اتمی یکتایی کد پیگیری بانکی حتی پس از لغو، محافظت از کارت بازگشت وجه مراجع، قانون لغو منصفانه (مهلت ۶ ساعته رایگان پس از رزرو در صورت باقی‌ماندن بیش از ۲۴ ساعت تا جلسه، ۱۰٪ پس از ۶ ساعت و ۲۵٪ زیر ۲۴ ساعت) و بستن راه دور زدن جریمه با جابه‌جایی زیر ۲۴ ساعت، انتخاب روز افقی و دسته‌بندی ساعات (صبح/ظهر/عصر)، شمارنده زمان‌های آزاد روی هر خدمت، افزودن سریع به تقویم گوگل و `.ics` (`@timeeno.ir`) و کنسول مدیریت `/admin` با طراحی کامل موبایل و حالت روشن/تیره.
  - **تضمین کیفیت و استقرار واقعی:** **۲۳ تست خودکار پاس‌شده** (شامل تست همزمانی ۵ ترد موازی، تست ثبت‌نام ۲ مرحله‌ای، تست ضداسپم و تست محرمانگی لینک جلسه)، بیلد تمیز فرانت (`output: "standalone"`)، استقرار زنده HTTPS روی **Runflare** با Auto-Deploy از GitHub و ارسال واقعی ایمیل از **`noreply@timeeno.ir`**.

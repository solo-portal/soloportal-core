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
| **Should-Have (بهتر است باشد)** | ۱. چرخه کامل پرداخت کارت‌به‌کارت امانی به حساب واسط پلتفرم (Escrow: `FREE` / `PENDING` / `EXPIRED` / `PAID_HELD` / `RELEASED` / `REFUND_PENDING` / `REFUNDED`) همراه با کد پیگیری یکتا، ۴ رقم آخر کارت مبدا (`payer_card_last4`)، کنسول تسویه ادمین (`/admin`) با خروجی اکسل `CSV`، تنظیم زنده کارت واسط و لاگ ممیزی (`AuditLog`).<br>۲. پشتیبانی از نمایش تقویم شمسی (Jalali Calendar)، خروجی استاندارد تقویم (`.ics` و Google Calendar) و پاکسازی خودکار/دستی ساعات منقضی‌شده.<br>۳. لینک جلسه آنلاین روی خدمات و رزروها (با نمایش صرفاً پس از پرداخت)، سیستم اعلان‌های کلیکی درون‌برنامه‌ای، ایمیل SMTP، اعلان آنی مالی در پیام‌رسان **بله (Bale Bot)** و تاریخچه CRM مشتریان. |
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
1. **رابط کاربری و پروکسی امن فرانت‌اند (`Next.js`):** کاربر پس از انتخاب خدمت و بازه زمانی روی تقویم شمسی، روی دکمه «ثبت رزرو» کلیک می‌کند. فرانت‌اند درخواست `POST /api/v1/bookings` را همراه با کوکی امن First-Party (`sp_access_token` از نوع `HttpOnly; Secure; SameSite=Lax`) ارسال می‌کند و Route Handler پویا در `frontend/app/api/[...path]/route.ts` آن را روی شبکه خصوصی به سرور بک‌اند (`timeeno-api`) منتقل می‌کند.
2. **لایه امنیت و اعتبارسنجی بک‌اند (`FastAPI` + `Pydantic`):** وابستگی `get_current_user` اعتبار JWT و `token_version` کاربر را بررسی می‌کند و اسکیمای `BookingCreate` ساختار داده‌های ورودی (`slot_id`، `service_id`، نام، ایمیل و موبایل) را اعتبارسنجی می‌نماید.
3. **لایه منطق تجاری و قفل پایگاه داده (`CRUD` + `PostgreSQL`):** تابع `create_booking` ابتدا ردیف بازه زمانی را با قفل سطح ردیف (`SELECT FOR UPDATE`) قفل کرده و رزروهای پرداخت‌نشده منقضی (`expires_at < now`) را آزاد می‌کند؛ سپس قوانین ضدتقلب (ممنوعیت رزرو از پورتال خود، جلوگیری از تداخل تقویم مراجع و سقف ۲ رزرو معلق هم‌زمان) را بررسی می‌کند. در صورت آزاد بودن بازه، رکورد رزرو با `price_snapshot` و مهلت ۱۵ دقیقه‌ای (`PENDING`) یا قطعی (`FREE`) در جدول `bookings` ثبت و `is_booked = True` روی `time_slots` ذخیره می‌شود.
4. **پاسخ، پرداخت امانی و اعلان آنی:** بک‌اند پاسخ `201 Created` را برمی‌گرداند. در خدمات پولی، لینک جلسه تا پیش از پرداخت مخفی می‌ماند؛ با ارسال `POST /api/v1/bookings/{id}/pay` (حاوی کد پیگیری بانکی و ۴ رقم آخر کارت مبدا)، وضعیت به `PAID_HELD` تغییر کرده، لینک جلسه آزاد می‌شود، اعلان درون‌برنامه‌ای/ایمیل برای طرفین ارسال می‌گردد و گزارش لحظه‌ای واریز (مبدا ← مقصد با تفکیک سهم ۹۵٪/۵٪) از طریق **بات بله** و ایمیل برای مدیر سیستم فرستاده می‌شود.

---

## 📊 ۴. نماهای طراحی چهارگانه (System Design Diagrams)

### ۱) نمودار مورد کاربرد (UML Use Case Diagram)
```mermaid
flowchart LR
    Freelancer(("فریلنسر / متخصص"))
    Client(("مراجع / مشتری"))
    Admin(("مدیر سیستم (Admin)"))

    subgraph SoloPortal_MVP ["مرز سیستم SoloPortal Lite (نسخه ۱.۰)"]
        UC1(["ثبت‌نام ۲ مرحله‌ای با تایید ایمیل و ورود امن"])
        UC2(["مدیریت پروفایل، خدمات و زمان‌های آزاد (تکی/هفتگی)"])
        UC3(["جستجوی متخصصان و مشاهده تقویم شمسی"])
        UC4(["رزرو وقت و پرداخت امانی با ۴ رقم آخر کارت"])
        UC5(["مدیریت نوبت (لغو منصفانه، جابه‌جایی، تقویم .ics و امتیازدهی)"])
        UC6(["ثبت اتمام جلسه و مدیریت لینک جلسه"])
        UC7(["تسویه امانی، بازگشت وجه و خروجی اکسل CSV"])
        UC8(["تنظیم کارت واسط، اتصال بات بله و لاگ ممیزی"])
    end

    Freelancer --> UC1
    Freelancer --> UC2
    Freelancer --> UC5
    Freelancer --> UC6

    Client --> UC1
    Client --> UC3
    Client --> UC4
    Client --> UC5

    Admin --> UC1
    Admin --> UC7
    Admin --> UC8
```

### ۲) نمودار فعالیت فرآیند رزرو و پرداخت امانی (UML Activity Diagram)
```mermaid
flowchart TD
    Start(["شروع: درخواست رزرو یک بازه زمانی"]) --> Select["انتخاب خدمت و بازه زمانی روی تقویم شمسی"]
    Select --> AuthCheck{"کاربر احراز هویت شده؟ (HttpOnly Cookie)"}
    AuthCheck -- "خیر" --> Err401["خطای 401 Unauthorized و هدایت به ورود"]
    AuthCheck -- "بله" --> GuardCheck{"مجاز است؟ (عدم خودرزروی، عدم تداخل، حداکثر ۲ معلق)"}
    GuardCheck -- "خیر" --> ErrGuard["خطای 400 / 409 با پیام راهنمای فارسی"]
    GuardCheck -- "بله" --> RowLock["قفل سطح ردیف SELECT FOR UPDATE و آزادسازی معلق‌های منقضی"]
    RowLock --> SlotFree{"آیا بازه زمانی آزاد است؟"}
    SlotFree -- "خیر - پر شده" --> Err409["خطای 409 Conflict: این بازه قبلاً رزرو شده است"]
    SlotFree -- "بله - آزاد" --> PriceCheck{"آیا خدمت رایگان است؟"}
    PriceCheck -- "بله (price = 0)" --> SaveFree["ثبت قطعی FREE، نمایش لینک جلسه و اعلان به طرفین"]
    PriceCheck -- "خیر (پولی)" --> SavePending["ثبت موقت PENDING با مهلت ۱۵ دقیقه (مخفی‌سازی لینک جلسه)"]
    SavePending --> PayAction["ثبت کد پیگیری یکتا و ۴ رقم آخر کارت مبدا"]
    PayAction --> PaidHeld["تغییر به PAID_HELD، آزادسازی لینک جلسه و اعلان آنی بله/ایمیل به ادمین"]
    Err401 --> End(["پایان"])
    ErrGuard --> End
    Err409 --> End
    SaveFree --> End
    PaidHeld --> End
```

### ۳) نمودار معماری سیستم (System Architecture Diagram — Runflare Production)
```mermaid
flowchart LR
    Browser["مرورگر کاربر\n(موبایل / دسکتاپ)"] -- "HTTPS + SSL\n(First-Party HttpOnly Cookie)" --> Web["timeeno-web\n(Next.js 16 Standalone + /api/* Runtime Proxy)"]
    subgraph Runflare_Cluster ["کلاستر خصوصی رانفلر (Runflare Private Network)"]
        Web -- "ClusterIP HTTP / JSON" --> API["timeeno-api\n(FastAPI + Pydantic + CRUD + Security + Alembic)"]
        API -- "ClusterIP TCP/IP\n(ACID + SELECT FOR UPDATE)" --> DB[("timeeno-db\n(PostgreSQL 17.4)")]
    end
    API -- "SMTP TLS/SSL\n(noreply@timeeno.ir)" --> Mail["سرویس ایمیل رانفلر\n(OTP و اعلان‌ها)"]
    API -- "HTTPS Webhook/API\n(tapi.bale.ai)" --> Bale["پیام‌رسان بله\n(اعلان آنی مالی مدیران)"]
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
        string purpose "register_verify | email_verify | login_otp | password_reset"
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
    PLATFORM_SETTINGS {
        int id PK
        string escrow_card_number
        string escrow_card_holder
        int commission_percent
        datetime updated_at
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
        string payer_card_last4
        string payment_method
        datetime paid_at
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
| `GET` | `/api/v1/platform/payment-info` | بدون ورودی (عمومی) | مشخصات زنده کارت حساب واسط و درصد کارمزد پلتفرم از `platform_settings` (`200 OK`) | — |
| `POST` | `/api/v1/auth/register/request-code` | ایمیل، نام، اسلاگ و رمز عبور (`RegisterCodeRequest`) | بررسی یکتایی، فیلتر ایمیل‌های موقت/DNS MX و ارسال کد ۶ رقمی تایید به ایمیل (`200 OK`) | `400` ایمیل/اسلاگ تکراری یا نامعتبر / `429` محدودیت نرخ |
| `POST` | `/api/v1/auth/register/complete` | مشخصات ثبت‌نام + کد تایید ۶ رقمی (`RegisterCompleteRequest`) | ایجاد کاربر با `is_email_verified=true` و صدور خودکار نشست `HttpOnly` (`201 Created`) | `400` کد اشتباه یا منقضی / `422` خطای اعتبارسنجی |
| `POST` | `/api/v1/users` | اطلاعات ثبت‌نام مستقیم (`UserCreate` — فقط محیط توسعه/تست) | اطلاعات کاربر ایجادشده (`201 Created`) | `400` ایمیل/اسلاگ تکراری یا غیرفعال در پروداکشن / `422` |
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
| `POST` | `/api/v1/bookings/{id}/pay` | `tracking_code`، ۴ رقم آخر کارت مبدا (`payer_card_last4`) و `payment_method` + نشست مراجع | رزرو با وضعیت `PAID_HELD`، ثبت `paid_at`، آزادسازی لینک جلسه و اعلان آنی ادمین در بله/ایمیل (`200 OK`) | `400` کد پیگیری تکراری، وضعیت نامعتبر یا منقضی‌شده / `403` فقط مراجع / `422` فرمت نامعتبر |
| `POST` | `/api/v1/bookings/{id}/pay/cancel` | شناسه رزرو در URL + توکن مراجع | لغو رزرو پرداخت‌نشده و آزادسازی اسلات (`200 OK`) | `400` وضعیت نامعتبر / `403` فقط مراجع مجاز است |
| `DELETE` | `/api/v1/bookings/{id}` | شناسه رزرو + بدنه اختیاری (`reason`, `refund_card`) | لغو یک‌طرفه فوری، آزادسازی اسلات و محاسبه منصفانه جریمه (`۰٪` تا ۶ ساعت پس از رزرو با `>=24h` مانده به جلسه، `۱۰٪` پس از ۶ ساعت، `۲۵٪` زیر ۲۴ ساعت، و `۰٪` در لغو میزبان) + اعلان ادمین (`200 OK`) | `400` قبلاً لغو/انجام شده یا گذشته / `403` عدم دسترسی |
| `POST` | `/api/v1/bookings/{id}/complete` | شناسه رزرو + نشست میزبان | ثبت اتمام جلسه (`COMPLETED`)، اعلان امتیازدهی مراجع و اعلان آماده تسویه برای ادمین (`200 OK`) | `400` قبل از زمان جلسه یا پرداخت‌نشده / `403` فقط میزبان |
| `POST` | `/api/v1/bookings/{id}/reschedule` | `new_slot_id` + نشست میزبان یا مراجع | جابه‌جایی زمان نوبت به بازه آزاد دیگر با قفل بدون Deadlock (حداکثر ۲ بار) (`200 OK`) | `400` سقف مجاز یا خدمت ناهمسان / `409` پر بودن بازه |
| `GET` | `/api/v1/bookings/{id}/calendar.ics` | شناسه رزرو + نشست میزبان یا مراجع | دانلود فایل استاندارد تقویم RFC 5545 (`.ics`) (`200 OK`) | `403` فقط طرفین رزرو / `404` یافت نشد |
| `GET` | `/api/v1/admin/overview` و `/bookings` و `/users` و `/audit-logs` | نشست با نقش `admin` (`RBAC`) | آمار کلان Escrow، صف تسویه/عودت با تفکیک مبدا←مقصد (۹۵٪/۵٪)، مدیریت نقش‌ها و لاگ ممیزی فارسی (`200 OK`) | `403` فقط مدیر سیستم (`admin`) |
| `POST` | `/api/v1/admin/bookings/{id}/release` و `/refund` | `settlement_reference` + نشست `admin` | آزادسازی وجه (`PAID_HELD → RELEASED`) یا تکمیل عودت (`REFUND_PENDING → REFUNDED`) (`200 OK`) | `400` وضعیت نامعتبر / `403` فقط مدیر سیستم |
| `GET` و `PUT` | `/api/v1/admin/settings/payment` | نشست `admin` + (`escrow_card_number`, `escrow_card_holder`) | مشاهده یا به‌روزرسانی زنده کارت حساب واسط پلتفرم + وضعیت اتصال بات بله (`200 OK`) | `403` فقط مدیر سیستم / `422` کارت نامعتبر |
| `GET` و `POST` | `/api/v1/admin/settings/bale/chats` و `/bale/test` | نشست `admin` | شناسایی خودکار `chat_id` گفتگوهای بات بله (`getUpdates`) و ارسال پیام تست آنی به بله (`200 OK`) | `400` توکن/چت‌ایدی نامعتبر / `403` فقط مدیر سیستم |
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
* **بک‌اند (`timeeno-api` — FastAPI + Docker):** سرویس ابری Docker با فایل ریشه `Dockerfile.backend` (پورت داخلی `8000`، شبکه خصوصی `ClusterIP` بدون نیاز به افشای مستقیم روی اینترنت). هنگام اجرا ابتدا هر **۲۰ مایگریشن** `alembic upgrade head` (تا نسخه `f4a91c82b1d0`) را اعمال کرده و سپس `uvicorn` را با `--proxy-headers` بالا می‌آورد — منابع: `512 MB RAM` / `0.25 GHz CPU` / `1 GB Storage`.
* **فرانت‌اند (`timeeno-web` — Next.js 16 Standalone + Docker):** سرویس ابری Docker با فایل ریشه `Dockerfile.frontend` (پورت داخلی `3000`، خروجی سبک `output: "standalone"`). تنها دروازه عمومی سامانه روی **`https://timeeno.ir`** با گواهی رایگان **Let's Encrypt SSL** است. تمام درخواست‌های `/api/*` از طریق Route Handler پویا در `frontend/app/api/[...path]/route.ts` در **زمان اجرا (Runtime)** روی شبکه خصوصی به `BACKEND_INTERNAL_URL` پروکسی می‌شوند تا کوکی‌های امن **`HttpOnly; Secure; SameSite=Lax`** به صورت First-Party عمل کنند — منابع: `768 MB RAM` / `0.25 GHz CPU` / `1 GB Storage`.
* **سرویس ایمیل واقعی (`noreply@timeeno.ir`) و بات رایگان پیام‌رسان بله (`tapi.bale.ai`):** سرویس ایمیل اختصاصی روی `smtp-ir-01.runflare.com` با رکوردهای DNS (SPF و MX) برای ارسال واقعی کدهای تایید ثبت‌نام، ورود با ایمیل، بازیابی رمز عبور و اعلان‌های رزرو؛ به همراه یکپارچه‌سازی زنده و کاملاً رایگان با **بات بله (Bale Bot API)** برای ارسال گزارش لحظه‌ای واریزهای امانی (مبدا ← مقصد، ۴ رقم آخر کارت، کد پیگیری و تفکیک سهم ۹۵٪/۵٪)، لغوهای پولی و جلسات آماده تسویه مستقیم به گوشی مدیران سیستم در کمتر از ۱ ثانیه.
* **توجیه هزینه‌ها و محدودیت‌ها:** کل پلن ۳ آیتمه پروژه (`1.5 GB RAM` + `0.75 GHz CPU` + `3 GB Storage` + `60 GB ترافیک رایگان`) با مدل پرداخت ساعتی رانفلر حدود **۶۶۰ هزار تومان در ماه (~۲۲ هزار تومان در روز)** هزینه دارد و بدون Cold Start و بدون محدودیت تحریم/فیلترینگ روی دامنه `.ir` سرویس می‌دهد. محدودیت فعلی در ترافیک بسیار بالا، In-Memory بودن Rate Limiter در یک Worker واحد است که در مقیاس بزرگ‌تر به سادگی با Redis جایگزین می‌شود.

### گام‌های بازتولید استقرار روی رانفلر (Runflare Deployment Steps)
1. **پایگاه داده (`timeeno-db`):** ساخت دیتابیس PostgreSQL 17.4 و کپی رشته اتصال داخلی (`uri (internal)`).
2. **بک‌اند (`timeeno-api`):** ساخت سرویس Docker (پورت `8000`)، اتصال به مخزن GitHub با فایل `Dockerfile.backend` و تنظیم متغیرهای محیطی `ENVIRONMENT=production`، `DATABASE_URL`، `SECRET_KEY`، `CORS_ORIGINS=https://timeeno.ir,https://www.timeeno.ir`، `ADMIN_EMAILS`، `APP_PUBLIC_URL=https://timeeno.ir`، `COOKIE_SECURE=true`، `COOKIE_SAMESITE=lax`، متغیرهای `SMTP_*` (`smtp-ir-01.runflare.com`) و متغیرهای اختیاری بات بله (`BALE_BOT_TOKEN` و `BALE_ADMIN_CHAT_ID`).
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
* **تست‌های خودکار بک‌اند (`pytest` — ۲۵ تست خودکار پاس‌شده در ۶ مجموعه تست):** با دستور `.\.venv\Scripts\python.exe -m pytest -v tests` در پوشه `backend` اجرا می‌شوند و کل سناریوهای سلامت دیتابیس (`/api/health`)، احراز هویت `HttpOnly Cookie` و چرخش `Refresh Token`، ثبت‌نام ۲ مرحله‌ای با تایید ایمیل و مسدودسازی ایمیل‌های موقت، خروج واقعی سروری (`token_version++`)، کد یک‌بارمصرف `Email OTP` (تایید ایمیل، ورود بدون رمز و بازیابی رمز)، `Rate Limiting (429)`، مسدودسازی XSS روی آواتار `SVG` و قدرت رمز عبور، تست همزمانی واقعی ۵ ترد موازی روی PostgreSQL (`1×201` و `4×409`)، مهلت ۱۵ دقیقه‌ای پرداخت (`Lazy Expiration / expires_at`) و `Price Snapshot`، اعتبارسنجی ۴ رقم آخر کارت مبدا (`payer_card_last4`)، سیاست لغو منصفانه (مهلت ۶ ساعته رایگان / ۱۰٪ / ۲۵٪)، جابه‌جایی نوبت (`Reschedule`)، ثبت اتمام جلسه (`COMPLETED`)، خروجی تقویم `.ics`، محرمانگی لینک جلسه و کارت عودت، تنظیم زنده کارت واسط (`platform_settings`)، اعلان‌های مالی ادمین و بات بله، و کنترل دسترسی `RBAC` کنسول `/admin` (`PAID_HELD → RELEASED` و `REFUND_PENDING → REFUNDED` + `AuditLog`) را پوشش می‌دهند.
* **تست و بررسی فرانت‌اند:** بررسی کامل تایپ‌ها (`npx tsc --noEmit`) و بیلد تولیدی کامل (`npm run build` — ۱۰ مسیر کامل شامل `/`، `/login`، `/dashboard`، `/admin`، `/book/[slug]`، `/prototype`، `/api/[...path]`، `/not-found` و `Error Boundary`) در پوشه `frontend` بدون خطا انجام می‌شود.
* **تست تعاملی APIها (Swagger UI):** در آدرس `http://127.0.0.1:8001/docs` تمامی مسیرها به‌صورت زنده قابل بررسی هستند.

---

## 👥 ۸. اعضای تیم، مسئولیت‌ها و وضعیت پیشرفت (Team & Progress)

| نام و نام خانوادگی | نقش و مسئولیت‌های مهندسی در پروژه |
| :--- | :--- |
| **کسرا باقری** | **توسعه‌دهنده بک‌اند، پایگاه داده و استقرار ابری:** طراحی مدل‌های داده و ERD، پیاده‌سازی ۲۰ مایگریشن PostgreSQL و Alembic، توسعه APIهای RESTful با FastAPI، پیاده‌سازی سیستم IAM (`HttpOnly Cookie`، چرخش `Refresh Token`، `Email OTP` و `RBAC`)، مدیریت همزمانی رزروها (`SELECT FOR UPDATE`)، منطق تسویه امانی و پنل مالی `/admin`، استقرار Docker روی رانفلر (`https://timeeno.ir`) و اتصال زنده ایمیل و بات بله. |
| **میبینا شاهکلایی** | **توسعه‌دهنده فرانت‌اند و رابط کاربری:** طراحی و پیاده‌سازی پروتوتایپ کلیک‌پذیر Figma و نسخه محلی `/prototype`، توسعه صفحات و کامپوننت‌های اصلی با Next.js و Tailwind CSS، مدیریت وضعیت صفحه (State) و فرم‌های داشبورد، و اتصال صفحات به APIهای بک‌اند. |
| **شقایق خوبکار** | **توسعه‌دهنده فرانت‌اند و تجربه کاربری (UI/UX):** طراحی و توسعه جریان‌های کاربری (User Journeys)، پیاده‌سازی تقویم شمسی (Jalali Calendar) و تم روشن پیش‌فرض در تمام صفحات، پیاده‌سازی اعتبارسنجی لحظه‌ای فرم‌های ورود و رزرو (`Real-time Validation`)، اسکلت‌های بارگذاری (`Loading Skeletons`) و هم‌ترازی نوار ناوبری دسکتاپ و موبایل. |

> *تمامی اعضای تیم در تحلیل نیازمندی‌ها، نگارش داستان‌های کاربر (MoSCoW)، طراحی دیاگرام‌های معماری و UML، یکپارچه‌سازی لایه‌ها و تست سرتاسری (E2E) سیستم مشارکت فعال و مشترک دارند.*

### 📌 وضعیت فعلی (ارائه سوم — نسخه ۱.۰ مستقر روی HTTPS)
* **تکمیل‌شده و مستقر روی [https://timeeno.ir](https://timeeno.ir):**
  - **IAM، ضداسپم و امنیت پروداکشن:** ثبت‌نام ۲ مرحله‌ای با **تایید الزامی ایمیل پیش از ایجاد حساب** (`/auth/register/request-code` و `/register/complete`)، مسدودسازی ایمیل‌های موقت/جعلی و بررسی رکورد DNS MX در Production، مسدودسازی شناسه‌های رزروشده، نشست‌های `HttpOnly; Secure` + چرخش قفل‌شده `Refresh Token`، خروج واقعی در سرور (`token_version`)، ورود سریع با کد ایمیل، بازیابی رمز عبور، `Rate Limiting` مقاوم در برابر جعل `X-Forwarded-For`، کنترل نقش `RBAC` و هدرهای امنیتی شامل `HSTS`.
  - **حسابداری امانی، کنسول `/admin` و اعلان آنی بله:** ثبت الزامی ۴ رقم آخر کارت مبدا (`payer_card_last4`) و کد پیگیری بانکی یکتا، تفکیک شفاف **مبدا ← مقصد** و محاسبه خودکار سهم متخصص (۹۵٪) و کارمزد پلتفرم (۵٪)، خروجی اکسل `CSV` با پشتیبانی کامل فارسی (`UTF-8 BOM`)، تغییر زنده شماره کارت حساب واسط از داخل پنل بدون ری‌استارت سرور (`platform_settings`)، لاگ ممیزی کاملاً فارسی (`AuditLog`) و ارسال آنی گزارش واریز/عودت/آماده تسویه به پیام‌رسان **بله (Bale Bot)** و ایمیل مدیران.
  - **حفاظت منطقی و تجربه کاربری در سطح Calendly:** جلوگیری از قفل کردن تقویم (حداکثر ۲ نوبت معلق هم‌زمان)، جلوگیری از تداخل تقویم مراجع، محرمانگی کامل لینک جلسه تا پیش از پرداخت، محافظت از کارت بازگشت وجه مراجع، قانون لغو منصفانه (مهلت ۶ ساعته رایگان پس از رزرو در صورت باقی‌ماندن بیش از ۲۴ ساعت تا جلسه، ۱۰٪ پس از ۶ ساعت و ۲۵٪ زیر ۲۴ ساعت) و بستن راه دور زدن جریمه با جابه‌جایی زیر ۲۴ ساعت، تقویم شمسی با انتخاب روز افقی و دسته‌بندی ساعات (صبح/ظهر/عصر)، شمارنده زمان‌های آزاد روی هر خدمت، اسکلت‌های بارگذاری و اعتبارسنجی لحظه‌ای فرم‌ها، افزودن سریع به تقویم گوگل و `.ics` (`@timeeno.ir`) و طراحی واکنش‌گرای موبایل در دو حالت روشن (پیش‌فرض) و تیره.
  - **تضمین کیفیت و استقرار واقعی:** **۲۵ تست خودکار پاس‌شده** (شامل تست همزمانی ۵ ترد موازی روی PostgreSQL، تست ثبت‌نام ۲ مرحله‌ای، تست ضداسپم، تست سیاست لغو و تست‌های مالی/بله)، بیلد تمیز فرانت (`output: "standalone"`)، استقرار زنده HTTPS روی **Runflare** با Auto-Deploy از GitHub، ایمیل رسمی **`noreply@timeeno.ir`** و بات زنده بله.

### 🔭 محدودیت‌های شناخته‌شده و کارهای آینده (خارج از محدوده MVP)
* **درگاه پرداخت خودکار شاپرک (IPG):** در فاز فعلی به دلیل نیاز به اینماد و قرارداد رسمی شاپرک، پرداخت امانی به‌صورت کارت‌به‌کارت با ثبت کد پیگیری یکتا، ۴ رقم آخر کارت مبدا و تایید/تسویه دستی در کنسول `/admin` (همراه با اعلان آنی بله) پیاده‌سازی شده است؛ افزودن درگاه آنلاین (مانند زرین‌پال یا زیبال) بدون تغییر در مدل امانی قابل اتصال است.
* **یادآوری خودکار پیامکی (SMS):** ارسال اعلان‌ها هم‌اکنون از طریق ایمیل اختصاصی (`noreply@timeeno.ir`)، اعلان درون‌برنامه‌ای و بات رایگان بله انجام می‌شود؛ اتصال به وب‌سرویس پیامکی (مانند کاوه‌نگار) در فاز تجاری‌سازی قابل افزودن است.
* **مقیاس‌پذیری چندنودی Rate Limiter و همگام‌سازی دوطرفه تقویم گوگل:** در ترافیک بسیار بالا جایگزینی Rate Limiter درون‌حافظه‌ای با Redis و افزودن Google Calendar OAuth Sync (فراتر از خروجی یک‌طرفه `.ics` فعلی) در نقشه راه نسخه بعدی قرار دارد.

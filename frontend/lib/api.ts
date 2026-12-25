const SERVER_API_URL = (
  process.env.BACKEND_INTERNAL_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  "http://127.0.0.1:8001"
).replace(/\/$/, "");

// در مرورگر از مسیر هم‌دامنه (Same-Origin Next.js Proxy) استفاده می‌شود تا کوکی‌های HttpOnly بدون مشکل CORS/SameSite عمل کنند
export const getApiOrigin = () => (typeof window !== "undefined" ? "" : SERVER_API_URL);
export const getApiV1Base = () => `${getApiOrigin()}/api/v1`;

export interface CachedUserInfo {
  id?: number;
  fullName: string;
  email?: string;
  slug: string;
  headline?: string;
  bio?: string;
  phoneNumber?: string;
  role?: string;
  isEmailVerified?: boolean;
}

const USER_CACHE_KEY = "soloportal_demo_user";
const LEGACY_TOKEN_KEY = "soloportal_token";

export function getCachedUser(): CachedUserInfo | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(USER_CACHE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && (parsed.slug || parsed.fullName || parsed.email)) {
      return parsed as CachedUserInfo;
    }
  } catch {
    // نادیده گرفتن
  }
  return null;
}

export function setCachedUser(user: CachedUserInfo): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(LEGACY_TOKEN_KEY);
  localStorage.setItem(USER_CACHE_KEY, JSON.stringify(user));
}

export function clearCachedUser(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(LEGACY_TOKEN_KEY);
  localStorage.removeItem(USER_CACHE_KEY);
  localStorage.removeItem("soloportal_bank_card_number");
  localStorage.removeItem("soloportal_bank_card_holder");
}

export async function checkBackendHealth() {
  const response = await fetch(`${getApiOrigin()}/api/health`, {
    cache: "no-store",
    credentials: "include",
  });

  if (!response.ok) {
    throw new Error("Backend connection failed");
  }

  return response.json();
}

const ERROR_TRANSLATIONS: Record<string, string> = {
  "Incorrect email or password": "ایمیل یا رمز عبور اشتباه است.",
  "Incorrect email or password.": "ایمیل یا رمز عبور اشتباه است.",
  "User with this email already exists.": "حساب کاربری با این ایمیل قبلاً ثبت شده است.",
  "User with this slug already exists.": "این شناسه پورتال (اسلاگ) قبلاً انتخاب شده است.",
  "User not found.": "کاربر یا پورتال مورد نظر یافت نشد.",
  "This time slot overlaps with an existing slot.": "این بازه زمانی با یکی از بازه‌های قبلی شما تداخل دارد.",
  "Cannot delete a time slot that is already booked.": "امکان حذف بازه‌ای که قبلاً رزرو شده وجود ندارد.",
  "Cannot create a time slot for an inactive service.": "امکان ثبت بازه زمانی برای خدمت غیرفعال وجود ندارد.",
  "Cannot create time slots for an inactive service.": "امکان ثبت بازه‌های زمانی برای خدمت غیرفعال وجود ندارد.",
  "Cannot pay for a cancelled or cancel-pending booking.": "امکان پرداخت برای نوبت لغوشده یا در انتظار تایید لغو وجود ندارد.",
  "Cannot review a cancelled booking.": "امکان ثبت نظر برای نوبت لغوشده وجود ندارد.",
  "Review already submitted for this booking.": "نظر شما قبلاً برای این نوبت ثبت شده است.",
  "Only cancelled bookings can be deleted from history.": "فقط نوبت‌های لغوشده قابل حذف از تاریخچه هستند.",
  "Booking is already cancelled.": "این نوبت قبلاً لغو شده است.",
  "Cancellation request is already pending approval.": "درخواست لغو این نوبت قبلاً ثبت شده و در انتظار تایید است.",
  "Slug must contain only lowercase English letters, numbers, and hyphens.": "اسلاگ فقط باید شامل حروف انگلیسی، عدد و خط تیره (-) باشد.",
  "Not enough permissions": "شما دسترسی لازم برای انجام این عملیات را ندارید.",
  "end_date must be on or after start_date": "تاریخ پایان باید برابر یا بعد از تاریخ شروع باشد.",
  "Date range cannot exceed 60 days": "بازه انتخابی نمی‌تواند بیشتر از ۶۰ روز باشد.",
  "daily_end_time must be after daily_start_time": "ساعت پایان کار روزانه باید بعد از ساعت شروع باشد.",
  "end_time must be after start_time": "ساعت پایان باید بعد از ساعت شروع باشد.",
  "weekdays must be integers between 0 (Mon) and 6 (Sun)": "روزهای هفته انتخاب‌شده معتبر نیستند.",
  "Booking not found.": "نوبت مورد نظر یافت نشد.",
  "No pending cancellation request found for this booking.": "درخواست لغو فعالی برای این نوبت وجود ندارد.",
  "No pending cancellation request to withdraw.": "درخواست لغوی برای انصراف وجود ندارد.",
  "Booking is already paid or free.": "این نوبت قبلاً پرداخت شده یا رایگان است.",
  "Only pending unpaid bookings can be aborted at checkout.": "فقط نوبت‌های در انتظار پرداخت قابل انصراف از درگاه هستند.",
  "Inactive user account.": "حساب کاربری غیرفعال است.",
  "User with this email or slug already exists.": "حساب کاربری با این ایمیل یا اسلاگ قبلاً ثبت شده است.",
  "Time slot not found.": "بازه زمانی مورد نظر یافت نشد.",
  "Service not found.": "خدمت مورد نظر یافت نشد.",
  "This time slot is already booked, invalid for this service, or does not exist.": "این بازه زمانی قبلاً رزرو شده یا دیگر در دسترس نیست.",
  "Only the host can approve this cancellation request.": "فقط متخصص می‌تواند این درخواست لغو را تایید کند.",
  "Only the client can approve this cancellation request.": "فقط مراجع می‌تواند این درخواست لغو را تایید کند.",
  "Only the host can update the meeting link.": "فقط متخصص می‌تواند لینک جلسه را ویرایش کند.",
  "Only the booking client can complete payment.": "فقط مراجع ثبت‌کننده نوبت می‌تواند پرداخت را انجام دهد.",
  "Only the booking client can cancel unpaid checkout.": "فقط مراجع ثبت‌کننده می‌تواند پرداخت ناتمام را لغو کند.",
  "Only the booking client can submit a review.": "فقط مراجع ثبت‌کننده می‌تواند امتیاز و نظر ثبت کند.",
  "Host not found for this booking.": "اطلاعات متخصص برای این نوبت یافت نشد.",
  "Could not validate credentials": "نشست کاربری شما منقضی شده است. لطفاً دوباره وارد شوید.",
  "Refresh token missing.": "نشست کاربری شما منقضی شده است. لطفاً دوباره وارد شوید.",
  "Invalid refresh token.": "نشست کاربری نامعتبر است. لطفاً دوباره وارد شوید.",
};

function localizeErrorMessage(raw: string): string {
  const cleaned = raw.replace(/^Value error,\s*/i, "").trim();
  if (ERROR_TRANSLATIONS[cleaned]) {
    return ERROR_TRANSLATIONS[cleaned];
  }
  if (cleaned.startsWith("Not enough permissions")) {
    return "شما دسترسی لازم برای انجام این عملیات را ندارید.";
  }
  if (cleaned.includes("does not match service duration")) {
    return "مدت زمان بازه انتخابی با مدت زمان خدمت هم‌خوانی ندارد.";
  }
  if (cleaned.startsWith("String should have at least")) {
    const match = cleaned.match(/at least (\d+)/);
    return match
      ? `متن واردشده باید حداقل ${Number(match[1]).toLocaleString("fa-IR")} کاراکتر باشد.`
      : "طول مقدار واردشده کمتر از حد مجاز است.";
  }
  if (cleaned.startsWith("String should have at most")) {
    const match = cleaned.match(/at most (\d+)/);
    return match
      ? `متن واردشده نمی‌تواند بیشتر از ${Number(match[1]).toLocaleString("fa-IR")} کاراکتر باشد.`
      : "طول مقدار واردشده بیشتر از حد مجاز است.";
  }
  if (cleaned.includes("Input should be less than or equal to")) {
    return "مقدار واردشده بیشتر از سقف مجاز است.";
  }
  if (cleaned.includes("Input should be greater than or equal to")) {
    return "مقدار واردشده کمتر از حد مجاز است.";
  }
  if (cleaned.includes("valid email address")) {
    return "فرمت نشانی ایمیل واردشده معتبر نیست.";
  }
  return cleaned;
}

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

// قفل مشترک برای جلوگیری از ارسال هم‌زمان چند درخواست refresh
let activeRefreshPromise: Promise<boolean> | null = null;

async function tryRefreshSession(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (!activeRefreshPromise) {
    activeRefreshPromise = fetch(`${getApiV1Base()}/auth/refresh`, {
      method: "POST",
      credentials: "include",
      cache: "no-store",
    })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        activeRefreshPromise = null;
      });
  }
  return activeRefreshPromise;
}

export async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {},
  requireAuth: boolean = false,
  _retriedAfterRefresh: boolean = false
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string>),
  };

  const response = await fetch(`${getApiV1Base()}${endpoint}`, {
    cache: "no-store",
    credentials: "include",
    ...options,
    headers,
  });

  if (!response.ok) {
    // تازه‌سازی خودکار کوکی نشست در صورت انقضای Access Token (بدون نیاز به لاگین مجدد کاربر)
    if (
      response.status === 401 &&
      requireAuth &&
      !_retriedAfterRefresh &&
      typeof window !== "undefined" &&
      !endpoint.startsWith("/auth/refresh") &&
      !endpoint.startsWith("/auth/login")
    ) {
      const refreshed = await tryRefreshSession();
      if (refreshed) {
        return apiRequest<T>(endpoint, options, requireAuth, true);
      }
      clearCachedUser();
      throw new ApiError("نشست کاربری شما منقضی شده است. لطفاً دوباره وارد شوید.", 401);
    }

    if (response.status === 401 && requireAuth && typeof window !== "undefined") {
      clearCachedUser();
      throw new ApiError("نشست کاربری شما منقضی شده است. لطفاً دوباره وارد شوید.", 401);
    }

    let errorDetail = "خطایی در ارتباط با سرور رخ داد.";
    try {
      const errData = await response.json();
      if (response.status === 409) {
        errorDetail =
          typeof errData.detail === "string" && errData.detail.trim()
            ? localizeErrorMessage(errData.detail)
            : "این بازه هم‌اکنون رزرو شده است.";
      } else if (typeof errData.detail === "string") {
        errorDetail = localizeErrorMessage(errData.detail);
      } else if (Array.isArray(errData.detail) && errData.detail[0]?.msg) {
        errorDetail = localizeErrorMessage(String(errData.detail[0].msg));
      }
    } catch {
      if (response.status === 409) {
        errorDetail = "این بازه هم‌اکنون رزرو شده است.";
      }
    }
    throw new ApiError(errorDetail, response.status);
  }

  if (response.status === 204) {
    return {} as T;
  }

  return response.json();
}

export async function logoutSession(): Promise<void> {
  try {
    await fetch(`${getApiV1Base()}/auth/logout`, {
      method: "POST",
      credentials: "include",
      cache: "no-store",
    });
  } catch {
    // در صورت قطعی موقت سرور، کش محلی همچنان پاک می‌شود
  } finally {
    clearCachedUser();
  }
}

export async function syncSessionUser(): Promise<CachedUserInfo | null> {
  try {
    const me = await apiRequest<{
      id: number;
      full_name: string;
      email: string;
      slug: string;
      headline?: string | null;
      bio?: string | null;
      phone_number?: string | null;
      role?: string;
      is_email_verified?: boolean;
    }>("/auth/me", { method: "GET" }, true);
    const info: CachedUserInfo = {
      id: me.id,
      fullName: me.full_name,
      email: me.email,
      slug: me.slug,
      headline: me.headline || "",
      bio: me.bio || "",
      phoneNumber: me.phone_number || "",
      role: me.role || "user",
      isEmailVerified: Boolean(me.is_email_verified),
    };
    setCachedUser(info);
    return info;
  } catch {
    clearCachedUser();
    return null;
  }
}

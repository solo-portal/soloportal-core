const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8001";
const BASE_URL = `${API_URL}/api/v1`;

export async function checkBackendHealth() {
  const response = await fetch(`${API_URL}/api/health`, {
    cache: "no-store",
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

export async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {},
  requireAuth: boolean = false
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string>),
  };

  if (requireAuth && typeof window !== "undefined") {
    const token = localStorage.getItem("soloportal_token");
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
  }

  const response = await fetch(`${BASE_URL}${endpoint}`, {
    cache: "no-store",
    ...options,
    headers,
  });

  if (!response.ok) {
    if (response.status === 401 && requireAuth && typeof window !== "undefined") {
      localStorage.removeItem("soloportal_token");
      localStorage.removeItem("soloportal_demo_user");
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
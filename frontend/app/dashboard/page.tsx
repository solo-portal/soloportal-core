"use client";

import { useState, useLayoutEffect, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import DatePicker, { DateObject } from "react-multi-date-picker";
import persian from "react-date-object/calendars/persian";
import persian_fa from "react-date-object/locales/persian_fa";
import gregorian from "react-date-object/calendars/gregorian";
import gregorian_en from "react-date-object/locales/gregorian_en";
import { apiRequest, ApiError, clearCachedUser, getApiV1Base, logoutSession, setCachedUser } from "@/lib/api";

const toEnglishDigits = (val: string) =>
  val
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));

const getLocalDateIso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const PLATFORM_CARD_NUMBER =
  process.env.NEXT_PUBLIC_PLATFORM_CARD_NUMBER || "6037-6976-4456-7411";
const PLATFORM_CARD_HOLDER =
  process.env.NEXT_PUBLIC_PLATFORM_CARD_HOLDER || "حساب واسط پلتفرم سولوپورتال";

type DashboardTab =
  | "overview"
  | "bookings"
  | "my-bookings"
  | "customers"
  | "services"
  | "schedule"
  | "profile";

interface UserProfile {
  id: number;
  email: string;
  full_name: string;
  slug: string;
  headline?: string | null;
  bio?: string | null;
  avatar_url?: string | null;
  phone_number?: string | null;
  birth_date?: string | null;
  province?: string | null;
  city?: string | null;
  education?: string | null;
  experience_years?: number | null;
  bank_card_number?: string | null;
  bank_card_holder?: string | null;
  role?: string;
  is_email_verified?: boolean;
}

const IRAN_PROVINCES = [
  "آذربایجان شرقی",
  "آذربایجان غربی",
  "اردبیل",
  "اصفهان",
  "البرز",
  "ایلام",
  "بوشهر",
  "تهران",
  "چهارمحال و بختیاری",
  "خراسان جنوبی",
  "خراسان رضوی",
  "خراسان شمالی",
  "خوزستان",
  "زنجان",
  "سمنان",
  "سیستان و بلوچستان",
  "فارس",
  "قزوین",
  "قم",
  "کردستان",
  "کرمان",
  "کرمانشاه",
  "کهگیلویه و بویراحمد",
  "گلستان",
  "گیلان",
  "لرستان",
  "مازندران",
  "مرکزی",
  "هرمزگان",
  "همدان",
  "یزد",
];

interface HostStats {
  total_bookings: number;
  upcoming_bookings: number;
  completed_bookings?: number;
  total_revenue: number;
  held_revenue?: number;
  released_revenue?: number;
  penalty_income?: number;
  pending_refunds_count?: number;
  platform_fee?: number;
  net_revenue?: number;
  active_clients: number;
}

interface CustomerSummary {
  key: string;
  client_name: string;
  client_email: string;
  client_phone: string;
  total_sessions: number;
  confirmed_sessions: number;
  total_paid: number;
  last_session: string;
}

interface BookingItem {
  id: number;
  client_name: string;
  client_email: string;
  client_phone: string;
  service_id: number;
  service_title?: string;
  start_time: string;
  end_time?: string;
  price?: number;
  status: "confirmed" | "cancelled" | string;
  created_at?: string;
  notes?: string;
  meeting_link?: string | null;
  payment_status?: string;
  price_snapshot?: number;
  amount_paid?: number;
  tracking_code?: string | null;
  payer_card_last4?: string | null;
  paid_at?: string | null;
  penalty_amount?: number;
  refund_amount?: number;
  client_refund_card?: string | null;
  cancel_reason?: string | null;
  expires_at?: string | null;
  completed_at?: string | null;
  settled_at?: string | null;
  settlement_reference?: string | null;
  rescheduled_count?: number;
  has_review?: boolean;
  host_name?: string;
  host_slug?: string;
  client?: {
    id: number;
    full_name: string;
    email: string;
    slug: string;
  } | null;
  slot?: {
    start_time: string;
    end_time?: string;
    service?: {
      title?: string;
      price?: number;
    };
    user?: {
      full_name?: string;
      slug?: string;
    };
  };
}

interface DashboardService {
  id: number;
  title: string;
  duration_minutes: number;
  description: string;
  price: number;
  meeting_link?: string | null;
  is_active?: boolean;
}

interface SessionItem {
  id: number;
  ip_address?: string | null;
  user_agent?: string | null;
  created_at: string;
  expires_at: string;
}

interface TimeSlotItem {
  id: number;
  service_id: number;
  start_time: string;
  end_time: string;
  is_booked: boolean;
  service?: {
    title?: string;
  };
}

interface NotificationItem {
  id: number;
  title: string;
  message: string;
  type: string;
  booking_id?: number | null;
  is_read: boolean;
  created_at: string;
}

export default function FreelancerDashboardPage() {
  const router = useRouter();
  const headerRef = useRef<HTMLElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const didAutoCleanupExpiredSlotsRef = useRef<boolean>(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: "success" | "info" | "error" } | null>(null);
  const [copiedTrackingCode, setCopiedTrackingCode] = useState<boolean>(false);

  const showToast = useCallback((text: string, tone: "success" | "info" | "error" = "success") => {
    setToast({ text, tone });
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
    }, 3000);
  }, []);
  const [isDark, setIsDark] = useState<boolean>(false);
  const [isMounted, setIsMounted] = useState<boolean>(false);

  const [activeTab, setActiveTab] = useState<DashboardTab>("overview");
  const [userName, setUserName] = useState<string>("");
  const [userSlug, setUserSlug] = useState<string>("");
  const [userRole, setUserRole] = useState<string>("user");
  const [isEmailVerified, setIsEmailVerified] = useState<boolean>(false);
  const [verifyOtpSent, setVerifyOtpSent] = useState<boolean>(false);
  const [verifyOtpCode, setVerifyOtpCode] = useState<string>("");
  const [verifyDevOtpHint, setVerifyDevOtpHint] = useState<string>("");
  const [verifyOtpLoading, setVerifyOtpLoading] = useState<boolean>(false);
  const [activeSessions, setActiveSessions] = useState<SessionItem[]>([]);
  const [isLoggingOutAll, setIsLoggingOutAll] = useState<boolean>(false);
  const [cancelReasonInput, setCancelReasonInput] = useState<string>("");
  const [cancelRefundCardInput, setCancelRefundCardInput] = useState<string>("");
  const [rescheduleTarget, setRescheduleTarget] = useState<{
    booking: BookingItem;
    mode: "host" | "client";
  } | null>(null);
  const [rescheduleSlots, setRescheduleSlots] = useState<TimeSlotItem[]>([]);
  const [selectedNewSlotId, setSelectedNewSlotId] = useState<number | null>(null);
  const [isLoadingRescheduleSlots, setIsLoadingRescheduleSlots] = useState<boolean>(false);
  const [isRescheduling, setIsRescheduling] = useState<boolean>(false);
  const [userHeadline, setUserHeadline] = useState<string>("");
  const [userBio, setUserBio] = useState<string>("");
  const [userPhone, setUserPhone] = useState<string>("");
  const [savedAvatarUrl, setSavedAvatarUrl] = useState<string>("");
  const [savedProfileMeta, setSavedProfileMeta] = useState<{
    hasLocation: boolean;
    hasExperienceOrEdu: boolean;
    hasBankCard: boolean;
  }>({ hasLocation: false, hasExperienceOrEdu: false, hasBankCard: false });
  const [showPastSlots, setShowPastSlots] = useState<boolean>(false);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [apiError, setApiError] = useState<string>("");
  const [modalError, setModalError] = useState<string>("");
  const [meetingLinkMessage, setMeetingLinkMessage] = useState<string>("");

  // وضعیت‌های فرم ویرایش پروفایل (تسک ۴)
  const [profileFullName, setProfileFullName] = useState<string>("");
  const [profileHeadline, setProfileHeadline] = useState<string>("");
  const [profileBio, setProfileBio] = useState<string>("");
  const [profileSlug, setProfileSlug] = useState<string>("");
  const [profilePhone, setProfilePhone] = useState<string>("");
  const [profileEmail, setProfileEmail] = useState<string>("");
  const [profileAvatarUrl, setProfileAvatarUrl] = useState<string>("");
  const [profileBirthDate, setProfileBirthDate] = useState<string>("");
  const [profileBirthDateObj, setProfileBirthDateObj] = useState<DateObject | null>(null);
  const [profileProvince, setProfileProvince] = useState<string>("");
  const [profileCity, setProfileCity] = useState<string>("");
  const [profileEducation, setProfileEducation] = useState<string>("");
  const [profileExperienceYears, setProfileExperienceYears] = useState<string>("");
  const [profileBankCardNumber, setProfileBankCardNumber] = useState<string>("");
  const [profileBankCardHolder, setProfileBankCardHolder] = useState<string>("");
  const [isSavingProfile, setIsSavingProfile] = useState<boolean>(false);
  const [profileMessage, setProfileMessage] = useState<string>("");
  const [profileError, setProfileError] = useState<string>("");

  // وضعیت‌های تغییر رمز عبور
  const [currentPassword, setCurrentPassword] = useState<string>("");
  const [newPassword, setNewPassword] = useState<string>("");
  const [confirmPassword, setConfirmPassword] = useState<string>("");
  const [isChangingPassword, setIsChangingPassword] = useState<boolean>(false);
  const [passwordMessage, setPasswordMessage] = useState<string>("");
  const [passwordError, setPasswordError] = useState<string>("");

  // وضعیت‌های ثبت امتیاز و نظر مراجع
  const [bookingToReview, setBookingToReview] = useState<BookingItem | null>(null);
  const [reviewRating, setReviewRating] = useState<number>(5);
  const [reviewComment, setReviewComment] = useState<string>("");
  const [isSubmittingReview, setIsSubmittingReview] = useState<boolean>(false);

  // آمار
  const [stats, setStats] = useState<HostStats>({
    total_bookings: 0,
    upcoming_bookings: 0,
    total_revenue: 0,
    active_clients: 0,
  });

  // وضعیت‌های مدیریت رزروها
  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [myBookings, setMyBookings] = useState<BookingItem[]>([]);
  const [bookingFilter, setBookingFilter] = useState<"all" | "confirmed" | "completed" | "cancelled">("all");
  const [bookingSearch, setBookingSearch] = useState<string>("");
  const [selectedBooking, setSelectedBooking] = useState<BookingItem | null>(null);
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerSummary | null>(null);
  const [customerSearch, setCustomerSearch] = useState<string>("");
  const [bookingToCancel, setBookingToCancel] = useState<{
    booking: BookingItem;
    mode: "host" | "client";
  } | null>(null);
  const [isCancellingBooking, setIsCancellingBooking] = useState<boolean>(false);
  const [itemToDelete, setItemToDelete] = useState<
    | { type: "service"; service: DashboardService }
    | { type: "slot"; slot: TimeSlotItem }
    | null
  >(null);
  const [isDeletingItem, setIsDeletingItem] = useState<boolean>(false);
  const [historyToDelete, setHistoryToDelete] = useState<{
    booking: BookingItem;
    mode: "host" | "client";
  } | null>(null);
  const [isDeletingHistory, setIsDeletingHistory] = useState<boolean>(false);
  const [busyBookingId, setBusyBookingId] = useState<number | null>(null);
  const [bookingToPay, setBookingToPay] = useState<BookingItem | null>(null);
  const [dashboardTrackingCode, setDashboardTrackingCode] = useState<string>("");
  const [dashboardPayerCardLast4, setDashboardPayerCardLast4] = useState<string>("");
  const [isDashboardCardCopied, setIsDashboardCardCopied] = useState<boolean>(false);
  const [platformCardNumber, setPlatformCardNumber] = useState<string>(PLATFORM_CARD_NUMBER);
  const [platformCardHolder, setPlatformCardHolder] = useState<string>(PLATFORM_CARD_HOLDER);

  // وضعیت‌های مدیریت خدمات
  const [services, setServices] = useState<DashboardService[]>([]);
  const [showServiceForm, setShowServiceForm] = useState<boolean>(false);
  const [editingServiceId, setEditingServiceId] = useState<number | null>(null);
  const [serviceTitle, setServiceTitle] = useState<string>("");
  const [serviceDuration, setServiceDuration] = useState<number>(60);
  const [servicePrice, setServicePrice] = useState<string>("");
  const [serviceDesc, setServiceDesc] = useState<string>("");
  const [serviceMeetingLink, setServiceMeetingLink] = useState<string>("");
  const [isSavingService, setIsSavingService] = useState<boolean>(false);
  const [bookingMeetingLink, setBookingMeetingLink] = useState<string>("");
  const [isSavingMeetingLink, setIsSavingMeetingLink] = useState<boolean>(false);

  // وضعیت‌های اعلان‌ها
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadNotifs, setUnreadNotifs] = useState<number>(0);
  const [showNotifications, setShowNotifications] = useState<boolean>(false);
  const [notifTop, setNotifTop] = useState<number>(80);

  // وضعیت‌های مدیریت اسلات‌ها (متصل به سرویس + تقویم شمسی)
  const [selectedSlotServiceId, setSelectedSlotServiceId] = useState<number | "">("");
  const [slotDate, setSlotDate] = useState<string>("");
  const [persianSlotDate, setPersianSlotDate] = useState<DateObject | null>(null);
  const [slotStartTime, setSlotStartTime] = useState<string>("10:00");
  const [slotEndTime, setSlotEndTime] = useState<string>("11:00");
  const [slotEndNextDay, setSlotEndNextDay] = useState<boolean>(false);
  const [slots, setSlots] = useState<TimeSlotItem[]>([]);
  const [selectedScheduleDayKey, setSelectedScheduleDayKey] = useState<string>("");
  const [isLoadingSlots, setIsLoadingSlots] = useState<boolean>(false);
  const [isCleaningExpiredSlots, setIsCleaningExpiredSlots] = useState<boolean>(false);
  const [expiredCleanupNotice, setExpiredCleanupNotice] = useState<string>("");
  const [isCreatingSlot, setIsCreatingSlot] = useState<boolean>(false);
  const [slotMessage, setSlotMessage] = useState<string>("");
  const [slotMode, setSlotMode] = useState<"single" | "bulk">("single");
  const [todayDate, setTodayDate] = useState<Date | undefined>(undefined);
  const [bulkPersianStart, setBulkPersianStart] = useState<DateObject | null>(null);
  const [bulkPersianEnd, setBulkPersianEnd] = useState<DateObject | null>(null);
  const [bulkStartDate, setBulkStartDate] = useState<string>("");
  const [bulkEndDate, setBulkEndDate] = useState<string>("");
  const [bulkWeekdays, setBulkWeekdays] = useState<number[]>([5, 6, 0, 1, 2]); // شنبه تا چهارشنبه
  const [bulkDailyStart, setBulkDailyStart] = useState<string>("09:00");
  const [bulkDailyEnd, setBulkDailyEnd] = useState<string>("17:00");
  const [bulkBreakMinutes, setBulkBreakMinutes] = useState<number>(0);

  const formatPersianNumber = (num: number) =>
    num.toLocaleString("fa-IR");

  const formatPrice = (price?: number) => {
    if (price === 0) return "رایگان";
    if (price === undefined || price === null) return "—";
    return `${formatPersianNumber(price)} تومان`;
  };

  const formatDateTime = (isoString: string) => {
    try {
      const date = new Date(isoString);
      return date.toLocaleString("fa-IR", {
        year: "numeric",
        month: "long",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Tehran",
      });
    } catch {
      return isoString;
    }
  };

  const getPaymentStatusMeta = (b: BookingItem) => {
    const ps = (b.payment_status || "").toUpperCase();
    const price =
      b.amount_paid && b.amount_paid > 0
        ? b.amount_paid
        : getServicePriceById(b.service_id, b.price);
    if (ps === "EXPIRED") {
      return {
        label: "منقضی‌شده (عدم پرداخت)",
        tone: "slate" as const,
      };
    }
    if (ps === "PENDING") {
      return {
        label: "در انتظار تایید واریز",
        tone: "amber" as const,
      };
    }
    if (ps === "FREE" || price === 0) {
      return {
        label: "رایگان",
        tone: "neutral" as const,
      };
    }
    if (ps === "RELEASED") {
      return {
        label: "آزادشده (قابل تسویه) ✓",
        tone: "emerald" as const,
      };
    }
    if (ps === "REFUND_PENDING") {
      return {
        label: "در صف عودت وجه",
        tone: "amber" as const,
      };
    }
    if (ps === "REFUNDED") {
      return {
        label: "عودت داده‌شده به کارت",
        tone: "slate" as const,
      };
    }
    if (ps === "PAID" || ps === "PAID_HELD") {
      return {
        label: "امانت نزد پلتفرم ✓",
        tone: "emerald" as const,
      };
    }
    return {
      label: "در انتظار تایید واریز",
      tone: "amber" as const,
    };
  };

  const calculateCancellationFinancials = (booking: BookingItem, mode: "host" | "client") => {
    const totalAmount = booking.amount_paid ?? getServicePriceById(booking.service_id, booking.price);
    const ps = (booking.payment_status || "").toUpperCase();
    const isPaid = ps === "PAID" || ps === "PAID_HELD";
    if (!isPaid || totalAmount <= 0) {
      return {
        isPaid: false,
        totalAmount,
        hoursRemaining: 0,
        isGraceFree: false,
        penaltyPercent: 0,
        penaltyAmount: 0,
        refundAmount: 0,
      };
    }

    const nowMs = Date.now();
    const startMs = new Date(booking.start_time).getTime();
    const hoursRemaining = Math.max(0, (startMs - nowMs) / (1000 * 60 * 60));

    // لغو توسط متخصص در هر زمانی بدون جریمه برای مراجع (۱۰۰٪ عودت)
    if (mode === "host") {
      return {
        isPaid: true,
        totalAmount,
        hoursRemaining,
        isGraceFree: false,
        penaltyPercent: 0,
        penaltyAmount: 0,
        refundAmount: totalAmount,
      };
    }

    // لغو توسط مراجع:
    // - کمتر از ۲۴ ساعت تا جلسه: ۲۵٪ جریمه (حتی داخل ۶ ساعت اول پس از رزرو)
    // - ۲۴ ساعت یا بیشتر تا جلسه و تا ۶ ساعت پس از ثبت رزرو: ۰٪ جریمه (رایگان)
    // - ۲۴ ساعت یا بیشتر تا جلسه و پس از ۶ ساعت از ثبت رزرو: ۱۰٪ جریمه
    const createdMs = booking.created_at ? new Date(booking.created_at).getTime() : NaN;
    const hoursSinceBooking = Number.isFinite(createdMs)
      ? Math.max(0, (nowMs - createdMs) / (1000 * 60 * 60))
      : Number.POSITIVE_INFINITY;
    const isGraceFree = hoursRemaining >= 24 && hoursSinceBooking <= 6;
    const penaltyPercent = hoursRemaining < 24 ? 25 : isGraceFree ? 0 : 10;
    const penaltyAmount = Math.round((totalAmount * penaltyPercent) / 100);
    const refundAmount = Math.max(0, totalAmount - penaltyAmount);
    return {
      isPaid: true,
      totalAmount,
      hoursRemaining,
      isGraceFree,
      penaltyPercent,
      penaltyAmount,
      refundAmount,
    };
  };

  const loadDashboardData = useCallback(async () => {
    try {
      setApiError("");
      // ۱. بررسی توکن و دریافت پروفایل واقعی فریلنسر
      const me = await apiRequest<UserProfile>("/auth/me", { method: "GET" }, true);
      setUserName(me.full_name);
      setUserSlug(me.slug);
      setUserHeadline(me.headline || "");
      setUserBio(me.bio || "");

      setProfileFullName(me.full_name || "");
      setProfileHeadline(me.headline || "");
      setProfileBio(me.bio || "");
      setProfileSlug(me.slug || "");
      setProfilePhone(me.phone_number || "");
      setUserPhone(me.phone_number || "");
      setProfileEmail(me.email || "");
      setUserRole(me.role || "user");
      setIsEmailVerified(Boolean(me.is_email_verified));
      setProfileAvatarUrl(me.avatar_url || "");
      setSavedAvatarUrl(me.avatar_url || "");
      const loadedBirthDate = me.birth_date || "";
      setProfileBirthDate(loadedBirthDate);
      if (loadedBirthDate) {
        try {
          setProfileBirthDateObj(
            new DateObject({
              date: loadedBirthDate,
              format: "YYYY/MM/DD",
              calendar: persian,
              locale: persian_fa,
            })
          );
        } catch {
          setProfileBirthDateObj(null);
        }
      } else {
        setProfileBirthDateObj(null);
      }
      setProfileProvince(me.province || "");
      setProfileCity(me.city || "");
      setProfileEducation(me.education || "");
      setProfileExperienceYears(
        me.experience_years !== null && me.experience_years !== undefined
          ? String(me.experience_years)
          : ""
      );
      const savedCardNum = me.bank_card_number || "";
      const savedCardHolder = me.bank_card_holder || "";
      setProfileBankCardNumber(savedCardNum);
      setProfileBankCardHolder(savedCardHolder);
      setSavedProfileMeta({
        hasLocation: Boolean((me.province || "").trim() && (me.city || "").trim()),
        hasExperienceOrEdu: Boolean(
          (me.education || "").trim() ||
            (me.experience_years !== null && me.experience_years !== undefined)
        ),
        hasBankCard: Boolean(savedCardNum.trim() && savedCardHolder.trim()),
      });

      setCachedUser({
        id: me.id,
        fullName: me.full_name,
        email: me.email,
        slug: me.slug,
        headline: me.headline || "",
        bio: me.bio || "",
        phoneNumber: me.phone_number || "",
        role: me.role || "user",
        isEmailVerified: Boolean(me.is_email_verified),
      });

      // ۲. دریافت هم‌زمان آمار، رزروهای دریافتی، رزروهای من، خدمات (شامل متوقف‌شده)، نشست‌ها و اعلان‌ها
      const [statsRes, bookingsRes, myBookingsRes, servicesRes, notifsRes, sessionsRes] = await Promise.all([
        apiRequest<HostStats>("/bookings/host/stats", { method: "GET" }, true).catch(() => ({
          total_bookings: 0,
          upcoming_bookings: 0,
          total_revenue: 0,
          active_clients: 0,
        })),
        apiRequest<BookingItem[]>("/bookings/host", { method: "GET" }, true).catch(() => []),
        apiRequest<BookingItem[]>("/bookings/mine", { method: "GET" }, true).catch(() => []),
        apiRequest<DashboardService[]>(`/users/${me.slug}/services?include_inactive=true`, { method: "GET" }, true).catch(
          () => []
        ),
        apiRequest<{ items: NotificationItem[]; unread_count: number }>(
          "/notifications",
          { method: "GET" },
          true
        ).catch(() => ({ items: [], unread_count: 0 })),
        apiRequest<SessionItem[]>("/auth/sessions", { method: "GET" }, true).catch(() => []),
      ]);

      apiRequest<{ escrow_card_number?: string; escrow_card_holder?: string }>(
        "/platform/payment-info",
        { method: "GET" }
      )
        .then((cfg) => {
          if (cfg?.escrow_card_number) setPlatformCardNumber(cfg.escrow_card_number);
          if (cfg?.escrow_card_holder) setPlatformCardHolder(cfg.escrow_card_holder);
        })
        .catch(() => {
          // نادیده گرفتن و حفظ مقدار پیش‌فرض
        });

      setActiveSessions(Array.isArray(sessionsRes) ? sessionsRes : []);
      setNotifications(Array.isArray(notifsRes?.items) ? notifsRes.items : []);
      setUnreadNotifs(typeof notifsRes?.unread_count === "number" ? notifsRes.unread_count : 0);

      const normalizeList = (list: BookingItem[]): BookingItem[] =>
        (Array.isArray(list) ? list : []).map((b) => ({
          ...b,
          status: (b.status || "confirmed").toLowerCase(),
          start_time: b.slot?.start_time || b.start_time || "",
          end_time: b.slot?.end_time || b.end_time,
          service_title: b.slot?.service?.title || b.service_title,
          price: b.slot?.service?.price ?? b.price,
          host_name: b.slot?.user?.full_name || "مشاور",
          host_slug: b.slot?.user?.slug || "",
        }));

      setStats(statsRes);
      setBookings(normalizeList(bookingsRes));
      setMyBookings(normalizeList(myBookingsRes));
      const validServices = Array.isArray(servicesRes) ? servicesRes : [];
      setServices(validServices);

      const activeServices = validServices.filter((s) => s.is_active !== false);
      if (activeServices.length > 0) {
        setSelectedSlotServiceId((prev) =>
          prev === "" || !activeServices.some((s) => s.id === Number(prev))
            ? activeServices[0].id
            : prev
        );
      } else {
        setSelectedSlotServiceId("");
      }
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 401) {
        clearCachedUser();
        const redirectTarget =
          typeof window !== "undefined"
            ? `${window.location.pathname}${window.location.search}`
            : "/dashboard";
        router.replace(`/login?mode=login&redirect=${encodeURIComponent(redirectTarget)}`);
        return;
      }
      setApiError(
        err instanceof Error
          ? err.message
          : "امکان دریافت اطلاعات از سرور وجود ندارد. لطفاً اتصال اینترنت را بررسی کنید."
      );
    }
  }, [router]);

  useLayoutEffect(() => {
    const savedTheme = localStorage.getItem("soloportal_theme");
    if (savedTheme !== null) {
      setIsDark(savedTheme === "dark");
    }

    // احراز هویت واقعی از طریق کوکی HttpOnly درون loadDashboardData (/auth/me) بررسی می‌شود

    // بررسی تب درخواستی از URL (مثلاً ?tab=my-bookings)
    const tabParam = new URLSearchParams(window.location.search).get("tab");
    if (
      tabParam === "overview" ||
      tabParam === "bookings" ||
      tabParam === "my-bookings" ||
      tabParam === "customers" ||
      tabParam === "services" ||
      tabParam === "schedule" ||
      tabParam === "profile"
    ) {
      setActiveTab(tabParam);
    }

    // مقدار پیش‌فرض تاریخ امروز به وقت محلی (بدون انحراف نیمه‌شب UTC)
    const now = new Date();
    setTodayDate(now);
    const todayIso = getLocalDateIso(now);
    if (now.getHours() < 23) {
      setSlotDate(todayIso);
      setPersianSlotDate(new DateObject({ date: now, calendar: persian, locale: persian_fa }));
      setSlotStartTime(`${String(now.getHours() + 1).padStart(2, "0")}:00`);
    } else {
      const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
      setSlotDate(getLocalDateIso(tomorrow));
      setPersianSlotDate(new DateObject({ date: tomorrow, calendar: persian, locale: persian_fa }));
      setSlotStartTime("10:00");
    }

    const weekLater = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    setBulkStartDate(todayIso);
    setBulkEndDate(getLocalDateIso(weekLater));
    setBulkPersianStart(new DateObject({ date: now, calendar: persian, locale: persian_fa }));
    setBulkPersianEnd(new DateObject({ date: weekLater, calendar: persian, locale: persian_fa }));

    setIsMounted(true);
    loadDashboardData();
  }, [router, loadDashboardData]);

  // محاسبه خودکار ساعت پایان بر اساس مدت سرویس انتخاب‌شده
  useEffect(() => {
    if (!selectedSlotServiceId || !slotStartTime) return;
    const srv = services.find((s) => s.id === Number(selectedSlotServiceId));
    if (!srv) return;

    const [hours, minutes] = slotStartTime.split(":").map(Number);
    if (isNaN(hours) || isNaN(minutes)) return;

    const totalMinutes = hours * 60 + minutes + (srv.duration_minutes || 60);
    setSlotEndNextDay(totalMinutes >= 24 * 60);
    const endH = Math.floor((totalMinutes % (24 * 60)) / 60)
      .toString()
      .padStart(2, "0");
    const endM = (totalMinutes % 60).toString().padStart(2, "0");
    setSlotEndTime(`${endH}:${endM}`);
  }, [selectedSlotServiceId, slotStartTime, services]);

  // دریافت تمام اسلات‌های ثبت‌شده فریلنسر (آزاد و رزروشده) برای همه خدمات
  const fetchSlotsForService = useCallback(async () => {
    if (!userSlug) {
      setSlots([]);
      return;
    }
    setIsLoadingSlots(true);
    try {
      const data = await apiRequest<TimeSlotItem[]>(
        `/users/${userSlug}/slots?only_available=false`,
        { method: "GET" },
        true
      );
      setSlots(Array.isArray(data) ? data : []);
    } catch {
      setSlots([]);
    } finally {
      setIsLoadingSlots(false);
    }
  }, [userSlug]);

  useEffect(() => {
    if (activeTab === "schedule" && userSlug) {
      fetchSlotsForService();
    }
  }, [activeTab, userSlug, fetchSlotsForService]);

  const selectTab = (tab: DashboardTab) => {
    setShowNotifications(false);
    setApiError("");
    setActiveTab(tab);
    if (typeof window !== "undefined") {
      const targetUrl = tab === "overview" ? "/dashboard" : `/dashboard?tab=${tab}`;
      if (window.location.pathname + window.location.search !== targetUrl) {
        window.history.replaceState({}, "", targetUrl);
      }
    }
  };

  useEffect(() => {
    if (!isMounted) return;
    const handlePopState = () => {
      const tabParam = new URLSearchParams(window.location.search).get("tab");
      if (
        tabParam === "overview" ||
        tabParam === "bookings" ||
        tabParam === "my-bookings" ||
        tabParam === "customers" ||
        tabParam === "services" ||
        tabParam === "schedule" ||
        tabParam === "profile"
      ) {
        setActiveTab(tabParam);
      } else {
        setActiveTab("overview");
      }
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [isMounted]);

  useEffect(() => {
    if (!isMounted || !navRef.current) return;
    const activeBtn = navRef.current.querySelector<HTMLElement>(`[data-tab="${activeTab}"]`);
    if (activeBtn && typeof activeBtn.scrollIntoView === "function") {
      activeBtn.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
    }
  }, [isMounted, activeTab]);

  useEffect(() => {
    if (!showNotifications) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowNotifications(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showNotifications]);

  useEffect(() => {
    if (!userSlug || didAutoCleanupExpiredSlotsRef.current) return;
    const hasExpiredUnbooked = slots.some(
      (sl) => !sl.is_booked && new Date(sl.start_time).getTime() <= Date.now()
    );
    if (!hasExpiredUnbooked) return;
    didAutoCleanupExpiredSlotsRef.current = true;
    apiRequest<{ deleted_count: number; deleted_ids: number[] }>(
      `/users/${userSlug}/slots/expired`,
      { method: "DELETE" },
      true
    )
      .then((res) => {
        const deletedSet = new Set(res.deleted_ids || []);
        if (deletedSet.size > 0) {
          setSlots((prev) => prev.filter((sl) => !deletedSet.has(sl.id)));
        }
      })
      .catch(() => {
        // پاکسازی خودکار در پس‌زمینه بی‌سروصدا انجام می‌شود؛ دکمه دستی همچنان در دسترس است
      });
  }, [userSlug, slots]);

  const handleLogout = async () => {
    await logoutSession();
    router.push("/login?mode=login");
  };

  const toggleTheme = () => {
    const newTheme = !isDark;
    setIsDark(newTheme);
    localStorage.setItem("soloportal_theme", newTheme ? "dark" : "light");
  };

  const refreshNotifications = useCallback(async () => {
    try {
      const notifsRes = await apiRequest<{ items: NotificationItem[]; unread_count: number }>(
        "/notifications",
        { method: "GET" },
        true
      );
      setNotifications(Array.isArray(notifsRes?.items) ? notifsRes.items : []);
      setUnreadNotifs(typeof notifsRes?.unread_count === "number" ? notifsRes.unread_count : 0);
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 401) {
        clearCachedUser();
        const redirectTarget =
          typeof window !== "undefined"
            ? `${window.location.pathname}${window.location.search}`
            : "/dashboard";
        router.replace(`/login?mode=login&redirect=${encodeURIComponent(redirectTarget)}`);
      }
    }
  }, [router]);

  useEffect(() => {
    const handleSync = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      refreshNotifications();
    };
    const handleStorage = (e: StorageEvent) => {
      if (e.key === "soloportal_notifs_updated") {
        refreshNotifications();
      }
    };
    window.addEventListener("focus", handleSync);
    document.addEventListener("visibilitychange", handleSync);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener("focus", handleSync);
      document.removeEventListener("visibilitychange", handleSync);
      window.removeEventListener("storage", handleStorage);
    };
  }, [refreshNotifications]);

  const handleMarkNotificationRead = async (notifId: number) => {
    try {
      await apiRequest(`/notifications/${notifId}/read`, { method: "PATCH" }, true);
      setNotifications((prev) =>
        prev.map((n) => (n.id === notifId ? { ...n, is_read: true } : n))
      );
      setUnreadNotifs((prev) => Math.max(0, prev - 1));
      localStorage.setItem("soloportal_notifs_updated", String(Date.now()));
    } catch {
      // نادیده گرفتن
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    try {
      await apiRequest("/notifications/read-all", { method: "POST" }, true);
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadNotifs(0);
      localStorage.setItem("soloportal_notifs_updated", String(Date.now()));
    } catch {
      // نادیده گرفتن
    }
  };

  const handleCopyPortalLink = async () => {
    if (!userSlug || typeof window === "undefined") return;
    const link = `${window.location.origin}/book/${userSlug}`;
    let copied = false;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      try {
        await navigator.clipboard.writeText(link);
        copied = true;
      } catch {
        copied = false;
      }
    }
    if (!copied) {
      try {
        const textarea = document.createElement("textarea");
        textarea.value = link;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        copied = document.execCommand("copy");
        document.body.removeChild(textarea);
      } catch {
        copied = false;
      }
    }
    if (copied) {
      setCopiedLink(true);
      showToast("لینک اختصاصی پورتال شما کپی شد ✓", "success");
      setTimeout(() => setCopiedLink(false), 2500);
    } else {
      setApiError(`کپی خودکار در مرورگر فعال نیست؛ لینک شما: ${link}`);
    }
  };

  const handleCopyTrackingCode = async (code: string) => {
    if (!code || typeof window === "undefined") return;
    let copied = false;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      try {
        await navigator.clipboard.writeText(code);
        copied = true;
      } catch {
        copied = false;
      }
    }
    if (!copied) {
      try {
        const textarea = document.createElement("textarea");
        textarea.value = code;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        copied = document.execCommand("copy");
        document.body.removeChild(textarea);
      } catch {
        copied = false;
      }
    }
    if (copied) {
      setCopiedTrackingCode(true);
      showToast("کد پیگیری بانکی کپی شد ✓", "success");
      setTimeout(() => setCopiedTrackingCode(false), 2000);
    }
  };

  // تبدیل تاریخ انتخاب‌شده در تقویم شمسی به رشته استاندارد میلادی YYYY-MM-DD بدون جهش شیء اصلی
  const handlePersianDateChange = (val: DateObject | null) => {
    setPersianSlotDate(val);
    if (!val) {
      setSlotDate("");
      return;
    }
    const gregorianDate = new DateObject(val).convert(gregorian, gregorian_en).format("YYYY-MM-DD");
    setSlotDate(gregorianDate);
  };

  // ذخیره تغییرات پروفایل (تسک ۴: PUT /api/v1/users/me)
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (profileFullName.trim().length < 2) {
      setProfileError("نام و نام خانوادگی باید حداقل ۲ کاراکتر باشد.");
      return;
    }
    const trimmedSlug = profileSlug.trim().toLowerCase();
    if (trimmedSlug.length < 2) {
      setProfileError("شناسه صفحه اختصاصی باید حداقل ۲ کاراکتر باشد.");
      return;
    }

    setProfileMessage("");
    setProfileError("");
    setApiError("");

    const rawPhone = profilePhone
      .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
      .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
      .replace(/[\s-]/g, "")
      .trim();
    if (rawPhone && !/^(\+98|98|0)?9\d{9}$/.test(rawPhone)) {
      setProfileError("شماره موبایل باید معتبر و ۱۱ رقمی باشد (مثلاً 09123456789).");
      return;
    }

    const bioWordsCount = profileBio.trim() ? profileBio.trim().split(/\s+/).length : 0;
    if (bioWordsCount > 0 && (bioWordsCount < 5 || bioWordsCount > 150)) {
      setProfileError("متن «درباره من» در صورت تکمیل باید بین ۵ تا ۱۵۰ کلمه باشد.");
      return;
    }

    const rawCardDigits = toEnglishDigits(profileBankCardNumber).replace(/\D/g, "");
    if (rawCardDigits && rawCardDigits.length !== 16) {
      setProfileError("شماره کارت بانکی جهت تسویه باید دقیقاً ۱۶ رقم باشد.");
      return;
    }
    if (rawCardDigits && !profileBankCardHolder.trim()) {
      setProfileError("لطفاً نام صاحب حساب بانکی را نیز وارد کنید.");
      return;
    }
    const formattedCard = rawCardDigits
      ? rawCardDigits.replace(/(\d{4})(?=\d)/g, "$1-")
      : null;

    setIsSavingProfile(true);
    setProfileMessage("");
    setApiError("");

    try {
      const updated = await apiRequest<UserProfile>(
        "/users/me",
        {
          method: "PUT",
          body: JSON.stringify({
            full_name: profileFullName.trim(),
            slug: trimmedSlug && trimmedSlug !== userSlug ? trimmedSlug : undefined,
            headline: profileHeadline.trim() || null,
            bio: profileBio.trim() || null,
            avatar_url: profileAvatarUrl || null,
            phone_number: rawPhone || null,
            birth_date: profileBirthDate.trim() || null,
            province: profileProvince.trim() || null,
            city: profileCity.trim() || null,
            education: profileEducation.trim() || null,
            experience_years: profileExperienceYears.trim()
              ? Math.min(70, Math.max(0, Number(profileExperienceYears)))
              : null,
            bank_card_number: formattedCard,
            bank_card_holder: profileBankCardHolder.trim() || null,
          }),
        },
        true
      );

      setUserName(updated.full_name || profileFullName.trim());
      setUserSlug(updated.slug || trimmedSlug);
      setUserHeadline(updated.headline ?? profileHeadline.trim());
      setUserBio(updated.bio ?? profileBio.trim());
      setUserPhone(updated.phone_number ?? "");
      setSavedAvatarUrl(updated.avatar_url ?? "");
      setProfileAvatarUrl(updated.avatar_url ?? "");
      setProfileSlug(updated.slug || trimmedSlug);
      setProfilePhone(updated.phone_number ?? "");
      setProfileBirthDate(updated.birth_date ?? "");
      setProfileProvince(updated.province ?? "");
      setProfileCity(updated.city ?? "");
      setProfileEducation(updated.education ?? "");
      setProfileExperienceYears(
        updated.experience_years !== null && updated.experience_years !== undefined
          ? String(updated.experience_years)
          : ""
      );
      const finalCard = updated.bank_card_number ?? "";
      const finalHolder = updated.bank_card_holder ?? "";
      setProfileBankCardNumber(finalCard);
      setProfileBankCardHolder(finalHolder);
      setSavedProfileMeta({
        hasLocation: Boolean((updated.province ?? "").trim() && (updated.city ?? "").trim()),
        hasExperienceOrEdu: Boolean(
          (updated.education ?? "").trim() ||
            (updated.experience_years !== null && updated.experience_years !== undefined)
        ),
        hasBankCard: Boolean(finalCard.trim() && finalHolder.trim()),
      });
      localStorage.removeItem("soloportal_bank_card_number");
      localStorage.removeItem("soloportal_bank_card_holder");

      let existing: Record<string, unknown> = {};
      try {
        const existingRaw = localStorage.getItem("soloportal_demo_user");
        existing = existingRaw ? JSON.parse(existingRaw) : {};
      } catch {
        existing = {};
      }
      localStorage.setItem(
        "soloportal_demo_user",
        JSON.stringify({
          ...existing,
          fullName: updated.full_name || profileFullName.trim(),
          slug: updated.slug || trimmedSlug,
          headline: updated.headline ?? profileHeadline.trim(),
          bio: updated.bio ?? profileBio.trim(),
          phoneNumber: updated.phone_number ?? profilePhone.trim(),
        })
      );

      setProfileMessage("✓ اطلاعات پروفایل و عنوان تخصصی با موفقیت ذخیره شد.");
    } catch (err: unknown) {
      setProfileError(err instanceof Error ? err.message : "خطا در به‌روزرسانی پروفایل");
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleAvatarFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setProfileError("لطفاً فقط فایل تصویری معتبر (PNG/JPG/WebP) انتخاب کنید.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setProfileError("حجم فایل تصویر نباید بیشتر از ۵ مگابایت باشد.");
      return;
    }
    setProfileError("");
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 256;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          setProfileAvatarUrl(canvas.toDataURL("image/jpeg", 0.85));
        }
      };
      if (typeof reader.result === "string") {
        img.src = reader.result;
      }
    };
    reader.readAsDataURL(file);
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError("");
    setPasswordMessage("");
    if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      setPasswordError("رمز عبور جدید باید حداقل ۸ کاراکتر و ترکیبی از حروف انگلیسی و عدد باشد.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("رمز عبور جدید و تکرار آن مطابقت ندارند.");
      return;
    }
    setIsChangingPassword(true);
    try {
      await apiRequest(
        "/auth/change-password",
        {
          method: "POST",
          body: JSON.stringify({
            current_password: currentPassword,
            new_password: newPassword,
          }),
        },
        true
      );
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordMessage("✓ رمز عبور تغییر یافت و سایر نشست‌های قدیمی باطل شدند.");
      const refreshedSessions = await apiRequest<SessionItem[]>("/auth/sessions", { method: "GET" }, true).catch(() => []);
      setActiveSessions(Array.isArray(refreshedSessions) ? refreshedSessions : []);
    } catch (err: unknown) {
      setPasswordError(err instanceof Error ? err.message : "خطا در تغییر رمز عبور");
    } finally {
      setIsChangingPassword(false);
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bookingToReview) return;
    setModalError("");
    setIsSubmittingReview(true);
    try {
      await apiRequest(
        `/bookings/${bookingToReview.id}/review`,
        {
          method: "POST",
          body: JSON.stringify({
            rating: reviewRating,
            comment: reviewComment.trim() || null,
          }),
        },
        true
      );
      setMyBookings((prev) =>
        prev.map((item) =>
          item.id === bookingToReview.id ? { ...item, has_review: true } : item
        )
      );
      setBookingToReview(null);
      setReviewRating(5);
      setReviewComment("");
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : "خطا در ثبت امتیاز و نظر");
    } finally {
      setIsSubmittingReview(false);
    }
  };

  const handleCancelBooking = async (bookingId: number, reason?: string, refundCard?: string) => {
    const bodyObj: Record<string, string> = {};
    if (reason && reason.trim()) bodyObj.reason = reason.trim();
    if (refundCard && refundCard.trim()) bodyObj.refund_card = refundCard.trim();
    const res = await apiRequest<{
      status?: string;
      payment_status?: string;
      penalty_amount?: number;
      refund_amount?: number;
    }>(
      `/bookings/${bookingId}`,
      {
        method: "DELETE",
        ...(Object.keys(bodyObj).length > 0 ? { body: JSON.stringify(bodyObj) } : {}),
      },
      true
    );
    const nextStatus = (res.status || "cancelled").toLowerCase();
    const patch = {
      status: nextStatus,
      ...(res.payment_status ? { payment_status: res.payment_status } : {}),
      ...(typeof res.penalty_amount === "number" ? { penalty_amount: res.penalty_amount } : {}),
      ...(typeof res.refund_amount === "number" ? { refund_amount: res.refund_amount } : {}),
      ...(bodyObj.reason ? { cancel_reason: bodyObj.reason } : {}),
    };
    setBookings((prev) =>
      prev.map((item) => (item.id === bookingId ? { ...item, ...patch } : item))
    );
    if (selectedBooking && selectedBooking.id === bookingId) {
      setSelectedBooking({ ...selectedBooking, ...patch });
    }
    const updatedStats = await apiRequest<HostStats>(
      "/bookings/host/stats",
      { method: "GET" },
      true
    ).catch(() => stats);
    setStats(updatedStats);
  };

  const handleCancelMyBooking = async (bookingId: number, reason?: string, refundCard?: string) => {
    const bodyObj: Record<string, string> = {};
    if (reason && reason.trim()) bodyObj.reason = reason.trim();
    if (refundCard && refundCard.trim()) bodyObj.refund_card = refundCard.trim();
    const res = await apiRequest<{
      status?: string;
      payment_status?: string;
      penalty_amount?: number;
      refund_amount?: number;
    }>(
      `/bookings/${bookingId}`,
      {
        method: "DELETE",
        ...(Object.keys(bodyObj).length > 0 ? { body: JSON.stringify(bodyObj) } : {}),
      },
      true
    );
    const nextStatus = (res.status || "cancelled").toLowerCase();
    const patch = {
      status: nextStatus,
      ...(res.payment_status ? { payment_status: res.payment_status } : {}),
      ...(typeof res.penalty_amount === "number" ? { penalty_amount: res.penalty_amount } : {}),
      ...(typeof res.refund_amount === "number" ? { refund_amount: res.refund_amount } : {}),
      ...(bodyObj.reason ? { cancel_reason: bodyObj.reason } : {}),
    };
    setMyBookings((prev) =>
      prev.map((item) => (item.id === bookingId ? { ...item, ...patch } : item))
    );
  };

  const handleMarkCompleted = async (bookingId: number) => {
    setBusyBookingId(bookingId);
    setApiError("");
    try {
      const updated = await apiRequest<BookingItem>(
        `/bookings/${bookingId}/complete`,
        { method: "POST" },
        true
      );
      const patch = {
        status: (updated.status || "completed").toLowerCase(),
        completed_at: updated.completed_at,
      };
      setBookings((prev) =>
        prev.map((item) => (item.id === bookingId ? { ...item, ...patch } : item))
      );
      if (selectedBooking && selectedBooking.id === bookingId) {
        setSelectedBooking({ ...selectedBooking, ...patch });
      }
      showToast("✓ وضعیت جلسه به «انجام‌شده» تغییر یافت و به مراجع اطلاع داده شد.", "success");
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "خطا در ثبت اتمام جلسه", "error");
    } finally {
      setBusyBookingId(null);
    }
  };

  const openRescheduleModal = async (booking: BookingItem, mode: "host" | "client") => {
    const targetSlug = mode === "host" ? userSlug : booking.host_slug || booking.slot?.user?.slug || "";
    if (!targetSlug) {
      showToast("شناسه پورتال متخصص برای جابه‌جایی یافت نشد.", "error");
      return;
    }
    setModalError("");
    setRescheduleTarget({ booking, mode });
    setSelectedNewSlotId(null);
    setRescheduleSlots([]);
    setIsLoadingRescheduleSlots(true);
    try {
      const list = await apiRequest<TimeSlotItem[]>(
        `/users/${targetSlug}/slots?service_id=${booking.service_id}&only_available=true`,
        { method: "GET" },
        false
      );
      setRescheduleSlots(Array.isArray(list) ? list : []);
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : "خطا در دریافت بازه‌های آزاد.");
    } finally {
      setIsLoadingRescheduleSlots(false);
    }
  };

  const handleConfirmReschedule = async () => {
    if (!rescheduleTarget || !selectedNewSlotId) {
      setModalError("لطفاً یکی از بازه‌های زمانی آزاد را انتخاب کنید.");
      return;
    }
    setIsRescheduling(true);
    setModalError("");
    try {
      const updated = await apiRequest<BookingItem>(
        `/bookings/${rescheduleTarget.booking.id}/reschedule`,
        {
          method: "POST",
          body: JSON.stringify({ new_slot_id: selectedNewSlotId }),
        },
        true
      );
      const nextStart = updated.slot?.start_time || updated.start_time;
      const nextEnd = updated.slot?.end_time || updated.end_time;
      const patch = {
        ...updated,
        status: (updated.status || "confirmed").toLowerCase(),
        start_time: nextStart,
        end_time: nextEnd,
      };
      if (rescheduleTarget.mode === "host") {
        setBookings((prev) =>
          prev.map((item) => (item.id === rescheduleTarget.booking.id ? { ...item, ...patch } : item))
        );
      } else {
        setMyBookings((prev) =>
          prev.map((item) => (item.id === rescheduleTarget.booking.id ? { ...item, ...patch } : item))
        );
      }
      if (selectedBooking && selectedBooking.id === rescheduleTarget.booking.id) {
        setSelectedBooking({ ...selectedBooking, ...patch });
      }
      setRescheduleTarget(null);
      showToast("✓ زمان نوبت با موفقیت جابه‌جا شد و به طرف مقابل اطلاع‌رسانی گردید.", "success");
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : "خطا در جابه‌جایی زمان نوبت.");
    } finally {
      setIsRescheduling(false);
    }
  };

  const handleRequestVerifyEmailOtp = async () => {
    if (!profileEmail) return;
    setVerifyOtpLoading(true);
    try {
      const res = await apiRequest<{ message?: string; dev_otp_preview?: string; already_verified?: boolean }>(
        "/auth/otp/request",
        {
          method: "POST",
          body: JSON.stringify({ email: profileEmail, purpose: "email_verify" }),
        },
        true
      );
      if (res.already_verified) {
        setIsEmailVerified(true);
        showToast("✓ ایمیل شما قبلاً تایید شده است.", "success");
        return;
      }
      setVerifyOtpSent(true);
      setVerifyDevOtpHint(res.dev_otp_preview || "");
      showToast(res.message || "کد تایید ۶ رقمی ارسال شد.", "info");
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "خطا در ارسال کد تایید.", "error");
    } finally {
      setVerifyOtpLoading(false);
    }
  };

  const handleSubmitVerifyEmailOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = toEnglishDigits(verifyOtpCode).replace(/\D/g, "");
    if (cleaned.length !== 6) {
      showToast("کد تایید باید دقیقاً ۶ رقم عددی باشد.", "error");
      return;
    }
    setVerifyOtpLoading(true);
    try {
      await apiRequest(
        "/auth/otp/verify-email",
        {
          method: "POST",
          body: JSON.stringify({ email: profileEmail, code: cleaned }),
        },
        true
      );
      setIsEmailVerified(true);
      setVerifyOtpSent(false);
      setVerifyOtpCode("");
      setVerifyDevOtpHint("");
      showToast("✓ نشانی ایمیل شما با موفقیت تایید شد.", "success");
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "کد تایید معتبر نیست.", "error");
    } finally {
      setVerifyOtpLoading(false);
    }
  };

  const handleLogoutAllSessions = async () => {
    setIsLoggingOutAll(true);
    try {
      await apiRequest("/auth/logout-all", { method: "POST" }, true);
      clearCachedUser();
      router.push("/login?mode=login");
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "خطا در خروج از همه دستگاه‌ها.", "error");
    } finally {
      setIsLoggingOutAll(false);
    }
  };

  const buildGoogleCalendarUrl = (b: BookingItem) => {
    const start = new Date(b.start_time);
    const end = b.end_time ? new Date(b.end_time) : new Date(start.getTime() + 60 * 60 * 1000);
    const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
    const title = encodeURIComponent(
      `${getServiceTitleById(b.service_id, b.service_title)} (SP-${b.id})`
    );
    const details = encodeURIComponent(
      `کد نوبت: SP-${b.id}${b.meeting_link ? `\nلینک جلسه: ${b.meeting_link}` : ""}`
    );
    const loc = encodeURIComponent(b.meeting_link || "آنلاین - سولوپورتال");
    return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${title}&dates=${fmt(start)}/${fmt(end)}&details=${details}&location=${loc}`;
  };

  const handleApproveCancel = async (bookingId: number, mode: "host" | "client") => {
    setBusyBookingId(bookingId);
    setApiError("");
    try {
      const res = await apiRequest<{
        status?: string;
        payment_status?: string;
        penalty_amount?: number;
        refund_amount?: number;
      }>(`/bookings/${bookingId}/cancel/approve`, { method: "POST" }, true);
      const patch = {
        status: (res.status || "cancelled").toLowerCase(),
        ...(res.payment_status ? { payment_status: res.payment_status } : {}),
        ...(typeof res.penalty_amount === "number" ? { penalty_amount: res.penalty_amount } : {}),
        ...(typeof res.refund_amount === "number" ? { refund_amount: res.refund_amount } : {}),
      };
      if (mode === "host") {
        setBookings((prev) =>
          prev.map((item) => (item.id === bookingId ? { ...item, ...patch } : item))
        );
        if (selectedBooking && selectedBooking.id === bookingId) {
          setSelectedBooking({ ...selectedBooking, ...patch });
        }
        const updatedStats = await apiRequest<HostStats>(
          "/bookings/host/stats",
          { method: "GET" },
          true
        ).catch(() => stats);
        setStats(updatedStats);
      } else {
        setMyBookings((prev) =>
          prev.map((item) => (item.id === bookingId ? { ...item, ...patch } : item))
        );
      }
      showToast("لغو نوبت با موفقیت تایید شد.", "info");
    } catch (err: unknown) {
      setApiError(err instanceof Error ? err.message : "خطا در تایید لغو نوبت");
    } finally {
      setBusyBookingId(null);
    }
  };

  const handleWithdrawCancel = async (bookingId: number, mode: "host" | "client") => {
    setBusyBookingId(bookingId);
    setApiError("");
    try {
      await apiRequest(`/bookings/${bookingId}/cancel/withdraw`, { method: "POST" }, true);
      const patch = { status: "confirmed", penalty_amount: 0, refund_amount: 0 };
      if (mode === "host") {
        setBookings((prev) =>
          prev.map((item) => (item.id === bookingId ? { ...item, ...patch } : item))
        );
        if (selectedBooking && selectedBooking.id === bookingId) {
          setSelectedBooking({ ...selectedBooking, ...patch });
        }
      } else {
        setMyBookings((prev) =>
          prev.map((item) => (item.id === bookingId ? { ...item, ...patch } : item))
        );
      }
      showToast("درخواست لغو منتفی شد و نوبت تاییدشده باقی ماند.", "info");
    } catch (err: unknown) {
      setApiError(err instanceof Error ? err.message : "خطا در بازگشت از درخواست لغو");
    } finally {
      setBusyBookingId(null);
    }
  };

  const handleConfirmCancelBooking = async () => {
    if (!bookingToCancel) return;
    setModalError("");
    setIsCancellingBooking(true);
    try {
      const cleanedCard = toEnglishDigits(cancelRefundCardInput).replace(/[\s-]/g, "").trim();
      if (cleanedCard && !/^\d{16}$/.test(cleanedCard)) {
        setModalError("شماره کارت جهت عودت وجه باید دقیقاً ۱۶ رقم باشد (یا خالی بگذارید).");
        setIsCancellingBooking(false);
        return;
      }
      if (bookingToCancel.mode === "host") {
        await handleCancelBooking(bookingToCancel.booking.id, cancelReasonInput, cleanedCard || undefined);
      } else {
        await handleCancelMyBooking(bookingToCancel.booking.id, cancelReasonInput, cleanedCard || undefined);
      }
      setBookingToCancel(null);
      setCancelReasonInput("");
      setCancelRefundCardInput("");
      showToast("نوبت با موفقیت لغو شد و بازه زمانی آزاد گردید.", "info");
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : "خطا در ثبت درخواست لغو");
    } finally {
      setIsCancellingBooking(false);
    }
  };

  const handleConfirmDeleteHistory = async () => {
    if (!historyToDelete) return;
    setModalError("");
    setIsDeletingHistory(true);
    try {
      const bookingId = historyToDelete.booking.id;
      await apiRequest(`/bookings/${bookingId}/history`, { method: "DELETE" }, true);
      if (historyToDelete.mode === "host") {
        setBookings((prev) => prev.filter((item) => item.id !== bookingId));
        if (selectedBooking && selectedBooking.id === bookingId) {
          setSelectedBooking(null);
        }
      } else {
        setMyBookings((prev) => prev.filter((item) => item.id !== bookingId));
      }
      setHistoryToDelete(null);
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : "خطا در حذف رزرو از تاریخچه");
    } finally {
      setIsDeletingHistory(false);
    }
  };

  const handleCopyDashboardCardNumber = async () => {
    try {
      await navigator.clipboard.writeText(platformCardNumber.replace(/-/g, ""));
      setIsDashboardCardCopied(true);
      setTimeout(() => setIsDashboardCardCopied(false), 2000);
    } catch {
      setModalError("کپی خودکار انجام نشد؛ لطفاً شماره کارت را دستی کپی کنید.");
    }
  };

  const handleSubmitDashboardCardPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bookingToPay) return;

    const cleanedLast4 = toEnglishDigits(dashboardPayerCardLast4).replace(/\D/g, "").slice(0, 4);
    if (cleanedLast4.length !== 4) {
      setModalError("لطفاً ۴ رقم آخر کارت بانکی مبدا (کارتی که با آن واریز کرده‌اید) را وارد کنید.");
      return;
    }

    const cleanedTracking = toEnglishDigits(dashboardTrackingCode)
      .replace(/\s+/g, "")
      .trim();

    if (cleanedTracking.length < 4) {
      setModalError("لطفاً کد پیگیری یا شماره ارجاع بانکی (حداقل ۴ رقم) را وارد کنید.");
      return;
    }

    setBusyBookingId(bookingToPay.id);
    setModalError("");
    setApiError("");
    try {
      const updated = await apiRequest<BookingItem>(
        `/bookings/${bookingToPay.id}/pay`,
        {
          method: "POST",
          body: JSON.stringify({
            tracking_code: cleanedTracking,
            payer_card_last4: cleanedLast4,
            payment_method: "CARD_TO_CARD",
          }),
        },
        true
      );
      setMyBookings((prev) =>
        prev.map((item) =>
          item.id === bookingToPay.id
            ? {
                ...item,
                payment_status: updated.payment_status || "PAID_HELD",
                amount_paid: updated.amount_paid ?? item.price,
                tracking_code: cleanedTracking,
                payer_card_last4: cleanedLast4,
                meeting_link: updated.meeting_link ?? item.meeting_link,
              }
            : item
        )
      );
      setBookingToPay(null);
      setDashboardTrackingCode("");
      setDashboardPayerCardLast4("");
    } catch (err: unknown) {
      setModalError(
        err instanceof Error ? err.message : "خطا در ثبت اطلاعات واریز کارت‌به‌کارت"
      );
    } finally {
      setBusyBookingId(null);
    }
  };

  const handleConfirmDeleteItem = async () => {
    if (!itemToDelete) return;
    setModalError("");
    setIsDeletingItem(true);
    try {
      if (itemToDelete.type === "service") {
        await handleDeleteService(itemToDelete.service.id);
      } else {
        await handleDeleteSlot(itemToDelete.slot.id);
      }
      setItemToDelete(null);
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : "خطا در حذف مورد انتخابی");
    } finally {
      setIsDeletingItem(false);
    }
  };

  const handleCleanupExpiredSlots = async () => {
    if (!userSlug) return;
    setApiError("");
    setExpiredCleanupNotice("");
    setIsCleaningExpiredSlots(true);
    try {
      const res = await apiRequest<{ deleted_count: number; deleted_ids: number[] }>(
        `/users/${userSlug}/slots/expired`,
        { method: "DELETE" },
        true
      );
      const deletedSet = new Set(res.deleted_ids || []);
      if (deletedSet.size > 0) {
        setSlots((prev) => prev.filter((sl) => !deletedSet.has(sl.id)));
      }
      setExpiredCleanupNotice(
        res.deleted_count > 0
          ? `✓ ${formatPersianNumber(res.deleted_count)} بازه زمانی منقضی‌شده پاکسازی شد.`
          : "بازه منقضی‌شده قابل حذفی یافت نشد (بازه‌های دارای سابقه رزرو لغوشده برای حفظ تاریخچه نگه داشته می‌شوند)."
      );
    } catch (err: unknown) {
      setApiError(err instanceof Error ? err.message : "خطا در پاکسازی ساعات منقضی‌شده");
    } finally {
      setIsCleaningExpiredSlots(false);
    }
  };

  const openBookingDetails = (b: BookingItem) => {
    setModalError("");
    setMeetingLinkMessage("");
    setSelectedBooking(b);
    setBookingMeetingLink(b.meeting_link || "");
  };

  const handleSaveBookingMeetingLink = async () => {
    if (!selectedBooking) return;
    setModalError("");
    setMeetingLinkMessage("");
    const trimmedLink = bookingMeetingLink.trim();
    if (trimmedLink && !(trimmedLink.startsWith("https://") || trimmedLink.startsWith("http://"))) {
      setModalError("لینک جلسه باید با http:// یا https:// شروع شود.");
      return;
    }
    setIsSavingMeetingLink(true);
    try {
      const updated = await apiRequest<BookingItem>(
        `/bookings/${selectedBooking.id}/meeting-link`,
        {
          method: "PATCH",
          body: JSON.stringify({ meeting_link: trimmedLink || null }),
        },
        true
      );
      const nextLink = updated.meeting_link || null;
      setSelectedBooking({ ...selectedBooking, meeting_link: nextLink });
      setBookings((prev) =>
        prev.map((item) =>
          item.id === selectedBooking.id ? { ...item, meeting_link: nextLink } : item
        )
      );
      setMeetingLinkMessage("✓ لینک جلسه با موفقیت ذخیره شد.");
      showToast("لینک جلسه ذخیره شد ✓", "success");
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : "خطا در ذخیره لینک جلسه");
    } finally {
      setIsSavingMeetingLink(false);
    }
  };

  const openCreateServiceForm = () => {
    setEditingServiceId(null);
    setServiceTitle("");
    setServiceDuration(60);
    setServicePrice("");
    setServiceDesc("");
    setServiceMeetingLink("");
    setShowServiceForm(true);
  };

  const openEditServiceForm = (srv: DashboardService) => {
    setEditingServiceId(srv.id);
    setServiceTitle(srv.title);
    setServiceDuration(srv.duration_minutes);
    setServicePrice(String(srv.price));
    setServiceDesc(srv.description || "");
    setServiceMeetingLink(srv.meeting_link || "");
    setShowServiceForm(true);
  };

  const handleSaveService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userSlug) return;
    if (!serviceTitle.trim()) {
      setApiError("لطفاً عنوان خدمت را وارد کنید.");
      return;
    }
    const normalizedPrice = toEnglishDigits(String(servicePrice)).replace(/[^\d]/g, "");
    const numericPrice = Number(normalizedPrice);
    if (normalizedPrice === "" || isNaN(numericPrice) || numericPrice < 0) {
      setApiError("لطفاً مبلغ معتبر (عدد ۰ یا بیشتر) وارد کنید.");
      return;
    }
    if (numericPrice > 2_000_000_000) {
      setApiError("مبلغ تعرفه نمی‌تواند بیشتر از ۲ میلیارد تومان باشد.");
      return;
    }

    setIsSavingService(true);
    setApiError("");
    try {
      const payload = {
        title: serviceTitle.trim(),
        duration_minutes: Number(serviceDuration),
        price: numericPrice,
        description: serviceDesc.trim() || "جلسه مشاوره تخصصی آنلاین",
        meeting_link: serviceMeetingLink.trim() || null,
      };

      if (editingServiceId !== null) {
        const updated = await apiRequest<DashboardService>(
          `/users/${userSlug}/services/${editingServiceId}`,
          {
            method: "PUT",
            body: JSON.stringify(payload),
          },
          true
        );
        setServices((prev) => prev.map((s) => (s.id === editingServiceId ? updated : s)));
      } else {
        const created = await apiRequest<DashboardService>(
          `/users/${userSlug}/services`,
          {
            method: "POST",
            body: JSON.stringify(payload),
          },
          true
        );
        setServices((prev) => [created, ...prev]);
        if (selectedSlotServiceId === "") {
          setSelectedSlotServiceId(created.id);
        }
      }

      setShowServiceForm(false);
      setEditingServiceId(null);
      setServiceTitle("");
      setServicePrice("");
      setServiceDesc("");
      setServiceMeetingLink("");
    } catch (err: unknown) {
      setApiError(err instanceof Error ? err.message : "خطا در ذخیره خدمت");
    } finally {
      setIsSavingService(false);
    }
  };

  const handleToggleServiceActive = async (srv: DashboardService) => {
    if (!userSlug) return;
    const nextActive = !(srv.is_active ?? true);
    try {
      const updated = await apiRequest<DashboardService>(
        `/users/${userSlug}/services/${srv.id}`,
        { method: "PUT", body: JSON.stringify({ is_active: nextActive }) },
        true
      );
      setServices((prev) => prev.map((s) => (s.id === srv.id ? { ...s, ...updated } : s)));
      showToast(
        nextActive ? `✓ خدمت «${srv.title}» دوباره فعال شد.` : `خدمت «${srv.title}» به‌صورت موقت متوقف شد.`,
        "info"
      );
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "خطا در تغییر وضعیت خدمت.", "error");
    }
  };

  const handleDeleteService = async (serviceId: number) => {
    if (!userSlug) return;
    await apiRequest(`/users/${userSlug}/services/${serviceId}`, { method: "DELETE" }, true);
    const remaining = services.filter((s) => s.id !== serviceId);
    setServices(remaining);
    if (selectedSlotServiceId === serviceId) {
      setSelectedSlotServiceId(remaining.length > 0 ? remaining[0].id : "");
    }
    await loadDashboardData();
    await fetchSlotsForService();
  };

  const handleCreateSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userSlug || !selectedSlotServiceId) return;
    if (!slotDate || !slotStartTime) {
      setApiError("لطفاً تاریخ شمسی و ساعت شروع را مشخص کنید.");
      return;
    }

    const srv = services.find((s) => s.id === Number(selectedSlotServiceId));
    const durationMinutes = srv?.duration_minutes || 60;
    // ثبت دقیق بر مبنای وقت رسمی ایران (تهران +03:30) برای هماهنگی کامل با نمایش تقویم در کل سامانه
    const startDate = new Date(`${slotDate}T${slotStartTime}:00+03:30`);
    if (isNaN(startDate.getTime())) {
      setApiError("تاریخ یا ساعت انتخاب‌شده معتبر نیست.");
      return;
    }
    if (startDate.getTime() <= Date.now()) {
      setApiError("امکان ثبت بازه زمانی در زمان گذشته وجود ندارد. لطفاً ساعتی در آینده انتخاب کنید.");
      return;
    }
    const endDate = new Date(startDate.getTime() + durationMinutes * 60_000);

    setIsCreatingSlot(true);
    setSlotMessage("");
    setApiError("");

    try {
      await apiRequest(
        `/users/${userSlug}/slots`,
        {
          method: "POST",
          body: JSON.stringify({
            service_id: Number(selectedSlotServiceId),
            start_time: startDate.toISOString(),
            end_time: endDate.toISOString(),
          }),
        },
        true
      );

      setSlotMessage("✓ بازه زمانی آزاد با موفقیت اضافه شد.");
      await fetchSlotsForService();
    } catch (err: unknown) {
      setApiError(err instanceof Error ? err.message : "خطا در ایجاد بازه زمانی");
    } finally {
      setIsCreatingSlot(false);
    }
  };

  const handleBulkDateChange = (which: "start" | "end", val: DateObject | null) => {
    const formatted = val
      ? new DateObject(val).convert(gregorian, gregorian_en).format("YYYY-MM-DD")
      : "";
    if (which === "start") {
      setBulkPersianStart(val);
      setBulkStartDate(formatted);
    } else {
      setBulkPersianEnd(val);
      setBulkEndDate(formatted);
    }
  };

  const toggleBulkWeekday = (day: number) => {
    setBulkWeekdays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const handleCreateBulkSlots = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userSlug || !selectedSlotServiceId) return;
    if (!bulkStartDate || !bulkEndDate) {
      setApiError("لطفاً تاریخ شروع و پایان بازه را انتخاب کنید.");
      return;
    }
    if (bulkWeekdays.length === 0) {
      setApiError("لطفاً حداقل یک روز هفته را انتخاب کنید.");
      return;
    }

    setIsCreatingSlot(true);
    setSlotMessage("");
    setApiError("");
    try {
      // وقت رسمی ایران (تهران = ۲۱۰+ دقیقه نسبت به UTC) برای جلوگیری از جابه‌جایی ساعت در دستگاه‌های با منطقه زمانی متفاوت
      const tzOffsetMinutes = 210;
      const res = await apiRequest<{
        created_count: number;
        skipped_overlap_count: number;
        skipped_past_count?: number;
      }>(
        `/users/${userSlug}/slots/bulk`,
        {
          method: "POST",
          body: JSON.stringify({
            service_id: Number(selectedSlotServiceId),
            start_date: bulkStartDate,
            end_date: bulkEndDate,
            weekdays: bulkWeekdays,
            daily_start_time: bulkDailyStart,
            daily_end_time: bulkDailyEnd,
            break_minutes: Number(bulkBreakMinutes) || 0,
            timezone_offset_minutes: tzOffsetMinutes,
          }),
        },
        true
      );
      const skipNotes: string[] = [];
      if (res.skipped_overlap_count > 0) {
        skipNotes.push(`${formatPersianNumber(res.skipped_overlap_count)} بازه تداخلی`);
      }
      if ((res.skipped_past_count ?? 0) > 0) {
        skipNotes.push(`${formatPersianNumber(res.skipped_past_count ?? 0)} بازه در زمان گذشته`);
      }
      const skipSuffix = skipNotes.length > 0 ? ` (${skipNotes.join(" و ")} رد شد)` : "";
      setSlotMessage(
        `✓ ${formatPersianNumber(res.created_count)} بازه زمانی جدید با موفقیت ساخته شد${skipSuffix}.`
      );
      await fetchSlotsForService();
    } catch (err: unknown) {
      setApiError(err instanceof Error ? err.message : "خطا در ساخت دسته‌ای بازه‌های زمانی");
    } finally {
      setIsCreatingSlot(false);
    }
  };

  const handleDeleteSlot = async (slotId: number) => {
    if (!userSlug) return;
    await apiRequest(`/users/${userSlug}/slots/${slotId}`, { method: "DELETE" }, true);
    setSlots((prev) => prev.filter((s) => s.id !== slotId));
  };

  const getServiceTitleById = (serviceId: number, fallback?: string) => {
    if (fallback) return fallback;
    const found = services.find((s) => s.id === serviceId);
    return found ? found.title : `خدمت #${serviceId}`;
  };

  const formatSessionDeviceLabel = (userAgent?: string | null, ip?: string | null) => {
    const ua = (userAgent || "").toLowerCase();
    let device = "مرورگر وب";
    if (ua.includes("iphone") || ua.includes("ipad")) device = "آیفون / آیپد";
    else if (ua.includes("android")) device = "گوشی اندروید";
    else if (ua.includes("windows")) device = "ویندوز";
    else if (ua.includes("macintosh") || ua.includes("mac os")) device = "مک";
    else if (ua.includes("linux")) device = "لینوکس";

    let browser = "";
    if (ua.includes("edg/")) browser = "اج";
    else if (ua.includes("firefox")) browser = "فایرفاکس";
    else if (ua.includes("chrome") || ua.includes("crios")) browser = "کروم";
    else if (ua.includes("safari")) browser = "سافاری";

    if (browser) return `${device} (${browser})`;
    if (userAgent) return device;
    return ip ? `نشست (${ip})` : "دستگاه ناشناس";
  };

  const getServicePriceById = (serviceId: number, fallback?: number) => {
    if (fallback !== undefined && fallback !== null) return fallback;
    const found = services.find((s) => s.id === serviceId);
    return found ? found.price : 0;
  };

  // استخراج لیست یکتای مشتریان از رزروهای واقعی دریافتی میزبان
  const customersList: CustomerSummary[] = Object.values(
    bookings.reduce<Record<string, CustomerSummary>>((acc, b) => {
      const key = (b.client_email || b.client_phone || b.client_name || String(b.id))
        .trim()
        .toLowerCase();
      const isActive =
        b.status === "confirmed" ||
        b.status === "completed" ||
        b.status.startsWith("cancel_pending_");
      const normalizedPayStatus = (b.payment_status || "").toUpperCase();
      const paidAmount =
        isActive &&
        (normalizedPayStatus === "PAID" ||
          normalizedPayStatus === "PAID_HELD" ||
          normalizedPayStatus === "RELEASED")
          ? b.amount_paid ?? getServicePriceById(b.service_id, b.price)
          : 0;

      if (!acc[key]) {
        acc[key] = {
          key,
          client_name: b.client_name || "مراجع",
          client_email: b.client_email || "—",
          client_phone: b.client_phone || "—",
          total_sessions: 1,
          confirmed_sessions: isActive ? 1 : 0,
          total_paid: paidAmount,
          last_session: b.start_time,
        };
      } else {
        acc[key].total_sessions += 1;
        if (isActive) {
          acc[key].confirmed_sessions += 1;
        }
        acc[key].total_paid += paidAmount;
        if (
          b.start_time &&
          (!acc[key].last_session || new Date(b.start_time) > new Date(acc[key].last_session))
        ) {
          acc[key].last_session = b.start_time;
        }
      }
      return acc;
    }, {})
  );

  const filteredCustomers = customersList.filter((c) => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return true;
    const qDigits = toEnglishDigits(q);
    return (
      c.client_name.toLowerCase().includes(q) ||
      c.client_email.toLowerCase().includes(q) ||
      c.client_phone.toLowerCase().includes(qDigits)
    );
  });

  const filteredBookings = bookings.filter((b) => {
    const matchesStatus =
      bookingFilter === "all"
        ? true
        : bookingFilter === "confirmed"
        ? b.status === "confirmed" || b.status.startsWith("cancel_pending_")
        : b.status === bookingFilter;
    if (!matchesStatus) return false;
    const q = bookingSearch.trim().toLowerCase();
    if (!q) return true;
    const qDigits = toEnglishDigits(q);
    return (
      (b.client_name || "").toLowerCase().includes(q) ||
      (b.client_phone || "").includes(qDigits) ||
      (b.tracking_code || "").toLowerCase().includes(q) ||
      `sp-${b.id}`.includes(q) ||
      getServiceTitleById(b.service_id, b.service_title).toLowerCase().includes(q)
    );
  });

  const confirmedCount = bookings.filter(
    (b) => b.status === "confirmed" || b.status.startsWith("cancel_pending_")
  ).length;
  const completedCount = bookings.filter((b) => b.status === "completed").length;
  const cancelledCount = bookings.filter((b) => b.status === "cancelled").length;

  const upcomingHostBookings = bookings
    .filter(
      (b) =>
        b.status !== "cancelled" &&
        b.status !== "completed" &&
        new Date(b.start_time).getTime() >= Date.now()
    )
    .sort((a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime());

  const isPastBookingTime = (startTime: string) =>
    new Date(startTime).getTime() <= Date.now();

  const renderBookingStatusBadge = (status: string, startTime?: string) => {
    if (status === "completed") {
      return (
        <span
          className={
            isDark
              ? "inline-block whitespace-nowrap px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-400/25"
              : "inline-block whitespace-nowrap px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-300"
          }
        >
          انجام‌شده ✓
        </span>
      );
    }
    if (status === "confirmed") {
      if (startTime && isPastBookingTime(startTime)) {
        return (
          <span
            className={
              isDark
                ? "inline-block whitespace-nowrap px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-500/20 text-slate-300"
                : "inline-block whitespace-nowrap px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-200/80 text-slate-700"
            }
          >
            گذشته (تاریخچه)
          </span>
        );
      }
      return (
        <span
          className={
            isDark
              ? "inline-block whitespace-nowrap px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-400"
              : "inline-block whitespace-nowrap px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-700"
          }
        >
          تایید شده
        </span>
      );
    }
    if (status === "cancel_pending_host" || status === "cancel_pending_client") {
      return (
        <span
          className={
            isDark
              ? "inline-block whitespace-nowrap px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-400"
              : "inline-block whitespace-nowrap px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-800"
          }
        >
          در انتظار تایید لغو
        </span>
      );
    }
    return (
      <span
        className={
          isDark
            ? "inline-block whitespace-nowrap px-2.5 py-1 rounded-full text-[11px] font-semibold bg-rose-500/15 text-rose-400"
            : "inline-block whitespace-nowrap px-2.5 py-1 rounded-full text-[11px] font-semibold bg-rose-500/15 text-rose-700"
        }
      >
        لغو شده
      </span>
    );
  };

  if (!isMounted) {
    return <div className="min-h-screen bg-transparent" />;
  }

  return (
    <div
      dir="rtl"
      className={
        isDark
          ? "min-h-screen bg-gradient-to-br from-[#04222B] via-[#0A3D4A] to-[#10606F] text-[#E2F4F0] font-sans relative overflow-x-clip flex flex-col dark-color-scheme"
          : "min-h-screen bg-gradient-to-br from-[#E2F4F0] via-[#F2F8F6] to-[#98D8D0]/30 text-[#04222B] font-sans relative overflow-x-clip flex flex-col light-color-scheme"
      }
    >
      {/* هدر بالا */}
      <header
        ref={headerRef}
        className={
          isDark
            ? "w-full border-b backdrop-blur-md sticky top-0 z-40 border-white/10 bg-[#04222B]/80"
            : "w-full border-b backdrop-blur-md sticky top-0 z-40 border-white/60 bg-white/85"
        }
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <a href="/" className="flex items-center gap-2.5">
              <div
                className={
                  isDark
                    ? "w-9 h-9 rounded-xl border flex items-center justify-center font-bold text-base bg-white/10 border-white/20 text-[#98D8D0]"
                    : "w-9 h-9 rounded-xl border flex items-center justify-center font-bold text-base bg-[#1D8B94]/10 border-[#1D8B94]/20 text-[#1D8B94]"
                }
              >
                س
              </div>
              <span
                className={
                  isDark
                    ? "text-lg font-bold tracking-tight text-white"
                    : "text-lg font-bold tracking-tight text-[#04222B]"
                }
              >
                سولو<span className={isDark ? "text-[#98D8D0]" : "text-[#1D8B94]"}>پورتال</span>
              </span>
            </a>
            <span
              className={
                isDark
                  ? "hidden sm:inline-block text-xs px-2.5 py-1 rounded-lg bg-white/10 text-[#98D8D0]"
                  : "hidden sm:inline-block text-xs px-2.5 py-1 rounded-lg bg-[#1D8B94]/10 text-[#1D8B94] font-medium"
              }
            >
              پنل مدیریت فریلنسر
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
            <button
              type="button"
              disabled={!userSlug}
              onClick={handleCopyPortalLink}
              className={
                isDark
                  ? "text-xs px-3 sm:px-3.5 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/15 disabled:opacity-50 text-[#98D8D0] cursor-pointer disabled:cursor-not-allowed whitespace-nowrap transition inline-flex items-center gap-1.5"
                  : "text-xs px-3 sm:px-3.5 py-2 rounded-xl border border-[#1D8B94]/25 bg-white hover:bg-[#E2F4F0] disabled:opacity-50 text-[#1D8B94] font-medium cursor-pointer disabled:cursor-not-allowed whitespace-nowrap transition inline-flex items-center gap-1.5"
              }
            >
              {copiedLink ? (
                <span>✓ لینک پورتال کپی شد</span>
              ) : (
                <>
                  <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                  </svg>
                  <span>کپی لینک پورتال</span>
                </>
              )}
            </button>

            <a
              href="/book"
              className="text-xs font-bold px-3.5 sm:px-4 py-2 rounded-xl bg-[#1D8B94] hover:bg-[#4FB8B4] text-white shadow-sm whitespace-nowrap transition"
            >
              صفحه رزرو متخصصان
            </a>

            <div className="relative">
              <button
                type="button"
                aria-expanded={showNotifications}
                aria-label="اعلان‌ها"
                onClick={() => {
                  const next = !showNotifications;
                  if (next) {
                    const bottom = headerRef.current?.getBoundingClientRect().bottom ?? 72;
                    setNotifTop(Math.round(bottom + 8));
                    refreshNotifications();
                  }
                  setShowNotifications(next);
                }}
                title="اعلان‌ها"
                className={
                  isDark
                    ? "relative p-2.5 rounded-xl border cursor-pointer flex items-center justify-center bg-white/10 hover:bg-white/20 border-white/20 text-[#98D8D0] transition"
                    : "relative p-2.5 rounded-xl border cursor-pointer flex items-center justify-center bg-white hover:bg-[#E2F4F0] border-[#1D8B94]/25 text-[#1D8B94] transition"
                }
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
                </svg>
                {unreadNotifs > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center">
                    {formatPersianNumber(unreadNotifs)}
                  </span>
                )}
              </button>
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              title={isDark ? "تغییر به حالت روشن" : "تغییر به حالت تیره"}
              className={
                isDark
                  ? "p-2 rounded-xl border cursor-pointer flex items-center justify-center bg-white/10 hover:bg-white/20 border-white/20 text-amber-300 transition"
                  : "p-2 rounded-xl border cursor-pointer flex items-center justify-center bg-white hover:bg-[#E2F4F0] border-[#1D8B94]/25 text-[#1D8B94] transition"
              }
            >
              {isDark ? (
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
                </svg>
              ) : (
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
                </svg>
              )}
            </button>

            {userRole === "admin" && (
              <a
                href="/admin"
                className={
                  isDark
                    ? "text-xs font-bold px-3 py-2 rounded-xl bg-purple-500/20 hover:bg-purple-500/35 text-purple-200 border border-purple-400/30 transition"
                    : "text-xs font-bold px-3 py-2 rounded-xl bg-purple-100 hover:bg-purple-200 text-purple-800 border border-purple-300 transition"
                }
              >
                🛡️ پنل مدیریت
              </a>
            )}

            <button
              type="button"
              onClick={handleLogout}
              className={
                isDark
                  ? "text-xs px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/20 cursor-pointer transition"
                  : "text-xs px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 border border-rose-500/20 cursor-pointer transition"
              }
            >
              خروج
            </button>
          </div>
        </div>
      </header>

      {/* منوی بازشوی اعلان‌ها خارج از هدر (برای جلوگیری از هم‌پوشانی و تداخل backdrop-filter) */}
      {showNotifications && (
        <>
          <div
            onClick={() => setShowNotifications(false)}
            className="fixed inset-0 z-50 bg-black/20 sm:bg-transparent"
          />
          <div
            role="dialog"
            aria-label="اعلان‌ها"
            style={{ top: notifTop }}
            className={
              isDark
                ? "fixed inset-x-4 sm:inset-x-auto sm:left-6 z-50 sm:w-80 max-h-[70vh] overflow-y-auto rounded-2xl border border-white/15 bg-[#04222B] shadow-2xl p-3 space-y-2 text-right"
                : "fixed inset-x-4 sm:inset-x-auto sm:left-6 z-50 sm:w-80 max-h-[70vh] overflow-y-auto rounded-2xl border border-[#98D8D0] bg-white shadow-2xl p-3 space-y-2 text-right"
            }
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-current/10">
              <span className="text-xs font-bold">اعلان‌ها</span>
              <div className="flex items-center gap-2">
                {unreadNotifs > 0 && (
                  <button
                    type="button"
                    onClick={handleMarkAllNotificationsRead}
                    className={
                      isDark
                        ? "text-[11px] text-[#4FB8B4] hover:underline cursor-pointer"
                        : "text-[11px] text-[#1D8B94] font-semibold hover:underline cursor-pointer"
                    }
                  >
                    خواندن همه ✓
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowNotifications(false)}
                  aria-label="بستن اعلان‌ها"
                  className={
                    isDark
                      ? "text-xs px-2 py-0.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
                      : "text-xs px-2 py-0.5 rounded-lg bg-[#E2F4F0] hover:bg-[#98D8D0]/50 text-[#04222B] cursor-pointer"
                  }
                >
                  ✕
                </button>
              </div>
            </div>
            {notifications.length === 0 ? (
              <p className="text-xs opacity-65 py-4 text-center">اعلانی وجود ندارد.</p>
            ) : (
              notifications.map((n) => (
                <div
                  key={n.id}
                  onClick={() => {
                    if (!n.is_read) handleMarkNotificationRead(n.id);
                    setShowNotifications(false);
                    if (n.booking_id) {
                      const hostMatch = bookings.find((b) => b.id === n.booking_id);
                      if (hostMatch) {
                        selectTab("bookings");
                        openBookingDetails(hostMatch);
                        return;
                      }
                      const clientMatch = myBookings.find((b) => b.id === n.booking_id);
                      if (clientMatch) {
                        selectTab("my-bookings");
                        return;
                      }
                    }
                    if (n.type === "session_completed" || n.type === "refund_completed" || n.type === "booking_confirmed" || n.type === "booking_pending") {
                      selectTab("my-bookings");
                    } else {
                      selectTab("bookings");
                    }
                  }}
                  className={
                    n.is_read
                      ? isDark
                        ? "p-2.5 rounded-xl text-xs opacity-75 bg-white/5 hover:bg-white/10 cursor-pointer transition"
                        : "p-2.5 rounded-xl text-xs opacity-85 bg-slate-100 hover:bg-slate-200/70 border border-slate-200/70 cursor-pointer transition"
                      : isDark
                      ? "p-2.5 rounded-xl text-xs bg-[#1D8B94]/20 hover:bg-[#1D8B94]/30 border border-[#4FB8B4]/30 cursor-pointer transition"
                      : "p-2.5 rounded-xl text-xs bg-[#E2F4F0] hover:bg-[#98D8D0]/40 border border-[#1D8B94]/25 cursor-pointer transition"
                  }
                >
                  <div className="flex items-center justify-between gap-2">
                    <strong className="text-[11px]">{n.title}</strong>
                    {!n.is_read && <span className="w-2 h-2 rounded-full bg-[#4FB8B4] shrink-0" />}
                  </div>
                  <p className="text-[11px] opacity-85 mt-1 leading-relaxed">{n.message}</p>
                </div>
              ))
            )}
          </div>
        </>
      )}

      {/* بدنه اصلی داشبورد */}
      <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 grid grid-cols-1 lg:grid-cols-12 gap-6 flex-1 relative z-10">
        {/* سایدبار راست */}
        <aside className="lg:col-span-3 space-y-4">
          <div
            className={
              isDark
                ? "p-5 rounded-3xl border backdrop-blur-xl bg-[#04222B]/75 border-white/15 space-y-5 shadow-xl"
                : "p-5 rounded-3xl border backdrop-blur-xl bg-white/90 border-white space-y-5 shadow-md"
            }
          >
            <div
              className={
                isDark
                  ? "flex items-center gap-3 pb-4 border-b border-white/10"
                  : "flex items-center gap-3 pb-4 border-b border-[#98D8D0]/40"
              }
            >
              {savedAvatarUrl ? (
                <img
                  src={savedAvatarUrl}
                  alt={userName || "آواتار"}
                  className="w-11 h-11 rounded-2xl object-cover shrink-0 border border-white/15"
                />
              ) : (
                <div className="w-11 h-11 rounded-2xl bg-[#1D8B94] text-white font-bold flex items-center justify-center shrink-0">
                  {userName ? userName.charAt(0) : "س"}
                </div>
              )}
              <div className="text-right overflow-hidden">
                <div className={isDark ? "font-bold text-sm text-white truncate" : "font-bold text-sm text-[#04222B] truncate"}>
                  {userName || "در حال بارگذاری..."}
                </div>
                {userHeadline && (
                  <div className={isDark ? "text-[11px] text-[#E2F4F0]/70 truncate" : "text-[11px] text-[#0A3D4A]/70 truncate"}>
                    {userHeadline}
                  </div>
                )}
                <div dir="ltr" className={isDark ? "text-[11px] text-[#98D8D0] truncate text-right" : "text-[11px] text-[#1D8B94] truncate text-right"}>
                  /book/{userSlug}
                </div>
              </div>
              {userSlug && (
                <a
                  href={`/book/${userSlug}?preview=1`}
                  className={
                    isDark
                      ? "lg:hidden mr-auto shrink-0 text-[11px] font-bold px-2.5 py-1.5 rounded-xl bg-[#1D8B94]/20 text-[#98D8D0] border border-[#4FB8B4]/30"
                      : "lg:hidden mr-auto shrink-0 text-[11px] font-bold px-2.5 py-1.5 rounded-xl bg-[#E2F4F0] text-[#1D8B94] border border-[#1D8B94]/25"
                  }
                >
                  پورتال من ↗
                </a>
              )}
            </div>

            <nav ref={navRef} className="flex md:flex-wrap lg:flex-col items-center lg:items-stretch gap-2 lg:gap-1.5 overflow-x-auto md:overflow-visible pb-1.5 md:pb-0 whitespace-nowrap text-right">
              <button
                type="button"
                data-tab="overview"
                onClick={() => selectTab("overview")}
                className={
                  activeTab === "overview"
                    ? "shrink-0 lg:w-full text-right px-3.5 py-2.5 lg:px-4 lg:py-3 rounded-2xl text-xs sm:text-sm font-bold bg-[#1D8B94] text-white shadow cursor-pointer flex items-center gap-2.5 transition"
                    : isDark
                    ? "shrink-0 lg:w-full text-right px-3.5 py-2.5 lg:px-4 lg:py-3 rounded-2xl text-xs sm:text-sm font-medium text-[#E2F4F0]/80 hover:bg-white/10 cursor-pointer flex items-center gap-2.5 transition"
                    : "shrink-0 lg:w-full text-right px-3.5 py-2.5 lg:px-4 lg:py-3 rounded-2xl text-xs sm:text-sm font-medium text-[#0A3D4A] hover:bg-[#E2F4F0] cursor-pointer flex items-center gap-2.5 transition"
                }
              >
                <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 13h4v8H3v-8zm7-6h4v14h-4V7zm7-4h4v18h-4V3z" />
                </svg>
                <span>نمای کلی و آمار عملکرد</span>
              </button>

              <button
                type="button"
                data-tab="bookings"
                onClick={() => selectTab("bookings")}
                className={
                  activeTab === "bookings"
                    ? "shrink-0 lg:w-full text-right px-3.5 py-2.5 lg:px-4 lg:py-3 rounded-2xl text-xs sm:text-sm font-bold bg-[#1D8B94] text-white shadow cursor-pointer flex items-center justify-between gap-2 transition"
                    : isDark
                    ? "shrink-0 lg:w-full text-right px-3.5 py-2.5 lg:px-4 lg:py-3 rounded-2xl text-xs sm:text-sm font-medium text-[#E2F4F0]/80 hover:bg-white/10 cursor-pointer flex items-center justify-between gap-2 transition"
                    : "shrink-0 lg:w-full text-right px-3.5 py-2.5 lg:px-4 lg:py-3 rounded-2xl text-xs sm:text-sm font-medium text-[#0A3D4A] hover:bg-[#E2F4F0] cursor-pointer flex items-center justify-between gap-2 transition"
                }
              >
                <span className="flex items-center gap-2.5">
                  <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                  <span>مدیریت رزروها</span>
                </span>
                <span
                  className={
                    activeTab === "bookings"
                      ? "text-[11px] px-2 py-0.5 rounded-full bg-white/20 text-white"
                      : isDark
                      ? "text-[11px] px-2 py-0.5 rounded-full bg-white/15 text-[#E2F4F0]"
                      : "text-[11px] px-2 py-0.5 rounded-full bg-[#1D8B94]/15 text-[#1D8B94] font-semibold"
                  }
                >
                  {formatPersianNumber(bookings.length)}
                </span>
              </button>

              <button
                type="button"
                data-tab="my-bookings"
                onClick={() => selectTab("my-bookings")}
                className={
                  activeTab === "my-bookings"
                    ? "shrink-0 lg:w-full text-right px-3.5 py-2.5 lg:px-4 lg:py-3 rounded-2xl text-xs sm:text-sm font-bold bg-[#1D8B94] text-white shadow cursor-pointer flex items-center justify-between gap-2 transition"
                    : isDark
                    ? "shrink-0 lg:w-full text-right px-3.5 py-2.5 lg:px-4 lg:py-3 rounded-2xl text-xs sm:text-sm font-medium text-[#E2F4F0]/80 hover:bg-white/10 cursor-pointer flex items-center justify-between gap-2 transition"
                    : "shrink-0 lg:w-full text-right px-3.5 py-2.5 lg:px-4 lg:py-3 rounded-2xl text-xs sm:text-sm font-medium text-[#0A3D4A] hover:bg-[#E2F4F0] cursor-pointer flex items-center justify-between gap-2 transition"
                }
              >
                <span className="flex items-center gap-2.5">
                  <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                  </svg>
                  <span>نوبت‌های من (مراجع)</span>
                </span>
                <span
                  className={
                    activeTab === "my-bookings"
                      ? "text-[11px] px-2 py-0.5 rounded-full bg-white/20 text-white"
                      : isDark
                      ? "text-[11px] px-2 py-0.5 rounded-full bg-white/15 text-[#E2F4F0]"
                      : "text-[11px] px-2 py-0.5 rounded-full bg-[#1D8B94]/15 text-[#1D8B94] font-semibold"
                  }
                >
                  {formatPersianNumber(myBookings.length)}
                </span>
              </button>

              <button
                type="button"
                data-tab="customers"
                onClick={() => selectTab("customers")}
                className={
                  activeTab === "customers"
                    ? "shrink-0 lg:w-full text-right px-3.5 py-2.5 lg:px-4 lg:py-3 rounded-2xl text-xs sm:text-sm font-bold bg-[#1D8B94] text-white shadow cursor-pointer flex items-center justify-between gap-2 transition"
                    : isDark
                    ? "shrink-0 lg:w-full text-right px-3.5 py-2.5 lg:px-4 lg:py-3 rounded-2xl text-xs sm:text-sm font-medium text-[#E2F4F0]/80 hover:bg-white/10 cursor-pointer flex items-center justify-between gap-2 transition"
                    : "shrink-0 lg:w-full text-right px-3.5 py-2.5 lg:px-4 lg:py-3 rounded-2xl text-xs sm:text-sm font-medium text-[#0A3D4A] hover:bg-[#E2F4F0] cursor-pointer flex items-center justify-between gap-2 transition"
                }
              >
                <span className="flex items-center gap-2.5">
                  <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
                  </svg>
                  <span>لیست مشتریان</span>
                </span>
                <span
                  className={
                    activeTab === "customers"
                      ? "text-[11px] px-2 py-0.5 rounded-full bg-white/20 text-white"
                      : isDark
                      ? "text-[11px] px-2 py-0.5 rounded-full bg-white/15 text-[#E2F4F0]"
                      : "text-[11px] px-2 py-0.5 rounded-full bg-[#1D8B94]/15 text-[#1D8B94] font-semibold"
                  }
                >
                  {formatPersianNumber(customersList.length)}
                </span>
              </button>

              <button
                type="button"
                data-tab="services"
                onClick={() => selectTab("services")}
                className={
                  activeTab === "services"
                    ? "shrink-0 lg:w-full text-right px-3.5 py-2.5 lg:px-4 lg:py-3 rounded-2xl text-xs sm:text-sm font-bold bg-[#1D8B94] text-white shadow cursor-pointer flex items-center gap-2.5 transition"
                    : isDark
                    ? "shrink-0 lg:w-full text-right px-3.5 py-2.5 lg:px-4 lg:py-3 rounded-2xl text-xs sm:text-sm font-medium text-[#E2F4F0]/80 hover:bg-white/10 cursor-pointer flex items-center gap-2.5 transition"
                    : "shrink-0 lg:w-full text-right px-3.5 py-2.5 lg:px-4 lg:py-3 rounded-2xl text-xs sm:text-sm font-medium text-[#0A3D4A] hover:bg-[#E2F4F0] cursor-pointer flex items-center gap-2.5 transition"
                }
              >
                <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M21 13.255A23.931 23.931 0 0112 15c-3.183 0-6.22-.62-9-1.745M16 6V4a2 2 0 00-2-2h-4a2 2 0 00-2 2v2m4 6h.01M5 20h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                </svg>
                <span>خدمات و تعرفه‌ها</span>
              </button>

              <button
                type="button"
                data-tab="schedule"
                onClick={() => selectTab("schedule")}
                className={
                  activeTab === "schedule"
                    ? "shrink-0 lg:w-full text-right px-3.5 py-2.5 lg:px-4 lg:py-3 rounded-2xl text-xs sm:text-sm font-bold bg-[#1D8B94] text-white shadow cursor-pointer flex items-center gap-2.5 transition"
                    : isDark
                    ? "shrink-0 lg:w-full text-right px-3.5 py-2.5 lg:px-4 lg:py-3 rounded-2xl text-xs sm:text-sm font-medium text-[#E2F4F0]/80 hover:bg-white/10 cursor-pointer flex items-center gap-2.5 transition"
                    : "shrink-0 lg:w-full text-right px-3.5 py-2.5 lg:px-4 lg:py-3 rounded-2xl text-xs sm:text-sm font-medium text-[#0A3D4A] hover:bg-[#E2F4F0] cursor-pointer flex items-center gap-2.5 transition"
                }
              >
                <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <span>تقویم و ساعات کاری</span>
              </button>

              <button
                type="button"
                data-tab="profile"
                onClick={() => {
                  setProfileMessage("");
                  selectTab("profile");
                }}
                className={
                  activeTab === "profile"
                    ? "shrink-0 lg:w-full text-right px-3.5 py-2.5 lg:px-4 lg:py-3 rounded-2xl text-xs sm:text-sm font-bold bg-[#1D8B94] text-white shadow cursor-pointer flex items-center gap-2.5 transition"
                    : isDark
                    ? "shrink-0 lg:w-full text-right px-3.5 py-2.5 lg:px-4 lg:py-3 rounded-2xl text-xs sm:text-sm font-medium text-[#E2F4F0]/80 hover:bg-white/10 cursor-pointer flex items-center gap-2.5 transition"
                    : "shrink-0 lg:w-full text-right px-3.5 py-2.5 lg:px-4 lg:py-3 rounded-2xl text-xs sm:text-sm font-medium text-[#0A3D4A] hover:bg-[#E2F4F0] cursor-pointer flex items-center gap-2.5 transition"
                }
              >
                <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5.121 17.804A13.937 13.937 0 0112 16c2.5 0 4.847.655 6.879 1.804M15 10a3 3 0 11-6 0 3 3 0 016 0zm6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <span>پروفایل و عنوان تخصصی</span>
              </button>
            </nav>

            {userSlug && (
              <div
                className={
                  isDark
                    ? "hidden lg:block p-4 rounded-2xl bg-white/5 border border-white/10 text-right space-y-2.5"
                    : "hidden lg:block p-4 rounded-2xl bg-[#E2F4F0]/70 border border-[#98D8D0]/50 text-right space-y-2.5"
                }
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="opacity-75">وضعیت صفحه عمومی:</span>
                  <span className={isDark ? "text-emerald-400 font-bold" : "text-emerald-700 font-bold"}>
                    ● فعال
                  </span>
                </div>
                <a
                  href={`/book/${userSlug}?preview=1`}
                  className={
                    isDark
                      ? "block text-center w-full py-2 rounded-xl text-xs font-bold bg-[#1D8B94]/20 hover:bg-[#1D8B94] text-[#98D8D0] hover:text-white border border-[#4FB8B4]/30 transition"
                      : "block text-center w-full py-2 rounded-xl text-xs font-bold bg-[#1D8B94]/15 hover:bg-[#1D8B94] text-[#1D8B94] hover:text-white border border-[#1D8B94]/30 transition"
                  }
                >
                  مشاهده صفحه رزرو من
                </a>
              </div>
            )}
          </div>
        </aside>

        {/* محتوای اصلی سمت چپ */}
        <main className="lg:col-span-9 space-y-6">
          {apiError && (
            <div
              className={
                isDark
                  ? "p-3.5 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs text-right"
                  : "p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-700 text-xs text-right font-medium"
              }
            >
              {apiError}
            </div>
          )}

          {/* تب ۱: نمای کلی و آمار عملکرد */}
          {activeTab === "overview" && (
            <div className="space-y-6">
              <div className="text-right">
                <h1 className={isDark ? "text-xl sm:text-2xl font-extrabold text-white" : "text-xl sm:text-2xl font-extrabold text-[#04222B]"}>
                  نمای کلی و آمار عملکرد
                </h1>
                <p className={isDark ? "text-xs text-[#98D8D0]/80 mt-1" : "text-xs text-[#0A3D4A]/80 mt-1"}>
                  خلاصه وضعیت جلسات، درآمد و مراجعان شما
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <div
                  className={
                    isDark
                      ? "p-5 rounded-3xl border bg-[#04222B]/75 border-white/15 text-right space-y-2 shadow-lg"
                      : "p-5 rounded-3xl border bg-white/90 border-white text-right space-y-2 shadow-md"
                  }
                >
                  <span className="text-xs opacity-75">مجموع رزروها</span>
                  <div className={isDark ? "text-2xl font-extrabold text-white" : "text-2xl font-extrabold text-[#04222B]"}>
                    {formatPersianNumber(stats.total_bookings ?? 0)} جلسه
                  </div>
                  <span className={isDark ? "text-[11px] text-emerald-400 block" : "text-[11px] text-emerald-700 font-medium block"}>
                    ثبت‌شده در سیستم
                  </span>
                </div>

                <div
                  className={
                    isDark
                      ? "p-5 rounded-3xl border bg-[#04222B]/75 border-white/15 text-right space-y-2 shadow-lg"
                      : "p-5 rounded-3xl border bg-white/90 border-white text-right space-y-2 shadow-md"
                  }
                >
                  <span className="text-xs opacity-75">جلسات پیش‌رو</span>
                  <div className={isDark ? "text-2xl font-extrabold text-[#98D8D0]" : "text-2xl font-extrabold text-[#1D8B94]"}>
                    {formatPersianNumber(stats.upcoming_bookings ?? 0)} جلسه
                  </div>
                  <span className="text-[11px] opacity-70 block">تایید شده و فعال</span>
                </div>

                <div
                  className={
                    isDark
                      ? "p-5 rounded-3xl border bg-[#04222B]/75 border-white/15 text-right space-y-2 shadow-lg"
                      : "p-5 rounded-3xl border bg-white/90 border-white text-right space-y-2 shadow-md"
                  }
                >
                  <span className="text-xs opacity-75">درآمد کل (پرداخت‌شده)</span>
                  <div className={isDark ? "text-2xl font-extrabold text-white" : "text-2xl font-extrabold text-[#04222B]"}>
                    {formatPersianNumber(stats.total_revenue ?? 0)}
                  </div>
                  <span className={isDark ? "text-[11px] text-emerald-400 block" : "text-[11px] text-emerald-700 font-medium block"}>
                    تومان {stats.net_revenue !== undefined ? `(خالص ۹۵٪: ${formatPersianNumber(stats.net_revenue)})` : ""}
                  </span>
                  {(stats.held_revenue !== undefined || stats.released_revenue !== undefined) && (
                    <span className="text-[10px] opacity-75 block">
                      امانت: {formatPersianNumber(stats.held_revenue ?? 0)} · تسویه‌شده: {formatPersianNumber(stats.released_revenue ?? 0)}
                    </span>
                  )}
                </div>

                <div
                  className={
                    isDark
                      ? "p-5 rounded-3xl border bg-[#04222B]/75 border-white/15 text-right space-y-2 shadow-lg"
                      : "p-5 rounded-3xl border bg-white/90 border-white text-right space-y-2 shadow-md"
                  }
                >
                  <span className="text-xs opacity-75">مشتریان فعال</span>
                  <div className={isDark ? "text-2xl font-extrabold text-white" : "text-2xl font-extrabold text-[#04222B]"}>
                    {formatPersianNumber(stats.active_clients ?? 0)} نفر
                  </div>
                  <span className="text-[11px] opacity-70 block">مراجعان یکتا</span>
                </div>
              </div>

              <div
                className={
                  isDark
                    ? "p-6 rounded-3xl border bg-[#04222B]/75 border-white/15 space-y-4 shadow-xl"
                    : "p-6 rounded-3xl border bg-white/90 border-white space-y-4 shadow-md"
                }
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className={isDark ? "font-bold text-base text-white" : "font-bold text-base text-[#04222B]"}>
                    نزدیک‌ترین جلسات رزرو شده
                  </h2>
                  <button
                    type="button"
                    onClick={() => selectTab("bookings")}
                    className={
                      isDark
                        ? "text-xs text-[#98D8D0] hover:text-white cursor-pointer underline underline-offset-4"
                        : "text-xs text-[#1D8B94] hover:text-[#04222B] cursor-pointer underline underline-offset-4"
                    }
                  >
                    مشاهده همه رزروها ←
                  </button>
                </div>

                {upcomingHostBookings.length === 0 ? (
                  <p className="text-xs opacity-70 py-4 text-center">
                    جلسه پیش‌رویی ثبت نشده است.
                  </p>
                ) : (
                  <>
                  <div className="md:hidden space-y-2.5">
                    {upcomingHostBookings.slice(0, 5).map((b) => (
                      <div
                        key={b.id}
                        className={
                          isDark
                            ? "p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-2 text-xs"
                            : "p-3.5 rounded-2xl bg-[#F2F8F6] border border-[#98D8D0]/45 space-y-2 text-xs"
                        }
                      >
                        <div className="flex items-center justify-between gap-2">
                          <strong className="truncate">{b.client_name}</strong>
                          {renderBookingStatusBadge(b.status, b.start_time)}
                        </div>
                        <div className="opacity-80">{getServiceTitleById(b.service_id, b.service_title)}</div>
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span className="text-[11px] opacity-75">{formatDateTime(b.start_time)}</span>
                          <button
                            type="button"
                            onClick={() => openBookingDetails(b)}
                            className="px-3 py-1 rounded-xl text-[11px] font-bold bg-[#1D8B94] text-white cursor-pointer"
                          >
                            جزئیات
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full min-w-[760px] table-fixed text-right text-xs sm:text-sm">
                      <thead>
                        <tr className={isDark ? "border-b border-white/10 text-[#98D8D0]/80" : "border-b border-[#98D8D0]/40 text-[#0A3D4A]/80"}>
                          <th className="w-36 py-3 px-2 font-semibold truncate">مراجع</th>
                          <th className="w-48 py-3 px-2 font-semibold truncate">خدمت انتخابی</th>
                          <th className="w-44 py-3 px-2 font-semibold truncate">تاریخ و زمان</th>
                          <th className="w-36 py-3 px-2 font-semibold">وضعیت</th>
                          <th className="w-28 py-3 px-2 font-semibold">عملیات</th>
                        </tr>
                      </thead>
                      <tbody className={isDark ? "divide-y divide-white/5" : "divide-y divide-[#98D8D0]/35"}>
                        {upcomingHostBookings.slice(0, 5).map((b) => (
                          <tr key={b.id} className={isDark ? "hover:bg-white/5" : "hover:bg-[#E2F4F0]/50"}>
                            <td className="py-3.5 px-2 font-bold truncate" title={b.client_name}>
                              {b.client_name}
                            </td>
                            <td
                              className="py-3.5 px-2 truncate"
                              title={getServiceTitleById(b.service_id, b.service_title)}
                            >
                              {getServiceTitleById(b.service_id, b.service_title)}
                            </td>
                            <td className="py-3.5 px-2 truncate" title={formatDateTime(b.start_time)}>
                              {formatDateTime(b.start_time)}
                            </td>
                            <td className="py-3.5 px-2">
                              {renderBookingStatusBadge(b.status, b.start_time)}
                            </td>
                            <td className="py-3.5 px-2">
                              <button
                                type="button"
                                onClick={() => openBookingDetails(b)}
                                className={
                                  isDark
                                    ? "px-3 py-1.5 rounded-xl text-xs bg-[#1D8B94]/25 hover:bg-[#1D8B94] text-[#98D8D0] hover:text-white cursor-pointer transition"
                                    : "px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#1D8B94]/15 hover:bg-[#1D8B94] text-[#1D8B94] hover:text-white cursor-pointer transition"
                                }
                              >
                                جزئیات
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* تب ۲: مدیریت و پایش رزروها */}
          {activeTab === "bookings" && (
            <div
              className={
                isDark
                  ? "p-6 rounded-3xl border bg-[#04222B]/75 border-white/15 space-y-5 shadow-xl"
                  : "p-6 rounded-3xl border bg-white/90 border-white space-y-5 shadow-md"
              }
            >
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="text-right">
                  <h1 className={isDark ? "text-xl font-extrabold text-white" : "text-xl font-extrabold text-[#04222B]"}>
                    مدیریت و پایش رزروها
                  </h1>
                  <p className="text-xs opacity-75 mt-1">
                    مشاهده جزئیات مراجعان و لغو نوبت‌ها
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="search"
                    value={bookingSearch}
                    onChange={(e) => setBookingSearch(e.target.value)}
                    placeholder="جستجوی نام، کد SP- یا پیگیری..."
                    className={
                      isDark
                        ? "w-full sm:w-52 px-3 py-1.5 rounded-xl border bg-white/5 border-white/15 text-xs text-white placeholder:text-white/40 focus:outline-none focus:border-[#4FB8B4]"
                        : "w-full sm:w-52 px-3 py-1.5 rounded-xl border bg-[#F2F8F6] border-[#98D8D0] text-xs text-[#04222B] placeholder:text-[#04222B]/40 focus:outline-none focus:border-[#1D8B94]"
                    }
                  />
                  <div
                    className={
                      isDark
                        ? "flex flex-wrap items-center gap-1 p-1 rounded-2xl bg-white/5 border border-white/10 text-xs"
                        : "flex flex-wrap items-center gap-1 p-1 rounded-2xl bg-[#E2F4F0] border border-[#98D8D0]/40 text-xs"
                    }
                  >
                    <button
                      type="button"
                      onClick={() => setBookingFilter("all")}
                      className={
                        bookingFilter === "all"
                          ? "px-3 py-1.5 rounded-xl font-bold bg-[#1D8B94] text-white cursor-pointer"
                          : "px-3 py-1.5 rounded-xl opacity-75 hover:opacity-100 cursor-pointer"
                      }
                    >
                      همه ({formatPersianNumber(bookings.length)})
                    </button>
                    <button
                      type="button"
                      onClick={() => setBookingFilter("confirmed")}
                      className={
                        bookingFilter === "confirmed"
                          ? "px-3 py-1.5 rounded-xl font-bold bg-[#1D8B94] text-white cursor-pointer"
                          : "px-3 py-1.5 rounded-xl opacity-75 hover:opacity-100 cursor-pointer"
                      }
                    >
                      فعال ({formatPersianNumber(confirmedCount)})
                    </button>
                    <button
                      type="button"
                      onClick={() => setBookingFilter("completed")}
                      className={
                        bookingFilter === "completed"
                          ? "px-3 py-1.5 rounded-xl font-bold bg-emerald-600 text-white cursor-pointer"
                          : "px-3 py-1.5 rounded-xl opacity-75 hover:opacity-100 cursor-pointer"
                      }
                    >
                      انجام‌شده ({formatPersianNumber(completedCount)})
                    </button>
                    <button
                      type="button"
                      onClick={() => setBookingFilter("cancelled")}
                      className={
                        bookingFilter === "cancelled"
                          ? "px-3 py-1.5 rounded-xl font-bold bg-rose-600 text-white cursor-pointer"
                          : "px-3 py-1.5 rounded-xl opacity-75 hover:opacity-100 cursor-pointer"
                      }
                    >
                      لغو شده ({formatPersianNumber(cancelledCount)})
                    </button>
                  </div>
                </div>
              </div>

              {filteredBookings.length === 0 ? (
                <p className="text-xs opacity-70 py-6 text-center">موردی برای نمایش وجود ندارد.</p>
              ) : (
                <>
                  {/* نمای کارتی موبایل برای رزروهای دریافتی */}
                  <div className="md:hidden space-y-3">
                    {filteredBookings.map((b, index) => {
                      const payMeta = getPaymentStatusMeta(b);
                      return (
                        <div
                          key={`mobile-host-${b.id}`}
                          className={
                            isDark
                              ? "p-4 rounded-2xl border border-white/10 bg-white/5 space-y-3 text-xs"
                              : "p-4 rounded-2xl border border-[#98D8D0]/50 bg-[#F2F8F6]/70 space-y-3 text-xs"
                          }
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="opacity-65 font-bold">#{formatPersianNumber(index + 1)}</span>
                                <span dir="ltr" className="text-[10px] font-mono opacity-60">SP-{b.id}</span>
                                <span className="font-bold text-sm truncate">{b.client_name}</span>
                              </div>
                              <p className="opacity-80 mt-0.5 truncate">
                                {getServiceTitleById(b.service_id, b.service_title)}
                              </p>
                            </div>
                            <div className="shrink-0">{renderBookingStatusBadge(b.status, b.start_time)}</div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <span className="opacity-80">{formatDateTime(b.start_time)}</span>
                            {payMeta.tone !== "neutral" && (
                              <span
                                className={
                                  payMeta.tone === "emerald"
                                    ? isDark
                                      ? "text-emerald-400 font-semibold"
                                      : "text-emerald-700 font-semibold"
                                    : payMeta.tone === "amber"
                                    ? isDark
                                      ? "text-amber-400 font-semibold"
                                      : "text-amber-700 font-semibold"
                                    : isDark
                                    ? "text-slate-300 font-semibold"
                                    : "text-slate-600 font-semibold"
                                }
                              >
                                {payMeta.label}
                              </span>
                            )}
                          </div>

                          {b.tracking_code && (
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="opacity-70">کد پیگیری:</span>
                              <span dir="ltr" className="font-mono font-semibold opacity-90">
                                {b.tracking_code}
                              </span>
                            </div>
                          )}

                          <div
                            className={
                              isDark
                                ? "pt-2.5 border-t border-white/10 flex flex-wrap items-center gap-1.5"
                                : "pt-2.5 border-t border-[#98D8D0]/40 flex flex-wrap items-center gap-1.5"
                            }
                          >
                            <button
                              type="button"
                              onClick={() => openBookingDetails(b)}
                              className={
                                isDark
                                  ? "px-2.5 py-1.5 rounded-xl text-xs bg-[#1D8B94]/25 hover:bg-[#1D8B94] text-[#98D8D0] hover:text-white cursor-pointer transition"
                                  : "px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-[#1D8B94]/15 hover:bg-[#1D8B94] text-[#1D8B94] hover:text-white cursor-pointer transition"
                              }
                            >
                              جزئیات
                            </button>
                            {b.status === "confirmed" &&
                              b.payment_status !== "PENDING" &&
                              isPastBookingTime(b.start_time) && (
                                <button
                                  type="button"
                                  disabled={busyBookingId === b.id}
                                  onClick={() => handleMarkCompleted(b.id)}
                                  className={
                                    isDark
                                      ? "px-2.5 py-1.5 rounded-xl text-xs bg-emerald-500/20 hover:bg-emerald-500 disabled:opacity-50 text-emerald-300 hover:text-white cursor-pointer transition"
                                      : "px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-600 disabled:opacity-50 text-emerald-800 hover:text-white cursor-pointer transition"
                                  }
                                >
                                  ثبت انجام جلسه ✓
                                </button>
                              )}
                            {b.status === "confirmed" && !isPastBookingTime(b.start_time) ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openRescheduleModal(b, "host")}
                                  className={
                                    isDark
                                      ? "px-2.5 py-1.5 rounded-xl text-xs bg-sky-500/15 hover:bg-sky-500 text-sky-300 hover:text-white cursor-pointer transition"
                                      : "px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-sky-500/10 hover:bg-sky-600 text-sky-700 hover:text-white cursor-pointer transition"
                                  }
                                >
                                  جابه‌جایی
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setBookingToCancel({ booking: b, mode: "host" })}
                                  className={
                                    isDark
                                      ? "px-2.5 py-1.5 rounded-xl text-xs bg-rose-500/15 hover:bg-rose-500 text-rose-300 hover:text-white cursor-pointer transition"
                                      : "px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-rose-500/10 hover:bg-rose-500 text-rose-700 hover:text-white cursor-pointer transition"
                                  }
                                >
                                  لغو نوبت
                                </button>
                              </>
                            ) : b.status === "cancel_pending_client" ? (
                              <button
                                type="button"
                                disabled={busyBookingId === b.id}
                                onClick={() => handleWithdrawCancel(b.id, "host")}
                                className={
                                  isDark
                                    ? "px-2.5 py-1.5 rounded-xl text-xs bg-amber-500/15 hover:bg-amber-500 disabled:opacity-50 text-amber-300 hover:text-white cursor-pointer transition"
                                    : "px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-amber-500/15 hover:bg-amber-500 disabled:opacity-50 text-amber-800 hover:text-white cursor-pointer transition"
                                }
                              >
                                انصراف از لغو
                              </button>
                            ) : b.status === "cancel_pending_host" ? (
                              <>
                                <button
                                  type="button"
                                  disabled={busyBookingId === b.id}
                                  onClick={() => handleApproveCancel(b.id, "host")}
                                  className={
                                    isDark
                                      ? "px-2.5 py-1.5 rounded-xl text-xs bg-rose-500/15 hover:bg-rose-500 disabled:opacity-50 text-rose-300 hover:text-white cursor-pointer transition"
                                      : "px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-rose-500/10 hover:bg-rose-500 disabled:opacity-50 text-rose-700 hover:text-white cursor-pointer transition"
                                  }
                                >
                                  تایید لغو
                                </button>
                                <button
                                  type="button"
                                  disabled={busyBookingId === b.id}
                                  onClick={() => handleWithdrawCancel(b.id, "host")}
                                  className={
                                    isDark
                                      ? "px-2.5 py-1.5 rounded-xl text-xs bg-emerald-500/15 hover:bg-emerald-500 disabled:opacity-50 text-emerald-300 hover:text-white cursor-pointer transition"
                                      : "px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-600 disabled:opacity-50 text-emerald-700 hover:text-white cursor-pointer transition"
                                  }
                                >
                                  رد لغو
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                disabled={busyBookingId === b.id}
                                onClick={() => {
                                  setModalError("");
                                  setHistoryToDelete({ booking: b, mode: "host" });
                                }}
                                className={
                                  isDark
                                    ? "px-2.5 py-1.5 rounded-xl text-xs bg-white/10 hover:bg-rose-500 disabled:opacity-50 text-rose-300 hover:text-white border border-rose-500/25 cursor-pointer transition"
                                    : "px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-rose-50 hover:bg-rose-500 disabled:opacity-50 text-rose-700 hover:text-white border border-rose-500/30 cursor-pointer transition"
                                }
                              >
                                حذف از تاریخچه
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="hidden md:block overflow-x-auto">
                  <table className="w-full min-w-[740px] table-fixed text-right text-xs sm:text-sm">
                    <thead>
                      <tr className={isDark ? "border-b border-white/10 text-[#98D8D0]/80" : "border-b border-[#98D8D0]/40 text-[#0A3D4A]/80"}>
                        <th className="w-14 py-3 px-2 font-semibold truncate">ردیف</th>
                        <th className="w-32 py-3 px-2 font-semibold truncate">مراجع</th>
                        <th className="w-36 py-3 px-2 font-semibold truncate">خدمت</th>
                        <th className="w-36 py-3 px-2 font-semibold truncate">تاریخ و زمان</th>
                        <th className="w-32 py-3 px-2 font-semibold">وضعیت</th>
                        <th className="py-3 px-2 font-semibold">عملیات</th>
                      </tr>
                    </thead>
                    <tbody className={isDark ? "divide-y divide-white/5" : "divide-y divide-[#98D8D0]/35"}>
                      {filteredBookings.map((b, index) => (
                        <tr key={b.id} className={isDark ? "hover:bg-white/5" : "hover:bg-[#E2F4F0]/50"}>
                          <td className="py-3.5 px-2 font-bold text-xs opacity-80 truncate">
                            <div>#{formatPersianNumber(index + 1)}</div>
                            <div dir="ltr" className="text-[10px] font-mono opacity-65">SP-{b.id}</div>
                          </td>
                          <td className="py-3.5 px-2 font-bold truncate" title={b.client_name}>
                            {b.client_name}
                          </td>
                          <td
                            className="py-3.5 px-2 truncate"
                            title={getServiceTitleById(b.service_id, b.service_title)}
                          >
                            {getServiceTitleById(b.service_id, b.service_title)}
                          </td>
                          <td className="py-3.5 px-2 truncate" title={formatDateTime(b.start_time)}>
                            {formatDateTime(b.start_time)}
                          </td>
                          <td className="py-3.5 px-2">
                            <div className="flex flex-col items-start gap-1">
                              {renderBookingStatusBadge(b.status, b.start_time)}
                              {(() => {
                                const payMeta = getPaymentStatusMeta(b);
                                if (payMeta.tone === "neutral") return null;
                                return (
                                  <span
                                    className={
                                      payMeta.tone === "emerald"
                                        ? isDark
                                          ? "text-[10px] text-emerald-400 font-semibold"
                                          : "text-[10px] text-emerald-700 font-semibold"
                                        : payMeta.tone === "amber"
                                        ? isDark
                                          ? "text-[10px] text-amber-400 font-semibold"
                                          : "text-[10px] text-amber-700 font-semibold"
                                        : isDark
                                        ? "text-[10px] text-slate-300 font-semibold"
                                        : "text-[10px] text-slate-600 font-semibold"
                                    }
                                  >
                                    {payMeta.label}
                                  </span>
                                );
                              })()}
                            </div>
                          </td>
                          <td className="py-3.5 px-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openBookingDetails(b)}
                                className={
                                  isDark
                                    ? "px-2.5 py-1.5 rounded-xl text-xs bg-[#1D8B94]/25 hover:bg-[#1D8B94] text-[#98D8D0] hover:text-white cursor-pointer transition shrink-0"
                                    : "px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-[#1D8B94]/15 hover:bg-[#1D8B94] text-[#1D8B94] hover:text-white cursor-pointer transition shrink-0"
                                }
                              >
                                جزئیات
                              </button>
                              {b.status === "confirmed" &&
                                b.payment_status !== "PENDING" &&
                                isPastBookingTime(b.start_time) && (
                                  <button
                                    type="button"
                                    disabled={busyBookingId === b.id}
                                    onClick={() => handleMarkCompleted(b.id)}
                                    className={
                                      isDark
                                        ? "px-2.5 py-1.5 rounded-xl text-xs bg-emerald-500/20 hover:bg-emerald-500 disabled:opacity-50 text-emerald-300 hover:text-white cursor-pointer transition shrink-0"
                                        : "px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-600 disabled:opacity-50 text-emerald-800 hover:text-white cursor-pointer transition shrink-0"
                                    }
                                  >
                                    ثبت انجام جلسه ✓
                                  </button>
                                )}
                              {b.status === "confirmed" && !isPastBookingTime(b.start_time) ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openRescheduleModal(b, "host")}
                                    className={
                                      isDark
                                        ? "px-2.5 py-1.5 rounded-xl text-xs bg-sky-500/15 hover:bg-sky-500 text-sky-300 hover:text-white cursor-pointer transition shrink-0"
                                        : "px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-sky-500/10 hover:bg-sky-600 text-sky-700 hover:text-white cursor-pointer transition shrink-0"
                                    }
                                  >
                                    جابه‌جایی
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setBookingToCancel({ booking: b, mode: "host" })}
                                    className={
                                      isDark
                                        ? "px-2.5 py-1.5 rounded-xl text-xs bg-rose-500/15 hover:bg-rose-500 text-rose-300 hover:text-white cursor-pointer transition shrink-0"
                                        : "px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-rose-500/10 hover:bg-rose-500 text-rose-700 hover:text-white cursor-pointer transition shrink-0"
                                    }
                                  >
                                    لغو نوبت
                                  </button>
                                </>
                              ) : b.status === "cancel_pending_client" ? (
                                <button
                                  type="button"
                                  disabled={busyBookingId === b.id}
                                  onClick={() => handleWithdrawCancel(b.id, "host")}
                                  className={
                                    isDark
                                      ? "px-2.5 py-1.5 rounded-xl text-xs bg-amber-500/15 hover:bg-amber-500 disabled:opacity-50 text-amber-300 hover:text-white cursor-pointer transition shrink-0"
                                      : "px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-amber-500/15 hover:bg-amber-500 disabled:opacity-50 text-amber-800 hover:text-white cursor-pointer transition shrink-0"
                                  }
                                >
                                  انصراف از لغو
                                </button>
                              ) : b.status === "cancel_pending_host" ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={busyBookingId === b.id}
                                    onClick={() => handleApproveCancel(b.id, "host")}
                                    className={
                                      isDark
                                        ? "px-2.5 py-1.5 rounded-xl text-xs bg-rose-500/15 hover:bg-rose-500 disabled:opacity-50 text-rose-300 hover:text-white cursor-pointer transition shrink-0"
                                        : "px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-rose-500/10 hover:bg-rose-500 disabled:opacity-50 text-rose-700 hover:text-white cursor-pointer transition shrink-0"
                                    }
                                  >
                                    تایید لغو
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busyBookingId === b.id}
                                    onClick={() => handleWithdrawCancel(b.id, "host")}
                                    className={
                                      isDark
                                        ? "px-2.5 py-1.5 rounded-xl text-xs bg-emerald-500/15 hover:bg-emerald-500 disabled:opacity-50 text-emerald-300 hover:text-white cursor-pointer transition shrink-0"
                                        : "px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-600 disabled:opacity-50 text-emerald-700 hover:text-white cursor-pointer transition shrink-0"
                                    }
                                  >
                                    رد لغو
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busyBookingId === b.id}
                                  onClick={() => {
                                    setModalError("");
                                    setHistoryToDelete({ booking: b, mode: "host" });
                                  }}
                                  className={
                                    isDark
                                      ? "px-2.5 py-1.5 rounded-xl text-xs bg-white/10 hover:bg-rose-500 disabled:opacity-50 text-rose-300 hover:text-white border border-rose-500/25 cursor-pointer transition shrink-0"
                                      : "px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-rose-50 hover:bg-rose-500 disabled:opacity-50 text-rose-700 hover:text-white border border-rose-500/30 cursor-pointer transition shrink-0"
                                  }
                                >
                                  حذف از تاریخچه
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                </>
              )}
            </div>
          )}

          {/* تب جدید: نوبت‌های من (به‌عنوان مراجع) */}
          {activeTab === "my-bookings" && (
            <div
              className={
                isDark
                  ? "p-6 rounded-3xl border bg-[#04222B]/75 border-white/15 space-y-5 shadow-xl"
                  : "p-6 rounded-3xl border bg-white/90 border-white space-y-5 shadow-md"
              }
            >
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="text-right">
                  <h1 className={isDark ? "text-xl font-extrabold text-white" : "text-xl font-extrabold text-[#04222B]"}>
                    نوبت‌های من (به‌عنوان مراجع)
                  </h1>
                  <p className="text-xs opacity-75 mt-1">
                    فهرست جلساتی که شما از سایر مشاوران و فریلنسرها رزرو کرده‌اید
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <a
                    href="/book"
                    className="px-4 py-2 rounded-xl text-xs font-bold bg-[#1D8B94] hover:bg-[#4FB8B4] text-white shadow-sm transition"
                  >
                    + رزرو تایمی دیگر
                  </a>
                </div>
              </div>

              {myBookings.length === 0 ? (
                <div className="py-10 text-center space-y-3">
                  <p className="text-xs opacity-70">شما هنوز هیچ نوبتی رزرو نکرده‌اید.</p>
                  <a
                    href="/book"
                    className="inline-block px-5 py-2.5 rounded-xl text-xs font-bold bg-[#1D8B94] hover:bg-[#4FB8B4] text-white transition"
                  >
                    مشاهده پورتال رزرو
                  </a>
                </div>
              ) : (
                <>
                  {/* نمای کارتی موبایل برای نوبت‌های من */}
                  <div className="md:hidden space-y-3">
                    {myBookings.map((b, index) => {
                      const payMeta = getPaymentStatusMeta(b);
                      return (
                        <div
                          key={`mobile-client-${b.id}`}
                          className={
                            isDark
                              ? "p-4 rounded-2xl border border-white/10 bg-white/5 space-y-3 text-xs"
                              : "p-4 rounded-2xl border border-[#98D8D0]/50 bg-[#F2F8F6]/70 space-y-3 text-xs"
                          }
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="opacity-65 font-bold">#{formatPersianNumber(index + 1)}</span>
                                <span dir="ltr" className="text-[10px] font-mono opacity-60">SP-{b.id}</span>
                                {b.host_slug ? (
                                  <a
                                    href={`/book/${b.host_slug}`}
                                    className={
                                      isDark
                                        ? "font-bold text-sm text-[#98D8D0] hover:underline truncate"
                                        : "font-bold text-sm text-[#1D8B94] hover:underline truncate"
                                    }
                                  >
                                    {b.host_name}
                                  </a>
                                ) : (
                                  <span className="font-bold text-sm truncate">{b.host_name}</span>
                                )}
                              </div>
                              <p className="opacity-80 mt-0.5 truncate">
                                {getServiceTitleById(b.service_id, b.service_title)}
                              </p>
                            </div>
                            <div className="shrink-0">{renderBookingStatusBadge(b.status, b.start_time)}</div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <span className="opacity-80">{formatDateTime(b.start_time)}</span>
                            <div className="flex items-center gap-2">
                              <span className="font-bold">{formatPrice(b.price)}</span>
                              {payMeta.tone !== "neutral" && (
                                <span
                                  className={
                                    payMeta.tone === "emerald"
                                      ? isDark
                                        ? "text-emerald-400 font-semibold"
                                        : "text-emerald-700 font-semibold"
                                      : payMeta.tone === "amber"
                                      ? isDark
                                        ? "text-amber-400 font-semibold"
                                        : "text-amber-700 font-semibold"
                                      : isDark
                                      ? "text-slate-300 font-semibold"
                                      : "text-slate-600 font-semibold"
                                  }
                                >
                                  ({payMeta.label})
                                </span>
                              )}
                            </div>
                          </div>

                          <div
                            className={
                              isDark
                                ? "pt-2.5 border-t border-white/10 flex flex-wrap items-center gap-1.5"
                                : "pt-2.5 border-t border-[#98D8D0]/40 flex flex-wrap items-center gap-1.5"
                            }
                          >
                            {b.payment_status === "PENDING" &&
                              b.status === "confirmed" &&
                              !isPastBookingTime(b.start_time) && (
                                <button
                                  type="button"
                                  disabled={busyBookingId === b.id}
                                  onClick={() => {
                                    setModalError("");
                                    setDashboardTrackingCode("");
                                    setDashboardPayerCardLast4("");
                                    setIsDashboardCardCopied(false);
                                    setBookingToPay(b);
                                  }}
                                  className="px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white cursor-pointer transition"
                                >
                                  ثبت پرداخت کارت‌به‌کارت
                                </button>
                              )}
                            {b.meeting_link && b.status !== "cancelled" && b.payment_status !== "PENDING" && (
                              <a
                                href={b.meeting_link}
                                target="_blank"
                                rel="noreferrer"
                                className={
                                  isDark
                                    ? "px-3 py-1.5 rounded-xl text-xs bg-[#1D8B94]/25 hover:bg-[#1D8B94] text-[#98D8D0] hover:text-white transition"
                                    : "px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#1D8B94]/15 hover:bg-[#1D8B94] text-[#1D8B94] hover:text-white transition"
                                }
                              >
                                ورود به جلسه ↗
                              </a>
                            )}
                            {(b.status === "confirmed" || b.status === "completed") &&
                              b.payment_status !== "PENDING" &&
                              (b.status === "completed" || isPastBookingTime(b.start_time)) &&
                              (b.has_review ? (
                                <span
                                  className={
                                    isDark
                                      ? "px-2.5 py-1 rounded-xl text-[11px] bg-amber-500/15 text-amber-400 font-semibold"
                                      : "px-2.5 py-1 rounded-xl text-[11px] bg-amber-500/15 text-amber-800 font-semibold"
                                  }
                                >
                                  ★ امتیاز ثبت‌شده
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setModalError("");
                                    setBookingToReview(b);
                                    setReviewRating(5);
                                    setReviewComment("");
                                  }}
                                  className={
                                    isDark
                                      ? "px-3 py-1.5 rounded-xl text-xs bg-amber-500/15 hover:bg-amber-500 text-amber-300 hover:text-white cursor-pointer transition"
                                      : "px-3 py-1.5 rounded-xl text-xs font-semibold bg-amber-500/15 hover:bg-amber-500 text-amber-800 hover:text-white cursor-pointer transition"
                                  }
                                >
                                  ثبت امتیاز
                                </button>
                              ))}
                            {b.status !== "cancelled" && b.payment_status !== "PENDING" && (
                              <>
                                <a
                                  href={`${getApiV1Base()}/bookings/${b.id}/calendar.ics`}
                                  className={
                                    isDark
                                      ? "px-2.5 py-1.5 rounded-xl text-xs bg-white/10 hover:bg-white/20 text-[#98D8D0] transition"
                                      : "px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-[#E2F4F0] hover:bg-[#98D8D0]/50 text-[#0A3D4A] transition"
                                  }
                                >
                                  📅 تقویم
                                </a>
                                <a
                                  href={buildGoogleCalendarUrl(b)}
                                  target="_blank"
                                  rel="noreferrer"
                                  className={
                                    isDark
                                      ? "px-2.5 py-1.5 rounded-xl text-xs bg-white/10 hover:bg-white/20 text-[#98D8D0] transition"
                                      : "px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-[#E2F4F0] hover:bg-[#98D8D0]/50 text-[#0A3D4A] transition"
                                  }
                                >
                                  تقویم گوگل ↗
                                </a>
                              </>
                            )}
                            {b.status === "confirmed" && !isPastBookingTime(b.start_time) ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openRescheduleModal(b, "client")}
                                  className={
                                    isDark
                                      ? "px-3 py-1.5 rounded-xl text-xs bg-sky-500/15 hover:bg-sky-500 text-sky-300 hover:text-white cursor-pointer transition"
                                      : "px-3 py-1.5 rounded-xl text-xs font-semibold bg-sky-500/10 hover:bg-sky-600 text-sky-700 hover:text-white cursor-pointer transition"
                                  }
                                >
                                  جابه‌جایی
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setBookingToCancel({ booking: b, mode: "client" })}
                                  className={
                                    isDark
                                      ? "px-3 py-1.5 rounded-xl text-xs bg-rose-500/15 hover:bg-rose-500 text-rose-300 hover:text-white cursor-pointer transition"
                                      : "px-3 py-1.5 rounded-xl text-xs font-semibold bg-rose-500/10 hover:bg-rose-500 text-rose-700 hover:text-white cursor-pointer transition"
                                  }
                                >
                                  لغو نوبت
                                </button>
                              </>
                            ) : b.status === "cancel_pending_host" ? (
                              <button
                                type="button"
                                disabled={busyBookingId === b.id}
                                onClick={() => handleWithdrawCancel(b.id, "client")}
                                className={
                                  isDark
                                    ? "px-3 py-1.5 rounded-xl text-xs bg-amber-500/15 hover:bg-amber-500 disabled:opacity-50 text-amber-300 hover:text-white cursor-pointer transition"
                                    : "px-3 py-1.5 rounded-xl text-xs font-semibold bg-amber-500/15 hover:bg-amber-500 disabled:opacity-50 text-amber-800 hover:text-white cursor-pointer transition"
                                }
                              >
                                انصراف از لغو
                              </button>
                            ) : b.status === "cancel_pending_client" ? (
                              <>
                                <button
                                  type="button"
                                  disabled={busyBookingId === b.id}
                                  onClick={() => handleApproveCancel(b.id, "client")}
                                  className={
                                    isDark
                                      ? "px-3 py-1.5 rounded-xl text-xs bg-rose-500/15 hover:bg-rose-500 disabled:opacity-50 text-rose-300 hover:text-white cursor-pointer transition"
                                      : "px-3 py-1.5 rounded-xl text-xs font-semibold bg-rose-500/10 hover:bg-rose-500 disabled:opacity-50 text-rose-700 hover:text-white cursor-pointer transition"
                                  }
                                >
                                  تایید لغو
                                </button>
                                <button
                                  type="button"
                                  disabled={busyBookingId === b.id}
                                  onClick={() => handleWithdrawCancel(b.id, "client")}
                                  className={
                                    isDark
                                      ? "px-3 py-1.5 rounded-xl text-xs bg-emerald-500/15 hover:bg-emerald-500 disabled:opacity-50 text-emerald-300 hover:text-white cursor-pointer transition"
                                      : "px-3 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-600 disabled:opacity-50 text-emerald-700 hover:text-white cursor-pointer transition"
                                  }
                                >
                                  رد لغو
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                disabled={busyBookingId === b.id}
                                onClick={() => {
                                  setModalError("");
                                  setHistoryToDelete({ booking: b, mode: "client" });
                                }}
                                className={
                                  isDark
                                    ? "px-3 py-1.5 rounded-xl text-xs bg-white/10 hover:bg-rose-500 disabled:opacity-50 text-rose-300 hover:text-white border border-rose-500/25 cursor-pointer transition"
                                    : "px-3 py-1.5 rounded-xl text-xs font-semibold bg-rose-50 hover:bg-rose-500 disabled:opacity-50 text-rose-700 hover:text-white border border-rose-500/30 cursor-pointer transition"
                                }
                              >
                                حذف از تاریخچه
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="hidden md:block overflow-x-auto">
                  <table className="w-full min-w-[720px] table-fixed text-right text-xs sm:text-sm">
                    <thead>
                      <tr className={isDark ? "border-b border-white/10 text-[#98D8D0]/80" : "border-b border-[#98D8D0]/40 text-[#0A3D4A]/80"}>
                        <th className="w-14 py-3 px-2 font-semibold truncate">ردیف</th>
                        <th className="w-40 py-3 px-2 font-semibold truncate">متخصص و خدمت</th>
                        <th className="w-32 py-3 px-2 font-semibold truncate">مبلغ و پیگیری</th>
                        <th className="w-40 py-3 px-2 font-semibold truncate">زمان جلسه</th>
                        <th className="w-28 py-3 px-2 font-semibold">وضعیت</th>
                        <th className="py-3 px-2 font-semibold">عملیات</th>
                      </tr>
                    </thead>
                    <tbody className={isDark ? "divide-y divide-white/5" : "divide-y divide-[#98D8D0]/35"}>
                      {myBookings.map((b, index) => (
                        <tr key={b.id} className={isDark ? "hover:bg-white/5" : "hover:bg-[#E2F4F0]/50"}>
                          <td className="py-3.5 px-2 font-bold text-xs opacity-80 truncate">
                            <div>#{formatPersianNumber(index + 1)}</div>
                            <div dir="ltr" className="text-[10px] font-mono opacity-65">SP-{b.id}</div>
                          </td>
                          <td className="py-3.5 px-2">
                            <div className="font-bold truncate" title={b.host_name}>
                              {b.host_slug ? (
                                <a
                                  href={`/book/${b.host_slug}`}
                                  className={isDark ? "text-[#98D8D0] hover:underline" : "text-[#1D8B94] hover:underline"}
                                >
                                  {b.host_name}
                                </a>
                              ) : (
                                b.host_name
                              )}
                            </div>
                            <div
                              className="text-[11px] opacity-75 truncate mt-0.5"
                              title={getServiceTitleById(b.service_id, b.service_title)}
                            >
                              {getServiceTitleById(b.service_id, b.service_title)}
                            </div>
                          </td>
                          <td className="py-3.5 px-2" title={formatPrice(b.price)}>
                            <div className="flex flex-col gap-0.5">
                              <span>{formatPrice(b.price)}</span>
                              {(() => {
                                const payMeta = getPaymentStatusMeta(b);
                                if (payMeta.tone === "neutral") return null;
                                return (
                                  <span
                                    className={
                                      payMeta.tone === "emerald"
                                        ? isDark
                                          ? "text-[10px] text-emerald-400 font-semibold"
                                          : "text-[10px] text-emerald-700 font-semibold"
                                        : payMeta.tone === "amber"
                                        ? isDark
                                          ? "text-[10px] text-amber-400 font-semibold"
                                          : "text-[10px] text-amber-700 font-semibold"
                                        : isDark
                                        ? "text-[10px] text-slate-300 font-semibold"
                                        : "text-[10px] text-slate-600 font-semibold"
                                    }
                                  >
                                    {payMeta.label}
                                  </span>
                                );
                              })()}
                              {b.tracking_code && (
                                <span dir="ltr" className="text-[10px] font-mono opacity-70 text-right truncate">
                                  فیش: {b.tracking_code}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3.5 px-2 text-xs leading-relaxed" title={formatDateTime(b.start_time)}>
                            {formatDateTime(b.start_time)}
                          </td>
                          <td className="py-3.5 px-2">
                            {renderBookingStatusBadge(b.status, b.start_time)}
                          </td>
                          <td className="py-3.5 px-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {b.payment_status === "PENDING" &&
                                b.status === "confirmed" &&
                                !isPastBookingTime(b.start_time) && (
                                <button
                                  type="button"
                                  disabled={busyBookingId === b.id}
                                  onClick={() => {
                                    setModalError("");
                                    setDashboardTrackingCode("");
                                    setDashboardPayerCardLast4("");
                                    setIsDashboardCardCopied(false);
                                    setBookingToPay(b);
                                  }}
                                  className="px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white cursor-pointer transition"
                                >
                                  ثبت پرداخت کارت‌به‌کارت
                                </button>
                              )}
                              {b.meeting_link && b.status !== "cancelled" && b.payment_status !== "PENDING" && (
                                <a
                                  href={b.meeting_link}
                                  target="_blank"
                                  rel="noreferrer"
                                  className={
                                    isDark
                                      ? "px-3 py-1.5 rounded-xl text-xs bg-[#1D8B94]/25 hover:bg-[#1D8B94] text-[#98D8D0] hover:text-white transition"
                                      : "px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#1D8B94]/15 hover:bg-[#1D8B94] text-[#1D8B94] hover:text-white transition"
                                  }
                                >
                                  ورود به جلسه ↗
                                </a>
                              )}
                              {(b.status === "confirmed" || b.status === "completed") &&
                                b.payment_status !== "PENDING" &&
                                (b.status === "completed" || isPastBookingTime(b.start_time)) &&
                                (b.has_review ? (
                                  <span
                                    className={
                                      isDark
                                        ? "px-2.5 py-1 rounded-xl text-[11px] bg-amber-500/15 text-amber-400 font-semibold"
                                        : "px-2.5 py-1 rounded-xl text-[11px] bg-amber-500/15 text-amber-800 font-semibold"
                                    }
                                  >
                                    ★ امتیاز ثبت‌شده
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setModalError("");
                                      setBookingToReview(b);
                                      setReviewRating(5);
                                      setReviewComment("");
                                    }}
                                    className={
                                      isDark
                                        ? "px-3 py-1.5 rounded-xl text-xs bg-amber-500/15 hover:bg-amber-500 text-amber-300 hover:text-white cursor-pointer transition"
                                        : "px-3 py-1.5 rounded-xl text-xs font-semibold bg-amber-500/15 hover:bg-amber-500 text-amber-800 hover:text-white cursor-pointer transition"
                                    }
                                  >
                                    ثبت امتیاز
                                  </button>
                                ))}
                              {b.status !== "cancelled" && b.payment_status !== "PENDING" && (
                                <>
                                  <a
                                    href={`${getApiV1Base()}/bookings/${b.id}/calendar.ics`}
                                    className={
                                      isDark
                                        ? "px-2.5 py-1.5 rounded-xl text-xs bg-white/10 hover:bg-white/20 text-[#98D8D0] transition"
                                        : "px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-[#E2F4F0] hover:bg-[#98D8D0]/50 text-[#0A3D4A] transition"
                                    }
                                  >
                                    📅 تقویم
                                  </a>
                                  <a
                                    href={buildGoogleCalendarUrl(b)}
                                    target="_blank"
                                    rel="noreferrer"
                                    className={
                                      isDark
                                        ? "px-2.5 py-1.5 rounded-xl text-xs bg-white/10 hover:bg-white/20 text-[#98D8D0] transition"
                                        : "px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-[#E2F4F0] hover:bg-[#98D8D0]/50 text-[#0A3D4A] transition"
                                    }
                                  >
                                    تقویم گوگل ↗
                                  </a>
                                </>
                              )}
                              {b.status === "confirmed" && !isPastBookingTime(b.start_time) ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openRescheduleModal(b, "client")}
                                    className={
                                      isDark
                                        ? "px-3 py-1.5 rounded-xl text-xs bg-sky-500/15 hover:bg-sky-500 text-sky-300 hover:text-white cursor-pointer transition"
                                        : "px-3 py-1.5 rounded-xl text-xs font-semibold bg-sky-500/10 hover:bg-sky-600 text-sky-700 hover:text-white cursor-pointer transition"
                                    }
                                  >
                                    جابه‌جایی
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setBookingToCancel({ booking: b, mode: "client" })}
                                    className={
                                      isDark
                                        ? "px-3 py-1.5 rounded-xl text-xs bg-rose-500/15 hover:bg-rose-500 text-rose-300 hover:text-white cursor-pointer transition"
                                        : "px-3 py-1.5 rounded-xl text-xs font-semibold bg-rose-500/10 hover:bg-rose-500 text-rose-700 hover:text-white cursor-pointer transition"
                                    }
                                  >
                                    لغو نوبت
                                  </button>
                                </>
                              ) : b.status === "cancel_pending_host" ? (
                                <button
                                  type="button"
                                  disabled={busyBookingId === b.id}
                                  onClick={() => handleWithdrawCancel(b.id, "client")}
                                  className={
                                    isDark
                                      ? "px-3 py-1.5 rounded-xl text-xs bg-amber-500/15 hover:bg-amber-500 disabled:opacity-50 text-amber-300 hover:text-white cursor-pointer transition"
                                      : "px-3 py-1.5 rounded-xl text-xs font-semibold bg-amber-500/15 hover:bg-amber-500 disabled:opacity-50 text-amber-800 hover:text-white cursor-pointer transition"
                                  }
                                >
                                  انصراف از لغو
                                </button>
                              ) : b.status === "cancel_pending_client" ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={busyBookingId === b.id}
                                    onClick={() => handleApproveCancel(b.id, "client")}
                                    className={
                                      isDark
                                        ? "px-3 py-1.5 rounded-xl text-xs bg-rose-500/15 hover:bg-rose-500 disabled:opacity-50 text-rose-300 hover:text-white cursor-pointer transition"
                                        : "px-3 py-1.5 rounded-xl text-xs font-semibold bg-rose-500/10 hover:bg-rose-500 disabled:opacity-50 text-rose-700 hover:text-white cursor-pointer transition"
                                    }
                                  >
                                    تایید لغو
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busyBookingId === b.id}
                                    onClick={() => handleWithdrawCancel(b.id, "client")}
                                    className={
                                      isDark
                                        ? "px-3 py-1.5 rounded-xl text-xs bg-emerald-500/15 hover:bg-emerald-500 disabled:opacity-50 text-emerald-300 hover:text-white cursor-pointer transition"
                                        : "px-3 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-600 disabled:opacity-50 text-emerald-700 hover:text-white cursor-pointer transition"
                                    }
                                  >
                                    رد لغو
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busyBookingId === b.id}
                                  onClick={() => {
                                    setModalError("");
                                    setHistoryToDelete({ booking: b, mode: "client" });
                                  }}
                                  className={
                                    isDark
                                      ? "px-3 py-1.5 rounded-xl text-xs bg-white/10 hover:bg-rose-500 disabled:opacity-50 text-rose-300 hover:text-white border border-rose-500/25 cursor-pointer transition"
                                      : "px-3 py-1.5 rounded-xl text-xs font-semibold bg-rose-50 hover:bg-rose-500 disabled:opacity-50 text-rose-700 hover:text-white border border-rose-500/30 cursor-pointer transition"
                                  }
                                >
                                  حذف از تاریخچه
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                </>
              )}
            </div>
          )}

          {/* تب: لیست مشتریان و تاریخچه مراجعان */}
          {activeTab === "customers" && (
            <div
              className={
                isDark
                  ? "p-6 rounded-3xl border bg-[#04222B]/75 border-white/15 space-y-5 shadow-xl"
                  : "p-6 rounded-3xl border bg-white/90 border-white space-y-5 shadow-md"
              }
            >
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="text-right">
                  <h1 className={isDark ? "text-xl font-extrabold text-white" : "text-xl font-extrabold text-[#04222B]"}>
                    لیست مشتریان و مراجعان
                  </h1>
                  <p className="text-xs opacity-75 mt-1">
                    مشاهده اطلاعات تماس، تعداد جلسات و مجموع پرداخت‌های ثبت‌شده هر مراجع
                  </p>
                </div>

                <input
                  type="text"
                  value={customerSearch}
                  onChange={(e) => setCustomerSearch(e.target.value)}
                  placeholder="جستجو نام، ایمیل یا موبایل..."
                  className={
                    isDark
                      ? "w-full sm:w-64 px-4 py-2.5 rounded-xl border bg-white/5 border-white/15 text-base sm:text-xs text-white placeholder:text-white/40 focus:outline-none focus:border-[#4FB8B4]"
                      : "w-full sm:w-64 px-4 py-2.5 rounded-xl border bg-[#F2F8F6] border-[#98D8D0] text-base sm:text-xs text-[#04222B] placeholder:text-[#04222B]/40 focus:outline-none focus:border-[#1D8B94]"
                  }
                />
              </div>

              {filteredCustomers.length === 0 ? (
                <p className="text-xs opacity-70 py-8 text-center">
                  {customersList.length === 0
                    ? "هنوز هیچ مراجعی برای شما نوبت رزرو نکرده است."
                    : "مشتری با این مشخصات پیدا نشد."}
                </p>
              ) : (
                <>
                <div className="md:hidden space-y-2.5">
                  {filteredCustomers.map((c) => (
                    <div
                      key={c.key}
                      onClick={() => setSelectedCustomer(c)}
                      className={
                        isDark
                          ? "p-4 rounded-2xl bg-white/5 border border-white/10 space-y-2 text-xs cursor-pointer"
                          : "p-4 rounded-2xl bg-[#F2F8F6] border border-[#98D8D0]/50 space-y-2 text-xs cursor-pointer"
                      }
                    >
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-sm">{c.client_name}</strong>
                        <span
                          className={
                            isDark
                              ? "px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#1D8B94]/25 text-[#98D8D0]"
                              : "px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#1D8B94]/10 text-[#1D8B94]"
                          }
                        >
                          {formatPersianNumber(c.confirmed_sessions)} جلسه
                        </span>
                      </div>
                      <div className="text-[11px] opacity-75 break-all" dir="ltr">
                        {c.client_email} · {c.client_phone}
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <span className={isDark ? "font-bold text-emerald-400" : "font-bold text-emerald-700"}>
                          {formatPrice(c.total_paid)}
                        </span>
                        <span className={isDark ? "text-[11px] text-[#98D8D0]" : "text-[11px] text-[#1D8B94]"}>
                          مشاهده تاریخچه ←
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full min-w-[780px] table-fixed text-right text-xs sm:text-sm">
                    <thead>
                      <tr className={isDark ? "border-b border-white/10 text-[#98D8D0]/80" : "border-b border-[#98D8D0]/40 text-[#0A3D4A]/80"}>
                        <th className="w-36 py-3 px-2 font-semibold truncate">نام مراجع</th>
                        <th className="w-48 py-3 px-2 font-semibold truncate">ایمیل</th>
                        <th className="w-32 py-3 px-2 font-semibold truncate">شماره تماس</th>
                        <th className="w-28 py-3 px-2 font-semibold truncate">جلسات فعال</th>
                        <th className="w-36 py-3 px-2 font-semibold truncate">مجموع پرداخت</th>
                      </tr>
                    </thead>
                    <tbody className={isDark ? "divide-y divide-white/5" : "divide-y divide-[#98D8D0]/35"}>
                      {filteredCustomers.map((c) => (
                        <tr
                          key={c.key}
                          onClick={() => setSelectedCustomer(c)}
                          title="برای مشاهده تاریخچه جلسات این مشتری کلیک کنید"
                          className={
                            isDark
                              ? "hover:bg-white/10 cursor-pointer transition"
                              : "hover:bg-[#E2F4F0]/70 cursor-pointer transition"
                          }
                        >
                          <td className="py-3.5 px-2 font-bold truncate underline decoration-dotted underline-offset-4" title={c.client_name}>
                            {c.client_name}
                          </td>
                          <td
                            dir="ltr"
                            className={
                              isDark
                                ? "py-3.5 px-2 text-xs text-[#98D8D0] truncate text-right"
                                : "py-3.5 px-2 text-xs text-[#1D8B94] truncate text-right"
                            }
                            title={c.client_email}
                          >
                            {c.client_email}
                          </td>
                          <td dir="ltr" className="py-3.5 px-2 text-xs truncate text-right" title={c.client_phone}>
                            {c.client_phone}
                          </td>
                          <td className="py-3.5 px-2 truncate">
                            <span
                              className={
                                isDark
                                  ? "px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#1D8B94]/25 text-[#98D8D0]"
                                  : "px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#1D8B94]/10 text-[#1D8B94]"
                              }
                            >
                              {formatPersianNumber(c.confirmed_sessions)} جلسه
                            </span>
                          </td>
                          <td
                            className={
                              isDark
                                ? "py-3.5 px-2 font-bold text-emerald-400 truncate"
                                : "py-3.5 px-2 font-bold text-emerald-700 truncate"
                            }
                            title={formatPrice(c.total_paid)}
                          >
                            {formatPrice(c.total_paid)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                </>
              )}
            </div>
          )}

          {/* تب ۳: تعریف و مدیریت خدمات */}
          {activeTab === "services" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="text-right">
                  <h1 className={isDark ? "text-xl font-extrabold text-white" : "text-xl font-extrabold text-[#04222B]"}>
                    تعریف و مدیریت خدمات
                  </h1>
                  <p className="text-xs opacity-75 mt-1">
                    مراجعان در صفحه رزرو عمومی می‌توانند این خدمات را انتخاب کنند
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => (showServiceForm ? setShowServiceForm(false) : openCreateServiceForm())}
                  className="px-5 py-2.5 rounded-2xl text-xs sm:text-sm font-bold bg-[#1D8B94] hover:bg-[#4FB8B4] text-white shadow-md cursor-pointer transition"
                >
                  {showServiceForm ? "بستن فرم" : "+ افزودن خدمت جدید"}
                </button>
              </div>

              {showServiceForm && (
                <form
                  onSubmit={handleSaveService}
                  className={
                    isDark
                      ? "p-6 rounded-3xl border bg-[#04222B]/85 border-[#4FB8B4]/40 space-y-4 text-right shadow-xl"
                      : "p-6 rounded-3xl border bg-white border-[#1D8B94]/40 space-y-4 text-right shadow-md"
                  }
                >
                  <h3 className="font-bold text-sm">
                    {editingServiceId !== null ? "ویرایش اطلاعات خدمت:" : "اطلاعات خدمت جدید:"}
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-semibold mb-1.5">عنوان خدمت *</label>
                      <input
                        type="text"
                        value={serviceTitle}
                        onChange={(e) => setServiceTitle(e.target.value)}
                        placeholder="مثلاً: مشاوره رزومه و مصاحبه"
                        className={
                          isDark
                            ? "w-full px-3.5 py-2.5 rounded-xl border bg-white/5 border-white/15 text-base sm:text-xs text-white focus:outline-none"
                            : "w-full px-3.5 py-2.5 rounded-xl border bg-[#F2F8F6] border-[#98D8D0] text-base sm:text-xs text-[#04222B] focus:outline-none"
                        }
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1.5">مدت زمان</label>
                      <select
                        value={serviceDuration}
                        onChange={(e) => setServiceDuration(Number(e.target.value))}
                        className={
                          isDark
                            ? "w-full px-3.5 py-2.5 rounded-xl border bg-[#0A3D4A] border-white/15 text-base sm:text-xs text-white focus:outline-none"
                            : "w-full px-3.5 py-2.5 rounded-xl border bg-[#F2F8F6] border-[#98D8D0] text-base sm:text-xs text-[#04222B] focus:outline-none"
                        }
                      >
                        <option value={15}>۱۵ دقیقه</option>
                        <option value={30}>۳۰ دقیقه</option>
                        <option value={45}>۴۵ دقیقه</option>
                        <option value={60}>۶۰ دقیقه</option>
                        <option value={90}>۹۰ دقیقه</option>
                        <option value={120}>۱۲۰ دقیقه</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1.5">تعرفه (تومان) *</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        dir="ltr"
                        value={
                          servicePrice
                            ? Number(toEnglishDigits(String(servicePrice)).replace(/[^\d]/g, "")).toLocaleString("en-US")
                            : ""
                        }
                        onChange={(e) => setServicePrice(toEnglishDigits(e.target.value).replace(/[^\d]/g, ""))}
                        placeholder="600,000"
                        className={
                          isDark
                            ? "w-full px-3.5 py-2.5 rounded-xl border bg-white/5 border-white/15 text-base sm:text-xs text-white text-left focus:outline-none"
                            : "w-full px-3.5 py-2.5 rounded-xl border bg-[#F2F8F6] border-[#98D8D0] text-base sm:text-xs text-[#04222B] text-left focus:outline-none"
                        }
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">توضیحات کوتاه</label>
                    <input
                      type="text"
                      value={serviceDesc}
                      onChange={(e) => setServiceDesc(e.target.value)}
                      placeholder="توضیح مختصر درباره محتوای این جلسه..."
                      className={
                        isDark
                          ? "w-full px-3.5 py-2.5 rounded-xl border bg-white/5 border-white/15 text-base sm:text-xs text-white focus:outline-none"
                          : "w-full px-3.5 py-2.5 rounded-xl border bg-[#F2F8F6] border-[#98D8D0] text-base sm:text-xs text-[#04222B] focus:outline-none"
                      }
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">
                      لینک جلسه آنلاین پیش‌فرض (اختیاری)
                    </label>
                    <input
                      type="url"
                      dir="ltr"
                      value={serviceMeetingLink}
                      onChange={(e) => setServiceMeetingLink(e.target.value)}
                      placeholder="https://meet.google.com/xxx-yyyy-zzz"
                      className={
                        isDark
                          ? "w-full px-3.5 py-2.5 rounded-xl border bg-white/5 border-white/15 text-base sm:text-xs text-white text-left focus:outline-none"
                          : "w-full px-3.5 py-2.5 rounded-xl border bg-[#F2F8F6] border-[#98D8D0] text-base sm:text-xs text-[#04222B] text-left focus:outline-none"
                      }
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={isSavingService}
                      className="px-6 py-2.5 rounded-xl text-xs font-bold bg-[#1D8B94] hover:bg-[#4FB8B4] disabled:opacity-60 text-white cursor-pointer transition"
                    >
                      {isSavingService
                        ? "در حال ذخیره..."
                        : editingServiceId !== null
                        ? "به‌روزرسانی خدمت ✓"
                        : "ذخیره خدمت جدید ✓"}
                    </button>
                  </div>
                </form>
              )}

              {services.length === 0 ? (
                <div
                  className={
                    isDark
                      ? "p-8 rounded-3xl border bg-[#04222B]/75 border-white/15 text-center text-xs opacity-75"
                      : "p-8 rounded-3xl border bg-white/90 border-white text-center text-xs opacity-75"
                  }
                >
                  هنوز خدمتی تعریف نکرده‌اید. روی «+ افزودن خدمت جدید» کلیک کنید.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {services.map((srv) => (
                    <div
                      key={srv.id}
                      className={
                        isDark
                          ? "p-6 rounded-3xl border bg-[#04222B]/75 border-white/15 text-right flex flex-col justify-between gap-5 shadow-lg"
                          : "p-6 rounded-3xl border bg-white/90 border-white text-right flex flex-col justify-between gap-5 shadow-md"
                      }
                    >
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={
                              isDark
                                ? "inline-block text-[11px] px-2.5 py-1 rounded-lg bg-[#1D8B94]/25 text-[#98D8D0]"
                                : "inline-block text-[11px] px-2.5 py-1 rounded-lg bg-[#1D8B94]/10 text-[#1D8B94] font-medium"
                            }
                          >
                            {formatPersianNumber(srv.duration_minutes)} دقیقه
                          </span>
                          {srv.is_active === false && (
                            <span
                              className={
                                isDark
                                  ? "inline-block text-[10px] px-2 py-0.5 rounded-lg bg-amber-500/20 text-amber-300 font-bold"
                                  : "inline-block text-[10px] px-2 py-0.5 rounded-lg bg-amber-100 text-amber-800 border border-amber-300 font-bold"
                              }
                            >
                              متوقف‌شده (مخفی در پورتال)
                            </span>
                          )}
                        </div>
                        <h3 className={isDark ? "font-bold text-base text-white" : "font-bold text-base text-[#04222B]"}>
                          {srv.title}
                        </h3>
                        <p className="text-xs opacity-75 leading-relaxed">
                          {srv.description}
                        </p>
                        {srv.meeting_link && (
                          <a
                            href={srv.meeting_link}
                            target="_blank"
                            rel="noreferrer"
                            className={
                              isDark
                                ? "inline-flex items-center gap-1 text-[11px] text-[#4FB8B4] hover:underline"
                                : "inline-flex items-center gap-1 text-[11px] text-[#1D8B94] font-semibold hover:underline"
                            }
                          >
                            لینک جلسه آنلاین متصل است ↗
                          </a>
                        )}
                      </div>

                      <div
                        className={
                          isDark
                            ? "pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-2"
                            : "pt-4 border-t border-[#98D8D0]/40 flex flex-wrap items-center justify-between gap-2"
                        }
                      >
                        <span className={isDark ? "text-sm font-bold text-[#98D8D0]" : "text-sm font-bold text-[#1D8B94]"}>
                          {formatPrice(srv.price)}
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleToggleServiceActive(srv)}
                            className={
                              srv.is_active === false
                                ? isDark
                                  ? "text-xs px-2.5 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-600 text-emerald-300 hover:text-white cursor-pointer transition"
                                  : "text-xs font-semibold px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-600 text-emerald-700 hover:text-white border border-emerald-200 cursor-pointer transition"
                                : isDark
                                ? "text-xs px-2.5 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-600 text-amber-300 hover:text-white cursor-pointer transition"
                                : "text-xs font-semibold px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-600 text-amber-800 hover:text-white border border-amber-200 cursor-pointer transition"
                            }
                          >
                            {srv.is_active === false ? "فعال‌سازی" : "توقف موقت"}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditServiceForm(srv)}
                            className={
                              isDark
                                ? "text-xs px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-[#1D8B94] text-current hover:text-white cursor-pointer transition"
                                : "text-xs font-semibold px-2.5 py-1.5 rounded-xl bg-[#E2F4F0] hover:bg-[#1D8B94] text-[#04222B] hover:text-white cursor-pointer transition"
                            }
                          >
                            ویرایش
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setModalError("");
                              setItemToDelete({ type: "service", service: srv });
                            }}
                            className={
                              isDark
                                ? "text-xs px-2.5 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500 text-rose-400 hover:text-white cursor-pointer transition"
                                : "text-xs font-semibold px-2.5 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500 text-rose-700 hover:text-white cursor-pointer transition"
                            }
                          >
                            حذف
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* تب ۴: تقویم و ساعات کاری (ساخت اسلات متصل به سرویس با تقویم شمسی) */}
          {activeTab === "schedule" && (
            <div
              className={
                isDark
                  ? "p-6 rounded-3xl border bg-[#04222B]/75 border-white/15 space-y-6 text-right shadow-xl"
                  : "p-6 rounded-3xl border bg-white/90 border-white space-y-6 text-right shadow-md"
              }
            >
              <div>
                <h1 className={isDark ? "text-xl font-extrabold text-white" : "text-xl font-extrabold text-[#04222B]"}>
                  مدیریت ساعات آزاد و برنامه هفتگی
                </h1>
                <p className="text-xs opacity-75 mt-1">
                  برای هر خدمت فعال، تاریخ شمسی و ساعت شروع را انتخاب کنید؛ ساعت پایان به‌صورت خودکار محاسبه می‌شود
                </p>
              </div>

              {services.filter((s) => s.is_active !== false).length === 0 ? (
                <div
                  className={
                    isDark
                      ? "p-6 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-300 flex flex-wrap items-center justify-between gap-3"
                      : "p-6 rounded-2xl bg-amber-500/10 border border-amber-500/35 text-xs text-amber-800 font-medium flex flex-wrap items-center justify-between gap-3"
                  }
                >
                  <span>ابتدا در تب «خدمات و تعرفه‌ها» حداقل یک خدمت فعال ایجاد یا فعال‌سازی کنید تا بتوانید برای آن بازه زمانی تعریف کنید.</span>
                  <button
                    type="button"
                    onClick={() => selectTab("services")}
                    className="px-4 py-2 rounded-xl text-xs font-bold bg-[#1D8B94] hover:bg-[#4FB8B4] text-white cursor-pointer transition shrink-0"
                  >
                    رفتن به تب خدمات ←
                  </button>
                </div>
              ) : (
                <>
                  {/* سوییچ بین حالت تکی و برنامه هفتگی دسته‌ای */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSlotMode("single");
                        setSlotMessage("");
                      }}
                      className={
                        slotMode === "single"
                          ? "px-4 py-2 rounded-xl text-xs font-bold bg-[#1D8B94] text-white cursor-pointer transition"
                          : isDark
                          ? "px-4 py-2 rounded-xl text-xs font-semibold bg-white/5 hover:bg-white/10 text-[#98D8D0] border border-white/10 cursor-pointer transition"
                          : "px-4 py-2 rounded-xl text-xs font-semibold bg-[#F2F8F6] hover:bg-[#E2F4F0] text-[#04222B] border border-[#98D8D0]/50 cursor-pointer transition"
                      }
                    >
                      افزودن یک بازه زمانی
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSlotMode("bulk");
                        setSlotMessage("");
                      }}
                      className={
                        slotMode === "bulk"
                          ? "px-4 py-2 rounded-xl text-xs font-bold bg-[#1D8B94] text-white cursor-pointer transition"
                          : isDark
                          ? "px-4 py-2 rounded-xl text-xs font-semibold bg-white/5 hover:bg-white/10 text-[#98D8D0] border border-white/10 cursor-pointer transition"
                          : "px-4 py-2 rounded-xl text-xs font-semibold bg-[#F2F8F6] hover:bg-[#E2F4F0] text-[#04222B] border border-[#98D8D0]/50 cursor-pointer transition"
                      }
                    >
                      ساخت دسته‌ای / برنامه هفتگی
                    </button>
                  </div>

                  {/* فرم ساخت تایم‌اسلات جدید */}
                  {slotMode === "single" ? (
                  <form
                    onSubmit={handleCreateSlot}
                    className={
                      isDark
                        ? "p-5 rounded-2xl border border-white/10 bg-white/5 space-y-4"
                        : "p-5 rounded-2xl border border-[#98D8D0]/50 bg-[#F2F8F6] space-y-4"
                    }
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                      <div>
                        <label className="block text-xs font-semibold mb-1.5">۱. انتخاب خدمت *</label>
                        <select
                          value={selectedSlotServiceId}
                          onChange={(e) => setSelectedSlotServiceId(Number(e.target.value))}
                          className={
                            isDark
                              ? "w-full px-3 py-2.5 rounded-xl border bg-[#04222B] border-white/20 text-base sm:text-xs text-white focus:outline-none"
                              : "w-full px-3 py-2.5 rounded-xl border bg-white border-[#98D8D0] text-base sm:text-xs text-[#04222B] focus:outline-none"
                          }
                        >
                          {services.filter((s) => s.is_active !== false).map((srv) => (
                            <option key={srv.id} value={srv.id}>
                              {srv.title} ({formatPersianNumber(srv.duration_minutes)} دقیقه)
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold mb-1.5">۲. تاریخ شمسی *</label>
                        <DatePicker
                          value={persianSlotDate}
                          onChange={handlePersianDateChange}
                          calendar={persian}
                          locale={persian_fa}
                          minDate={todayDate}
                          portal
                          calendarPosition="bottom-center"
                          className={isDark ? "soloportal-rmdp-dark" : "soloportal-rmdp-light"}
                          format="YYYY/MM/DD"
                          containerClassName="w-full"
                          inputClass={
                            isDark
                              ? "w-full px-3 py-2.5 rounded-xl border bg-[#04222B] border-white/20 text-base sm:text-xs text-white focus:outline-none text-right"
                              : "w-full px-3 py-2.5 rounded-xl border bg-white border-[#98D8D0] text-base sm:text-xs text-[#04222B] focus:outline-none text-right"
                          }
                          placeholder="انتخاب تاریخ شمسی"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold mb-1.5">۳. ساعت شروع *</label>
                        {(() => {
                          const nowPlusOne = new Date(Date.now() + 60_000);
                          const todayLocalIso = getLocalDateIso(nowPlusOne);
                          const minTime = `${String(nowPlusOne.getHours()).padStart(2, "0")}:${String(nowPlusOne.getMinutes()).padStart(2, "0")}`;
                          const isTodaySelected = slotDate === todayLocalIso;
                          return (
                            <input
                              type="time"
                              value={slotStartTime}
                              min={isTodaySelected ? minTime : undefined}
                              onChange={(e) => {
                                setApiError("");
                                setSlotStartTime(e.target.value);
                              }}
                              className={
                                isDark
                                  ? "w-full px-3 py-2.5 rounded-xl border bg-[#04222B] border-white/20 text-base sm:text-xs text-white focus:outline-none"
                                  : "w-full px-3 py-2.5 rounded-xl border bg-white border-[#98D8D0] text-base sm:text-xs text-[#04222B] focus:outline-none"
                              }
                            />
                          );
                        })()}
                      </div>

                      <div>
                        <label className="block text-xs font-semibold mb-1.5">
                          ۴. ساعت پایان (خودکار){slotEndNextDay ? " — روز بعد" : ""}
                        </label>
                        <input
                          type="time"
                          value={slotEndTime}
                          readOnly
                          className={
                            isDark
                              ? "w-full px-3 py-2.5 rounded-xl border bg-white/5 border-white/10 text-base sm:text-xs text-[#98D8D0] cursor-not-allowed"
                              : "w-full px-3 py-2.5 rounded-xl border bg-[#E2F4F0]/60 border-[#98D8D0]/50 text-base sm:text-xs text-[#1D8B94] cursor-not-allowed"
                          }
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      {slotMessage ? (
                        <span className={isDark ? "text-xs text-emerald-400 font-semibold" : "text-xs text-emerald-700 font-semibold"}>
                          {slotMessage}
                        </span>
                      ) : (
                        <span></span>
                      )}

                      <button
                        type="submit"
                        disabled={isCreatingSlot}
                        className="px-6 py-2.5 rounded-xl text-xs font-bold bg-[#1D8B94] hover:bg-[#4FB8B4] disabled:opacity-60 text-white shadow-md cursor-pointer transition"
                      >
                        {isCreatingSlot ? "در حال ثبت..." : "+ افزودن این بازه آزاد"}
                      </button>
                    </div>
                  </form>
                  ) : (
                  <form
                    onSubmit={handleCreateBulkSlots}
                    className={
                      isDark
                        ? "p-5 rounded-2xl border border-white/10 bg-white/5 space-y-4"
                        : "p-5 rounded-2xl border border-[#98D8D0]/50 bg-[#F2F8F6] space-y-4"
                    }
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-xs font-semibold mb-1.5">۱. انتخاب خدمت *</label>
                        <select
                          value={selectedSlotServiceId}
                          onChange={(e) => setSelectedSlotServiceId(Number(e.target.value))}
                          className={
                            isDark
                              ? "w-full px-3 py-2.5 rounded-xl border bg-[#04222B] border-white/20 text-base sm:text-xs text-white focus:outline-none"
                              : "w-full px-3 py-2.5 rounded-xl border bg-white border-[#98D8D0] text-base sm:text-xs text-[#04222B] focus:outline-none"
                          }
                        >
                          {services.filter((s) => s.is_active !== false).map((srv) => (
                            <option key={srv.id} value={srv.id}>
                              {srv.title} ({formatPersianNumber(srv.duration_minutes)} دقیقه)
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold mb-1.5">۲. از تاریخ شمسی *</label>
                        <DatePicker
                          value={bulkPersianStart}
                          onChange={(val) => handleBulkDateChange("start", val)}
                          calendar={persian}
                          locale={persian_fa}
                          minDate={todayDate}
                          portal
                          calendarPosition="bottom-center"
                          className={isDark ? "soloportal-rmdp-dark" : "soloportal-rmdp-light"}
                          format="YYYY/MM/DD"
                          containerClassName="w-full"
                          inputClass={
                            isDark
                              ? "w-full px-3 py-2.5 rounded-xl border bg-[#04222B] border-white/20 text-base sm:text-xs text-white focus:outline-none text-right"
                              : "w-full px-3 py-2.5 rounded-xl border bg-white border-[#98D8D0] text-base sm:text-xs text-[#04222B] focus:outline-none text-right"
                          }
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold mb-1.5">۳. تا تاریخ شمسی *</label>
                        <DatePicker
                          value={bulkPersianEnd}
                          onChange={(val) => handleBulkDateChange("end", val)}
                          calendar={persian}
                          locale={persian_fa}
                          minDate={bulkPersianStart || todayDate}
                          portal
                          calendarPosition="bottom-center"
                          className={isDark ? "soloportal-rmdp-dark" : "soloportal-rmdp-light"}
                          format="YYYY/MM/DD"
                          containerClassName="w-full"
                          inputClass={
                            isDark
                              ? "w-full px-3 py-2.5 rounded-xl border bg-[#04222B] border-white/20 text-base sm:text-xs text-white focus:outline-none text-right"
                              : "w-full px-3 py-2.5 rounded-xl border bg-white border-[#98D8D0] text-base sm:text-xs text-[#04222B] focus:outline-none text-right"
                          }
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold mb-2">۴. روزهای کاری در هفته *</label>
                      <div className="flex flex-wrap gap-2">
                        {[
                          { label: "شنبه", val: 5 },
                          { label: "یکشنبه", val: 6 },
                          { label: "دوشنبه", val: 0 },
                          { label: "سه‌شنبه", val: 1 },
                          { label: "چهارشنبه", val: 2 },
                          { label: "پنج‌شنبه", val: 3 },
                          { label: "جمعه", val: 4 },
                        ].map((d) => {
                          const active = bulkWeekdays.includes(d.val);
                          return (
                            <button
                              key={d.val}
                              type="button"
                              onClick={() => toggleBulkWeekday(d.val)}
                              className={
                                active
                                  ? "px-3 py-1.5 rounded-xl text-xs font-bold bg-[#1D8B94] text-white cursor-pointer transition"
                                  : isDark
                                  ? "px-3 py-1.5 rounded-xl text-xs bg-white/5 hover:bg-white/10 border border-white/10 text-[#E2F4F0]/75 cursor-pointer transition"
                                  : "px-3 py-1.5 rounded-xl text-xs bg-white hover:bg-[#E2F4F0] border border-[#98D8D0]/50 text-[#04222B]/75 cursor-pointer transition"
                              }
                            >
                              {d.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-xs font-semibold mb-1.5">۵. شروع کار روزانه *</label>
                        <input
                          type="time"
                          value={bulkDailyStart}
                          onChange={(e) => setBulkDailyStart(e.target.value)}
                          className={
                            isDark
                              ? "w-full px-3 py-2.5 rounded-xl border bg-[#04222B] border-white/20 text-base sm:text-xs text-white focus:outline-none"
                              : "w-full px-3 py-2.5 rounded-xl border bg-white border-[#98D8D0] text-base sm:text-xs text-[#04222B] focus:outline-none"
                          }
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold mb-1.5">۶. پایان کار روزانه *</label>
                        <input
                          type="time"
                          value={bulkDailyEnd}
                          onChange={(e) => setBulkDailyEnd(e.target.value)}
                          className={
                            isDark
                              ? "w-full px-3 py-2.5 rounded-xl border bg-[#04222B] border-white/20 text-base sm:text-xs text-white focus:outline-none"
                              : "w-full px-3 py-2.5 rounded-xl border bg-white border-[#98D8D0] text-base sm:text-xs text-[#04222B] focus:outline-none"
                          }
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold mb-1.5">۷. استراحت بین جلسات (دقیقه)</label>
                        <input
                          type="text"
                          inputMode="numeric"
                          dir="ltr"
                          value={bulkBreakMinutes === 0 ? "" : String(bulkBreakMinutes)}
                          onChange={(e) => {
                            const digits = toEnglishDigits(e.target.value).replace(/[^\d]/g, "");
                            setBulkBreakMinutes(digits === "" ? 0 : Math.min(120, Number(digits)));
                          }}
                          placeholder="0"
                          className={
                            isDark
                              ? "w-full px-3 py-2.5 rounded-xl border bg-[#04222B] border-white/20 text-base sm:text-xs text-white text-left focus:outline-none"
                              : "w-full px-3 py-2.5 rounded-xl border bg-white border-[#98D8D0] text-base sm:text-xs text-[#04222B] text-left focus:outline-none"
                          }
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      {slotMessage ? (
                        <span className={isDark ? "text-xs text-emerald-400 font-semibold" : "text-xs text-emerald-700 font-semibold"}>
                          {slotMessage}
                        </span>
                      ) : (
                        <span className="text-[11px] opacity-70">
                          بازه‌های دارای تداخل به‌صورت خودکار رد می‌شوند.
                        </span>
                      )}

                      <button
                        type="submit"
                        disabled={isCreatingSlot}
                        className="px-6 py-2.5 rounded-xl text-xs font-bold bg-[#1D8B94] hover:bg-[#4FB8B4] disabled:opacity-60 text-white shadow-md cursor-pointer transition"
                      >
                        {isCreatingSlot ? "در حال تولید..." : "ساخت خودکار بازه‌های زمانی ✓"}
                      </button>
                    </div>
                  </form>
                  )}

                  {/* لیست تمام اسلات‌های تعریف‌شده (آزاد و رزروشده) */}
                  <div className="space-y-3">
                    <h2 className="text-sm font-bold">
                      تمام بازه‌های زمانی ثبت‌شده شما ({formatPersianNumber(slots.length)}):
                    </h2>

                    {isLoadingSlots ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {[1, 2, 3].map((n) => (
                          <div
                            key={n}
                            className={
                              isDark
                                ? "h-24 animate-pulse rounded-2xl border border-white/10 bg-white/5 p-4 space-y-2.5"
                                : "h-24 animate-pulse rounded-2xl border border-[#98D8D0]/40 bg-white/80 p-4 space-y-2.5"
                            }
                          >
                            <div className={isDark ? "h-3.5 w-1/2 rounded bg-white/10" : "h-3.5 w-1/2 rounded bg-[#98D8D0]/35"} />
                            <div className={isDark ? "h-4 w-2/3 rounded bg-white/10" : "h-4 w-2/3 rounded bg-[#98D8D0]/30"} />
                            <div className={isDark ? "h-3 w-1/4 rounded bg-white/10" : "h-3 w-1/4 rounded bg-[#98D8D0]/25"} />
                          </div>
                        ))}
                      </div>
                    ) : slots.length === 0 ? (
                      <p className="text-xs opacity-70 py-4">
                        هنوز بازه زمانی ثبت نشده است.
                      </p>
                    ) : (() => {
                      const getDayKey = (iso: string) => {
                        try {
                          return new Intl.DateTimeFormat("en-CA", {
                            year: "numeric",
                            month: "2-digit",
                            day: "2-digit",
                            timeZone: "Asia/Tehran",
                          }).format(new Date(iso));
                        } catch {
                          return iso.slice(0, 10);
                        }
                      };
                      const getDayLabel = (iso: string) => {
                        try {
                          return new Date(iso).toLocaleDateString("fa-IR", {
                            weekday: "long",
                            month: "long",
                            day: "numeric",
                            timeZone: "Asia/Tehran",
                          });
                        } catch {
                          return iso;
                        }
                      };
                      const getTimeOnly = (iso: string) => {
                        try {
                          return new Date(iso).toLocaleTimeString("fa-IR", {
                            hour: "2-digit",
                            minute: "2-digit",
                            timeZone: "Asia/Tehran",
                          });
                        } catch {
                          return iso;
                        }
                      };

                      const nowMs = Date.now();
                      const upcomingSlots = slots.filter(
                        (sl) => new Date(sl.start_time).getTime() > nowMs
                      );
                      const pastSlotsCount = slots.length - upcomingSlots.length;
                      const displayedSlots = showPastSlots ? slots : upcomingSlots;

                      const dayGroups: { key: string; label: string; items: TimeSlotItem[] }[] = [];
                      const groupMap = new Map<string, { key: string; label: string; items: TimeSlotItem[] }>();
                      for (const sl of displayedSlots) {
                        const key = getDayKey(sl.start_time);
                        let grp = groupMap.get(key);
                        if (!grp) {
                          grp = { key, label: getDayLabel(sl.start_time), items: [] };
                          groupMap.set(key, grp);
                          dayGroups.push(grp);
                        }
                        grp.items.push(sl);
                      }

                      const activeDayKey =
                        selectedScheduleDayKey === "ALL"
                          ? "ALL"
                          : selectedScheduleDayKey && dayGroups.some((g) => g.key === selectedScheduleDayKey)
                          ? selectedScheduleDayKey
                          : dayGroups[0]?.key || "ALL";
                      const visibleSlots =
                        activeDayKey === "ALL"
                          ? displayedSlots
                          : dayGroups.find((g) => g.key === activeDayKey)?.items || [];
                      const expiredUnbookedCount = slots.filter(
                        (sl) => !sl.is_booked && new Date(sl.start_time).getTime() <= nowMs
                      ).length;

                      return (
                        <div className="space-y-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap gap-2">
                              {dayGroups.map((group) => {
                                const isActive = activeDayKey === group.key;
                                return (
                                  <button
                                    key={group.key}
                                    type="button"
                                    onClick={() => setSelectedScheduleDayKey(group.key)}
                                    className={
                                      isActive
                                        ? "px-3.5 py-2 rounded-xl text-xs font-bold bg-[#1D8B94] text-white border border-[#4FB8B4] shadow-sm cursor-pointer transition"
                                        : isDark
                                        ? "px-3.5 py-2 rounded-xl text-xs font-medium bg-white/5 hover:bg-white/15 text-[#98D8D0] border border-white/10 cursor-pointer transition"
                                        : "px-3.5 py-2 rounded-xl text-xs font-medium bg-white hover:bg-[#E2F4F0] text-[#0A3D4A] border border-[#98D8D0]/50 cursor-pointer transition"
                                    }
                                  >
                                    {group.label}{" "}
                                    <span className="opacity-75">
                                      ({formatPersianNumber(group.items.length)})
                                    </span>
                                  </button>
                                );
                              })}
                              {dayGroups.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => setSelectedScheduleDayKey("ALL")}
                                  className={
                                    activeDayKey === "ALL"
                                      ? "px-3.5 py-2 rounded-xl text-xs font-bold bg-[#1D8B94] text-white border border-[#4FB8B4] shadow-sm cursor-pointer transition"
                                      : isDark
                                      ? "px-3.5 py-2 rounded-xl text-xs font-medium bg-white/5 hover:bg-white/15 text-[#E2F4F0]/75 border border-white/10 cursor-pointer transition"
                                      : "px-3.5 py-2 rounded-xl text-xs font-medium bg-white hover:bg-[#E2F4F0] text-[#0A3D4A]/75 border border-[#98D8D0]/50 cursor-pointer transition"
                                  }
                                >
                                  همه روزها ({formatPersianNumber(displayedSlots.length)})
                                </button>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              {pastSlotsCount > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setShowPastSlots((prev) => !prev)}
                                  className={
                                    isDark
                                      ? "px-3 py-1.5 rounded-xl text-[11px] font-semibold bg-white/5 hover:bg-white/15 text-[#E2F4F0]/80 border border-white/15 cursor-pointer transition shrink-0"
                                      : "px-3 py-1.5 rounded-xl text-[11px] font-semibold bg-[#F2F8F6] hover:bg-[#E2F4F0] text-[#0A3D4A] border border-[#98D8D0]/60 cursor-pointer transition shrink-0"
                                  }
                                >
                                  {showPastSlots
                                    ? "پنهان کردن بازه‌های گذشته"
                                    : `نمایش بازه‌های گذشته (${formatPersianNumber(pastSlotsCount)})`}
                                </button>
                              )}
                              {expiredUnbookedCount > 0 ? (
                                <button
                                  type="button"
                                  disabled={isCleaningExpiredSlots}
                                  onClick={handleCleanupExpiredSlots}
                                  className={
                                    isDark
                                      ? "px-3.5 py-2 rounded-xl text-xs font-bold bg-rose-500/15 hover:bg-rose-500 text-rose-300 hover:text-white border border-rose-400/30 disabled:opacity-60 cursor-pointer transition shrink-0"
                                      : "px-3.5 py-2 rounded-xl text-xs font-bold bg-rose-500/10 hover:bg-rose-500 text-rose-700 hover:text-white border border-rose-300 disabled:opacity-60 cursor-pointer transition shrink-0"
                                  }
                                >
                                  {isCleaningExpiredSlots
                                    ? "در حال پاکسازی..."
                                    : `پاکسازی ساعات منقضی‌شده (${formatPersianNumber(expiredUnbookedCount)})`}
                                </button>
                              ) : slots.length > 0 ? (
                                <span
                                  className={
                                    isDark
                                      ? "px-3 py-1.5 rounded-xl text-[11px] font-medium bg-emerald-500/10 text-emerald-300 border border-emerald-400/20 shrink-0"
                                      : "px-3 py-1.5 rounded-xl text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0"
                                  }
                                >
                                  ✓ ساعت منقضیِ خالی وجود ندارد
                                </span>
                              ) : null}
                            </div>
                          </div>

                          {visibleSlots.length === 0 && !showPastSlots && (
                            <p className="text-xs opacity-70 py-4">
                              بازه زمانی پیش‌رویی ثبت نشده است.
                            </p>
                          )}

                          {expiredCleanupNotice && (
                            <div
                              className={
                                isDark
                                  ? "p-3 rounded-xl border border-emerald-400/30 bg-emerald-500/10 text-emerald-300 text-xs flex items-center justify-between gap-2"
                                  : "p-3 rounded-xl border border-emerald-300 bg-emerald-50 text-emerald-800 text-xs flex items-center justify-between gap-2"
                              }
                            >
                              <span>{expiredCleanupNotice}</span>
                              <button
                                type="button"
                                onClick={() => setExpiredCleanupNotice("")}
                                className="px-2 py-0.5 rounded-lg hover:bg-black/10 cursor-pointer shrink-0"
                              >
                                ✕
                              </button>
                            </div>
                          )}

                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                            {visibleSlots.map((slot) => {
                              const isExpired = new Date(slot.start_time).getTime() <= Date.now();
                              return (
                                <div
                                  key={slot.id}
                                  className={
                                    isDark
                                      ? `p-4 rounded-2xl border border-white/10 bg-white/5 flex items-center justify-between gap-3 text-xs ${
                                          !slot.is_booked && isExpired ? "opacity-70" : ""
                                        }`
                                      : `p-4 rounded-2xl border border-[#98D8D0]/50 bg-white flex items-center justify-between gap-3 text-xs ${
                                          !slot.is_booked && isExpired ? "opacity-75" : ""
                                        }`
                                  }
                                >
                                  <div className="space-y-1">
                                    <div className={isDark ? "text-[11px] text-[#98D8D0] font-semibold" : "text-[11px] text-[#1D8B94] font-semibold"}>
                                      {slot.service?.title || getServiceTitleById(slot.service_id)}
                                    </div>
                                    <div className="font-bold">
                                      {activeDayKey === "ALL"
                                        ? formatDateTime(slot.start_time)
                                        : `ساعت ${getTimeOnly(slot.start_time)}`}
                                    </div>
                                    <div>
                                      {slot.is_booked ? (
                                        <span className={isDark ? "text-[11px] text-amber-400 font-semibold" : "text-[11px] text-amber-700 font-semibold"}>
                                          {isExpired ? "● رزرو شده (گذشته)" : "● رزرو شده"}
                                        </span>
                                      ) : isExpired ? (
                                        <span className={isDark ? "text-[11px] text-slate-400 font-semibold" : "text-[11px] text-slate-600 font-semibold"}>
                                          ● منقضی‌شده
                                        </span>
                                      ) : (
                                        <span className={isDark ? "text-[11px] text-emerald-400 font-semibold" : "text-[11px] text-emerald-700 font-semibold"}>
                                          ● آزاد
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                  {!slot.is_booked && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setModalError("");
                                        setItemToDelete({ type: "slot", slot });
                                      }}
                                      className={
                                        isDark
                                          ? "px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500 text-rose-400 hover:text-white cursor-pointer transition"
                                          : "px-3 py-1.5 rounded-xl font-semibold bg-rose-500/10 hover:bg-rose-500 text-rose-700 hover:text-white cursor-pointer transition"
                                      }
                                    >
                                      حذف
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </>
              )}
            </div>
          )}

          {/* تب ۵: ویرایش پروفایل و عنوان تخصصی */}
          {activeTab === "profile" && (() => {
            const completionItems = [
              { label: "نام کامل", weight: 10, done: Boolean(userName.trim() && userSlug.trim()) },
              { label: "تصویر پروفایل", weight: 10, done: Boolean(savedAvatarUrl.trim()) },
              { label: "شماره موبایل", weight: 10, done: Boolean(userPhone.trim()) },
              { label: "عنوان تخصصی", weight: 15, done: Boolean(userHeadline.trim()) },
              { label: "درباره من", weight: 15, done: Boolean(userBio.trim()) },
              { label: "استان و شهر", weight: 10, done: savedProfileMeta.hasLocation },
              { label: "تحصیلات / سابقه", weight: 10, done: savedProfileMeta.hasExperienceOrEdu },
              { label: "کارت بانکی تسویه", weight: 10, done: savedProfileMeta.hasBankCard },
              { label: "تعریف خدمت", weight: 10, done: services.length > 0 },
            ];
            const bioWordCount = profileBio.trim() ? profileBio.trim().split(/\s+/).length : 0;
            const bioRemainingWords = Math.max(0, 150 - bioWordCount);
            const completionPercent = completionItems.reduce(
              (acc, item) => acc + (item.done ? item.weight : 0),
              0
            );
            const headlineSuggestions = [
              "مشاور کسب‌وکار و استراتژی",
              "مدرس و منتور تخصصی",
              "توسعه‌دهنده و معمار نرم‌افزار",
              "طراح محصول و UI/UX",
              "مشاور تحصیلی و کنکور",
              "روان‌شناس و مشاور فردی",
            ];

            return (
              <div className="space-y-6 text-right">
                {/* بنر بالای پروفایل + نوار پیشرفت تکمیل پروفایل */}
                <div
                  className={
                    isDark
                      ? "p-6 rounded-3xl border bg-[#04222B]/75 border-white/15 shadow-xl space-y-5"
                      : "p-6 rounded-3xl border bg-white/90 border-white shadow-md space-y-5"
                  }
                >
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                      <div className="relative group shrink-0">
                        <label
                          title="تغییر تصویر پروفایل"
                          className="block w-16 h-16 rounded-2xl overflow-hidden shadow-lg border border-white/20 cursor-pointer relative"
                        >
                          {profileAvatarUrl ? (
                            <img
                              src={profileAvatarUrl}
                              alt={profileFullName || userName || "آواتار"}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full bg-gradient-to-br from-[#1D8B94] to-[#4FB8B4] text-white font-extrabold text-2xl flex items-center justify-center">
                              {(profileFullName || userName || "ک").charAt(0)}
                            </div>
                          )}
                          <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                            <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
                              <path strokeLinecap="round" strokeLinejoin="round" d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
                            </svg>
                          </div>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={handleAvatarFileChange}
                            className="hidden"
                          />
                        </label>
                        {profileAvatarUrl && (
                          <button
                            type="button"
                            onClick={() => setProfileAvatarUrl("")}
                            title="حذف تصویر"
                            className={
                              isDark
                                ? "mt-1.5 w-full text-[10px] text-rose-400 hover:underline cursor-pointer"
                                : "mt-1.5 w-full text-[10px] text-rose-600 font-semibold hover:underline cursor-pointer"
                            }
                          >
                            حذف عکس
                          </button>
                        )}
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h1
                            className={
                              isDark
                                ? "text-xl font-extrabold text-white"
                                : "text-xl font-extrabold text-[#04222B]"
                            }
                          >
                            {profileFullName || userName || "پروفایل متخصص"}
                          </h1>
                          <span
                            className={
                              isDark
                                ? "text-[11px] px-2.5 py-0.5 rounded-full font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-400/25"
                                : "text-[11px] px-2.5 py-0.5 rounded-full font-semibold bg-emerald-500/10 text-emerald-700 border border-emerald-500/30"
                            }
                          >
                            ✓ پورتال فعال
                          </span>
                        </div>
                        <p className={isDark ? "text-xs text-[#98D8D0] mt-1" : "text-xs text-[#1D8B94] mt-1"}>
                          {profileHeadline || "عنوان تخصصی خود را وارد کنید تا در صفحه متخصصان نمایش داده شود"}
                        </p>
                        {(profileProvince || profileCity || profileExperienceYears) && (
                          <div className="flex flex-wrap items-center gap-2 mt-2 text-[11px] opacity-75">
                            {(profileProvince || profileCity) && (
                              <span>
                                {[profileProvince, profileCity].filter(Boolean).join("، ")}
                              </span>
                            )}
                            {profileExperienceYears && (
                              <span>• {formatPersianNumber(Number(profileExperienceYears))} سال سابقه</span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <label
                        className={
                          isDark
                            ? "px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#1D8B94]/20 hover:bg-[#1D8B94] text-[#98D8D0] hover:text-white border border-[#4FB8B4]/30 cursor-pointer transition"
                            : "px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#E2F4F0] hover:bg-[#1D8B94] text-[#1D8B94] hover:text-white border border-[#98D8D0] cursor-pointer transition"
                        }
                      >
                        تغییر تصویر
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleAvatarFileChange}
                          className="hidden"
                        />
                      </label>
                      <button
                        type="button"
                        disabled={!userSlug}
                        onClick={handleCopyPortalLink}
                        className={
                          isDark
                            ? "px-3.5 py-2 rounded-xl text-xs font-semibold border border-white/15 bg-white/5 hover:bg-white/10 disabled:opacity-50 text-[#E2F4F0] cursor-pointer disabled:cursor-not-allowed transition"
                            : "px-3.5 py-2 rounded-xl text-xs font-semibold border border-[#1D8B94]/25 bg-[#F2F8F6] hover:bg-[#E2F4F0] disabled:opacity-50 text-[#04222B] cursor-pointer disabled:cursor-not-allowed transition"
                        }
                      >
                        {copiedLink ? "✓ لینک کپی شد" : "کپی لینک پروفایل"}
                      </button>
                      {userSlug && (
                        <a
                          href={`/book/${userSlug}?preview=1`}
                          className={
                            isDark
                              ? "px-3.5 py-2 rounded-xl text-xs font-semibold border border-[#4FB8B4]/40 bg-[#1D8B94]/20 hover:bg-[#1D8B94]/35 text-[#98D8D0] transition"
                              : "px-3.5 py-2 rounded-xl text-xs font-semibold border border-[#1D8B94]/35 bg-[#E2F4F0] hover:bg-[#1D8B94] text-[#1D8B94] hover:text-white transition"
                          }
                        >
                          مشاهده صفحه عمومی ↗
                        </a>
                      )}
                    </div>
                  </div>

                  {/* نوار پیشرفت تکمیل پروفایل */}
                  <div
                    className={
                      isDark
                        ? "p-4 rounded-2xl bg-white/5 border border-white/10 space-y-2"
                        : "p-4 rounded-2xl bg-[#F2F8F6] border border-[#98D8D0]/40 space-y-2"
                    }
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold">میزان تکمیل پروفایل حرفه‌ای (بر اساس اطلاعات ذخیره‌شده)</span>
                      <span className={isDark ? "font-bold text-[#4FB8B4]" : "font-bold text-[#1D8B94]"}>
                        {formatPersianNumber(completionPercent)}٪
                      </span>
                    </div>
                    <div className={isDark ? "w-full h-2 rounded-full bg-white/10 overflow-hidden" : "w-full h-2 rounded-full bg-[#98D8D0]/30 overflow-hidden"}>
                      <div
                        className="h-full rounded-full bg-gradient-to-l from-[#1D8B94] to-[#4FB8B4] transition-all duration-300"
                        style={{ width: `${completionPercent}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {completionItems.map((item) => (
                        <span
                          key={item.label}
                          className={
                            item.done
                              ? isDark
                                ? "text-[11px] px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/25"
                                : "text-[11px] px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 border border-emerald-500/25"
                              : isDark
                              ? "text-[11px] px-2.5 py-0.5 rounded-full bg-white/5 text-[#E2F4F0]/60 border border-white/10"
                              : "text-[11px] px-2.5 py-0.5 rounded-full bg-white text-[#0A3D4A]/65 border border-[#98D8D0]/40"
                          }
                        >
                          {item.done ? "✓" : "○"} {item.label} ({formatPersianNumber(item.weight)}٪)
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                {/* چیدمان دو ستونه متوازن: فرم بخش‌بندی‌شده + ستون چسبان پیش‌نمایش و امنیت */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  <form
                    onSubmit={handleSaveProfile}
                    className={
                      isDark
                        ? "lg:col-span-8 p-6 rounded-3xl border bg-[#04222B]/75 border-white/15 space-y-6 shadow-xl"
                        : "lg:col-span-8 p-6 rounded-3xl border bg-white/90 border-white space-y-6 shadow-md"
                    }
                  >
                    {/* بخش ۱: اطلاعات هویتی و تماس */}
                    <div className="space-y-4">
                      <div className="border-b pb-2.5 border-current/10">
                        <h2 className="text-sm sm:text-base font-bold">۱. اطلاعات هویتی و تماس</h2>
                        <p className="text-xs opacity-70 mt-0.5">
                          مشخصات پایه حساب و راه‌های ارتباطی شما
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-semibold mb-1.5">
                            نام و نام خانوادگی *
                          </label>
                          <input
                            type="text"
                            value={profileFullName}
                            onChange={(e) => setProfileFullName(e.target.value)}
                            placeholder="مثلاً: علی رضایی"
                            className={
                              isDark
                                ? "w-full px-4 py-2.5 rounded-xl border bg-white/5 border-white/15 text-base sm:text-sm text-white focus:outline-none focus:border-[#4FB8B4]"
                                : "w-full px-4 py-2.5 rounded-xl border bg-[#F2F8F6] border-[#98D8D0] text-base sm:text-sm text-[#04222B] focus:outline-none focus:border-[#1D8B94]"
                            }
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold mb-1.5">
                            نشانی صفحه اختصاصی شما
                          </label>
                          <div className="flex items-center" dir="ltr">
                            <span
                              className={
                                isDark
                                  ? "px-3 py-2.5 rounded-l-xl border border-r-0 bg-white/10 border-white/15 text-xs text-[#98D8D0]"
                                  : "px-3 py-2.5 rounded-l-xl border border-r-0 bg-[#E2F4F0] border-[#98D8D0] text-xs text-[#1D8B94]"
                              }
                            >
                              /book/
                            </span>
                            <input
                              type="text"
                              value={profileSlug}
                              onChange={(e) =>
                                setProfileSlug(
                                  e.target.value.replace(/[^a-zA-Z0-9-]/g, "")
                                )
                              }
                              placeholder="your-name"
                              className={
                                isDark
                                  ? "w-full px-3 py-2.5 rounded-r-xl border bg-white/5 border-white/15 text-base sm:text-sm text-white focus:outline-none focus:border-[#4FB8B4]"
                                  : "w-full px-3 py-2.5 rounded-r-xl border bg-[#F2F8F6] border-[#98D8D0] text-base sm:text-sm text-[#04222B] focus:outline-none focus:border-[#1D8B94]"
                              }
                            />
                          </div>
                          {userSlug &&
                            profileSlug.trim().toLowerCase() !== userSlug.trim().toLowerCase() && (
                              <p className={`mt-1.5 text-[11px] ${isDark ? "text-amber-400" : "text-amber-700"}`}>
                                ⚠️ توجه: با تغییر شناسه صفحه، نشانی قبلی (<span dir="ltr">/book/{userSlug}</span>) که قبلاً به اشتراک گذاشته‌اید دیگر باز نخواهد شد.
                              </p>
                            )}
                        </div>

                        <div>
                          <label className="block text-xs font-semibold mb-1.5">
                            شماره موبایل کاری
                          </label>
                          <input
                            type="tel"
                            dir="ltr"
                            value={profilePhone}
                            onChange={(e) => {
                              setProfileError("");
                              setProfilePhone(e.target.value.replace(/[^0-9۰-۹٠-٩+\-\s]/g, ""));
                            }}
                            placeholder="09123456789"
                            className={
                              isDark
                                ? "w-full px-4 py-2.5 rounded-xl border bg-white/5 border-white/15 text-base sm:text-sm text-white text-left focus:outline-none focus:border-[#4FB8B4]"
                                : "w-full px-4 py-2.5 rounded-xl border bg-[#F2F8F6] border-[#98D8D0] text-base sm:text-sm text-[#04222B] text-left focus:outline-none focus:border-[#1D8B94]"
                            }
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold mb-1.5">
                            تاریخ تولد (شمسی)
                          </label>
                          <DatePicker
                            value={profileBirthDateObj}
                            onChange={(val) => {
                              if (!val || Array.isArray(val)) {
                                setProfileBirthDate("");
                                setProfileBirthDateObj(null);
                                return;
                              }
                              setProfileBirthDateObj(val);
                              const formatted = toEnglishDigits(val.format("YYYY/MM/DD"));
                              setProfileBirthDate(formatted);
                            }}
                            calendar={persian}
                            locale={persian_fa}
                            maxDate={todayDate}
                            portal
                            calendarPosition="bottom-center"
                            className={isDark ? "soloportal-rmdp-dark" : "soloportal-rmdp-light"}
                            format="YYYY/MM/DD"
                            placeholder="انتخاب تاریخ تولد"
                            containerClassName="w-full"
                            inputClass={
                              isDark
                                ? "w-full px-4 py-2.5 rounded-xl border bg-white/5 border-white/15 text-base sm:text-sm text-white focus:outline-none focus:border-[#4FB8B4] text-right"
                                : "w-full px-4 py-2.5 rounded-xl border bg-[#F2F8F6] border-[#98D8D0] text-base sm:text-sm text-[#04222B] focus:outline-none focus:border-[#1D8B94] text-right"
                            }
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-xs font-semibold mb-1.5">
                            {isEmailVerified
                              ? "ایمیل حساب کاربری (تاییدشده ✓)"
                              : "ایمیل حساب کاربری (در انتظار تایید)"}
                          </label>
                          <input
                            type="email"
                            dir="ltr"
                            readOnly
                            value={profileEmail}
                            className={
                              isDark
                                ? "w-full px-4 py-2.5 rounded-xl border bg-white/5 border-white/10 text-base sm:text-sm text-white/60 text-left cursor-not-allowed"
                                : "w-full px-4 py-2.5 rounded-xl border bg-[#E2F4F0]/60 border-[#98D8D0]/50 text-base sm:text-sm text-[#04222B]/65 text-left cursor-not-allowed"
                            }
                          />
                        </div>
                      </div>
                    </div>

                    {/* بخش ۲: موقعیت مکانی و سوابق حرفه‌ای */}
                    <div className="space-y-4">
                      <div className="border-b pb-2.5 border-current/10">
                        <h2 className="text-sm sm:text-base font-bold">۲. موقعیت مکانی و سوابق</h2>
                        <p className="text-xs opacity-70 mt-0.5">
                          اطلاعات محل سکونت، مدرک تحصیلی و تجربه کاری برای نمایش به مراجعان
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-semibold mb-1.5">استان</label>
                          <select
                            value={profileProvince}
                            onChange={(e) => setProfileProvince(e.target.value)}
                            className={
                              isDark
                                ? "w-full px-4 py-2.5 rounded-xl border bg-[#04222B] border-white/15 text-base sm:text-sm text-white focus:outline-none focus:border-[#4FB8B4]"
                                : "w-full px-4 py-2.5 rounded-xl border bg-[#F2F8F6] border-[#98D8D0] text-base sm:text-sm text-[#04222B] focus:outline-none focus:border-[#1D8B94]"
                            }
                          >
                            <option value="">انتخاب استان...</option>
                            {IRAN_PROVINCES.map((prov) => (
                              <option key={prov} value={prov}>
                                {prov}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold mb-1.5">شهر</label>
                          <input
                            type="text"
                            value={profileCity}
                            onChange={(e) => setProfileCity(e.target.value)}
                            placeholder="مثلاً: تهران"
                            className={
                              isDark
                                ? "w-full px-4 py-2.5 rounded-xl border bg-white/5 border-white/15 text-base sm:text-sm text-white focus:outline-none focus:border-[#4FB8B4]"
                                : "w-full px-4 py-2.5 rounded-xl border bg-[#F2F8F6] border-[#98D8D0] text-base sm:text-sm text-[#04222B] focus:outline-none focus:border-[#1D8B94]"
                            }
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold mb-1.5">
                            تحصیلات / مدرک تخصصی
                          </label>
                          <input
                            type="text"
                            value={profileEducation}
                            onChange={(e) => setProfileEducation(e.target.value)}
                            placeholder="مثلاً: کارشناسی ارشد مهندسی نرم‌افزار"
                            className={
                              isDark
                                ? "w-full px-4 py-2.5 rounded-xl border bg-white/5 border-white/15 text-base sm:text-sm text-white focus:outline-none focus:border-[#4FB8B4]"
                                : "w-full px-4 py-2.5 rounded-xl border bg-[#F2F8F6] border-[#98D8D0] text-base sm:text-sm text-[#04222B] focus:outline-none focus:border-[#1D8B94]"
                            }
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold mb-1.5">
                            سابقه فعالیت (سال)
                          </label>
                          <input
                            type="text"
                            inputMode="numeric"
                            dir="ltr"
                            value={profileExperienceYears}
                            onChange={(e) => {
                              const digits = toEnglishDigits(e.target.value).replace(/[^\d]/g, "");
                              setProfileExperienceYears(
                                digits === "" ? "" : String(Math.min(70, Number(digits)))
                              );
                            }}
                            placeholder="مثلاً: 5"
                            className={
                              isDark
                                ? "w-full px-4 py-2.5 rounded-xl border bg-white/5 border-white/15 text-base sm:text-sm text-white text-left focus:outline-none focus:border-[#4FB8B4]"
                                : "w-full px-4 py-2.5 rounded-xl border bg-[#F2F8F6] border-[#98D8D0] text-base sm:text-sm text-[#04222B] text-left focus:outline-none focus:border-[#1D8B94]"
                            }
                          />
                        </div>
                      </div>
                    </div>

                    {/* بخش ۳: معرفی تخصصی و عنوان پورتال */}
                    <div className="space-y-4">
                      <div className="border-b pb-2.5 border-current/10">
                        <h2 className="text-sm sm:text-base font-bold">۳. معرفی تخصصی در پورتال</h2>
                        <p className="text-xs opacity-70 mt-0.5">
                          محتوایی که مستقیماً در صفحه رزرو و جستجوی متخصصان نمایش داده می‌شود
                        </p>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold mb-1.5">
                          عنوان تخصصی (معرفی کوتاه)
                        </label>
                        <input
                          type="text"
                          value={profileHeadline}
                          onChange={(e) => setProfileHeadline(e.target.value)}
                          placeholder="مثلاً: مشاور تحصیلی و برنامه‌ریزی کنکور"
                          className={
                            isDark
                              ? "w-full px-4 py-2.5 rounded-xl border bg-white/5 border-white/15 text-base sm:text-sm text-white focus:outline-none focus:border-[#4FB8B4]"
                              : "w-full px-4 py-2.5 rounded-xl border bg-[#F2F8F6] border-[#98D8D0] text-base sm:text-sm text-[#04222B] focus:outline-none focus:border-[#1D8B94]"
                          }
                        />
                        <div className="flex flex-wrap gap-1.5 mt-2">
                          {headlineSuggestions.map((tag) => (
                            <button
                              key={tag}
                              type="button"
                              onClick={() => setProfileHeadline(tag)}
                              className={
                                isDark
                                  ? "text-[11px] px-2.5 py-1 rounded-full bg-white/5 hover:bg-[#1D8B94]/30 border border-white/10 text-[#98D8D0] cursor-pointer transition"
                                  : "text-[11px] px-2.5 py-1 rounded-full bg-[#E2F4F0] hover:bg-[#1D8B94]/15 border border-[#98D8D0]/50 text-[#1D8B94] cursor-pointer transition"
                              }
                            >
                              + {tag}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                          <label className="block text-xs font-semibold">
                            درباره من / سوابق و معرفی تخصصی (حداقل ۵ و حداکثر ۱۵۰ کلمه)
                          </label>
                          <span
                            className={`text-[11px] font-medium ${
                              bioWordCount > 0 && bioWordCount < 5
                                ? isDark
                                  ? "text-amber-400"
                                  : "text-amber-700"
                                : bioRemainingWords === 0
                                ? isDark
                                  ? "text-rose-400"
                                  : "text-rose-600"
                                : "opacity-70"
                            }`}
                          >
                            {formatPersianNumber(bioWordCount)} از ۱۵۰ کلمه ({formatPersianNumber(bioRemainingWords)} کلمه باقی‌مانده)
                          </span>
                        </div>
                        <textarea
                          rows={4}
                          value={profileBio}
                          onChange={(e) => {
                            setProfileError("");
                            const val = e.target.value;
                            const words = val.trim() ? val.trim().split(/\s+/) : [];
                            if (words.length <= 150) {
                              setProfileBio(val);
                            } else {
                              setProfileBio(words.slice(0, 150).join(" "));
                            }
                          }}
                          placeholder="سوابق، مدارک، حوزه‌های تخصصی و توضیحاتی که مراجعان قبل از رزرو بهتر است بدانند..."
                          className={
                            isDark
                              ? "w-full px-4 py-2.5 rounded-xl border bg-white/5 border-white/15 text-base sm:text-sm text-white focus:outline-none focus:border-[#4FB8B4]"
                              : "w-full px-4 py-2.5 rounded-xl border bg-[#F2F8F6] border-[#98D8D0] text-base sm:text-sm text-[#04222B] focus:outline-none focus:border-[#1D8B94]"
                          }
                        />
                        <p className="text-[11px] opacity-60 mt-1">
                          شمارش بر اساس تعداد کلمات انجام می‌شود.
                        </p>
                      </div>
                    </div>

                    {/* بخش ۴: اطلاعات بانکی جهت تسویه درآمد */}
                    <div className="space-y-4">
                      <div className="border-b pb-2.5 border-current/10">
                        <h2 className="text-sm sm:text-base font-bold">۴. اطلاعات بانکی جهت تسویه (حساب واسط)</h2>
                        <p className="text-xs opacity-70 mt-0.5">
                          درآمد جلسات برگزارشده پس از آزادسازی از حساب واسط پلتفرم به این کارت واریز می‌شود
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-semibold mb-1.5">
                            شماره کارت بانکی (۱۶ رقمی)
                          </label>
                          <input
                            type="text"
                            inputMode="numeric"
                            dir="ltr"
                            maxLength={19}
                            value={profileBankCardNumber}
                            onChange={(e) => {
                              setProfileError("");
                              const digits = toEnglishDigits(e.target.value)
                                .replace(/\D/g, "")
                                .slice(0, 16);
                              const grouped = digits.replace(/(\d{4})(?=\d)/g, "$1-");
                              setProfileBankCardNumber(grouped);
                            }}
                            placeholder="6037-9975-0000-0000"
                            className={
                              isDark
                                ? "w-full px-4 py-2.5 rounded-xl border bg-white/5 border-white/15 text-base sm:text-sm text-white text-left font-mono focus:outline-none focus:border-[#4FB8B4]"
                                : "w-full px-4 py-2.5 rounded-xl border bg-[#F2F8F6] border-[#98D8D0] text-base sm:text-sm text-[#04222B] text-left font-mono focus:outline-none focus:border-[#1D8B94]"
                            }
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold mb-1.5">
                            نام و نام خانوادگی صاحب حساب
                          </label>
                          <input
                            type="text"
                            value={profileBankCardHolder}
                            onChange={(e) => {
                              setProfileError("");
                              setProfileBankCardHolder(e.target.value);
                            }}
                            placeholder="مثلاً: علی رضایی"
                            className={
                              isDark
                                ? "w-full px-4 py-2.5 rounded-xl border bg-white/5 border-white/15 text-base sm:text-sm text-white focus:outline-none focus:border-[#4FB8B4]"
                                : "w-full px-4 py-2.5 rounded-xl border bg-[#F2F8F6] border-[#98D8D0] text-base sm:text-sm text-[#04222B] focus:outline-none focus:border-[#1D8B94]"
                            }
                          />
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-current/10">
                      {profileError ? (
                        <span className={isDark ? "text-xs text-rose-400 font-semibold" : "text-xs text-rose-700 font-semibold"}>
                          {profileError}
                        </span>
                      ) : profileMessage ? (
                        <span className={isDark ? "text-xs text-emerald-400 font-semibold" : "text-xs text-emerald-700 font-semibold"}>
                          {profileMessage}
                        </span>
                      ) : (
                        <span className="text-[11px] opacity-65">
                          تغییرات پس از ذخیره در صفحه عمومی اعمال می‌شوند.
                        </span>
                      )}

                      <button
                        type="submit"
                        disabled={isSavingProfile}
                        className="px-6 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-[#1D8B94] hover:bg-[#4FB8B4] disabled:opacity-60 text-white shadow-md cursor-pointer transition"
                      >
                        {isSavingProfile ? "در حال ذخیره..." : "ذخیره تغییرات پروفایل ✓"}
                      </button>
                    </div>
                  </form>

                  {/* ستون چسبان: پیش‌نمایش زنده کارت + امنیت حساب */}
                  <div className="lg:col-span-4 lg:sticky lg:top-24 space-y-5">
                    <div
                      className={
                        isDark
                          ? "p-5 rounded-3xl border bg-[#04222B]/75 border-white/15 space-y-4 shadow-xl"
                          : "p-5 rounded-3xl border bg-white/90 border-white space-y-4 shadow-md"
                      }
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold opacity-80">پیش‌نمایش زنده کارت شما</span>
                        <span
                          className={
                            isDark
                              ? "text-[10px] px-2 py-0.5 rounded-full bg-[#1D8B94]/20 text-[#4FB8B4]"
                              : "text-[10px] px-2 py-0.5 rounded-full bg-[#1D8B94]/15 text-[#1D8B94] font-semibold"
                          }
                        >
                          نمای صفحه جستجو
                        </span>
                      </div>

                      <div
                        className={
                          isDark
                            ? "p-4 rounded-2xl border bg-white/5 border-white/10 space-y-3"
                            : "p-4 rounded-2xl border bg-[#F2F8F6] border-[#98D8D0]/50 space-y-3"
                        }
                      >
                        <div className="flex items-center gap-3">
                          {profileAvatarUrl ? (
                            <img
                              src={profileAvatarUrl}
                              alt={profileFullName || userName || "آواتار"}
                              className="w-12 h-12 rounded-2xl object-cover shrink-0 border border-white/15"
                            />
                          ) : (
                            <div className="w-12 h-12 rounded-2xl bg-[#1D8B94] text-white font-bold text-lg flex items-center justify-center shrink-0">
                              {(profileFullName || userName || "ک").charAt(0)}
                            </div>
                          )}
                          <div className="min-w-0">
                            <h3 className="font-bold text-sm truncate">
                              {profileFullName || userName || "نام شما"}
                            </h3>
                            <p className={isDark ? "text-[11px] text-[#98D8D0] truncate" : "text-[11px] text-[#1D8B94] truncate"}>
                              {profileHeadline || "عنوان تخصصی شما"}
                            </p>
                          </div>
                        </div>

                        {(profileProvince || profileCity || profileExperienceYears || profileEducation) && (
                          <div className="flex flex-wrap gap-1.5 text-[10px]">
                            {(profileProvince || profileCity) && (
                              <span className={isDark ? "px-2 py-0.5 rounded-md bg-white/10 text-[#98D8D0]" : "px-2 py-0.5 rounded-md bg-white text-[#1D8B94]"}>
                                {[profileProvince, profileCity].filter(Boolean).join("، ")}
                              </span>
                            )}
                            {profileExperienceYears && (
                              <span className={isDark ? "px-2 py-0.5 rounded-md bg-white/10 text-[#98D8D0]" : "px-2 py-0.5 rounded-md bg-white text-[#1D8B94]"}>
                                {formatPersianNumber(Number(profileExperienceYears))} سال سابقه
                              </span>
                            )}
                            {profileEducation && (
                              <span className={isDark ? "px-2 py-0.5 rounded-md bg-white/10 text-[#E2F4F0]/80 truncate max-w-full" : "px-2 py-0.5 rounded-md bg-white text-[#0A3D4A] truncate max-w-full"}>
                                {profileEducation}
                              </span>
                            )}
                          </div>
                        )}

                        <p className="text-xs opacity-75 leading-relaxed line-clamp-3">
                          {profileBio ||
                            "متن معرفی کوتاه شما در این بخش نمایش داده می‌شود تا مراجعان قبل از رزرو با تخصص شما آشنا شوند."}
                        </p>

                        <div className="grid grid-cols-2 gap-2 pt-1 text-center">
                          <div
                            className={
                              isDark
                                ? "p-2 rounded-xl bg-white/5 text-[11px]"
                                : "p-2 rounded-xl bg-white text-[11px]"
                            }
                          >
                            <div className={isDark ? "font-bold text-[#4FB8B4]" : "font-bold text-[#1D8B94]"}>
                              {formatPersianNumber(services.length)}
                            </div>
                            <div className="opacity-70">خدمت فعال</div>
                          </div>
                          <div
                            className={
                              isDark
                                ? "p-2 rounded-xl bg-white/5 text-[11px]"
                                : "p-2 rounded-xl bg-white text-[11px]"
                            }
                          >
                            <div className={isDark ? "font-bold text-[#4FB8B4]" : "font-bold text-[#1D8B94]"}>
                              {formatPersianNumber(stats.active_clients)}
                            </div>
                            <div className="opacity-70">مراجع فعال</div>
                          </div>
                        </div>

                        <div
                          className={
                            isDark
                              ? "pt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#98D8D0]"
                              : "pt-2 border-t border-[#98D8D0]/40 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#1D8B94]"
                          }
                        >
                          <span className="opacity-75">آدرس پورتال:</span>
                          <span dir="ltr" className="font-mono truncate max-w-[160px]">
                            /book/{profileSlug || userSlug}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* بخش تغییر رمز عبور در ستون جانبی */}
                    <form
                      onSubmit={handleChangePassword}
                      className={
                        isDark
                          ? "p-5 rounded-3xl border bg-[#04222B]/75 border-white/15 space-y-3.5 shadow-xl"
                          : "p-5 rounded-3xl border bg-white/90 border-white space-y-3.5 shadow-md"
                      }
                    >
                      <div>
                        <h2 className="text-sm font-bold">امنیت و تغییر رمز عبور</h2>
                        <p className="text-[11px] opacity-70 mt-0.5">
                          برای تغییر رمز، رمز فعلی و جدید را وارد کنید.
                        </p>
                      </div>
                      <div className="space-y-3">
                        <div>
                          <label className="block text-xs font-semibold mb-1">رمز عبور فعلی *</label>
                          <input
                            type="password"
                            dir="ltr"
                            value={currentPassword}
                            onChange={(e) => setCurrentPassword(e.target.value)}
                            className={
                              isDark
                                ? "w-full px-3.5 py-2 rounded-xl border bg-white/5 border-white/15 text-base sm:text-xs text-white text-left focus:outline-none"
                                : "w-full px-3.5 py-2 rounded-xl border bg-[#F2F8F6] border-[#98D8D0] text-base sm:text-xs text-[#04222B] text-left focus:outline-none"
                            }
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold mb-1">رمز عبور جدید *</label>
                          <input
                            type="password"
                            dir="ltr"
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            className={
                              isDark
                                ? "w-full px-3.5 py-2 rounded-xl border bg-white/5 border-white/15 text-base sm:text-xs text-white text-left focus:outline-none"
                                : "w-full px-3.5 py-2 rounded-xl border bg-[#F2F8F6] border-[#98D8D0] text-base sm:text-xs text-[#04222B] text-left focus:outline-none"
                            }
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold mb-1">تکرار رمز جدید *</label>
                          <input
                            type="password"
                            dir="ltr"
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            className={
                              isDark
                                ? "w-full px-3.5 py-2 rounded-xl border bg-white/5 border-white/15 text-base sm:text-xs text-white text-left focus:outline-none"
                                : "w-full px-3.5 py-2 rounded-xl border bg-[#F2F8F6] border-[#98D8D0] text-base sm:text-xs text-[#04222B] text-left focus:outline-none"
                            }
                          />
                        </div>
                      </div>
                      {passwordError && (
                        <p className={isDark ? "text-xs text-rose-400 font-semibold" : "text-xs text-rose-700 font-semibold"}>
                          {passwordError}
                        </p>
                      )}
                      {passwordMessage && (
                        <p className={isDark ? "text-xs text-emerald-400 font-semibold" : "text-xs text-emerald-700 font-semibold"}>
                          {passwordMessage}
                        </p>
                      )}
                      <button
                        type="submit"
                        disabled={isChangingPassword}
                        className="w-full py-2.5 rounded-xl text-xs font-bold bg-[#1D8B94] hover:bg-[#4FB8B4] disabled:opacity-60 text-white cursor-pointer transition"
                      >
                        {isChangingPassword ? "در حال تغییر..." : "تغییر رمز عبور"}
                      </button>
                    </form>

                    {/* کارت تایید ایمیل (OTP) و مدیریت نشست‌های فعال */}
                    <div
                      className={
                        isDark
                          ? "p-5 rounded-3xl border bg-[#04222B]/75 border-white/15 space-y-4 text-right shadow-xl"
                          : "p-5 rounded-3xl border bg-white/90 border-white space-y-4 text-right shadow-md"
                      }
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="font-bold text-sm">🛡️ وضعیت تایید هویت و نشست‌ها</h4>
                        <span
                          className={
                            isEmailVerified
                              ? isDark
                                ? "px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-300"
                                : "px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-700"
                              : isDark
                              ? "px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/20 text-amber-300"
                              : "px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-700"
                          }
                        >
                          {isEmailVerified ? "ایمیل تاییدشده ✓" : "ایمیل تاییدنشده"}
                        </span>
                      </div>

                      {!isEmailVerified && (
                        <div className="space-y-2.5">
                          <p className="text-xs opacity-80 leading-relaxed">
                            برای افزایش امنیت حساب و نمایش نشان تایید در صفحه عمومی، نشانی ایمیل خود را با کد تایید ۶ رقمی تایید کنید.
                          </p>
                          {!verifyOtpSent ? (
                            <button
                              type="button"
                              disabled={verifyOtpLoading}
                              onClick={handleRequestVerifyEmailOtp}
                              className="w-full px-4 py-2.5 rounded-xl text-xs font-bold bg-[#1D8B94] hover:bg-[#4FB8B4] text-white cursor-pointer disabled:opacity-60 transition"
                            >
                              {verifyOtpLoading ? "در حال ارسال..." : "ارسال کد تایید به ایمیل"}
                            </button>
                          ) : (
                            <form onSubmit={handleSubmitVerifyEmailOtp} className="space-y-2">
                              <input
                                type="text"
                                dir="ltr"
                                inputMode="numeric"
                                autoComplete="one-time-code"
                                maxLength={6}
                                value={verifyOtpCode}
                                onChange={(e) =>
                                  setVerifyOtpCode(toEnglishDigits(e.target.value).replace(/\D/g, "").slice(0, 6))
                                }
                                placeholder="کد ۶ رقمی"
                                className={
                                  isDark
                                    ? "w-full px-3.5 py-2 rounded-xl border bg-white/5 border-white/15 text-center font-mono tracking-[0.35em] text-sm text-white"
                                    : "w-full px-3.5 py-2 rounded-xl border bg-[#F2F8F6] border-[#98D8D0] text-center font-mono tracking-[0.35em] text-sm text-[#04222B]"
                                }
                              />
                              {verifyDevOtpHint && (
                                <p className={isDark ? "text-[11px] text-amber-300" : "text-[11px] text-amber-700"}>
                                  کد آزمایشی محیط تست: <strong dir="ltr">{verifyDevOtpHint}</strong>
                                </p>
                              )}
                              <button
                                type="submit"
                                disabled={verifyOtpLoading}
                                className="w-full py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                              >
                                تایید کد ایمیل ✓
                              </button>
                            </form>
                          )}
                        </div>
                      )}

                      <div className={isDark ? "pt-3 border-t border-white/10 space-y-2" : "pt-3 border-t border-[#98D8D0]/40 space-y-2"}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold">
                            نشست‌های فعال ({activeSessions.length.toLocaleString("fa-IR")} دستگاه)
                          </span>
                          <button
                            type="button"
                            disabled={isLoggingOutAll}
                            onClick={handleLogoutAllSessions}
                            className={
                              isDark
                                ? "px-3 py-1.5 rounded-xl text-[11px] font-bold bg-rose-500/20 hover:bg-rose-500 text-rose-300 hover:text-white cursor-pointer transition"
                                : "px-3 py-1.5 rounded-xl text-[11px] font-bold bg-rose-500/15 hover:bg-rose-600 text-rose-700 hover:text-white cursor-pointer transition"
                            }
                          >
                            {isLoggingOutAll ? "..." : "خروج از همه دستگاه‌ها"}
                          </button>
                        </div>
                        {activeSessions.slice(0, 3).map((s) => (
                          <div
                            key={s.id}
                            className={
                              isDark
                                ? "text-[11px] opacity-80 flex items-center justify-between gap-2 bg-white/5 px-3 py-1.5 rounded-xl"
                                : "text-[11px] opacity-85 flex items-center justify-between gap-2 bg-[#F2F8F6] px-3 py-1.5 rounded-xl"
                            }
                          >
                            <span className="truncate max-w-[140px]">
                              {formatSessionDeviceLabel(s.user_agent, s.ip_address)}
                            </span>
                            <span>{formatDateTime(s.created_at)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}
        </main>
      </div>

      {/* مودال نمایش جزئیات رزرو */}
      {selectedBooking && (
        <div
          onClick={() => {
            setSelectedBooking(null);
            setModalError("");
            setMeetingLinkMessage("");
          }}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className={
              isDark
                ? "max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 rounded-3xl border bg-[#04222B] border-white/20 text-right space-y-4 shadow-2xl"
                : "max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 rounded-3xl border bg-white border-[#98D8D0] text-right space-y-4 shadow-2xl"
            }
          >
            <div
              className={
                isDark
                  ? "flex items-center justify-between border-b border-white/10 pb-3"
                  : "flex items-center justify-between border-b border-[#98D8D0]/40 pb-3"
              }
            >
              <h3 className="font-bold text-base">
                جزئیات رزرو{" "}
                <span dir="ltr" className="text-xs font-mono opacity-75">
                  (SP-{selectedBooking.id})
                </span>
              </h3>
              <button
                type="button"
                onClick={() => {
                  setSelectedBooking(null);
                  setModalError("");
                  setMeetingLinkMessage("");
                }}
                className={
                  isDark
                    ? "text-xs px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
                    : "text-xs px-2.5 py-1 rounded-lg bg-[#E2F4F0] hover:bg-[#98D8D0]/50 text-[#04222B] cursor-pointer"
                }
              >
                ✕
              </button>
            </div>

            <div className="space-y-2.5 text-xs sm:text-sm">
              <div className="flex justify-between gap-2">
                <span className="opacity-70 shrink-0">نام مراجع:</span>
                <strong className="min-w-0 break-words text-left">{selectedBooking.client_name}</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="opacity-70 shrink-0">شماره تماس:</span>
                <strong dir="ltr" className="min-w-0 break-words text-left">{selectedBooking.client_phone}</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="opacity-70 shrink-0">ایمیل:</span>
                <strong className="min-w-0 break-words text-left">
                  <bdi dir="ltr">{selectedBooking.client_email}</bdi>
                </strong>
              </div>
              {selectedBooking.client && (
                <div className="flex justify-between gap-2">
                  <span className="opacity-70 shrink-0">ثبت‌شده با حساب کاربری:</span>
                  <strong className="min-w-0 break-words text-left">
                    {selectedBooking.client.full_name} (<bdi dir="ltr">{selectedBooking.client.email}</bdi>)
                  </strong>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="opacity-70 shrink-0">خدمت:</span>
                <strong className="min-w-0 break-words text-left">
                  {getServiceTitleById(selectedBooking.service_id, selectedBooking.service_title)}
                </strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="opacity-70 shrink-0">زمان جلسه:</span>
                <strong className="min-w-0 break-words text-left">{formatDateTime(selectedBooking.start_time)}</strong>
              </div>
              <div className="flex justify-between items-center gap-2">
                <span className="opacity-70 shrink-0">وضعیت نوبت:</span>
                <div className="min-w-0">{renderBookingStatusBadge(selectedBooking.status, selectedBooking.start_time)}</div>
              </div>
              <div className="flex justify-between gap-2">
                <span className="opacity-70 shrink-0">وضعیت مالی:</span>
                {(() => {
                  const payMeta = getPaymentStatusMeta(selectedBooking);
                  return (
                    <strong
                      className={`min-w-0 break-words text-left ${
                        payMeta.tone === "emerald" || payMeta.tone === "neutral"
                          ? isDark
                            ? "text-emerald-400"
                            : "text-emerald-700"
                          : payMeta.tone === "amber"
                          ? isDark
                            ? "text-amber-400"
                            : "text-amber-700"
                          : isDark
                          ? "text-slate-300"
                          : "text-slate-700"
                      }`}
                    >
                      {payMeta.label}
                    </strong>
                  );
                })()}
              </div>
              {selectedBooking.tracking_code && (
                <div className="flex items-center justify-between gap-2">
                  <span className="opacity-70 shrink-0">کد پیگیری کارت‌به‌کارت:</span>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <strong
                      dir="ltr"
                      className={
                        isDark
                          ? "px-2 py-0.5 rounded-lg bg-white/10 text-[#98D8D0] text-xs font-mono truncate"
                          : "px-2 py-0.5 rounded-lg bg-[#E2F4F0] text-[#0A3D4A] text-xs font-mono truncate"
                      }
                    >
                      {selectedBooking.tracking_code}
                    </strong>
                    <button
                      type="button"
                      onClick={() => handleCopyTrackingCode(selectedBooking.tracking_code || "")}
                      className={
                        isDark
                          ? "px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-[#1D8B94]/30 hover:bg-[#1D8B94] text-[#98D8D0] hover:text-white cursor-pointer transition shrink-0"
                          : "px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-[#1D8B94]/15 hover:bg-[#1D8B94] text-[#1D8B94] hover:text-white cursor-pointer transition shrink-0"
                      }
                    >
                      {copiedTrackingCode ? "کپی شد ✓" : "کپی"}
                    </button>
                  </div>
                </div>
              )}
              {((selectedBooking.penalty_amount ?? 0) > 0 || (selectedBooking.refund_amount ?? 0) > 0) && (
                <div
                  className={
                    isDark
                      ? "p-3 rounded-2xl bg-amber-500/10 border border-amber-400/25 space-y-1.5 text-xs"
                      : "p-3 rounded-2xl bg-amber-50 border border-amber-300/60 space-y-1.5 text-xs"
                  }
                >
                  <div className="flex justify-between gap-2">
                    <span className="opacity-75">جریمه لغو:</span>
                    <strong className={isDark ? "text-rose-300" : "text-rose-700"}>
                      {formatPrice(selectedBooking.penalty_amount ?? 0)}
                    </strong>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="opacity-75">مبلغ قابل عودت به مراجع:</span>
                    <strong className={isDark ? "text-emerald-300" : "text-emerald-700"}>
                      {formatPrice(selectedBooking.refund_amount ?? 0)}
                    </strong>
                  </div>
                </div>
              )}
              {selectedBooking.cancel_reason && (
                <div className="flex justify-between gap-2 text-xs">
                  <span className="opacity-70 shrink-0">علت لغو:</span>
                  <strong className="min-w-0 break-words text-left">{selectedBooking.cancel_reason}</strong>
                </div>
              )}
              {selectedBooking.settlement_reference && (
                <div className="flex justify-between gap-2 text-xs">
                  <span className="opacity-70 shrink-0">کد مرجع تسویه/عودت:</span>
                  <strong dir="ltr" className={`font-mono ${isDark ? "text-emerald-400" : "text-emerald-700"}`}>
                    {selectedBooking.settlement_reference}
                  </strong>
                </div>
              )}
              {selectedBooking.notes && (
                <div className="pt-2">
                  <span className="opacity-70 block mb-1">توضیحات مراجع:</span>
                  <p
                    className={
                      isDark
                        ? "p-3 rounded-xl bg-white/5 text-xs leading-relaxed break-words"
                        : "p-3 rounded-xl bg-[#E2F4F0] text-xs leading-relaxed break-words"
                    }
                  >
                    {selectedBooking.notes}
                  </p>
                </div>
              )}
              <div className="pt-2 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="opacity-70">لینک جلسه آنلاین:</span>
                  {selectedBooking.meeting_link && (
                    <a
                      href={selectedBooking.meeting_link}
                      target="_blank"
                      rel="noreferrer"
                      className={
                        isDark
                          ? "text-[11px] text-[#4FB8B4] font-bold hover:underline shrink-0"
                          : "text-[11px] text-[#1D8B94] font-bold hover:underline shrink-0"
                      }
                    >
                      باز کردن لینک ↗
                    </a>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="url"
                    dir="ltr"
                    value={bookingMeetingLink}
                    onChange={(e) => {
                      setBookingMeetingLink(e.target.value);
                      if (modalError) setModalError("");
                      if (meetingLinkMessage) setMeetingLinkMessage("");
                    }}
                    placeholder="https://meet.google.com/..."
                    className={
                      isDark
                        ? "flex-1 min-w-0 px-3 py-2 rounded-xl border bg-white/5 border-white/15 text-base sm:text-xs text-white text-left focus:outline-none"
                        : "flex-1 min-w-0 px-3 py-2 rounded-xl border bg-[#F2F8F6] border-[#98D8D0] text-base sm:text-xs text-[#04222B] text-left focus:outline-none"
                    }
                  />
                  <button
                    type="button"
                    disabled={isSavingMeetingLink}
                    onClick={handleSaveBookingMeetingLink}
                    className="px-3 py-2 rounded-xl text-xs font-bold bg-[#1D8B94] hover:bg-[#4FB8B4] disabled:opacity-60 text-white cursor-pointer transition shrink-0"
                  >
                    {isSavingMeetingLink ? "..." : "ذخیره لینک"}
                  </button>
                </div>
                {meetingLinkMessage && (
                  <p
                    className={
                      isDark
                        ? "text-xs font-medium px-3 py-2 rounded-xl border bg-emerald-500/15 border-emerald-400/30 text-emerald-300"
                        : "text-xs font-medium px-3 py-2 rounded-xl border bg-emerald-50 border-emerald-300 text-emerald-800"
                    }
                  >
                    {meetingLinkMessage}
                  </p>
                )}
                {modalError && (
                  <p
                    className={
                      isDark
                        ? "text-xs font-medium px-3 py-2 rounded-xl border bg-rose-500/15 border-rose-400/30 text-rose-300"
                        : "text-xs font-medium px-3 py-2 rounded-xl border bg-rose-50 border-rose-300 text-rose-700"
                    }
                  >
                    {modalError}
                  </p>
                )}
              </div>
            </div>

            <div className="pt-3 flex flex-wrap items-center justify-end gap-2">
              {selectedBooking.status !== "cancelled" && (
                <>
                  <a
                    href={`${getApiV1Base()}/bookings/${selectedBooking.id}/calendar.ics`}
                    className={
                      isDark
                        ? "px-3 py-2 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/20 text-[#98D8D0] transition"
                        : "px-3 py-2 rounded-xl text-xs font-semibold bg-[#E2F4F0] hover:bg-[#98D8D0]/60 text-[#0A3D4A] transition"
                    }
                  >
                    📅 ذخیره در تقویم
                  </a>
                  <a
                    href={buildGoogleCalendarUrl(selectedBooking)}
                    target="_blank"
                    rel="noreferrer"
                    className={
                      isDark
                        ? "px-3 py-2 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/20 text-[#98D8D0] transition"
                        : "px-3 py-2 rounded-xl text-xs font-semibold bg-[#E2F4F0] hover:bg-[#98D8D0]/60 text-[#0A3D4A] transition"
                    }
                  >
                    تقویم گوگل ↗
                  </a>
                </>
              )}
              {selectedBooking.status === "confirmed" &&
                selectedBooking.payment_status !== "PENDING" &&
                isPastBookingTime(selectedBooking.start_time) && (
                  <button
                    type="button"
                    disabled={busyBookingId === selectedBooking.id}
                    onClick={() => handleMarkCompleted(selectedBooking.id)}
                    className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                  >
                    ثبت انجام جلسه ✓
                  </button>
                )}
              {selectedBooking.status === "confirmed" && !isPastBookingTime(selectedBooking.start_time) && (
                <button
                  type="button"
                  onClick={() => {
                    const target = selectedBooking;
                    setSelectedBooking(null);
                    setModalError("");
                    setMeetingLinkMessage("");
                    setBookingToCancel({ booking: target, mode: "host" });
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-rose-500 text-white cursor-pointer"
                >
                  لغو این رزرو
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setSelectedBooking(null);
                  setModalError("");
                  setMeetingLinkMessage("");
                }}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#1D8B94] text-white cursor-pointer"
              >
                بستن
              </button>
            </div>
          </div>
        </div>
      )}

      {/* مودال تایید لغو نوبت */}
      {bookingToCancel && (
        <div
          onClick={() => {
            if (!isCancellingBooking) {
              setBookingToCancel(null);
              setModalError("");
            }
          }}
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className={
              isDark
                ? "max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 rounded-3xl border bg-[#04222B] border-white/20 space-y-4 shadow-2xl text-right"
                : "max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 rounded-3xl border bg-white border-[#98D8D0] space-y-4 shadow-2xl text-right"
            }
          >
            <div className="flex items-center gap-3">
              <div
                className={
                  isDark
                    ? "w-10 h-10 rounded-2xl bg-rose-500/15 text-rose-400 flex items-center justify-center shrink-0"
                    : "w-10 h-10 rounded-2xl bg-rose-500/10 text-rose-600 flex items-center justify-center shrink-0"
                }
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
                </svg>
              </div>
              <div>
                <h3 className={isDark ? "text-base font-bold text-rose-400" : "text-base font-bold text-rose-700"}>
                  تایید لغو نوبت
                </h3>
                <p className="text-xs opacity-75">آیا از لغو این نوبت اطمینان دارید؟</p>
              </div>
            </div>

            <div
              className={
                isDark
                  ? "p-3.5 rounded-2xl bg-white/5 border border-white/10 text-xs space-y-1.5"
                  : "p-3.5 rounded-2xl bg-[#F2F8F6] border border-[#98D8D0]/40 text-xs space-y-1.5"
              }
            >
              <div className="flex justify-between gap-2">
                <span className="opacity-70 shrink-0">خدمت:</span>
                <strong className="min-w-0 break-words text-left">
                  {getServiceTitleById(
                    bookingToCancel.booking.service_id,
                    bookingToCancel.booking.service_title
                  )}
                </strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="opacity-70 shrink-0">زمان جلسه:</span>
                <strong className="min-w-0 break-words text-left">{formatDateTime(bookingToCancel.booking.start_time)}</strong>
              </div>
              {bookingToCancel.mode === "client" && bookingToCancel.booking.host_name && (
                <div className="flex justify-between gap-2">
                  <span className="opacity-70 shrink-0">مشاور:</span>
                  <strong className="min-w-0 break-words text-left">{bookingToCancel.booking.host_name}</strong>
                </div>
              )}
              {bookingToCancel.mode === "host" && (
                <div className="flex justify-between gap-2">
                  <span className="opacity-70 shrink-0">مراجع:</span>
                  <strong className="min-w-0 break-words text-left">{bookingToCancel.booking.client_name}</strong>
                </div>
              )}
            </div>

            {(() => {
              const fin = calculateCancellationFinancials(
                bookingToCancel.booking,
                bookingToCancel.mode
              );
              if (!fin.isPaid) return null;
              return (
                <div
                  className={
                    isDark
                      ? "p-3.5 rounded-2xl bg-amber-500/10 border border-amber-400/25 text-xs space-y-1.5"
                      : "p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs space-y-1.5"
                  }
                >
                  <div className={`font-bold ${isDark ? "text-amber-400" : "text-amber-700"}`}>
                    محاسبه مالی و جریمه لغو (تسویه از حساب واسط):
                  </div>
                  <div className="flex justify-between">
                    <span className="opacity-75">مبلغ واریز‌شده (امانت):</span>
                    <strong>{formatPrice(fin.totalAmount)}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="opacity-75">
                      {bookingToCancel.mode === "host"
                        ? "جریمه لغو (لغو توسط متخصص):"
                        : fin.isGraceFree
                        ? "جریمه لغو (مهلت ۶ ساعته پس از رزرو - ۰٪):"
                        : fin.hoursRemaining >= 24
                        ? "جریمه لغو (بیش از ۲۴ ساعت تا جلسه - ۱۰٪):"
                        : "جریمه لغو (کمتر از ۲۴ ساعت تا جلسه - ۲۵٪):"}
                    </span>
                    <strong
                      className={
                        fin.penaltyAmount === 0
                          ? isDark
                            ? "text-emerald-400"
                            : "text-emerald-700"
                          : isDark
                          ? "text-rose-400"
                          : "text-rose-700"
                      }
                    >
                      {fin.penaltyAmount === 0 ? "بدون جریمه" : formatPrice(fin.penaltyAmount)}
                    </strong>
                  </div>
                  <div className="flex justify-between pt-1.5 border-t border-current/10">
                    <span className="opacity-85 font-semibold">مبلغ قابل عودت به کارت مراجع:</span>
                    <strong className={isDark ? "text-emerald-400" : "text-emerald-700"}>
                      {formatPrice(fin.refundAmount)}
                    </strong>
                  </div>
                </div>
              );
            })()}

            <div className="space-y-2.5 text-right">
              <div>
                <label className="block text-xs font-semibold mb-1">علت لغو (اختیاری)</label>
                <input
                  type="text"
                  value={cancelReasonInput}
                  onChange={(e) => setCancelReasonInput(e.target.value)}
                  placeholder="مثلاً: تغییر برنامه کاری"
                  className={
                    isDark
                      ? "w-full px-3 py-2 rounded-xl border bg-white/5 border-white/15 text-xs text-white focus:outline-none"
                      : "w-full px-3 py-2 rounded-xl border bg-[#F2F8F6] border-[#98D8D0] text-xs text-[#04222B] focus:outline-none"
                  }
                />
              </div>
              {bookingToCancel.mode === "client" &&
                calculateCancellationFinancials(bookingToCancel.booking, "client").isPaid && (
                  <div>
                    <label className="block text-xs font-semibold mb-1">
                      شماره کارت ۱۶ رقمی جهت عودت وجه (اختیاری)
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      inputMode="numeric"
                      value={cancelRefundCardInput}
                      onChange={(e) => setCancelRefundCardInput(e.target.value)}
                      placeholder="6037-9975-XXXX-XXXX"
                      className={
                        isDark
                          ? "w-full px-3 py-2 rounded-xl border bg-white/5 border-white/15 text-xs text-white text-left font-mono focus:outline-none"
                          : "w-full px-3 py-2 rounded-xl border bg-[#F2F8F6] border-[#98D8D0] text-xs text-[#04222B] text-left font-mono focus:outline-none"
                      }
                    />
                  </div>
                )}
            </div>

            <p className="text-[11px] opacity-75 leading-relaxed">
              با تایید لغو، نوبت بلافاصله لغو شده و بازه زمانی دوباره آزاد می‌شود. برای نوبت‌های پرداخت‌شده، مبلغ قابل عودت از حساب واسط در صف بازگشت به کارت مراجع قرار می‌گیرد.
            </p>

            {modalError && (
              <p
                className={
                  isDark
                    ? "text-xs font-medium px-3 py-2 rounded-xl border bg-rose-500/15 border-rose-400/30 text-rose-300"
                    : "text-xs font-medium px-3 py-2 rounded-xl border bg-rose-50 border-rose-300 text-rose-700"
                }
              >
                {modalError}
              </p>
            )}

            <div className="pt-2 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isCancellingBooking}
                onClick={() => {
                  setBookingToCancel(null);
                  setCancelReasonInput("");
                  setCancelRefundCardInput("");
                  setModalError("");
                }}
                className={
                  isDark
                    ? "px-4 py-2 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/15 text-[#E2F4F0] cursor-pointer transition"
                    : "px-4 py-2 rounded-xl text-xs font-semibold bg-[#E2F4F0] hover:bg-[#98D8D0]/40 text-[#04222B] cursor-pointer transition"
                }
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={isCancellingBooking}
                onClick={handleConfirmCancelBooking}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-rose-500 hover:bg-rose-600 disabled:opacity-60 text-white cursor-pointer transition"
              >
                {isCancellingBooking ? "در حال لغو..." : "بله، لغو شود"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* مودال تایید حذف خدمت یا بازه زمانی */}
      {itemToDelete && (
        <div
          onClick={() => {
            if (!isDeletingItem) {
              setItemToDelete(null);
              setModalError("");
            }
          }}
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className={
              isDark
                ? "max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 rounded-3xl border bg-[#04222B] border-white/20 space-y-4 shadow-2xl text-right"
                : "max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 rounded-3xl border bg-white border-[#98D8D0] space-y-4 shadow-2xl text-right"
            }
          >
            <div className="flex items-center gap-3">
              <div
                className={
                  isDark
                    ? "w-10 h-10 rounded-2xl bg-rose-500/15 text-rose-400 flex items-center justify-center shrink-0"
                    : "w-10 h-10 rounded-2xl bg-rose-500/10 text-rose-600 flex items-center justify-center shrink-0"
                }
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
                </svg>
              </div>
              <div>
                <h3 className={isDark ? "text-base font-bold text-rose-400" : "text-base font-bold text-rose-700"}>
                  {itemToDelete.type === "service" ? "تایید حذف خدمت" : "تایید حذف بازه زمانی"}
                </h3>
                <p className="text-xs opacity-75">
                  {itemToDelete.type === "service"
                    ? "آیا از حذف این خدمت اطمینان دارید؟"
                    : "آیا از حذف این بازه زمانی اطمینان دارید؟"}
                </p>
              </div>
            </div>

            <div
              className={
                isDark
                  ? "p-3.5 rounded-2xl bg-white/5 border border-white/10 text-xs space-y-1.5"
                  : "p-3.5 rounded-2xl bg-[#F2F8F6] border border-[#98D8D0]/40 text-xs space-y-1.5"
              }
            >
              {itemToDelete.type === "service" ? (
                <>
                  <div className="flex justify-between gap-2">
                    <span className="opacity-70 shrink-0">عنوان خدمت:</span>
                    <strong className="min-w-0 break-words text-left">{itemToDelete.service.title}</strong>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="opacity-70 shrink-0">مدت و تعرفه:</span>
                    <strong className="min-w-0 break-words text-left">
                      {formatPersianNumber(itemToDelete.service.duration_minutes)} دقیقه •{" "}
                      {formatPrice(itemToDelete.service.price)}
                    </strong>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex justify-between gap-2">
                    <span className="opacity-70 shrink-0">خدمت:</span>
                    <strong className="min-w-0 break-words text-left">
                      {getServiceTitleById(
                        itemToDelete.slot.service_id,
                        itemToDelete.slot.service?.title
                      )}
                    </strong>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="opacity-70 shrink-0">زمان:</span>
                    <strong className="min-w-0 break-words text-left">{formatDateTime(itemToDelete.slot.start_time)}</strong>
                  </div>
                </>
              )}
            </div>

            {modalError && (
              <p
                className={
                  isDark
                    ? "text-xs font-medium px-3 py-2 rounded-xl border bg-rose-500/15 border-rose-400/30 text-rose-300"
                    : "text-xs font-medium px-3 py-2 rounded-xl border bg-rose-50 border-rose-300 text-rose-700"
                }
              >
                {modalError}
              </p>
            )}

            <div className="pt-2 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isDeletingItem}
                onClick={() => {
                  setItemToDelete(null);
                  setModalError("");
                }}
                className={
                  isDark
                    ? "px-4 py-2 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/15 text-[#E2F4F0] cursor-pointer transition"
                    : "px-4 py-2 rounded-xl text-xs font-semibold bg-[#E2F4F0] hover:bg-[#98D8D0]/40 text-[#04222B] cursor-pointer transition"
                }
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={isDeletingItem}
                onClick={handleConfirmDeleteItem}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-rose-500 hover:bg-rose-600 disabled:opacity-60 text-white cursor-pointer transition"
              >
                {isDeletingItem ? "در حال حذف..." : "بله، حذف شود"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* مودال تایید حذف نوبت از تاریخچه */}
      {historyToDelete && (
        <div
          onClick={() => {
            if (!isDeletingHistory) {
              setHistoryToDelete(null);
              setModalError("");
            }
          }}
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className={
              isDark
                ? "max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 rounded-3xl border bg-[#04222B] border-white/20 space-y-4 shadow-2xl text-right"
                : "max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 rounded-3xl border bg-white border-[#98D8D0] space-y-4 shadow-2xl text-right"
            }
          >
            <div className="flex items-center gap-3">
              <div
                className={
                  isDark
                    ? "w-10 h-10 rounded-2xl bg-rose-500/15 text-rose-400 flex items-center justify-center shrink-0"
                    : "w-10 h-10 rounded-2xl bg-rose-500/10 text-rose-600 flex items-center justify-center shrink-0"
                }
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
                </svg>
              </div>
              <div>
                <h3 className={isDark ? "text-base font-bold text-rose-400" : "text-base font-bold text-rose-700"}>
                  حذف نوبت از تاریخچه
                </h3>
                <p className="text-xs opacity-75">آیا از حذف این نوبت از تاریخچه اطمینان دارید؟</p>
              </div>
            </div>

            <div
              className={
                isDark
                  ? "p-3.5 rounded-2xl bg-white/5 border border-white/10 text-xs space-y-1.5"
                  : "p-3.5 rounded-2xl bg-[#F2F8F6] border border-[#98D8D0]/40 text-xs space-y-1.5"
              }
            >
              <div className="flex justify-between gap-2">
                <span className="opacity-70 shrink-0">خدمت:</span>
                <strong className="min-w-0 break-words text-left">
                  {getServiceTitleById(
                    historyToDelete.booking.service_id,
                    historyToDelete.booking.service_title
                  )}
                </strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="opacity-70 shrink-0">زمان جلسه:</span>
                <strong className="min-w-0 break-words text-left">{formatDateTime(historyToDelete.booking.start_time)}</strong>
              </div>
              {historyToDelete.mode === "client" && historyToDelete.booking.host_name && (
                <div className="flex justify-between gap-2">
                  <span className="opacity-70 shrink-0">مشاور:</span>
                  <strong className="min-w-0 break-words text-left">{historyToDelete.booking.host_name}</strong>
                </div>
              )}
              {historyToDelete.mode === "host" && (
                <div className="flex justify-between gap-2">
                  <span className="opacity-70 shrink-0">مراجع:</span>
                  <strong className="min-w-0 break-words text-left">{historyToDelete.booking.client_name}</strong>
                </div>
              )}
            </div>

            <p className="text-[11px] opacity-75 leading-relaxed">
              این نوبت تنها از تاریخچه نمایش داده‌شده در پنل شما حذف می‌شود.
            </p>

            {modalError && (
              <p
                className={
                  isDark
                    ? "text-xs font-medium px-3 py-2 rounded-xl border bg-rose-500/15 border-rose-400/30 text-rose-300"
                    : "text-xs font-medium px-3 py-2 rounded-xl border bg-rose-50 border-rose-300 text-rose-700"
                }
              >
                {modalError}
              </p>
            )}

            <div className="pt-2 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isDeletingHistory}
                onClick={() => {
                  setHistoryToDelete(null);
                  setModalError("");
                }}
                className={
                  isDark
                    ? "px-4 py-2 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/15 text-[#E2F4F0] cursor-pointer transition"
                    : "px-4 py-2 rounded-xl text-xs font-semibold bg-[#E2F4F0] hover:bg-[#98D8D0]/40 text-[#04222B] cursor-pointer transition"
                }
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={isDeletingHistory}
                onClick={handleConfirmDeleteHistory}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-rose-500 hover:bg-rose-600 disabled:opacity-60 text-white cursor-pointer transition"
              >
                {isDeletingHistory ? "در حال حذف..." : "بله، حذف شود"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* مودال پرداخت کارت‌به‌کارت و ثبت کد پیگیری در داشبورد */}
      {bookingToPay && (
        <div
          onClick={() => {
            if (busyBookingId !== bookingToPay.id) {
              setBookingToPay(null);
              setModalError("");
            }
          }}
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            role="dialog"
            aria-modal="true"
            onSubmit={handleSubmitDashboardCardPayment}
            onClick={(e) => e.stopPropagation()}
            className={
              isDark
                ? "max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 rounded-3xl border bg-[#04222B] border-white/20 space-y-4 shadow-2xl text-right"
                : "max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 rounded-3xl border bg-white border-[#98D8D0] space-y-4 shadow-2xl text-right"
            }
          >
            <div className="flex items-center justify-between border-b pb-3 border-current/10">
              <div>
                <h3 className="text-base font-extrabold">پرداخت کارت‌به‌کارت (حساب واسط)</h3>
                <p className="text-[11px] opacity-70 mt-0.5">
                  مبلغ تا زمان برگزاری جلسه نزد پلتفرم امانت می‌ماند
                </p>
              </div>
              <span
                className={
                  isDark
                    ? "text-[11px] px-2.5 py-1 rounded-full bg-[#1D8B94]/25 text-[#98D8D0] font-bold"
                    : "text-[11px] px-2.5 py-1 rounded-full bg-[#1D8B94]/10 text-[#1D8B94] font-bold"
                }
              >
                حساب واسط
              </span>
            </div>

            <div
              className={
                isDark
                  ? "p-4 rounded-2xl bg-[#1D8B94]/20 border border-[#4FB8B4]/35 space-y-2.5"
                  : "p-4 rounded-2xl bg-[#E2F4F0] border border-[#1D8B94]/30 space-y-2.5"
              }
            >
              <div className="flex items-center justify-between text-[11px] opacity-80">
                <span>شماره کارت جهت واریز:</span>
                <span>{platformCardHolder}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span
                  dir="ltr"
                  className={
                    isDark
                      ? "font-mono text-base sm:text-lg font-extrabold tracking-wider text-white"
                      : "font-mono text-base sm:text-lg font-extrabold tracking-wider text-[#04222B]"
                  }
                >
                  {platformCardNumber}
                </span>
                <button
                  type="button"
                  onClick={handleCopyDashboardCardNumber}
                  className="px-3 py-1.5 rounded-xl text-[11px] font-bold bg-[#1D8B94] hover:bg-[#4FB8B4] text-white cursor-pointer transition shrink-0"
                >
                  {isDashboardCardCopied ? "کپی شد ✓" : "کپی کارت"}
                </button>
              </div>
            </div>

            <div
              className={
                isDark
                  ? "p-3.5 rounded-2xl bg-white/5 border border-white/10 text-xs space-y-2"
                  : "p-3.5 rounded-2xl bg-[#F2F8F6] border border-[#98D8D0]/40 text-xs space-y-2"
              }
            >
              <div className="flex justify-between gap-2">
                <span className="opacity-70 shrink-0">کد رزرو:</span>
                <strong dir="ltr">SP-{bookingToPay.id}</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="opacity-70 shrink-0">مشاور:</span>
                <strong className="min-w-0 break-words text-left">{bookingToPay.host_name || "مشاور"}</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="opacity-70 shrink-0">خدمت:</span>
                <strong className="min-w-0 break-words text-left">
                  {getServiceTitleById(bookingToPay.service_id, bookingToPay.service_title)}
                </strong>
              </div>
              <div className="flex justify-between gap-2 pt-2 border-t border-current/10">
                <span className="opacity-70 shrink-0">مبلغ قابل واریز:</span>
                <strong className={isDark ? "text-sm text-[#4FB8B4]" : "text-sm text-[#1D8B94]"}>
                  {formatPrice(getServicePriceById(bookingToPay.service_id, bookingToPay.price))}
                </strong>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1.5">
                  ۴ رقم آخر کارت مبدا *
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  dir="ltr"
                  value={dashboardPayerCardLast4}
                  onChange={(e) => {
                    setModalError("");
                    setDashboardPayerCardLast4(
                      toEnglishDigits(e.target.value).replace(/\D/g, "").slice(0, 4)
                    );
                  }}
                  placeholder="مثلاً: 7411"
                  className={
                    isDark
                      ? "w-full px-4 py-2.5 rounded-xl border bg-white/5 border-white/15 text-base sm:text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-[#4FB8B4] text-center font-mono tracking-[0.25em]"
                      : "w-full px-4 py-2.5 rounded-xl border bg-white border-[#98D8D0]/60 text-base sm:text-sm text-[#04222B] placeholder:text-[#04222B]/35 focus:outline-none focus:border-[#1D8B94] text-center font-mono tracking-[0.25em]"
                  }
                />
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1.5">
                  کد پیگیری بانکی *
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={dashboardTrackingCode}
                  onChange={(e) => {
                    setModalError("");
                    setDashboardTrackingCode(e.target.value.replace(/[^0-9۰-۹٠-٩a-zA-Z\-]/g, ""));
                  }}
                  placeholder="مثلاً: 48291045"
                  className={
                    isDark
                      ? "w-full px-4 py-2.5 rounded-xl border bg-white/5 border-white/15 text-base sm:text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-[#4FB8B4] text-left font-mono"
                      : "w-full px-4 py-2.5 rounded-xl border bg-white border-[#98D8D0]/60 text-base sm:text-sm text-[#04222B] placeholder:text-[#04222B]/35 focus:outline-none focus:border-[#1D8B94] text-left font-mono"
                  }
                />
              </div>
            </div>

            <p className="text-[11px] opacity-75 leading-relaxed">
              قانون لغو: تا ۶ ساعت پس از رزرو رایگان است (مشروط به باقی‌ماندن بیش از ۲۴ ساعت تا جلسه)؛ پس از آن تا ۲۴ ساعت قبل ۱۰٪ و کمتر از ۲۴ ساعت ۲۵٪ جریمه کسر می‌شود.
            </p>

            {modalError && (
              <p
                className={
                  isDark
                    ? "text-xs font-medium px-3 py-2 rounded-xl border bg-rose-500/15 border-rose-400/30 text-rose-300"
                    : "text-xs font-medium px-3 py-2 rounded-xl border bg-rose-50 border-rose-300 text-rose-700"
                }
              >
                {modalError}
              </p>
            )}

            <div className="flex flex-col sm:flex-row items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={busyBookingId === bookingToPay.id}
                onClick={() => {
                  setBookingToPay(null);
                  setModalError("");
                }}
                className={
                  isDark
                    ? "w-full sm:w-auto px-4 py-2.5 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/15 text-[#E2F4F0] cursor-pointer transition"
                    : "w-full sm:w-auto px-4 py-2.5 rounded-xl text-xs font-semibold bg-[#E2F4F0] hover:bg-[#98D8D0]/40 text-[#04222B] cursor-pointer transition"
                }
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={busyBookingId === bookingToPay.id}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white cursor-pointer transition shadow-md"
              >
                {busyBookingId === bookingToPay.id ? "در حال ثبت واریز..." : "ثبت کد پیگیری و تایید پرداخت ✓"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* مودال ثبت امتیاز و نظر */}
      {bookingToReview && (
        <div
          onClick={() => {
            if (!isSubmittingReview) {
              setBookingToReview(null);
              setModalError("");
            }
          }}
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            role="dialog"
            aria-modal="true"
            onSubmit={handleSubmitReview}
            onClick={(e) => e.stopPropagation()}
            className={
              isDark
                ? "max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 rounded-3xl border bg-[#04222B] border-white/20 space-y-4 shadow-2xl text-right"
                : "max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 rounded-3xl border bg-white border-[#98D8D0] space-y-4 shadow-2xl text-right"
            }
          >
            <div>
              <h3 className="text-base font-bold">ثبت امتیاز و نظر</h3>
              <p className="text-xs opacity-75 mt-0.5">
                تجربه خود از جلسه با {bookingToReview.host_name || "مشاور"} را ثبت کنید.
              </p>
            </div>

            <div className="flex items-center justify-center gap-2 py-2">
              {[1, 2, 3, 4, 5].map((star) => {
                const active = star <= reviewRating;
                return (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setReviewRating(star)}
                    className={`p-1 cursor-pointer transition ${active ? "scale-110" : "opacity-70 hover:opacity-100"}`}
                  >
                    <svg
                      className="w-8 h-8"
                      viewBox="0 0 24 24"
                      fill={active ? "#fbbf24" : "none"}
                      stroke={active ? "#d97706" : isDark ? "#94a3b8" : "#64748b"}
                      strokeWidth="1.8"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M11.48 3.499a.562.562 0 011.04 0l2.125 5.111a.563.563 0 00.475.345l5.518.442c.499.04.701.663.321.988l-4.204 3.602a.563.563 0 00-.182.557l1.285 5.385a.562.562 0 01-.84.61l-4.725-2.885a.563.563 0 00-.586 0L6.982 20.54a.562.562 0 01-.84-.61l1.285-5.386a.562.562 0 00-.182-.557l-4.204-3.602a.563.563 0 01.321-.988l5.518-.442a.563.563 0 00.475-.345L11.48 3.5z"
                      />
                    </svg>
                  </button>
                );
              })}
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1.5">نظر شما (اختیاری)</label>
              <textarea
                rows={3}
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
                placeholder="کیفیت جلسه و راهنمایی مشاور چطور بود؟"
                className={
                  isDark
                    ? "w-full px-3.5 py-2.5 rounded-xl border bg-white/5 border-white/15 text-base sm:text-xs text-white focus:outline-none"
                    : "w-full px-3.5 py-2.5 rounded-xl border bg-[#F2F8F6] border-[#98D8D0] text-base sm:text-xs text-[#04222B] focus:outline-none"
                }
              />
            </div>

            {modalError && (
              <p
                className={
                  isDark
                    ? "text-xs font-medium px-3 py-2 rounded-xl border bg-rose-500/15 border-rose-400/30 text-rose-300"
                    : "text-xs font-medium px-3 py-2 rounded-xl border bg-rose-50 border-rose-300 text-rose-700"
                }
              >
                {modalError}
              </p>
            )}

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isSubmittingReview}
                onClick={() => {
                  setBookingToReview(null);
                  setModalError("");
                }}
                className={
                  isDark
                    ? "px-4 py-2 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/15 text-[#E2F4F0] cursor-pointer transition"
                    : "px-4 py-2 rounded-xl text-xs font-semibold bg-[#E2F4F0] hover:bg-[#98D8D0]/40 text-[#04222B] cursor-pointer transition"
                }
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={isSubmittingReview}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-[#1D8B94] hover:bg-[#4FB8B4] disabled:opacity-60 text-white cursor-pointer transition"
              >
                {isSubmittingReview ? "در حال ثبت..." : "ثبت امتیاز ✓"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* مودال تاریخچه جلسات مشتری (CRM) */}
      {selectedCustomer && (
        <div
          onClick={() => setSelectedCustomer(null)}
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className={
              isDark
                ? "max-w-lg w-full max-h-[85vh] overflow-y-auto p-5 rounded-3xl border bg-[#04222B] border-white/20 space-y-4 shadow-2xl text-right"
                : "max-w-lg w-full max-h-[85vh] overflow-y-auto p-5 rounded-3xl border bg-white border-[#98D8D0] space-y-4 shadow-2xl text-right"
            }
          >
            <div className="flex items-center justify-between gap-2 border-b border-current/10 pb-3">
              <div>
                <h3 className="font-extrabold text-base">{selectedCustomer.client_name}</h3>
                <p className="text-[11px] opacity-75" dir="ltr">
                  {selectedCustomer.client_email} · {selectedCustomer.client_phone}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCustomer(null)}
                className={
                  isDark
                    ? "px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs cursor-pointer"
                    : "px-2.5 py-1 rounded-lg bg-[#E2F4F0] hover:bg-[#98D8D0]/50 text-[#04222B] text-xs cursor-pointer"
                }
              >
                ✕
              </button>
            </div>
            <div className="space-y-2.5">
              {bookings
                .filter(
                  (b) =>
                    (b.client_email || b.client_phone || b.client_name || String(b.id))
                      .trim()
                      .toLowerCase() === selectedCustomer.key
                )
                .map((b) => (
                  <div
                    key={b.id}
                    className={
                      isDark
                        ? "p-3 rounded-2xl bg-white/5 border border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs"
                        : "p-3 rounded-2xl bg-[#F2F8F6] border border-[#98D8D0]/40 flex flex-wrap items-center justify-between gap-2 text-xs"
                    }
                  >
                    <div>
                      <div className="font-bold">
                        {getServiceTitleById(b.service_id, b.service_title)}{" "}
                        <span dir="ltr" className="font-mono text-[10px] opacity-65">
                          (SP-{b.id})
                        </span>
                      </div>
                      <div className="text-[11px] opacity-75 mt-0.5">{formatDateTime(b.start_time)}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      {renderBookingStatusBadge(b.status, b.start_time)}
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCustomer(null);
                          openBookingDetails(b);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[#1D8B94] text-white text-[11px] font-bold cursor-pointer"
                      >
                        جزئیات
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* مودال جابه‌جایی زمان نوبت (Reschedule) */}
      {rescheduleTarget && (
        <div
          onClick={() => {
            if (!isRescheduling) {
              setRescheduleTarget(null);
              setModalError("");
            }
          }}
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className={
              isDark
                ? "max-w-md w-full max-h-[85vh] overflow-y-auto p-5 rounded-3xl border bg-[#04222B] border-white/20 space-y-4 shadow-2xl text-right"
                : "max-w-md w-full max-h-[85vh] overflow-y-auto p-5 rounded-3xl border bg-white border-[#98D8D0] space-y-4 shadow-2xl text-right"
            }
          >
            <h3 className="font-extrabold text-base">
              جابه‌جایی زمان نوبت <span dir="ltr" className="font-mono text-xs opacity-75">(SP-{rescheduleTarget.booking.id})</span>
            </h3>
            <p className="text-xs opacity-80">
              یکی از بازه‌های زمانی آزاد زیر را برای همین خدمت انتخاب کنید (بدون نیاز به لغو یا پرداخت مجدد):
            </p>

            {isLoadingRescheduleSlots ? (
              <p className="text-xs opacity-70 py-4 text-center">در حال دریافت بازه‌های آزاد...</p>
            ) : rescheduleSlots.length === 0 ? (
              <p className={`text-xs py-4 text-center ${isDark ? "text-amber-400" : "text-amber-700"}`}>
                در حال حاضر بازه آزاد دیگری برای این خدمت تعریف نشده است.
              </p>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {rescheduleSlots.map((sl) => (
                  <button
                    key={sl.id}
                    type="button"
                    onClick={() => setSelectedNewSlotId(sl.id)}
                    className={
                      selectedNewSlotId === sl.id
                        ? "w-full text-right px-3.5 py-2.5 rounded-xl border-2 border-[#4FB8B4] bg-[#1D8B94]/25 text-xs font-bold cursor-pointer"
                        : isDark
                        ? "w-full text-right px-3.5 py-2.5 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs cursor-pointer"
                        : "w-full text-right px-3.5 py-2.5 rounded-xl border border-[#98D8D0]/60 bg-[#F2F8F6] hover:bg-[#E2F4F0] text-xs cursor-pointer"
                    }
                  >
                    {formatDateTime(sl.start_time)}
                  </button>
                ))}
              </div>
            )}

            {modalError && (
              <p className={`text-xs font-semibold ${isDark ? "text-rose-400" : "text-rose-700"}`}>
                {modalError}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isRescheduling}
                onClick={() => {
                  setRescheduleTarget(null);
                  setModalError("");
                }}
                className={
                  isDark
                    ? "px-4 py-2 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/20 cursor-pointer"
                    : "px-4 py-2 rounded-xl text-xs font-semibold bg-[#E2F4F0] hover:bg-[#98D8D0]/50 text-[#04222B] cursor-pointer"
                }
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={isRescheduling || !selectedNewSlotId}
                onClick={handleConfirmReschedule}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-[#1D8B94] hover:bg-[#4FB8B4] disabled:opacity-50 text-white cursor-pointer"
              >
                {isRescheduling ? "در حال جابه‌جایی..." : "تایید زمان جدید ✓"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* نوتیفیکیشن Toast شناور گوشه صفحه */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 left-5 z-[60] max-w-[calc(100vw-2.5rem)] px-4 py-3 rounded-2xl border shadow-2xl backdrop-blur-xl flex items-center gap-3 text-xs font-semibold transition ${
            toast.tone === "error"
              ? isDark
                ? "bg-rose-950/90 border-rose-400/40 text-rose-200"
                : "bg-rose-50/95 border-rose-300 text-rose-800"
              : toast.tone === "info"
              ? isDark
                ? "bg-[#04222B]/95 border-[#4FB8B4]/45 text-[#E2F4F0]"
                : "bg-white/95 border-[#1D8B94]/40 text-[#04222B]"
              : isDark
              ? "bg-emerald-950/90 border-emerald-400/40 text-emerald-200"
              : "bg-emerald-50/95 border-emerald-300 text-emerald-800"
          }`}
        >
          <span className="leading-relaxed">{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="بستن پیام"
            className="px-1.5 py-0.5 rounded-lg hover:bg-black/15 cursor-pointer shrink-0 opacity-75 hover:opacity-100"
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
}
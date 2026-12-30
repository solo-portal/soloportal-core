"use client";

import { useState, useLayoutEffect, useEffect, useCallback, useMemo, useRef } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { apiRequest, ApiError, getApiV1Base, getCachedUser, setCachedUser } from "@/lib/api";

const toEnglishDigits = (val: string) =>
  val
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_REGEX = /^(\+98|98|0)?9\d{9}$/;

// اطلاعات حساب واسط پلتفرم جهت واریز کارت‌به‌کارت (قابل تنظیم از متغیرهای محیطی)
const PLATFORM_CARD_NUMBER =
  process.env.NEXT_PUBLIC_PLATFORM_CARD_NUMBER || "6037-6976-4456-7411";
const PLATFORM_CARD_HOLDER =
  process.env.NEXT_PUBLIC_PLATFORM_CARD_HOLDER || "حساب واسط پلتفرم سولوپورتال";

interface FreelancerProfile {
  id: number;
  full_name: string;
  email?: string;
  slug: string;
  headline?: string | null;
  bio?: string | null;
  avatar_url?: string | null;
  province?: string | null;
  city?: string | null;
  education?: string | null;
  experience_years?: number | null;
  is_email_verified?: boolean;
}

interface ReviewItem {
  id: number;
  client_name: string;
  rating: number;
  comment?: string | null;
  created_at: string;
}

interface ReviewSummary {
  average_rating: number;
  total_reviews: number;
  items: ReviewItem[];
}

interface ServiceOption {
  id: number;
  title: string;
  duration_minutes: number;
  description: string;
  price: number;
  meeting_link?: string | null;
}

interface TimeSlotOption {
  id: number;
  service_id: number;
  start_time: string;
  end_time: string;
  is_booked: boolean;
}

interface BookingResponse {
  id: number;
  status: string;
  meeting_link?: string | null;
  payment_status?: string;
  expires_at?: string | null;
  price_snapshot?: number;
}

export default function DynamicBookingPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const isPreviewMode = searchParams.get("preview") === "1";
  const slug = typeof params?.slug === "string" ? params.slug : "";

  // پیش‌فرض روی حالت روشن (Light Mode)
  const [isDark, setIsDark] = useState<boolean>(false);
  const [isMounted, setIsMounted] = useState<boolean>(false);

  // اطلاعات فریلنسر و خدمات از بک‌اند
  const [freelancer, setFreelancer] = useState<FreelancerProfile | null>(null);
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [allOpenSlots, setAllOpenSlots] = useState<TimeSlotOption[]>([]);
  const [slots, setSlots] = useState<TimeSlotOption[]>([]);
  const [isLoadingPage, setIsLoadingPage] = useState<boolean>(true);
  const [isLoadingSlots, setIsLoadingSlots] = useState<boolean>(false);
  const [notFoundError, setNotFoundError] = useState<string>("");
  const [reviewsSummary, setReviewsSummary] = useState<ReviewSummary | null>(null);
  const [portalLinkCopied, setPortalLinkCopied] = useState<boolean>(false);
  const [bookingCodeCopied, setBookingCodeCopied] = useState<boolean>(false);

  // مراحل ویزارد: 1 = انتخاب خدمت | 2 = انتخاب زمان | 3 = مشخصات و تایید
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [selectedServiceId, setSelectedServiceId] = useState<number | null>(null);
  const [selectedSlotId, setSelectedSlotId] = useState<number | null>(null);
  const [selectedDayKey, setSelectedDayKey] = useState<string>("");

  // فیلدهای فرم مراجع
  const [clientName, setClientName] = useState<string>("");
  const [clientEmail, setClientEmail] = useState<string>("");
  const [clientPhone, setClientPhone] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [formError, setFormError] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // وضعیت لمس‌شده برای اعتبارسنجی لحظه‌ای فیلدها
  const [touched, setTouched] = useState<{
    clientName: boolean;
    clientPhone: boolean;
    clientEmail: boolean;
    trackingCode: boolean;
    payerCardLast4: boolean;
  }>({
    clientName: false,
    clientPhone: false,
    clientEmail: false,
    trackingCode: false,
    payerCardLast4: false,
  });

  // مشخصات زنده کارت حساب واسط از سرور (با مقدار پیش‌فرض امن)
  const [platformCardNumber, setPlatformCardNumber] = useState<string>(PLATFORM_CARD_NUMBER);
  const [platformCardHolder, setPlatformCardHolder] = useState<string>(PLATFORM_CARD_HOLDER);

  // مودال الزام به لاگین
  const [showAuthModal, setShowAuthModal] = useState<boolean>(false);

  // نتیجه تایید نهایی و پرداخت کارت‌به‌کارت (حساب واسط)
  const [confirmedBookingId, setConfirmedBookingId] = useState<number | null>(null);
  const [confirmedSlotSnapshot, setConfirmedSlotSnapshot] = useState<TimeSlotOption | null>(null);
  const [confirmedMeetingLink, setConfirmedMeetingLink] = useState<string>("");
  const [confirmedPaymentStatus, setConfirmedPaymentStatus] = useState<string>("");
  const [confirmedTrackingCode, setConfirmedTrackingCode] = useState<string>("");
  const [pendingPaymentBookingId, setPendingPaymentBookingId] = useState<number | null>(null);
  const [pendingPaymentExpiresAt, setPendingPaymentExpiresAt] = useState<string | null>(null);
  const [paymentCountdownSeconds, setPaymentCountdownSeconds] = useState<number | null>(null);
  const [transferTrackingCode, setTransferTrackingCode] = useState<string>("");
  const [payerCardLast4, setPayerCardLast4] = useState<string>("");
  const [isCardCopied, setIsCardCopied] = useState<boolean>(false);
  const [isProcessingPayment, setIsProcessingPayment] = useState<boolean>(false);
  const [isLoggedIn, setIsLoggedIn] = useState<boolean>(false);

  // محاسبات اعتبارسنجی لحظه‌ای
  const cleanedPhoneValue = toEnglishDigits(clientPhone).replace(/[\s-]/g, "").trim();
  const isNameValid = clientName.trim().length >= 2;
  const isPhoneValid = PHONE_REGEX.test(cleanedPhoneValue);
  const isEmailValid = EMAIL_REGEX.test(clientEmail.trim());
  const cleanedTrackingValue = toEnglishDigits(transferTrackingCode).replace(/\s+/g, "").trim();
  const isTrackingValid = cleanedTrackingValue.length >= 4;
  const cleanedPayerCardLast4 = toEnglishDigits(payerCardLast4).replace(/\D/g, "").slice(0, 4);
  const isPayerCardValid = cleanedPayerCardLast4.length === 4;

  const clearErrorOnChange = () => {
    if (formError) setFormError("");
  };

  useEffect(() => {
    if (!pendingPaymentBookingId || !pendingPaymentExpiresAt) {
      setPaymentCountdownSeconds(null);
      return;
    }
    const updateRemaining = () => {
      const diff = Math.max(0, Math.floor((new Date(pendingPaymentExpiresAt).getTime() - Date.now()) / 1000));
      setPaymentCountdownSeconds(diff);
    };
    updateRemaining();
    const timer = setInterval(updateRemaining, 1000);
    return () => clearInterval(timer);
  }, [pendingPaymentBookingId, pendingPaymentExpiresAt]);

  const formatPersianNumber = (num: number) => num.toLocaleString("fa-IR");
  const formatPrice = (price: number) =>
    price === 0 ? "رایگان" : `${formatPersianNumber(price)} تومان`;

  const formatSlotDateTime = (isoString: string) => {
    try {
      const date = new Date(isoString);
      return date.toLocaleString("fa-IR", {
        weekday: "long",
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

  const getSlotDayKey = (isoString: string) => {
    try {
      return new Intl.DateTimeFormat("en-CA", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        timeZone: "Asia/Tehran",
      }).format(new Date(isoString));
    } catch {
      return isoString.slice(0, 10);
    }
  };

  const formatSlotDayLabel = (isoString: string) => {
    try {
      return new Date(isoString).toLocaleDateString("fa-IR", {
        weekday: "long",
        month: "long",
        day: "numeric",
        timeZone: "Asia/Tehran",
      });
    } catch {
      return isoString;
    }
  };

  const formatSlotTimeOnly = (isoString: string) => {
    try {
      return new Date(isoString).toLocaleTimeString("fa-IR", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Tehran",
      });
    } catch {
      return isoString;
    }
  };

  const getTehranHour = (isoString: string) => {
    try {
      const hourStr = new Intl.DateTimeFormat("en-GB", {
        hour: "2-digit",
        hour12: false,
        timeZone: "Asia/Tehran",
      }).format(new Date(isoString));
      return Number(hourStr);
    } catch {
      return 12;
    }
  };

  const buildGoogleCalendarUrl = (
    bookingId: number,
    slotItem: TimeSlotOption,
    serviceTitle: string,
    hostName: string,
    meetingLink?: string
  ) => {
    const toGCalTime = (iso: string) =>
      new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
    const params = new URLSearchParams({
      action: "TEMPLATE",
      text: `${serviceTitle} — ${hostName} (SP-${bookingId})`,
      dates: `${toGCalTime(slotItem.start_time)}/${toGCalTime(slotItem.end_time)}`,
      details: [
        `کد رزرو: SP-${bookingId}`,
        `متخصص: ${hostName}`,
        meetingLink ? `لینک جلسه آنلاین: ${meetingLink}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
      location: meetingLink || "جلسه آنلاین — timeeno.ir",
    });
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
  };

  const serviceSlotCounts = useMemo(() => {
    const counts = new Map<number, number>();
    for (const s of allOpenSlots) {
      counts.set(s.service_id, (counts.get(s.service_id) || 0) + 1);
    }
    return counts;
  }, [allOpenSlots]);

  const dayGroups = useMemo(() => {
    const groups: { key: string; label: string; slots: TimeSlotOption[] }[] = [];
    const map = new Map<string, { key: string; label: string; slots: TimeSlotOption[] }>();
    for (const slot of slots) {
      const key = getSlotDayKey(slot.start_time);
      let grp = map.get(key);
      if (!grp) {
        grp = { key, label: formatSlotDayLabel(slot.start_time), slots: [] };
        map.set(key, grp);
        groups.push(grp);
      }
      grp.slots.push(slot);
    }
    return groups;
  }, [slots]);

  const activeDayKey =
    selectedDayKey && dayGroups.some((g) => g.key === selectedDayKey)
      ? selectedDayKey
      : dayGroups[0]?.key || "";
  const activeDayGroup = dayGroups.find((g) => g.key === activeDayKey) || null;
  const activeDayIndex = dayGroups.findIndex((g) => g.key === activeDayKey);

  const activeDayTimeBuckets = useMemo(() => {
    if (!activeDayGroup) return [];
    const morning: TimeSlotOption[] = [];
    const afternoon: TimeSlotOption[] = [];
    const evening: TimeSlotOption[] = [];
    for (const sl of activeDayGroup.slots) {
      const hr = getTehranHour(sl.start_time);
      if (hr < 12) morning.push(sl);
      else if (hr < 17) afternoon.push(sl);
      else evening.push(sl);
    }
    return [
      { key: "morning", label: "☀️ صبح (قبل از ۱۲)", items: morning },
      { key: "afternoon", label: "🌤 ظهر و بعدازظهر (۱۲ تا ۱۷)", items: afternoon },
      { key: "evening", label: "🌙 عصر و شب (۱۷ به بعد)", items: evening },
    ].filter((b) => b.items.length > 0);
  }, [activeDayGroup]);

  const [loggedInUser, setLoggedInUser] = useState<{
    id?: number;
    slug?: string;
    fullName?: string;
    email?: string;
    role?: string;
  } | null>(null);

  const prevSlugRef = useRef<string>(slug);
  const restoredDraftKeyRef = useRef<string>("");

  useLayoutEffect(() => {
    const savedTheme = localStorage.getItem("soloportal_theme");
    if (savedTheme !== null) {
      setIsDark(savedTheme === "dark");
    }

    if (prevSlugRef.current !== slug) {
      prevSlugRef.current = slug;
      setStep(1);
      setSelectedServiceId(null);
      setSelectedSlotId(null);
      setSelectedDayKey("");
      setConfirmedBookingId(null);
      setConfirmedSlotSnapshot(null);
      setConfirmedMeetingLink("");
      setConfirmedPaymentStatus("");
      setConfirmedTrackingCode("");
      setPendingPaymentBookingId(null);
      setTransferTrackingCode("");
      setPayerCardLast4("");
      setNotes("");
      setFormError("");
      setTouched({
        clientName: false,
        clientPhone: false,
        clientEmail: false,
        trackingCode: false,
        payerCardLast4: false,
      });
    }

    // اگر کاربر لاگین کرده باشد (کوکی امن HttpOnly)، نام و ایمیلش به‌صورت خودکار پر می‌شود
    const cachedUser = getCachedUser();
    if (cachedUser) {
      setShowAuthModal(false);
      setIsLoggedIn(true);
      setLoggedInUser(cachedUser);
      if (cachedUser.fullName) setClientName((prev) => prev || cachedUser.fullName);
      if (cachedUser.email) setClientEmail((prev) => prev || cachedUser.email || "");
      if (cachedUser.phoneNumber) setClientPhone((prev) => prev || cachedUser.phoneNumber || "");
    }

    apiRequest<{
      id?: number;
      slug?: string;
      full_name?: string;
      email?: string;
      phone_number?: string | null;
      role?: string;
      is_email_verified?: boolean;
    }>("/auth/me", { method: "GET" }, true)
      .then((me) => {
        setShowAuthModal(false);
        setIsLoggedIn(true);
        const info = {
          id: me.id,
          slug: me.slug || "",
          fullName: me.full_name || "",
          email: me.email || "",
          phoneNumber: me.phone_number || "",
          role: me.role || "user",
          isEmailVerified: Boolean(me.is_email_verified),
        };
        setLoggedInUser(info);
        setCachedUser(info);
        if (me.full_name) setClientName((prev) => prev || me.full_name || "");
        if (me.email) setClientEmail((prev) => prev || me.email || "");
        if (me.phone_number) setClientPhone((prev) => prev || me.phone_number || "");
      })
      .catch(() => {
        setIsLoggedIn(false);
        setLoggedInUser(null);
      });

    // بازیابی وضعیت رزرو در حال انجام پس از بازگشت از صفحه ورود/ثبت‌نام (بدون حذف هم‌زمان در StrictMode)
    if (slug && cachedUser) {
      const draftKey = `soloportal_pending_booking_${slug}`;
      const draftRaw = sessionStorage.getItem(draftKey);
      if (draftRaw) {
        try {
          const draft = JSON.parse(draftRaw);
          if (draft.selectedServiceId) setSelectedServiceId(draft.selectedServiceId);
          if (draft.selectedSlotId) setSelectedSlotId(draft.selectedSlotId);
          if (draft.selectedDayKey) setSelectedDayKey(draft.selectedDayKey);
          if (draft.clientName) setClientName(draft.clientName);
          if (draft.clientEmail) setClientEmail(draft.clientEmail);
          if (draft.clientPhone) setClientPhone(draft.clientPhone);
          if (draft.notes) setNotes(draft.notes);
          if (draft.step === 2 || draft.step === 3) setStep(draft.step);
          restoredDraftKeyRef.current = draftKey;
        } catch {
          sessionStorage.removeItem(draftKey);
        }
      }
    }

    setIsMounted(true);
  }, [slug]);

  useEffect(() => {
    if (isMounted && restoredDraftKeyRef.current) {
      sessionStorage.removeItem(restoredDraftKeyRef.current);
      restoredDraftKeyRef.current = "";
    }
  }, [isMounted, slug]);

  // دریافت اطلاعات فریلنسر و خدمات از بک‌اند
  useEffect(() => {
    if (!slug) return;

    const loadPortalData = async () => {
      setIsLoadingPage(true);
      setNotFoundError("");
      try {
        const [profileData, servicesData, reviewsData, allSlotsData] = await Promise.all([
          apiRequest<FreelancerProfile>(`/users/${slug}`, { method: "GET" }),
          apiRequest<ServiceOption[]>(`/users/${slug}/services`, { method: "GET" }),
          apiRequest<ReviewSummary>(`/users/${slug}/reviews`, { method: "GET" }).catch(() => null),
          apiRequest<TimeSlotOption[]>(`/users/${slug}/slots`, { method: "GET" }).catch(() => []),
        ]);

        setFreelancer(profileData);
        setReviewsSummary(reviewsData);
        const openSlotsList = (Array.isArray(allSlotsData) ? allSlotsData : []).filter(
          (s) => !s.is_booked && new Date(s.start_time).getTime() > Date.now()
        );
        setAllOpenSlots(openSlotsList);
        const validServices = Array.isArray(servicesData) ? servicesData : [];
        setServices(validServices);
        if (validServices.length > 0) {
          const firstWithSlots = validServices.find((srv) =>
            openSlotsList.some((sl) => sl.service_id === srv.id)
          );
          setSelectedServiceId((prev) =>
            prev !== null && validServices.some((s) => s.id === prev)
              ? prev
              : (firstWithSlots || validServices[0]).id
          );
        } else {
          setSelectedServiceId(null);
        }
      } catch (err: unknown) {
        setNotFoundError(
          err instanceof Error ? err.message : "پورتال مورد نظر یافت نشد."
        );
      } finally {
        setIsLoadingPage(false);
      }
    };

    loadPortalData();
    apiRequest<{ escrow_card_number?: string; escrow_card_holder?: string }>(
      "/platform/payment-info",
      { method: "GET" }
    )
      .then((cfg) => {
        if (cfg?.escrow_card_number) setPlatformCardNumber(cfg.escrow_card_number);
        if (cfg?.escrow_card_holder) setPlatformCardHolder(cfg.escrow_card_holder);
      })
      .catch(() => {
        // استفاده از مقدار پیش‌فرض محیطی در صورت عدم دسترسی موقت
      });
  }, [slug]);

  // دریافت اسلات‌های آزاد هنگام ورود به مرحله ۲ یا تغییر خدمت
  const fetchAvailableSlots = useCallback(async () => {
    if (!slug || !selectedServiceId) return;
    setIsLoadingSlots(true);
    try {
      const data = await apiRequest<TimeSlotOption[]>(
        `/users/${slug}/slots?service_id=${selectedServiceId}`,
        { method: "GET" }
      );
      const available = (Array.isArray(data) ? data : []).filter(
        (s) => !s.is_booked && new Date(s.start_time).getTime() > Date.now()
      );
      setSlots(available);
    } catch {
      setSlots([]);
    } finally {
      setIsLoadingSlots(false);
    }
  }, [slug, selectedServiceId]);

  useEffect(() => {
    if ((step === 2 || step === 3) && selectedServiceId) {
      fetchAvailableSlots();
    }
  }, [step, selectedServiceId, fetchAvailableSlots]);

  const toggleTheme = () => {
    const newTheme = !isDark;
    setIsDark(newTheme);
    localStorage.setItem("soloportal_theme", newTheme ? "dark" : "light");
  };

  const selectedService =
    services.find((s) => s.id === selectedServiceId) || services[0] || null;
  const selectedSlot =
    slots.find((sl) => sl.id === selectedSlotId) || null;
  const isOwnerPreview = Boolean(
    isPreviewMode &&
      isLoggedIn &&
      freelancer &&
      loggedInUser &&
      ((loggedInUser.id && loggedInUser.id === freelancer.id) ||
        (loggedInUser.slug && loggedInUser.slug === freelancer.slug))
  );

  const handleCopyCardNumber = async () => {
    try {
      await navigator.clipboard.writeText(platformCardNumber.replace(/-/g, ""));
      setIsCardCopied(true);
      setTimeout(() => setIsCardCopied(false), 2000);
    } catch {
      setFormError("کپی خودکار انجام نشد؛ لطفاً شماره کارت را دستی کپی کنید.");
    }
  };

  const handleConfirmBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    setTouched((prev) => ({
      ...prev,
      clientName: true,
      clientPhone: true,
      clientEmail: true,
    }));

    if (!isNameValid || !isEmailValid || !isPhoneValid) {
      if (!isNameValid) {
        setFormError("لطفاً نام و نام خانوادگی مراجع را به‌درستی وارد کنید (حداقل ۲ کاراکتر).");
      } else if (!isPhoneValid) {
        setFormError("شماره موبایل باید معتبر و ۱۱ رقمی باشد (مثلاً 09123456789).");
      } else {
        setFormError("لطفاً یک نشانی ایمیل معتبر وارد کنید.");
      }
      return;
    }

    if (!selectedService || !selectedSlot) {
      setFormError("لطفاً خدمت و بازه زمانی را انتخاب کنید.");
      return;
    }

    // بررسی وضعیت لاگین کاربر از طریق نشست HttpOnly Cookie
    if (!isLoggedIn) {
      setShowAuthModal(true);
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await apiRequest<BookingResponse>(
        "/bookings",
        {
          method: "POST",
          body: JSON.stringify({
            slot_id: selectedSlot.id,
            service_id: selectedService.id,
            client_name: clientName.trim(),
            client_email: clientEmail.trim(),
            client_phone: cleanedPhoneValue,
            notes: notes.trim() || undefined,
          }),
        },
        true
      );

      setConfirmedSlotSnapshot(selectedSlot);
      setConfirmedMeetingLink(created.meeting_link || "");

      if (created.payment_status === "PENDING") {
        // اسلات تا زمان ثبت کد پیگیری کارت‌به‌کارت در فرم پس‌زمینه باقی می‌ماند
        setTransferTrackingCode("");
        setPayerCardLast4("");
        setTouched((prev) => ({ ...prev, trackingCode: false, payerCardLast4: false }));
        setPendingPaymentBookingId(created.id);
        setPendingPaymentExpiresAt(created.expires_at || null);
      } else {
        setSlots((prev) => prev.filter((s) => s.id !== selectedSlot.id));
        setConfirmedPaymentStatus(created.payment_status || "FREE");
        setConfirmedBookingId(created.id || Math.floor(100 + Math.random() * 900));
      }
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 401) {
        setIsLoggedIn(false);
        setLoggedInUser(null);
        setShowAuthModal(true);
        setFormError("نشست کاربری شما منقضی شده است؛ لطفاً دوباره وارد شوید.");
        return;
      }
      setFormError(
        err instanceof Error ? err.message : "خطا در ثبت نوبت. لطفاً دوباره تلاش کنید."
      );
      // در صورت بروز خطای همزمانی یا پر شدن اسلات، لیست اسلات‌های آزاد را دوباره از سرور بگیر
      fetchAvailableSlots();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCardTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingPaymentBookingId) return;

    setTouched((prev) => ({ ...prev, trackingCode: true, payerCardLast4: true }));
    if (!isPayerCardValid) {
      setFormError("لطفاً ۴ رقم آخر کارت بانکی مبدا (کارتی که واریز از آن انجام شده) را وارد کنید.");
      return;
    }
    if (!isTrackingValid) {
      setFormError("لطفاً کد پیگیری یا شماره ارجاع بانکی (حداقل ۴ رقم) را وارد کنید.");
      return;
    }

    setIsProcessingPayment(true);
    setFormError("");
    try {
      const paid = await apiRequest<BookingResponse>(
        `/bookings/${pendingPaymentBookingId}/pay`,
        {
          method: "POST",
          body: JSON.stringify({
            tracking_code: cleanedTrackingValue,
            payer_card_last4: cleanedPayerCardLast4,
            payment_method: "CARD_TO_CARD",
          }),
        },
        true
      );
      setConfirmedPaymentStatus(paid.payment_status || "PAID_HELD");
      setConfirmedTrackingCode(cleanedTrackingValue);
      setConfirmedMeetingLink(paid.meeting_link || "");
      setSlots((prev) => prev.filter((s) => s.id !== (confirmedSlotSnapshot?.id ?? selectedSlotId)));
      setConfirmedBookingId(pendingPaymentBookingId);
      setPendingPaymentBookingId(null);
      setPendingPaymentExpiresAt(null);
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 401) {
        setPendingPaymentBookingId(null);
        setPendingPaymentExpiresAt(null);
        setIsLoggedIn(false);
        setLoggedInUser(null);
        setShowAuthModal(true);
      }
      setFormError(
        err instanceof Error ? err.message : "خطا در ثبت اطلاعات واریز کارت‌به‌کارت."
      );
    } finally {
      setIsProcessingPayment(false);
    }
  };

  const handleCardTransferCancel = async () => {
    if (!pendingPaymentBookingId) return;
    setIsProcessingPayment(true);
    setFormError("");
    try {
      await apiRequest(`/bookings/${pendingPaymentBookingId}/pay/cancel`, { method: "POST" }, true);
      await fetchAvailableSlots();
      setPendingPaymentBookingId(null);
      setPendingPaymentExpiresAt(null);
      setConfirmedSlotSnapshot(null);
      setTransferTrackingCode("");
      setPayerCardLast4("");
      setTouched((prev) => ({ ...prev, trackingCode: false, payerCardLast4: false }));
      setFormError("پرداخت کارت‌به‌کارت لغو شد و نوبت ثبت نگردید.");
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 401) {
        setPendingPaymentBookingId(null);
        setIsLoggedIn(false);
        setLoggedInUser(null);
        setShowAuthModal(true);
      }
      setFormError(
        err instanceof Error ? err.message : "خطا در انصراف از پرداخت."
      );
    } finally {
      setIsProcessingPayment(false);
    }
  };

  const handleResetWizard = () => {
    setConfirmedBookingId(null);
    setConfirmedSlotSnapshot(null);
    setConfirmedMeetingLink("");
    setConfirmedPaymentStatus("");
    setConfirmedTrackingCode("");
    setPendingPaymentBookingId(null);
    setTransferTrackingCode("");
    setPayerCardLast4("");
    setStep(1);
    setSelectedSlotId(null);
    setNotes("");
    setFormError("");
    setTouched({
      clientName: false,
      clientPhone: false,
      clientEmail: false,
      trackingCode: false,
      payerCardLast4: false,
    });
  };

  const getFieldInputClass = (hasError: boolean, extra = "") => {
    const base = `w-full px-4 py-2.5 rounded-xl border text-base sm:text-sm focus:outline-none transition ${extra}`;
    if (hasError) {
      return isDark
        ? `${base} bg-rose-500/5 border-rose-400/70 text-white placeholder:text-white/35 focus:border-rose-400`
        : `${base} bg-rose-50/40 border-rose-400 text-[#04222B] placeholder:text-[#04222B]/35 focus:border-rose-500`;
    }
    return isDark
      ? `${base} bg-white/5 border-white/15 text-white placeholder:text-white/35 focus:border-[#4FB8B4]`
      : `${base} bg-white border-[#98D8D0]/60 text-[#04222B] placeholder:text-[#04222B]/35 focus:border-[#1D8B94]`;
  };

  const showNameError = touched.clientName && !isNameValid;
  const showPhoneError = touched.clientPhone && !isPhoneValid;
  const showEmailError = touched.clientEmail && !isEmailValid;
  const showTrackingError = touched.trackingCode && !isTrackingValid;
  const showPayerCardError = touched.payerCardLast4 && !isPayerCardValid;

  if (!isMounted) {
    return <div className="min-h-screen bg-transparent" />;
  }

  return (
    <div
      dir="rtl"
      className={
        isDark
          ? "min-h-screen bg-gradient-to-br from-[#04222B] via-[#0A3D4A] to-[#10606F] text-[#E2F4F0] font-sans relative overflow-x-clip flex flex-col justify-between dark-color-scheme"
          : "min-h-screen bg-gradient-to-br from-[#E2F4F0] via-[#F2F8F6] to-[#98D8D0]/30 text-[#04222B] font-sans relative overflow-x-clip flex flex-col justify-between light-color-scheme"
      }
    >
      {/* هاله‌های نوری پس‌زمینه */}
      <div
        className={
          isDark
            ? "absolute top-20 right-1/4 w-96 h-96 rounded-full blur-3xl pointer-events-none bg-[#1D8B94]/25"
            : "absolute top-20 right-1/4 w-96 h-96 rounded-full blur-3xl pointer-events-none bg-[#98D8D0]/35"
        }
      ></div>
      <div className="absolute bottom-10 left-1/4 w-96 h-96 rounded-full blur-3xl pointer-events-none bg-[#4FB8B4]/15"></div>

      {/* هدر بالا */}
      <header
        className={
          isDark
            ? "w-full border-b backdrop-blur-md sticky top-0 z-50 border-white/10 bg-[#04222B]/65"
            : "w-full border-b backdrop-blur-md sticky top-0 z-50 border-white/60 bg-white/80"
        }
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 sm:py-4 flex flex-wrap items-center justify-between gap-3">
          <a href="/" className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <div
              className={
                isDark
                  ? "w-10 h-10 rounded-2xl border flex items-center justify-center font-bold text-lg bg-white/10 border-white/20 text-[#98D8D0]"
                  : "w-10 h-10 rounded-2xl border flex items-center justify-center font-bold text-lg bg-[#1D8B94]/10 border-[#1D8B94]/20 text-[#1D8B94]"
              }
            >
              س
            </div>
            <span
              className={
                isDark
                  ? "text-xl font-bold tracking-tight text-white"
                  : "text-xl font-bold tracking-tight text-[#04222B]"
              }
            >
              سولو<span className={isDark ? "text-[#98D8D0]" : "text-[#1D8B94]"}>پورتال</span>
            </span>
          </a>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={toggleTheme}
              title={isDark ? "تغییر به حالت روشن" : "تغییر به حالت تیره"}
              className={
                isDark
                  ? "p-2.5 rounded-xl border cursor-pointer flex items-center justify-center bg-white/10 hover:bg-white/20 border-white/20 text-amber-300 transition"
                  : "p-2.5 rounded-xl border cursor-pointer flex items-center justify-center bg-white hover:bg-[#E2F4F0] border-[#1D8B94]/25 text-[#1D8B94] transition"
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

            <a
              href="/book"
              className={
                isDark
                  ? "text-xs sm:text-sm font-medium px-3 sm:px-3.5 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/15 text-[#98D8D0] whitespace-nowrap transition"
                  : "text-xs sm:text-sm font-medium px-3 sm:px-3.5 py-2 rounded-xl border border-[#1D8B94]/25 bg-white hover:bg-[#E2F4F0] text-[#1D8B94] whitespace-nowrap transition"
              }
            >
              فهرست متخصصان
            </a>

            {isLoggedIn ? (
              <>
                {loggedInUser?.role === "admin" && (
                  <a
                    href="/admin"
                    className={
                      isDark
                        ? "hidden sm:inline-block text-xs font-bold px-3 py-2 rounded-xl border border-amber-400/35 bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 whitespace-nowrap transition"
                        : "hidden sm:inline-block text-xs font-bold px-3 py-2 rounded-xl border border-amber-500/40 bg-amber-50 hover:bg-amber-100 text-amber-800 whitespace-nowrap transition"
                    }
                  >
                    🛡️ مدیریت
                  </a>
                )}
                <a
                  href="/dashboard?tab=my-bookings"
                  className={
                    isDark
                      ? "text-xs sm:text-sm font-medium px-3 sm:px-3.5 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/15 text-[#98D8D0] whitespace-nowrap transition"
                      : "text-xs sm:text-sm font-medium px-3 sm:px-3.5 py-2 rounded-xl border border-[#1D8B94]/25 bg-white hover:bg-[#E2F4F0] text-[#1D8B94] whitespace-nowrap transition"
                  }
                >
                  نوبت‌های من
                </a>
                <a
                  href="/dashboard"
                  className="text-xs sm:text-sm font-bold px-3.5 py-2 rounded-xl bg-[#1D8B94] hover:bg-[#4FB8B4] text-white whitespace-nowrap transition"
                >
                  داشبورد من
                </a>
              </>
            ) : (
              <a
                href={`/login?mode=login&redirect=${encodeURIComponent(`/book/${slug}`)}`}
                className="text-xs sm:text-sm font-bold px-3.5 py-2 rounded-xl bg-[#1D8B94] hover:bg-[#4FB8B4] text-white whitespace-nowrap transition"
              >
                ورود / ثبت‌نام
              </a>
            )}

            <a
              href="/"
              className={
                isDark
                  ? "hidden sm:inline-block text-xs sm:text-sm font-medium px-3 sm:px-4 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-[#E2F4F0] whitespace-nowrap transition"
                  : "hidden sm:inline-block text-xs sm:text-sm font-medium px-3 sm:px-4 py-2 rounded-xl border border-[#1D8B94]/25 bg-white hover:bg-[#E2F4F0] text-[#04222B] whitespace-nowrap transition"
              }
            >
              صفحه اصلی
            </a>
          </div>
        </div>
      </header>

      {/* باکس مرکزی پورتال رزرو */}
      <main className="max-w-3xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-10 relative z-10">
        {isLoadingPage ? (
          <div
            className={
              isDark
                ? "border p-10 rounded-3xl backdrop-blur-xl bg-[#04222B]/75 border-white/15 text-center text-sm"
                : "border p-10 rounded-3xl backdrop-blur-xl bg-white/90 border-white text-center text-sm"
            }
          >
            در حال بارگذاری اطلاعات پورتال...
          </div>
        ) : notFoundError || !freelancer ? (
          <div
            className={
              isDark
                ? "border p-10 rounded-3xl backdrop-blur-xl bg-[#04222B]/75 border-white/15 text-center space-y-4"
                : "border p-10 rounded-3xl backdrop-blur-xl bg-white/90 border-white text-center space-y-4"
            }
          >
            <h2 className={isDark ? "text-lg font-bold text-rose-400" : "text-lg font-bold text-rose-600"}>
              پورتال رزرو برای «{slug}» یافت نشد
            </h2>
            <p className="text-xs opacity-75">
              ممکن است آدرس اشتباه وارد شده باشد یا هنوز این کاربر در سیستم ثبت‌نام نکرده باشد.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <a
                href="/book"
                className="px-5 py-2.5 rounded-xl text-xs font-bold bg-[#1D8B94] hover:bg-[#4FB8B4] text-white transition"
              >
                مشاهده لیست متخصصان
              </a>

              {isLoggedIn && (
                <a
                  href="/dashboard?tab=my-bookings"
                  className={
                    isDark
                      ? "px-5 py-2.5 rounded-xl text-xs font-semibold border border-white/15 bg-white/5 hover:bg-white/15 text-[#98D8D0] transition"
                      : "px-5 py-2.5 rounded-xl text-xs font-semibold border border-[#1D8B94]/25 bg-white hover:bg-[#E2F4F0] text-[#1D8B94] transition"
                  }
                >
                  نوبت‌های من
                </a>
              )}

              <a
                href="/"
                className={
                  isDark
                    ? "px-5 py-2.5 rounded-xl text-xs font-semibold border border-white/15 bg-white/5 hover:bg-white/10 text-[#E2F4F0] transition"
                    : "px-5 py-2.5 rounded-xl text-xs font-semibold border border-[#1D8B94]/25 bg-white hover:bg-[#E2F4F0] text-[#04222B] transition"
                }
              >
                بازگشت به صفحه اصلی
              </a>
            </div>
          </div>
        ) : !isPreviewMode &&
          isLoggedIn &&
          loggedInUser &&
          ((loggedInUser.id && loggedInUser.id === freelancer.id) ||
            (loggedInUser.slug && loggedInUser.slug === freelancer.slug)) ? (
          <div
            className={
              isDark
                ? "border p-10 rounded-3xl backdrop-blur-xl bg-[#04222B]/75 border-white/15 text-center space-y-4"
                : "border p-10 rounded-3xl backdrop-blur-xl bg-white/90 border-white text-center space-y-4 shadow-xl"
            }
          >
            <p className={isDark ? "text-base font-bold text-amber-400" : "text-base font-bold text-amber-700"}>
              شما صاحب این پورتال هستید
            </p>
            <p className="text-xs opacity-75">
              امکان رزرو نوبت از پورتال شخصی خودتان وجود ندارد. برای مدیریت زمان‌ها و رزروها به داشبورد بروید یا نمای عمومی را پیش‌نمایش بگیرید.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <a
                href="/dashboard"
                className="px-5 py-2.5 rounded-xl text-xs font-bold bg-[#1D8B94] hover:bg-[#4FB8B4] text-white transition"
              >
                بازگشت به داشبورد
              </a>
              <a
                href={`/book/${freelancer.slug}?preview=1`}
                className={
                  isDark
                    ? "px-5 py-2.5 rounded-xl text-xs font-semibold border border-white/15 bg-white/5 hover:bg-white/10 text-[#98D8D0] transition"
                    : "px-5 py-2.5 rounded-xl text-xs font-semibold border border-[#1D8B94]/25 bg-white hover:bg-[#E2F4F0] text-[#1D8B94] transition"
                }
              >
                پیش‌نمایش پورتال من
              </a>
              <a
                href="/book"
                className={
                  isDark
                    ? "px-5 py-2.5 rounded-xl text-xs font-semibold border border-white/15 bg-white/5 hover:bg-white/10 text-[#E2F4F0] transition"
                    : "px-5 py-2.5 rounded-xl text-xs font-semibold border border-[#1D8B94]/25 bg-white hover:bg-[#E2F4F0] text-[#04222B] transition"
                }
              >
                مشاهده لیست متخصصان
              </a>
            </div>
          </div>
        ) : (
          <div
            className={
              isDark
                ? "border p-4 sm:p-8 rounded-3xl backdrop-blur-xl bg-[#04222B]/75 border-white/15 shadow-2xl space-y-6"
                : "border p-4 sm:p-8 rounded-3xl backdrop-blur-xl bg-white/90 border-white shadow-xl space-y-6"
            }
          >
            {isOwnerPreview && (
              <div
                className={
                  isDark
                    ? "px-4 py-3 rounded-2xl bg-amber-500/15 border border-amber-400/30 text-amber-300 text-xs flex flex-wrap items-center justify-between gap-2"
                    : "px-4 py-3 rounded-2xl bg-amber-500/10 border border-amber-500/35 text-amber-800 text-xs flex flex-wrap items-center justify-between gap-2"
                }
              >
                <span>
                  حالت پیش‌نمایش پورتال شما — مراجعان صفحه شما را این‌گونه می‌بینند (ثبت رزرو برای خودتان غیرفعال است).
                </span>
                <a
                  href="/dashboard"
                  className={
                    isDark
                      ? "font-bold underline hover:text-white transition"
                      : "font-bold underline hover:text-[#04222B] transition"
                  }
                >
                  بازگشت به داشبورد
                </a>
              </div>
            )}
            {/* هدر پروفایل مشاور */}
            <div
              className={
                isDark
                  ? "border-b pb-5 border-white/10 space-y-3.5"
                  : "border-b pb-5 border-[#98D8D0]/40 space-y-3.5"
              }
            >
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  {freelancer.avatar_url ? (
                    <img
                      src={freelancer.avatar_url}
                      alt={freelancer.full_name}
                      className="w-12 h-12 rounded-2xl object-cover shadow-sm shrink-0 border border-white/15"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-2xl bg-[#1D8B94] text-white font-bold text-lg flex items-center justify-center shadow-sm shrink-0">
                      {freelancer.full_name.charAt(0)}
                    </div>
                  )}
                  <div className="text-right">
                    <h1 className={isDark ? "font-bold text-base sm:text-lg text-white flex items-center gap-1.5 flex-wrap" : "font-bold text-base sm:text-lg text-[#04222B] flex items-center gap-1.5 flex-wrap"}>
                      <span>{freelancer.full_name}</span>
                      {freelancer.is_email_verified && (
                        <span
                          title="هویت ایمیل تایید شده است"
                          className={
                            isDark
                              ? "inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-sky-500/15 text-sky-300 border border-sky-400/25"
                              : "inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-sky-500/10 text-sky-700 border border-sky-500/30"
                          }
                        >
                          ✓ تاییدشده
                        </span>
                      )}
                    </h1>
                    <p className={isDark ? "text-xs sm:text-sm text-[#98D8D0] font-medium mt-0.5" : "text-xs sm:text-sm text-[#1D8B94] font-medium mt-0.5"}>
                      {freelancer.headline || "مشاور و متخصص در سولوپورتال"}
                    </p>
                    <p dir="ltr" className={isDark ? "text-[11px] text-[#E2F4F0]/60 text-right mt-0.5" : "text-[11px] text-[#0A3D4A]/65 text-right mt-0.5"}>
                      /book/{freelancer.slug}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const url = `${window.location.origin}/book/${freelancer.slug}`;
                        await navigator.clipboard.writeText(url);
                        setPortalLinkCopied(true);
                        setTimeout(() => setPortalLinkCopied(false), 2000);
                      } catch {
                        // نادیده گرفتن
                      }
                    }}
                    className={
                      isDark
                        ? "inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full font-semibold bg-white/10 hover:bg-white/20 text-[#E2F4F0] border border-white/15 cursor-pointer transition"
                        : "inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full font-semibold bg-[#F2F8F6] hover:bg-[#E2F4F0] text-[#0A3D4A] border border-[#98D8D0]/60 cursor-pointer transition"
                    }
                  >
                    {portalLinkCopied ? "✓ لینک کپی شد" : "🔗 اشتراک‌گذاری صفحه"}
                  </button>
                  {reviewsSummary && reviewsSummary.total_reviews > 0 && (
                    <span
                      className={
                        isDark
                          ? "inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-full font-bold bg-amber-500/15 text-amber-400 border border-amber-400/25"
                          : "inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-full font-bold bg-amber-500/10 text-amber-700 border border-amber-500/30"
                      }
                    >
                      ★ {reviewsSummary.average_rating.toLocaleString("fa-IR")} ({formatPersianNumber(reviewsSummary.total_reviews)} نظر)
                    </span>
                  )}
                  <span
                    className={
                      isDark
                        ? "inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-400/25"
                        : "inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full font-semibold bg-emerald-500/10 text-emerald-700 border border-emerald-500/25"
                    }
                  >
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                    پورتال فعال
                  </span>
                </div>
              </div>

              {(freelancer.province ||
                freelancer.city ||
                (freelancer.experience_years !== null && freelancer.experience_years !== undefined) ||
                freelancer.education) && (
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  {(freelancer.province || freelancer.city) && (
                    <span
                      className={
                        isDark
                          ? "px-2.5 py-1 rounded-xl bg-white/5 border border-white/10 text-[#E2F4F0]/85"
                          : "px-2.5 py-1 rounded-xl bg-[#F2F8F6] border border-[#98D8D0]/50 text-[#0A3D4A]"
                      }
                    >
                      موقعیت: {[freelancer.province, freelancer.city].filter(Boolean).join("، ")}
                    </span>
                  )}
                  {freelancer.experience_years !== null && freelancer.experience_years !== undefined && (
                    <span
                      className={
                        isDark
                          ? "px-2.5 py-1 rounded-xl bg-white/5 border border-white/10 text-[#98D8D0]"
                          : "px-2.5 py-1 rounded-xl bg-[#E2F4F0] border border-[#98D8D0]/50 text-[#1D8B94]"
                      }
                    >
                      سابقه فعالیت: {formatPersianNumber(freelancer.experience_years)} سال
                    </span>
                  )}
                  {freelancer.education && (
                    <span
                      className={
                        isDark
                          ? "px-2.5 py-1 rounded-xl bg-white/5 border border-white/10 text-[#E2F4F0]/85"
                          : "px-2.5 py-1 rounded-xl bg-[#F2F8F6] border border-[#98D8D0]/50 text-[#0A3D4A]"
                      }
                    >
                      تحصیلات: {freelancer.education}
                    </span>
                  )}
                </div>
              )}

              {freelancer.bio && (
                <p
                  className={
                    isDark
                      ? "text-xs text-[#E2F4F0]/80 leading-relaxed bg-white/5 border border-white/10 rounded-2xl p-3.5 text-right"
                      : "text-xs text-[#0A3D4A]/85 leading-relaxed bg-[#F2F8F6] border border-[#98D8D0]/40 rounded-2xl p-3.5 text-right"
                  }
                >
                  {freelancer.bio}
                </p>
              )}
            </div>

            {/* نوار مراحل ۳ گانه */}
            {confirmedBookingId === null && (
              <div
                className={
                  isDark
                    ? "grid grid-cols-3 gap-1.5 sm:gap-2 p-1.5 rounded-2xl bg-white/5 border border-white/10 text-[11px] sm:text-xs"
                    : "grid grid-cols-3 gap-1.5 sm:gap-2 p-1.5 rounded-2xl bg-[#E2F4F0] border border-[#98D8D0]/40 text-[11px] sm:text-xs"
                }
              >
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className={
                    step === 1
                      ? "py-2.5 px-1.5 sm:px-2 rounded-xl font-bold bg-[#1D8B94] text-white shadow cursor-pointer transition"
                      : isDark
                      ? "py-2.5 px-1.5 sm:px-2 rounded-xl font-medium text-[#98D8D0] hover:text-white cursor-pointer transition"
                      : "py-2.5 px-1.5 sm:px-2 rounded-xl font-medium text-[#0A3D4A] hover:text-black cursor-pointer transition"
                  }
                >
                  ۱. انتخاب خدمت
                </button>

                <button
                  type="button"
                  disabled={!selectedServiceId}
                  onClick={() => {
                    if (selectedServiceId) setStep(2);
                  }}
                  className={
                    step === 2
                      ? "py-2.5 px-1.5 sm:px-2 rounded-xl font-bold bg-[#1D8B94] text-white shadow cursor-pointer transition"
                      : isDark
                      ? "py-2.5 px-1.5 sm:px-2 rounded-xl font-medium text-[#98D8D0] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition"
                      : "py-2.5 px-1.5 sm:px-2 rounded-xl font-medium text-[#0A3D4A] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition"
                  }
                >
                  ۲. انتخاب زمان
                </button>

                <button
                  type="button"
                  disabled={!selectedSlotId}
                  onClick={() => {
                    if (selectedSlotId) setStep(3);
                  }}
                  className={
                    step === 3
                      ? "py-2.5 px-1.5 sm:px-2 rounded-xl font-bold bg-[#1D8B94] text-white shadow cursor-pointer transition"
                      : isDark
                      ? "py-2.5 px-1.5 sm:px-2 rounded-xl font-medium text-[#98D8D0] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition"
                      : "py-2.5 px-1.5 sm:px-2 rounded-xl font-medium text-[#0A3D4A] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition"
                  }
                >
                  ۳. مشخصات و تایید
                </button>
              </div>
            )}

            {/* مرحله ۱: انتخاب خدمت */}
            {confirmedBookingId === null && step === 1 && (
              <div className="space-y-4 text-right">
                <p className={isDark ? "text-xs sm:text-sm font-semibold text-[#E2F4F0]" : "text-xs sm:text-sm font-semibold text-[#04222B]"}>
                  لطفاً یکی از خدمات زیر را انتخاب نمایید:
                </p>

                {services.length === 0 ? (
                  <p className="text-xs opacity-75 py-6 text-center">
                    این مشاور هنوز خدمتی تعریف نکرده است.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {services.map((service) => {
                      const isSelected = selectedServiceId === service.id;
                      const openCount = serviceSlotCounts.get(service.id) || 0;
                      return (
                        <div
                          key={service.id}
                          onClick={() => {
                            setSelectedServiceId(service.id);
                            setSelectedSlotId(null);
                          }}
                          className={
                            isSelected
                              ? isDark
                                ? "p-4 sm:p-5 rounded-2xl border-2 border-[#4FB8B4] bg-[#1D8B94]/20 flex flex-wrap items-center justify-between gap-4 cursor-pointer transition shadow-md"
                                : "p-4 sm:p-5 rounded-2xl border-2 border-[#1D8B94] bg-[#E2F4F0] flex flex-wrap items-center justify-between gap-4 cursor-pointer transition shadow-sm"
                              : isDark
                              ? "p-4 sm:p-5 rounded-2xl border border-white/10 bg-white/5 hover:bg-white/10 flex flex-wrap items-center justify-between gap-4 cursor-pointer transition"
                              : "p-4 sm:p-5 rounded-2xl border border-[#98D8D0]/50 bg-white hover:bg-[#F2F8F6] flex flex-wrap items-center justify-between gap-4 cursor-pointer transition"
                          }
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={
                                  isSelected
                                    ? "w-3.5 h-3.5 rounded-full bg-[#4FB8B4] inline-block shrink-0"
                                    : "w-3.5 h-3.5 rounded-full border border-current opacity-40 inline-block shrink-0"
                                }
                              ></span>
                              <h2 className={isDark ? "font-bold text-sm sm:text-base text-white" : "font-bold text-sm sm:text-base text-[#04222B]"}>
                                {service.title}
                              </h2>
                              <span
                                className={
                                  isDark
                                    ? "text-[11px] px-2 py-0.5 rounded-lg bg-white/10 text-[#98D8D0] shrink-0 whitespace-nowrap"
                                    : "text-[11px] px-2 py-0.5 rounded-lg bg-[#1D8B94]/10 text-[#1D8B94] shrink-0 whitespace-nowrap"
                                }
                              >
                                {formatPersianNumber(service.duration_minutes)} دقیقه
                              </span>
                              <span
                                className={
                                  openCount > 0
                                    ? isDark
                                      ? "text-[10px] px-2 py-0.5 rounded-full font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-400/25 shrink-0 whitespace-nowrap"
                                      : "text-[10px] px-2 py-0.5 rounded-full font-semibold bg-emerald-50 text-emerald-700 border border-emerald-300 shrink-0 whitespace-nowrap"
                                    : isDark
                                    ? "text-[10px] px-2 py-0.5 rounded-full font-semibold bg-white/5 text-white/55 border border-white/10 shrink-0 whitespace-nowrap"
                                    : "text-[10px] px-2 py-0.5 rounded-full font-semibold bg-slate-100 text-slate-600 border border-slate-200 shrink-0 whitespace-nowrap"
                                }
                              >
                                {openCount > 0
                                  ? `${formatPersianNumber(openCount)} زمان آزاد`
                                  : "فعلاً بدون زمان آزاد"}
                              </span>
                            </div>
                            <p className={isDark ? "text-xs text-[#E2F4F0]/70 pr-5" : "text-xs text-[#0A3D4A]/80 pr-5"}>
                              {service.description}
                            </p>
                          </div>

                          <div className="text-left shrink-0">
                            <span className={isDark ? "text-sm font-bold text-[#98D8D0]" : "text-sm font-bold text-[#1D8B94]"}>
                              {formatPrice(service.price)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="pt-3 flex flex-wrap items-center justify-between gap-3">
                  <a
                    href="/book"
                    className={
                      isDark
                        ? "text-xs text-[#98D8D0] hover:text-white transition"
                        : "text-xs text-[#1D8B94] hover:text-[#04222B] transition"
                    }
                  >
                    → بازگشت به لیست متخصصان
                  </a>

                  <button
                    type="button"
                    disabled={!selectedServiceId}
                    onClick={() => setStep(2)}
                    className="px-5 sm:px-6 py-3 rounded-2xl text-xs sm:text-sm font-bold bg-[#1D8B94] hover:bg-[#4FB8B4] disabled:opacity-50 text-white shadow-lg cursor-pointer transition"
                  >
                    مرحله بعد: انتخاب تاریخ و ساعت ←
                  </button>
                </div>
              </div>
            )}

            {/* مرحله ۲: انتخاب اسلات آزاد */}
            {confirmedBookingId === null && step === 2 && (
              <div className="space-y-6 text-right">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className={isDark ? "text-xs sm:text-sm font-semibold text-[#E2F4F0]" : "text-xs sm:text-sm font-semibold text-[#04222B]"}>
                      بازه‌های زمانی آزاد برای «{selectedService?.title}»:
                    </p>
                    <span className={isDark ? "text-[11px] text-[#98D8D0]/80" : "text-[11px] text-[#0A3D4A]/75"}>
                      🕒 همه ساعت‌ها به وقت رسمی ایران (تهران) است
                    </span>
                  </div>

                  {isLoadingSlots ? (
                    <p className="text-xs opacity-75 py-6 text-center">
                      در حال دریافت وقت‌های آزاد...
                    </p>
                  ) : slots.length === 0 ? (
                    <div
                      className={
                        isDark
                          ? "p-6 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-300 text-center space-y-3"
                          : "p-6 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 text-center space-y-3"
                      }
                    >
                      <p>در حال حاضر هیچ بازه زمانی آزادی برای این خدمت ثبت نشده است.</p>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        {services.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setStep(1)}
                            className="px-4 py-2 rounded-xl bg-[#1D8B94] hover:bg-[#4FB8B4] text-white font-bold cursor-pointer transition"
                          >
                            انتخاب خدمت دیگر
                          </button>
                        )}
                        <a
                          href="/book"
                          className={
                            isDark
                              ? "px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-[#E2F4F0] font-semibold transition"
                              : "px-4 py-2 rounded-xl bg-white hover:bg-[#E2F4F0] text-[#04222B] border border-[#98D8D0] font-semibold transition"
                          }
                        >
                          مشاهده سایر متخصصان
                        </a>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-5">
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <p className={isDark ? "text-xs text-[#98D8D0]" : "text-xs text-[#0A3D4A]/80"}>
                            ۱. روز موردنظر را انتخاب کنید ({formatPersianNumber(dayGroups.length)} روز آزاد):
                          </p>
                          {dayGroups.length > 1 && (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={activeDayIndex <= 0}
                                onClick={() => {
                                  if (activeDayIndex > 0) {
                                    setSelectedDayKey(dayGroups[activeDayIndex - 1].key);
                                    setSelectedSlotId(null);
                                  }
                                }}
                                className={
                                  isDark
                                    ? "px-2.5 py-1 rounded-lg text-[11px] bg-white/5 hover:bg-white/15 disabled:opacity-35 border border-white/10 cursor-pointer"
                                    : "px-2.5 py-1 rounded-lg text-[11px] bg-white hover:bg-[#E2F4F0] disabled:opacity-35 border border-[#98D8D0]/60 cursor-pointer"
                                }
                              >
                                روز قبل
                              </button>
                              <button
                                type="button"
                                disabled={activeDayIndex >= dayGroups.length - 1}
                                onClick={() => {
                                  if (activeDayIndex < dayGroups.length - 1) {
                                    setSelectedDayKey(dayGroups[activeDayIndex + 1].key);
                                    setSelectedSlotId(null);
                                  }
                                }}
                                className={
                                  isDark
                                    ? "px-2.5 py-1 rounded-lg text-[11px] bg-white/5 hover:bg-white/15 disabled:opacity-35 border border-white/10 cursor-pointer"
                                    : "px-2.5 py-1 rounded-lg text-[11px] bg-white hover:bg-[#E2F4F0] disabled:opacity-35 border border-[#98D8D0]/60 cursor-pointer"
                                }
                              >
                                روز بعد
                              </button>
                            </div>
                          )}
                        </div>
                        <div className="flex gap-2 overflow-x-auto pb-2 snap-x">
                          {dayGroups.map((group) => {
                            const isActiveDay = group.key === activeDayKey;
                            return (
                              <button
                                key={group.key}
                                type="button"
                                onClick={() => {
                                  setSelectedDayKey(group.key);
                                  if (!group.slots.some((s) => s.id === selectedSlotId)) {
                                    setSelectedSlotId(null);
                                  }
                                }}
                                className={
                                  isActiveDay
                                    ? "shrink-0 snap-start px-3.5 py-2.5 rounded-xl text-xs font-bold bg-[#1D8B94] text-white border border-[#4FB8B4] shadow-sm cursor-pointer transition"
                                    : isDark
                                    ? "shrink-0 snap-start px-3.5 py-2.5 rounded-xl text-xs font-medium bg-white/5 hover:bg-white/15 text-[#98D8D0] border border-white/10 cursor-pointer transition"
                                    : "shrink-0 snap-start px-3.5 py-2.5 rounded-xl text-xs font-medium bg-white hover:bg-[#E2F4F0] text-[#0A3D4A] border border-[#98D8D0]/50 cursor-pointer transition"
                                }
                              >
                                {group.label}{" "}
                                <span className="opacity-75">
                                  ({formatPersianNumber(group.slots.length)})
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {activeDayGroup && (
                        <div className="space-y-4 pt-2 border-t border-current/10">
                          <p className={isDark ? "text-xs text-[#98D8D0]" : "text-xs text-[#0A3D4A]/80"}>
                            ۲. ساعت‌های آزاد {activeDayGroup.label}:
                          </p>
                          <div className="space-y-4">
                            {activeDayTimeBuckets.map((bucket) => (
                              <div key={bucket.key} className="space-y-2">
                                <div className="text-[11px] font-semibold opacity-75">
                                  {bucket.label}
                                </div>
                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                                  {bucket.items.map((slot) => {
                                    const isSelected = selectedSlotId === slot.id;
                                    return (
                                      <button
                                        key={slot.id}
                                        type="button"
                                        onClick={() => setSelectedSlotId(slot.id)}
                                        className={
                                          isSelected
                                            ? "p-3 rounded-2xl text-xs font-bold bg-[#1D8B94] text-white border border-[#4FB8B4] shadow-md cursor-pointer flex items-center justify-center gap-1.5 transition"
                                            : isDark
                                            ? "p-3 rounded-2xl text-xs font-medium bg-white/5 hover:bg-white/15 text-[#98D8D0] border border-white/10 cursor-pointer flex items-center justify-center gap-1.5 transition"
                                            : "p-3 rounded-2xl text-xs font-medium bg-white hover:bg-[#E2F4F0] text-[#1D8B94] border border-[#98D8D0]/50 cursor-pointer flex items-center justify-center gap-1.5 transition"
                                        }
                                      >
                                        <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                                          <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                                        </svg>
                                        <span>
                                          {formatSlotTimeOnly(slot.start_time)} تا {formatSlotTimeOnly(slot.end_time)}
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="pt-3 flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className={
                      isDark
                        ? "px-5 py-2.5 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/15 text-[#E2F4F0] cursor-pointer transition"
                        : "px-5 py-2.5 rounded-xl text-xs font-semibold bg-[#E2F4F0] hover:bg-[#98D8D0]/40 text-[#04222B] cursor-pointer transition"
                    }
                  >
                    → مرحله قبل
                  </button>

                  <button
                    type="button"
                    disabled={!selectedSlotId}
                    onClick={() => setStep(3)}
                    className="px-5 sm:px-6 py-3 rounded-2xl text-xs sm:text-sm font-bold bg-[#1D8B94] hover:bg-[#4FB8B4] disabled:opacity-50 text-white shadow-lg cursor-pointer transition"
                  >
                    مرحله بعد: وارد کردن مشخصات ←
                  </button>
                </div>
              </div>
            )}

            {/* مرحله ۳: حالت fallback در صورت بارگذاری یا ناموجود شدن اسلات */}
            {confirmedBookingId === null && step === 3 && (!selectedService || !selectedSlot) && (
              <div className="py-8 text-center space-y-4">
                {isLoadingSlots ? (
                  <p className="text-xs opacity-75">در حال بازیابی اطلاعات بازه زمانی انتخاب‌شده...</p>
                ) : (
                  <>
                    <div
                      className={
                        isDark
                          ? "p-5 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-300"
                          : "p-5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800"
                      }
                    >
                      بازه زمانی انتخاب‌شده دیگر در دسترس نیست یا منقضی شده است. لطفاً زمان دیگری انتخاب کنید.
                    </div>
                    {formError && (
                      <p
                        className={
                          isDark
                            ? "text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 px-3 py-2 rounded-xl"
                            : "text-xs text-rose-700 bg-rose-500/10 border border-rose-500/25 px-3 py-2 rounded-xl"
                        }
                      >
                        {formError}
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() => setStep(2)}
                      className="px-5 py-2.5 rounded-xl text-xs font-bold bg-[#1D8B94] hover:bg-[#4FB8B4] text-white cursor-pointer transition"
                    >
                      بازگشت به انتخاب زمان
                    </button>
                  </>
                )}
              </div>
            )}

            {/* مرحله ۳: فرم مشخصات مراجع و تایید نهایی */}
            {confirmedBookingId === null && step === 3 && selectedService && selectedSlot && (
              <form onSubmit={handleConfirmBooking} className="space-y-4 text-right" noValidate>
                <div
                  className={
                    isDark
                      ? "p-4 rounded-2xl bg-[#1D8B94]/15 border border-[#4FB8B4]/30 flex flex-wrap items-center justify-between gap-2 text-xs"
                      : "p-4 rounded-2xl bg-[#E2F4F0] border border-[#1D8B94]/25 flex flex-wrap items-center justify-between gap-2 text-xs"
                  }
                >
                  <div>
                    <span className="opacity-75">خدمت انتخابی: </span>
                    <strong className={isDark ? "text-white" : "text-[#04222B]"}>
                      {selectedService.title} ({formatPersianNumber(selectedService.duration_minutes)} دقیقه)
                    </strong>
                  </div>
                  <div>
                    <span className="opacity-75">زمان جلسه: </span>
                    <strong className={isDark ? "text-[#98D8D0]" : "text-[#1D8B94]"}>
                      {formatSlotDateTime(selectedSlot.start_time)}
                    </strong>
                  </div>
                </div>

                {isLoggedIn && (loggedInUser?.fullName || loggedInUser?.email) && (
                  <div
                    className={
                      isDark
                        ? "px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-[11px] text-[#98D8D0]"
                        : "px-4 py-2.5 rounded-xl bg-[#F2F8F6] border border-[#98D8D0]/40 text-[11px] text-[#0A3D4A]"
                    }
                  >
                    رزرو با حساب کاربری:{" "}
                    <strong>{loggedInUser.fullName || loggedInUser.email}</strong>
                    {loggedInUser.email ? (
                      <>
                        {" "}
                        (<bdi dir="ltr">{loggedInUser.email}</bdi>)
                      </>
                    ) : null}{" "}
                    — در صورت رزرو برای شخص دیگر، می‌توانید نام و ایمیل مراجع را ویرایش کنید.
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">نام و نام خانوادگی مراجع *</label>
                    <input
                      type="text"
                      value={clientName}
                      onBlur={() => setTouched((prev) => ({ ...prev, clientName: true }))}
                      onChange={(e) => {
                        setClientName(e.target.value);
                        clearErrorOnChange();
                      }}
                      placeholder="مثلاً: سارا جلالی"
                      className={getFieldInputClass(showNameError)}
                    />
                    {showNameError && (
                      <p className={isDark ? "mt-1 text-[11px] text-rose-400" : "mt-1 text-[11px] text-rose-600"}>
                        نام و نام خانوادگی باید حداقل ۲ کاراکتر باشد.
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold mb-1.5">شماره موبایل *</label>
                    <input
                      type="tel"
                      dir="ltr"
                      value={clientPhone}
                      onBlur={() => setTouched((prev) => ({ ...prev, clientPhone: true }))}
                      onChange={(e) => {
                        setClientPhone(e.target.value.replace(/[^0-9۰-۹٠-٩+\-\s]/g, ""));
                        clearErrorOnChange();
                      }}
                      placeholder="09123456789"
                      className={getFieldInputClass(showPhoneError, "text-left")}
                    />
                    {showPhoneError ? (
                      <p className={isDark ? "mt-1 text-[11px] text-rose-400" : "mt-1 text-[11px] text-rose-600"}>
                        شماره موبایل باید معتبر و ۱۱ رقمی باشد (مثلاً 09123456789).
                      </p>
                    ) : clientPhone.length > 0 && isPhoneValid ? (
                      <p className={isDark ? "mt-1 text-[11px] text-emerald-400" : "mt-1 text-[11px] text-emerald-700"}>
                        ✓ شماره موبایل معتبر است
                      </p>
                    ) : null}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1.5">نشانی ایمیل (جهت ارسال لینک جلسه) *</label>
                  <input
                    type="email"
                    dir="ltr"
                    value={clientEmail}
                    onBlur={() => setTouched((prev) => ({ ...prev, clientEmail: true }))}
                    onChange={(e) => {
                      setClientEmail(e.target.value);
                      clearErrorOnChange();
                    }}
                    placeholder="client@example.com"
                    className={getFieldInputClass(showEmailError, "text-left")}
                  />
                  {showEmailError && (
                    <p className={isDark ? "mt-1 text-[11px] text-rose-400" : "mt-1 text-[11px] text-rose-600"}>
                      فرمت ایمیل واردشده صحیح نیست (مثلاً client@example.com).
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1.5">توضیحات یا موضوع جلسه (اختیاری)</label>
                  <textarea
                    rows={3}
                    value={notes}
                    onChange={(e) => {
                      setNotes(e.target.value);
                      clearErrorOnChange();
                    }}
                    placeholder="موضوعی که می‌خواهید در جلسه مطرح کنید را بنویسید..."
                    className={getFieldInputClass(false)}
                  />
                </div>

                {selectedService.price > 0 && (
                  <div
                    className={
                      isDark
                        ? "p-3.5 rounded-2xl bg-white/5 border border-white/10 text-[11px] text-[#E2F4F0]/80 leading-relaxed space-y-1"
                        : "p-3.5 rounded-2xl bg-[#F2F8F6] border border-[#98D8D0]/50 text-[11px] text-[#0A3D4A] leading-relaxed space-y-1"
                    }
                  >
                    <p className="font-bold">نحوه پرداخت و قوانین لغو جلسه:</p>
                    <p>
                      • مبلغ جلسه ({formatPrice(selectedService.price)}) به حساب واسط سولوپورتال واریز شده و تا پایان جلسه نزد پلتفرم امانت می‌ماند.
                    </p>
                    <p>
                      • لغو تا ۶ ساعت پس از رزرو (مشروط به باقی‌ماندن بیش از ۲۴ ساعت تا جلسه) کاملاً رایگان و بدون جریمه است؛ پس از آن، بیش از ۲۴ ساعت مانده به جلسه ۱۰٪ و کمتر از ۲۴ ساعت ۲۵٪ جریمه کسر و مابقی عودت داده می‌شود.
                    </p>
                  </div>
                )}

                {formError && (
                  <p
                    role="alert"
                    className={
                      isDark
                        ? "text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 px-3 py-2 rounded-xl"
                        : "text-xs text-rose-700 bg-rose-500/10 border border-rose-500/25 px-3 py-2 rounded-xl"
                    }
                  >
                    {formError}
                  </p>
                )}

                <div className="pt-3 flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className={
                      isDark
                        ? "px-5 py-2.5 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/15 text-[#E2F4F0] cursor-pointer transition"
                        : "px-5 py-2.5 rounded-xl text-xs font-semibold bg-[#E2F4F0] hover:bg-[#98D8D0]/40 text-[#04222B] cursor-pointer transition"
                    }
                  >
                    → تغییر زمان
                  </button>

                  <button
                    type="submit"
                    disabled={isSubmitting || isOwnerPreview}
                    className="px-6 sm:px-7 py-3 rounded-2xl text-xs sm:text-sm font-bold bg-[#1D8B94] hover:bg-[#4FB8B4] disabled:opacity-60 text-white shadow-lg cursor-pointer transition flex items-center justify-center gap-2"
                  >
                    {isSubmitting && (
                      <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                    )}
                    <span>
                      {isOwnerPreview
                        ? "ثبت نوبت (در پیش‌نمایش غیرفعال)"
                        : isSubmitting
                        ? "در حال ثبت اولیه..."
                        : selectedService.price > 0
                        ? "ادامه و پرداخت کارت‌به‌کارت ←"
                        : "تایید و ثبت نهایی نوبت ✓"}
                    </span>
                  </button>
                </div>
              </form>
            )}

            {/* صفحه رسید تایید رزرو */}
            {confirmedBookingId !== null && selectedService && (confirmedSlotSnapshot || selectedSlot) && (
              <div className="py-6 text-center space-y-5">
                <div
                  className={
                    isDark
                      ? "w-16 h-16 rounded-3xl bg-emerald-500/20 border border-emerald-400/30 text-emerald-400 flex items-center justify-center mx-auto"
                      : "w-16 h-16 rounded-3xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-600 flex items-center justify-center mx-auto"
                  }
                >
                  <svg className="w-8 h-8" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                </div>

                <div className="space-y-1.5">
                  <h2 className={isDark ? "text-xl font-extrabold text-white" : "text-xl font-extrabold text-[#04222B]"}>
                    نوبت شما با موفقیت ثبت شد!
                  </h2>
                  <p className={isDark ? "text-xs text-[#98D8D0]" : "text-xs text-[#0A3D4A]/80"}>
                    کد پیگیری رزرو: <strong dir="ltr">SP-{confirmedBookingId}</strong> • جزئیات به ایمیل{" "}
                    <bdi dir="ltr">{clientEmail}</bdi> ارسال شد.
                  </p>
                </div>

                <div
                  className={
                    isDark
                      ? "max-w-md mx-auto p-4 rounded-2xl bg-white/5 border border-white/10 text-right text-xs space-y-2"
                      : "max-w-md mx-auto p-4 rounded-2xl bg-[#E2F4F0]/70 border border-[#98D8D0]/50 text-right text-xs space-y-2"
                  }
                >
                  <div className="flex justify-between">
                    <span className="opacity-75">مراجع:</span>
                    <strong>{clientName}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="opacity-75">مشاور:</span>
                    <strong>{freelancer.full_name}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="opacity-75">خدمت:</span>
                    <strong>{selectedService.title}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="opacity-75">تاریخ و ساعت:</span>
                    <strong>{formatSlotDateTime((confirmedSlotSnapshot || selectedSlot)!.start_time)}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="opacity-75">مبلغ:</span>
                    <strong>{formatPrice(selectedService.price)}</strong>
                  </div>
                  {confirmedTrackingCode && (
                    <div className="flex justify-between">
                      <span className="opacity-75">کد پیگیری کارت‌به‌کارت:</span>
                      <strong dir="ltr">{confirmedTrackingCode}</strong>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="opacity-75">وضعیت مالی:</span>
                    <strong
                      className={
                        confirmedPaymentStatus === "PAID" ||
                        confirmedPaymentStatus === "PAID_HELD" ||
                        confirmedPaymentStatus === "FREE"
                          ? isDark
                            ? "text-emerald-400"
                            : "text-emerald-700"
                          : isDark
                          ? "text-amber-400"
                          : "text-amber-700"
                      }
                    >
                      {confirmedPaymentStatus === "PAID" || confirmedPaymentStatus === "PAID_HELD"
                        ? "واریز ثبت شد (امانت نزد پلتفرم) ✓"
                        : confirmedPaymentStatus === "FREE" || selectedService.price === 0
                        ? "رایگان"
                        : "در انتظار تایید واریز"}
                    </strong>
                  </div>
                  {confirmedMeetingLink && (
                    <div className="pt-2 border-t border-current/10 flex items-center justify-between gap-2">
                      <span className="opacity-75">لینک جلسه آنلاین:</span>
                      <a
                        href={confirmedMeetingLink}
                        target="_blank"
                        rel="noreferrer"
                        className="px-3 py-1 rounded-lg bg-[#1D8B94] hover:bg-[#4FB8B4] text-white font-bold transition"
                      >
                        ورود به جلسه ↗
                      </a>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                  {confirmedBookingId !== null && confirmedSlotSnapshot && selectedService && freelancer && (
                    <a
                      href={buildGoogleCalendarUrl(
                        confirmedBookingId,
                        confirmedSlotSnapshot,
                        selectedService.title,
                        freelancer.full_name,
                        confirmedMeetingLink
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className={
                        isDark
                          ? "px-4 py-2.5 rounded-xl text-xs font-bold bg-sky-500/20 hover:bg-sky-500/35 text-sky-300 border border-sky-400/30 transition"
                          : "px-4 py-2.5 rounded-xl text-xs font-bold bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-300 transition"
                      }
                    >
                      📅 افزودن به تقویم گوگل ↗
                    </a>
                  )}
                  {confirmedBookingId !== null && (
                    <a
                      href={`${getApiV1Base()}/bookings/${confirmedBookingId}/calendar.ics`}
                      className={
                        isDark
                          ? "px-4 py-2.5 rounded-xl text-xs font-bold bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-300 border border-emerald-400/30 transition"
                          : "px-4 py-2.5 rounded-xl text-xs font-bold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 transition"
                      }
                    >
                      📥 ذخیره در تقویم دستگاه
                    </a>
                  )}
                  {confirmedBookingId !== null && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(`SP-${confirmedBookingId}`);
                          setBookingCodeCopied(true);
                          setTimeout(() => setBookingCodeCopied(false), 2000);
                        } catch {
                          // نادیده گرفتن
                        }
                      }}
                      className={
                        isDark
                          ? "px-4 py-2.5 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/15 text-[#E2F4F0] border border-white/15 cursor-pointer transition"
                          : "px-4 py-2.5 rounded-xl text-xs font-semibold bg-[#F2F8F6] hover:bg-[#E2F4F0] text-[#04222B] border border-[#98D8D0]/60 cursor-pointer transition"
                      }
                    >
                      {bookingCodeCopied ? "✓ کد رزرو کپی شد" : `کپی کد SP-${confirmedBookingId}`}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleResetWizard}
                    className="px-5 py-2.5 rounded-xl text-xs font-bold bg-[#1D8B94] hover:bg-[#4FB8B4] text-white cursor-pointer transition"
                  >
                    رزرو یک نوبت جدید
                  </button>
                  {isLoggedIn && (
                    <a
                      href="/dashboard?tab=my-bookings"
                      className={
                        isDark
                          ? "px-5 py-2.5 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/15 text-[#98D8D0] border border-white/15 transition"
                          : "px-5 py-2.5 rounded-xl text-xs font-semibold bg-[#E2F4F0] hover:bg-[#98D8D0]/40 text-[#1D8B94] border border-[#1D8B94]/25 transition"
                      }
                    >
                      نوبت‌های من
                    </a>
                  )}
                  <a
                    href="/book"
                    className={
                      isDark
                        ? "px-5 py-2.5 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/15 text-[#E2F4F0] border border-white/15 transition"
                        : "px-5 py-2.5 rounded-xl text-xs font-semibold bg-[#E2F4F0] hover:bg-[#98D8D0]/40 text-[#04222B] border border-[#1D8B94]/25 transition"
                    }
                  >
                    فهرست متخصصان
                  </a>
                </div>
              </div>
            )}

            {/* بخش نظرات و امتیاز مراجعان */}
            {reviewsSummary && reviewsSummary.items.length > 0 && (
              <div
                className={
                  isDark
                    ? "pt-5 border-t border-white/10 space-y-3 text-right"
                    : "pt-5 border-t border-[#98D8D0]/40 space-y-3 text-right"
                }
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold">
                    نظرات مراجعان ({formatPersianNumber(reviewsSummary.total_reviews)})
                  </h3>
                  <span className={isDark ? "text-xs font-bold text-amber-400" : "text-xs font-bold text-amber-600"}>
                    ★ {reviewsSummary.average_rating.toLocaleString("fa-IR")} از ۵
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {reviewsSummary.items.slice(0, 6).map((rev) => (
                    <div
                      key={rev.id}
                      className={
                        isDark
                          ? "p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-1.5"
                          : "p-3.5 rounded-2xl bg-[#F2F8F6] border border-[#98D8D0]/40 space-y-1.5"
                      }
                    >
                      <div className="flex items-center justify-between text-xs">
                        <strong>{rev.client_name}</strong>
                        <span className={isDark ? "text-amber-400 font-bold" : "text-amber-600 font-bold"}>
                          {"★".repeat(rev.rating)}
                        </span>
                      </div>
                      {rev.comment && (
                        <p className="text-[11px] opacity-80 leading-relaxed">{rev.comment}</p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* مودال الزام به احراز هویت */}
      {showAuthModal && (
        <div
          onClick={() => setShowAuthModal(false)}
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className={
              isDark
                ? "max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 rounded-3xl border bg-[#04222B] border-white/20 text-center space-y-5 shadow-2xl"
                : "max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 rounded-3xl border bg-white border-[#98D8D0] text-center space-y-5 shadow-2xl"
            }
          >
            <div
              className={
                isDark
                  ? "w-12 h-12 rounded-2xl bg-[#1D8B94]/20 text-[#4FB8B4] flex items-center justify-center mx-auto"
                  : "w-12 h-12 rounded-2xl bg-[#1D8B94]/15 text-[#1D8B94] flex items-center justify-center mx-auto"
              }
            >
              <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
            </div>

            <div className="space-y-2">
              <h3 className={isDark ? "text-lg font-extrabold text-white" : "text-lg font-extrabold text-[#04222B]"}>
                برای ثبت نوبت، وارد حساب کاربری شوید
              </h3>
              <p className="text-xs opacity-75 leading-relaxed">
                لطفاً وارد حساب کاربری خود شوید یا ثبت‌نام کنید تا نوبت با نام شما ثبت شده و رسید آن برایتان ارسال شود.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  if (slug) {
                    sessionStorage.setItem(
                      `soloportal_pending_booking_${slug}`,
                      JSON.stringify({
                        step,
                        selectedServiceId,
                        selectedSlotId,
                        selectedDayKey,
                        clientName,
                        clientEmail,
                        clientPhone,
                        notes,
                      })
                    );
                  }
                  setShowAuthModal(false);
                  router.push(`/login?redirect=/book/${slug}`);
                }}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl text-xs font-bold bg-[#1D8B94] hover:bg-[#4FB8B4] text-white cursor-pointer transition"
              >
                رفتن به صفحه ورود / ثبت‌نام
              </button>
              <button
                type="button"
                onClick={() => setShowAuthModal(false)}
                className={
                  isDark
                    ? "w-full sm:w-auto px-5 py-2.5 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/15 text-[#E2F4F0] cursor-pointer transition"
                    : "w-full sm:w-auto px-5 py-2.5 rounded-xl text-xs font-semibold bg-[#E2F4F0] hover:bg-[#98D8D0]/40 text-[#04222B] cursor-pointer transition"
                }
              >
                بازگشت به همین صفحه
              </button>
            </div>
          </div>
        </div>
      )}

      {/* مودال پرداخت کارت‌به‌کارت (حساب واسط پلتفرم) */}
      {pendingPaymentBookingId !== null && selectedService && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            role="dialog"
            aria-modal="true"
            onSubmit={handleCardTransferSubmit}
            noValidate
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

            {/* باکس شماره کارت واسط پلتفرم */}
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
                  onClick={handleCopyCardNumber}
                  className="px-3 py-1.5 rounded-xl text-[11px] font-bold bg-[#1D8B94] hover:bg-[#4FB8B4] text-white cursor-pointer transition shrink-0"
                >
                  {isCardCopied ? "کپی شد ✓" : "کپی کارت"}
                </button>
              </div>
            </div>

            {/* خلاصه سفارش و مبلغ */}
            <div
              className={
                isDark
                  ? "p-3.5 rounded-2xl bg-white/5 border border-white/10 text-xs space-y-2"
                  : "p-3.5 rounded-2xl bg-[#F2F8F6] border border-[#98D8D0]/40 text-xs space-y-2"
              }
            >
              <div className="flex justify-between gap-2">
                <span className="opacity-70 shrink-0">کد رزرو:</span>
                <strong dir="ltr">SP-{pendingPaymentBookingId}</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="opacity-70 shrink-0">مشاور:</span>
                <strong className="min-w-0 break-words text-left">{freelancer?.full_name}</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="opacity-70 shrink-0">خدمت:</span>
                <strong className="min-w-0 break-words text-left">{selectedService.title}</strong>
              </div>
              <div className="flex justify-between gap-2 pt-2 border-t border-current/10">
                <span className="opacity-70 shrink-0">مبلغ قابل واریز:</span>
                <strong className={isDark ? "text-sm text-[#4FB8B4]" : "text-sm text-[#1D8B94]"}>
                  {formatPrice(selectedService.price)}
                </strong>
              </div>
              <div className={`pt-1.5 text-[11px] font-semibold ${isDark ? "text-amber-400" : "text-amber-700"}`}>
                {paymentCountdownSeconds !== null && paymentCountdownSeconds > 0
                  ? `⏱ مهلت باقی‌مانده برای ثبت کد پیگیری: ${Math.floor(paymentCountdownSeconds / 60)
                      .toLocaleString("fa-IR")
                      .padStart(2, "۰")}:${(paymentCountdownSeconds % 60)
                      .toLocaleString("fa-IR")
                      .padStart(2, "۰")}`
                  : paymentCountdownSeconds === 0
                  ? "⚠️ مهلت ۱۵ دقیقه‌ای این رزرو به پایان رسیده است؛ لطفاً دوباره نوبت بگیرید."
                  : "⏱ این بازه زمانی تا ۱۵ دقیقه برای شما رزرو موقت شده است؛ در صورت عدم ثبت کد پیگیری به‌صورت خودکار آزاد می‌شود."}
              </div>
            </div>

            {/* ورودی ۴ رقم آخر کارت مبدا و کد پیگیری تراکنش */}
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
                  value={payerCardLast4}
                  onBlur={() => setTouched((prev) => ({ ...prev, payerCardLast4: true }))}
                  onChange={(e) => {
                    setPayerCardLast4(toEnglishDigits(e.target.value).replace(/\D/g, "").slice(0, 4));
                    clearErrorOnChange();
                  }}
                  placeholder="مثلاً: 7411"
                  className={getFieldInputClass(showPayerCardError, "text-center font-mono tracking-[0.25em]")}
                />
                {showPayerCardError ? (
                  <p className={isDark ? "mt-1 text-[11px] text-rose-400" : "mt-1 text-[11px] text-rose-600"}>
                    دقیقاً ۴ رقم آخر کارت خود را وارد کنید.
                  </p>
                ) : payerCardLast4.length > 0 && isPayerCardValid ? (
                  <p className={isDark ? "mt-1 text-[11px] text-emerald-400" : "mt-1 text-[11px] text-emerald-700"}>
                    ✓ کارت مبدا معتبر است
                  </p>
                ) : null}
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1.5">
                  کد پیگیری بانکی *
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={transferTrackingCode}
                  onBlur={() => setTouched((prev) => ({ ...prev, trackingCode: true }))}
                  onChange={(e) => {
                    setTransferTrackingCode(e.target.value.replace(/[^0-9۰-۹٠-٩a-zA-Z\-]/g, ""));
                    clearErrorOnChange();
                  }}
                  placeholder="مثلاً: 48291045"
                  className={getFieldInputClass(showTrackingError, "text-left font-mono")}
                />
                {showTrackingError ? (
                  <p className={isDark ? "mt-1 text-[11px] text-rose-400" : "mt-1 text-[11px] text-rose-600"}>
                    حداقل ۴ رقم یا کاراکتر باشد.
                  </p>
                ) : transferTrackingCode.length > 0 && isTrackingValid ? (
                  <p className={isDark ? "mt-1 text-[11px] text-emerald-400" : "mt-1 text-[11px] text-emerald-700"}>
                    ✓ کد پیگیری قابل ثبت است
                  </p>
                ) : null}
              </div>
            </div>

            {/* یادآوری قوانین جریمه پلکانی */}
            <p className="text-[11px] opacity-75 leading-relaxed">
              قانون لغو: تا ۶ ساعت پس از رزرو رایگان است (مشروط به باقی‌ماندن بیش از ۲۴ ساعت تا جلسه)؛ پس از آن تا ۲۴ ساعت قبل ۱۰٪ و کمتر از ۲۴ ساعت ۲۵٪ جریمه کسر می‌شود.
            </p>

            {formError && (
              <p
                role="alert"
                className={
                  isDark
                    ? "text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 px-3 py-2 rounded-xl"
                    : "text-xs text-rose-700 bg-rose-500/10 border border-rose-500/25 px-3 py-2 rounded-xl"
                }
              >
                {formError}
              </p>
            )}

            <div className="flex flex-col sm:flex-row items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={isProcessingPayment}
                onClick={handleCardTransferCancel}
                className={
                  isDark
                    ? "w-full sm:w-auto px-4 py-2.5 rounded-xl text-xs font-semibold bg-rose-500/15 hover:bg-rose-500 text-rose-300 hover:text-white cursor-pointer transition"
                    : "w-full sm:w-auto px-4 py-2.5 rounded-xl text-xs font-semibold bg-rose-500/10 hover:bg-rose-500 text-rose-600 hover:text-white cursor-pointer transition"
                }
              >
                انصراف از رزرو
              </button>
              <button
                type="submit"
                disabled={isProcessingPayment || paymentCountdownSeconds === 0}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white cursor-pointer transition shadow-md flex items-center justify-center gap-2"
              >
                {isProcessingPayment && (
                  <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                )}
                <span>
                  {isProcessingPayment ? "در حال ثبت واریز..." : "ثبت کد پیگیری و تایید رزرو ✓"}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* فوتر ساده */}
      <footer className="py-5 text-center text-xs opacity-70 relative z-10">
        © ۱۴۰۵ سولوپورتال · سامانه رزرو آنلاین نوبت
      </footer>
    </div>
  );
}
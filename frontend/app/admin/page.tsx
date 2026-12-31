"use client";

import { useState, useEffect, useLayoutEffect, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiRequest, ApiError, logoutSession } from "@/lib/api";

interface AdminOverview {
  total_users: number;
  verified_users: number;
  active_specialists: number;
  total_bookings: number;
  held_amount: number;
  held_count: number;
  held_fee_estimate?: number;
  released_amount: number;
  released_fee_earned?: number;
  refund_pending_amount: number;
  refund_pending_count: number;
  refunded_amount: number;
  total_penalty_income?: number;
  platform_fee_estimate: number;
}

interface PlatformPaymentSettings {
  escrow_card_number: string;
  escrow_card_holder: string;
  commission_percent: number;
  updated_at?: string | null;
  bale_token_configured?: boolean;
  bale_configured?: boolean;
  bale_chat_ids_count?: number;
}

interface BaleDiscoveredChat {
  chat_id: string;
  type: string;
  title: string;
  username?: string | null;
}

interface AdminBookingRow {
  id: number;
  code: string;
  status: string;
  payment_status: string;
  price_snapshot: number;
  amount_paid: number;
  commission_amount?: number;
  host_net_payout?: number;
  penalty_amount: number;
  refund_amount: number;
  tracking_code?: string | null;
  payer_card_last4?: string | null;
  paid_at?: string | null;
  payment_method?: string | null;
  client_name: string;
  client_email: string;
  client_phone: string;
  client_refund_card?: string | null;
  cancel_reason?: string | null;
  host_name: string;
  host_slug: string;
  host_bank_card_number?: string | null;
  host_bank_card_holder?: string | null;
  service_title: string;
  start_time?: string | null;
  completed_at?: string | null;
  settled_at?: string | null;
  settlement_reference?: string | null;
  created_at: string;
}

interface AdminUserRow {
  id: number;
  full_name: string;
  email: string;
  slug: string;
  role: string;
  is_active: boolean;
  is_email_verified: boolean;
  bank_card_number?: string | null;
  created_at: string;
}

interface AuditLogRow {
  id: number;
  actor_id?: number | null;
  action: string;
  entity_type: string;
  entity_id?: number | null;
  details?: string | null;
  ip_address?: string | null;
  created_at: string;
}

type AdminTab = "finance" | "users" | "audit" | "settings";

const toEnglishDigits = (val: string) =>
  val
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));

const formatToman = (val: number) => `${(val || 0).toLocaleString("fa-IR")} تومان`;

const formatJalali = (iso?: string | null) => {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("fa-IR", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Tehran",
    });
  } catch {
    return iso;
  }
};

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  FREE: "رایگان",
  PENDING: "در انتظار پرداخت",
  EXPIRED: "منقضی‌شده",
  PAID: "پرداخت‌شده",
  PAID_HELD: "در حساب واسط",
  RELEASED: "تسویه‌شده",
  REFUND_PENDING: "در صف بازگشت وجه",
  REFUNDED: "بازگشت‌داده‌شده",
};

const BOOKING_STATUS_LABELS: Record<string, string> = {
  CONFIRMED: "تاییدشده",
  COMPLETED: "انجام‌شده",
  CANCELLED: "لغوشده",
  CANCEL_PENDING_HOST: "در انتظار تایید متخصص",
  CANCEL_PENDING_CLIENT: "در انتظار تایید مراجع",
};

const AUDIT_ACTION_LABELS: Record<string, string> = {
  "user.registered": "ثبت‌نام کاربر جدید",
  "user.registered_verified": "ثبت‌نام تاییدشده با ایمیل",
  "auth.login_success": "ورود موفق به حساب",
  "auth.login_failed": "تلاش ناموفق ورود",
  "auth.logout": "خروج از حساب",
  "auth.logout_all": "خروج از همه دستگاه‌ها",
  "auth.password_changed": "تغییر رمز عبور",
  "auth.password_reset_completed": "بازیابی رمز عبور",
  "auth.email_verified": "تایید نشانی ایمیل",
  "auth.otp_login_success": "ورود با کد ایمیل",
  "auth.otp_requested.email_verify": "ارسال کد تایید ایمیل",
  "auth.otp_requested.register_verify": "ارسال کد تایید ثبت‌نام",
  "auth.otp_requested.login_otp": "ارسال کد ورود با ایمیل",
  "auth.otp_requested.password_reset": "ارسال کد بازیابی رمز عبور",
  "auth.refresh_reuse_detected": "هشدار امنیتی نشست",
  "booking.cancelled": "لغو نوبت",
  "booking.cancel_approved": "تایید لغو نوبت",
  "booking.completed": "ثبت انجام جلسه",
  "booking.rescheduled": "جابه‌جایی زمان نوبت",
  "admin.escrow_released": "آزادسازی و تسویه وجه",
  "admin.refund_completed": "تکمیل بازگشت وجه",
  "admin.user_updated": "ویرایش وضعیت کاربر",
  "admin.payment_settings_updated": "ویرایش کارت حساب واسط",
};

const ENTITY_TYPE_LABELS: Record<string, string> = {
  user: "کاربر",
  booking: "نوبت",
  service: "خدمت",
  platform_settings: "تنظیمات مالی",
};

const AUDIT_DETAIL_KEYS: Record<string, string> = {
  slug: "شناسه صفحه",
  role: "نقش",
  verified: "تاییدشده",
  amount_paid: "مبلغ پرداختی",
  net_payout: "سهم متخصص",
  refund_amount: "مبلغ بازگشت",
  penalty_amount: "جریمه",
  ref: "کد مرجع",
  requested_by: "درخواست‌کننده",
  reason: "علت",
  escrow_card_last4: "۴ رقم آخر کارت واسط",
  escrow_card_holder: "صاحب حساب واسط",
  old_slot_id: "بازه قبلی",
  new_slot_id: "بازه جدید",
  is_active: "وضعیت فعال",
  is_email_verified: "تایید ایمیل",
};

const formatAuditDetails = (raw?: string | null): string => {
  if (!raw || !raw.trim()) return "—";
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const parts = Object.entries(parsed)
        .filter(([, val]) => val !== null && val !== undefined && val !== "")
        .map(([k, val]) => {
          const label = AUDIT_DETAIL_KEYS[k] || k;
          let displayVal = String(val);
          if (val === true) displayVal = "بله";
          else if (val === false) displayVal = "خیر";
          else if (k === "role") displayVal = val === "admin" ? "مدیر" : "کاربر";
          else if (k === "requested_by") displayVal = val === "client" ? "مراجع" : "متخصص";
          else if (typeof val === "number" && (k.includes("amount") || k.includes("payout"))) {
            displayVal = formatToman(val);
          }
          return `${label}: ${displayVal}`;
        });
      return parts.length > 0 ? parts.join(" · ") : "—";
    }
  } catch {
    // fallback below
  }
  return raw;
};

const escapeCsvCell = (val: unknown): string => {
  let str = val === null || val === undefined ? "" : String(val);
  // جلوگیری از تزریق فرمول اکسل (CSV Formula Injection)
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
};

export default function AdminPanelPage() {
  const router = useRouter();
  const [isDark, setIsDark] = useState(false);
  const [isMounted, setIsMounted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [bookingsLoading, setBookingsLoading] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [adminEmail, setAdminEmail] = useState("");
  const [adminId, setAdminId] = useState<number | null>(null);

  const [tab, setTab] = useState<AdminTab>("finance");
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [bookings, setBookings] = useState<AdminBookingRow[]>([]);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);

  const [paymentFilter, setPaymentFilter] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [debouncedSearch, setDebouncedSearch] = useState<string>("");
  const [toast, setToast] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [settleTarget, setSettleTarget] = useState<{
    booking: AdminBookingRow;
    action: "release" | "refund";
  } | null>(null);
  const [settleRef, setSettleRef] = useState("");
  const [settling, setSettling] = useState(false);

  const [escrowCardInput, setEscrowCardInput] = useState("");
  const [escrowHolderInput, setEscrowHolderInput] = useState("");
  const [escrowUpdatedAt, setEscrowUpdatedAt] = useState<string | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);

  const [baleTokenConfigured, setBaleTokenConfigured] = useState(false);
  const [baleConfigured, setBaleConfigured] = useState(false);
  const [baleChatCount, setBaleChatCount] = useState(0);
  const [baleChats, setBaleChats] = useState<BaleDiscoveredChat[]>([]);
  const [baleDiscovering, setBaleDiscovering] = useState(false);
  const [baleTesting, setBaleTesting] = useState(false);

  const showToast = useCallback((type: "ok" | "err", text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  }, []);

  useLayoutEffect(() => {
    const savedTheme = localStorage.getItem("soloportal_theme");
    if (savedTheme !== null) setIsDark(savedTheme === "dark");
    setIsMounted(true);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 350);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    if (!settleTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSettleTarget(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [settleTarget]);

  const loadBookingsOnly = useCallback(async (filter: string, q: string) => {
    setBookingsLoading(true);
    try {
      const bookingQuery = new URLSearchParams();
      if (filter) bookingQuery.set("payment_status", filter);
      if (q) bookingQuery.set("q", q);
      const bQs = bookingQuery.toString() ? `?${bookingQuery.toString()}` : "";
      const bList = await apiRequest<AdminBookingRow[]>(`/admin/bookings${bQs}`, { method: "GET" }, true);
      setBookings(bList);
    } catch (err: unknown) {
      showToast("err", err instanceof Error ? err.message : "خطا در بارگذاری فهرست تراکنش‌ها.");
    } finally {
      setBookingsLoading(false);
    }
  }, [showToast]);

  const loadAllAdminData = useCallback(async () => {
    setLoading(true);
    try {
      const me = await apiRequest<{ id: number; email: string; role?: string }>(
        "/auth/me",
        { method: "GET" },
        true
      );
      setAdminEmail(me.email);
      setAdminId(me.id);
      if ((me.role || "user").toLowerCase() !== "admin") {
        setForbidden(true);
        setLoading(false);
        return;
      }
      setForbidden(false);

      const [ov, bList, uList, logs, payCfg] = await Promise.all([
        apiRequest<AdminOverview>("/admin/overview", { method: "GET" }, true),
        apiRequest<AdminBookingRow[]>("/admin/bookings", { method: "GET" }, true),
        apiRequest<AdminUserRow[]>("/admin/users", { method: "GET" }, true),
        apiRequest<AuditLogRow[]>("/admin/audit-logs", { method: "GET" }, true),
        apiRequest<PlatformPaymentSettings>("/admin/settings/payment", { method: "GET" }, true).catch(
          () => null
        ),
      ]);
      setOverview(ov);
      setBookings(bList);
      setUsers(uList);
      setAuditLogs(logs);
      if (payCfg) {
        setEscrowCardInput(payCfg.escrow_card_number || "");
        setEscrowHolderInput(payCfg.escrow_card_holder || "");
        setEscrowUpdatedAt(payCfg.updated_at || null);
        setBaleTokenConfigured(Boolean(payCfg.bale_token_configured));
        setBaleConfigured(Boolean(payCfg.bale_configured));
        setBaleChatCount(payCfg.bale_chat_ids_count || 0);
      }
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/login?mode=login&redirect=/admin");
        return;
      }
      if (err instanceof ApiError && err.status === 403) {
        setForbidden(true);
      } else {
        showToast("err", err instanceof Error ? err.message : "خطا در بارگذاری پنل مدیریت.");
      }
    } finally {
      setLoading(false);
    }
  }, [router, showToast]);

  useEffect(() => {
    if (isMounted) {
      loadAllAdminData();
    }
  }, [isMounted, loadAllAdminData]);

  useEffect(() => {
    if (isMounted && !loading && !forbidden) {
      loadBookingsOnly(paymentFilter, debouncedSearch);
    }
  }, [isMounted, loading, forbidden, paymentFilter, debouncedSearch, loadBookingsOnly]);

  const handleSettleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settleTarget || settleRef.trim().length < 3) {
      showToast("err", "کد مرجع بانکی باید حداقل ۳ کاراکتر باشد.");
      return;
    }
    setSettling(true);
    try {
      const path =
        settleTarget.action === "release"
          ? `/admin/bookings/${settleTarget.booking.id}/release`
          : `/admin/bookings/${settleTarget.booking.id}/refund`;
      await apiRequest(
        path,
        {
          method: "POST",
          body: JSON.stringify({ settlement_reference: settleRef.trim() }),
        },
        true
      );
      showToast(
        "ok",
        settleTarget.action === "release"
          ? `وجه نوبت ${settleTarget.booking.code} با موفقیت آزاد و تسویه شد.`
          : `بازگشت وجه نوبت ${settleTarget.booking.code} با موفقیت ثبت شد.`
      );
      setSettleTarget(null);
      setSettleRef("");
      await loadAllAdminData();
    } catch (err: unknown) {
      showToast("err", err instanceof Error ? err.message : "خطا در ثبت تسویه.");
    } finally {
      setSettling(false);
    }
  };

  const handleSaveEscrowSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const digits = toEnglishDigits(escrowCardInput).replace(/\D/g, "");
    if (digits.length !== 16) {
      showToast("err", "شماره کارت حساب واسط باید دقیقاً ۱۶ رقم باشد.");
      return;
    }
    if (escrowHolderInput.trim().length < 2) {
      showToast("err", "نام صاحب حساب واسط باید حداقل ۲ کاراکتر باشد.");
      return;
    }
    setSavingSettings(true);
    try {
      const updated = await apiRequest<PlatformPaymentSettings & { message?: string }>(
        "/admin/settings/payment",
        {
          method: "PUT",
          body: JSON.stringify({
            escrow_card_number: digits,
            escrow_card_holder: escrowHolderInput.trim(),
          }),
        },
        true
      );
      setEscrowCardInput(updated.escrow_card_number);
      setEscrowHolderInput(updated.escrow_card_holder);
      setEscrowUpdatedAt(updated.updated_at || null);
      showToast("ok", updated.message || "مشخصات حساب واسط ذخیره شد.");
    } catch (err: unknown) {
      showToast("err", err instanceof Error ? err.message : "خطا در ذخیره تنظیمات حساب واسط.");
    } finally {
      setSavingSettings(false);
    }
  };

  const handleDiscoverBaleChats = async () => {
    setBaleDiscovering(true);
    try {
      const res = await apiRequest<{ chats: BaleDiscoveredChat[] }>(
        "/admin/settings/bale/chats",
        { method: "GET" },
        true
      );
      const list = Array.isArray(res?.chats) ? res.chats : [];
      setBaleChats(list);
      if (list.length === 0) {
        showToast(
          "err",
          "هنوز هیچ گفتگویی پیدا نشد؛ ابتدا در بله یک پیام (مثل /start) به بات خود بفرستید و دوباره تلاش کنید."
        );
      } else {
        showToast("ok", `${list.length.toLocaleString("fa-IR")} گفتگو/گروه شناسایی شد.`);
      }
    } catch (err: unknown) {
      showToast("err", err instanceof Error ? err.message : "خطا در شناسایی چت‌های بله.");
    } finally {
      setBaleDiscovering(false);
    }
  };

  const handleSendBaleTest = async (customChatId?: string) => {
    setBaleTesting(true);
    try {
      const res = await apiRequest<{ message?: string }>(
        "/admin/settings/bale/test",
        {
          method: "POST",
          body: JSON.stringify(customChatId ? { chat_id: customChatId } : {}),
        },
        true
      );
      showToast("ok", res?.message || "پیام تست با موفقیت به بله ارسال شد.");
    } catch (err: unknown) {
      showToast("err", err instanceof Error ? err.message : "خطا در ارسال پیام تست به بله.");
    } finally {
      setBaleTesting(false);
    }
  };

  const handleExportCsv = () => {
    if (bookings.length === 0) {
      showToast("err", "تراکنشی برای خروجی اکسل وجود ندارد.");
      return;
    }
    const headers = [
      "کد نوبت",
      "تاریخ ثبت",
      "زمان پرداخت",
      "زمان جلسه",
      "عنوان خدمت",
      "مبدا (نام مراجع)",
      "موبایل مراجع",
      "ایمیل مراجع",
      "۴ رقم آخر کارت مبدا",
      "کد پیگیری واریز",
      "مقصد (نام متخصص)",
      "شماره کارت تسویه متخصص",
      "نام صاحب حساب متخصص",
      "کل مبلغ واریزی (تومان)",
      "سهم خالص متخصص ۹۵٪ (تومان)",
      "کارمزد پلتفرم ۵٪ (تومان)",
      "جریمه لغو (تومان)",
      "مبلغ بازگشت وجه (تومان)",
      "کارت بازگشت وجه مراجع",
      "وضعیت مالی",
      "وضعیت نوبت",
      "کد مرجع تسویه/بازگشت",
      "زمان تسویه",
    ];
    const rows = bookings.map((b) => {
      const gross = b.amount_paid || b.price_snapshot || 0;
      const fee =
        b.commission_amount ??
        (["PAID", "PAID_HELD", "RELEASED"].includes((b.payment_status || "").toUpperCase())
          ? Math.round(gross * 0.05)
          : 0);
      const net =
        b.host_net_payout ??
        (["PAID", "PAID_HELD", "RELEASED"].includes((b.payment_status || "").toUpperCase())
          ? Math.max(0, gross - fee)
          : 0);
      return [
        b.code,
        formatJalali(b.created_at),
        formatJalali(b.paid_at),
        formatJalali(b.start_time),
        b.service_title,
        b.client_name,
        b.client_phone,
        b.client_email,
        b.payer_card_last4 ? `****-${b.payer_card_last4}` : "",
        b.tracking_code || "",
        b.host_name,
        b.host_bank_card_number || "",
        b.host_bank_card_holder || "",
        gross,
        net,
        fee,
        b.penalty_amount || 0,
        b.refund_amount || 0,
        b.client_refund_card || "",
        PAYMENT_STATUS_LABELS[b.payment_status] || b.payment_status,
        BOOKING_STATUS_LABELS[b.status] || b.status,
        b.settlement_reference || "",
        formatJalali(b.settled_at),
      ]
        .map(escapeCsvCell)
        .join(",");
    });
    const csvContent = "\uFEFF" + [headers.map(escapeCsvCell).join(","), ...rows].join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `timeeno-transactions-${stamp}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast("ok", `فایل اکسل (${bookings.length.toLocaleString("fa-IR")} تراکنش) دانلود شد.`);
  };

  const handleToggleUser = async (
    u: AdminUserRow,
    patch: { role?: string; is_active?: boolean; is_email_verified?: boolean }
  ) => {
    try {
      await apiRequest(
        `/admin/users/${u.id}`,
        { method: "PATCH", body: JSON.stringify(patch) },
        true
      );
      showToast("ok", `تغییرات حساب ${u.full_name} ذخیره شد.`);
      await loadAllAdminData();
    } catch (err: unknown) {
      showToast("err", err instanceof Error ? err.message : "خطا در بروزرسانی کاربر.");
    }
  };

  const copyText = async (txt: string, label: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      showToast("ok", `${label} کپی شد.`);
    } catch {
      showToast("err", "امکان کپی خودکار وجود ندارد؛ لطفاً دستی کپی کنید.");
    }
  };

  if (!isMounted) return <div className="min-h-screen bg-transparent" />;

  const cardClass = isDark
    ? "rounded-2xl border border-white/10 bg-[#04222B]/80 backdrop-blur-xl p-4 sm:p-5"
    : "rounded-2xl border border-[#98D8D0]/60 bg-white/95 backdrop-blur-xl p-4 sm:p-5 shadow-sm";

  const dividerClass = isDark ? "divide-y divide-white/10" : "divide-y divide-[#98D8D0]/35";
  const rowHoverClass = isDark ? "hover:bg-white/5" : "hover:bg-[#F2F8F6]";

  if (forbidden) {
    return (
      <div
        dir="rtl"
        className={
          isDark
            ? "min-h-screen bg-gradient-to-br from-[#04222B] via-[#0A3D4A] to-[#10606F] text-[#E2F4F0] flex items-center justify-center p-6"
            : "min-h-screen bg-[#F2F8F6] text-[#04222B] flex items-center justify-center p-6"
        }
      >
        <div className={`${cardClass} max-w-md w-full text-center space-y-4`}>
          <div className="text-3xl">🔒</div>
          <h1 className="text-lg font-extrabold">دسترسی مجاز نیست</h1>
          <p className="text-xs opacity-80 leading-relaxed">
            بخش مدیریت مالی و گزارش‌های سامانه فقط برای حساب‌های دارای نقش <strong>مدیر سیستم</strong> در دسترس است.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <Link
              href="/dashboard"
              className="px-5 py-2.5 rounded-xl bg-[#1D8B94] hover:bg-[#4FB8B4] text-white text-xs font-bold transition"
            >
              بازگشت به داشبورد من
            </Link>
            <Link
              href="/"
              className={
                isDark
                  ? "px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-[#E2F4F0] text-xs font-semibold transition"
                  : "px-5 py-2.5 rounded-xl bg-[#E2F4F0] hover:bg-[#98D8D0]/50 text-[#04222B] text-xs font-semibold transition"
              }
            >
              صفحه اصلی
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      dir="rtl"
      className={
        isDark
          ? "min-h-screen bg-gradient-to-br from-[#04222B] via-[#0A3D4A] to-[#10606F] text-[#E2F4F0] font-sans"
          : "min-h-screen bg-gradient-to-br from-[#E2F4F0] via-[#F2F8F6] to-white text-[#04222B] font-sans"
      }
    >
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 left-5 z-50 px-4 py-3 rounded-2xl text-xs font-bold shadow-xl border ${
            toast.type === "ok"
              ? "bg-emerald-600 text-white border-emerald-400"
              : "bg-rose-600 text-white border-rose-400"
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* هدر پنل مدیریت */}
      <header
        className={
          isDark
            ? "sticky top-0 z-40 border-b border-white/10 bg-[#04222B]/80 backdrop-blur-md"
            : "sticky top-0 z-40 border-b border-[#98D8D0]/50 bg-white/90 backdrop-blur-md"
        }
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              title="بازگشت به صفحه اصلی"
              className="w-10 h-10 rounded-2xl bg-[#1D8B94] hover:bg-[#4FB8B4] text-white font-bold flex items-center justify-center transition"
            >
              س
            </Link>
            <div>
              <h1 className="text-base sm:text-lg font-extrabold">پنل مدیریت و تسویه مالی</h1>
              <p className="text-[11px] opacity-70" dir="ltr">
                {adminEmail}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const next = !isDark;
                setIsDark(next);
                localStorage.setItem("soloportal_theme", next ? "dark" : "light");
              }}
              className={
                isDark
                  ? "px-3 py-2 rounded-xl border border-white/15 bg-white/10 hover:bg-white/20 text-xs cursor-pointer transition"
                  : "px-3 py-2 rounded-xl border border-[#98D8D0] bg-[#F2F8F6] hover:bg-[#E2F4F0] text-[#04222B] text-xs cursor-pointer transition"
              }
            >
              {isDark ? "☀️ روشن" : "🌙 تیره"}
            </button>
            <Link
              href="/"
              className={
                isDark
                  ? "px-3 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium transition"
                  : "px-3 py-2 rounded-xl border border-[#98D8D0] bg-white hover:bg-[#E2F4F0] text-[#04222B] text-xs font-medium transition"
              }
            >
              صفحه اصلی
            </Link>
            <Link
              href="/book"
              className={
                isDark
                  ? "hidden sm:inline-block px-3 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium transition"
                  : "hidden sm:inline-block px-3 py-2 rounded-xl border border-[#98D8D0] bg-white hover:bg-[#E2F4F0] text-[#04222B] text-xs font-medium transition"
              }
            >
              متخصصان
            </Link>
            <Link
              href="/dashboard"
              className="px-3.5 py-2 rounded-xl bg-[#1D8B94] hover:bg-[#4FB8B4] text-white text-xs font-bold transition"
            >
              داشبورد من
            </Link>
            <button
              type="button"
              onClick={async () => {
                await logoutSession();
                router.push("/login?mode=login");
              }}
              className={
                isDark
                  ? "px-3.5 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-400/25 text-xs font-bold cursor-pointer transition"
                  : "px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-300 text-xs font-bold cursor-pointer transition"
              }
            >
              خروج
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* کارت‌های آماری */}
        {overview && (
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className={cardClass}>
              <div className="text-xs opacity-75">مبالغ در حساب واسط</div>
              <div className={`text-xl font-extrabold mt-1 ${isDark ? "text-amber-400" : "text-amber-700"}`}>
                {formatToman(overview.held_amount)}
              </div>
              <div className="text-[11px] opacity-70 mt-1">
                {overview.held_count.toLocaleString("fa-IR")} نوبت در صف آزادسازی · کارمزد ۵٪:{" "}
                {formatToman(overview.held_fee_estimate ?? Math.round(overview.held_amount * 0.05))}
              </div>
            </div>
            <div className={cardClass}>
              <div className="text-xs opacity-75">در صف بازگشت وجه</div>
              <div className={`text-xl font-extrabold mt-1 ${isDark ? "text-rose-400" : "text-rose-700"}`}>
                {formatToman(overview.refund_pending_amount)}
              </div>
              <div className="text-[11px] opacity-70 mt-1">
                {overview.refund_pending_count.toLocaleString("fa-IR")} نوبت منتظر واریز بازگشت
              </div>
            </div>
            <div className={cardClass}>
              <div className="text-xs opacity-75">تسویه‌شده با متخصصان</div>
              <div className={`text-xl font-extrabold mt-1 ${isDark ? "text-emerald-400" : "text-emerald-700"}`}>
                {formatToman(overview.released_amount)}
              </div>
              <div className="text-[11px] opacity-70 mt-1">
                کارمزد قطعی ۵٪:{" "}
                {formatToman(overview.released_fee_earned ?? Math.round(overview.released_amount * 0.05))}
                {(overview.total_penalty_income || 0) > 0
                  ? ` · جرایم: ${formatToman(overview.total_penalty_income || 0)}`
                  : ""}
              </div>
            </div>
            <div className={cardClass}>
              <div className="text-xs opacity-75">کاربران و متخصصان فعال</div>
              <div className="text-xl font-extrabold mt-1">
                {overview.total_users.toLocaleString("fa-IR")} کاربر
              </div>
              <div className="text-[11px] opacity-70 mt-1">
                {overview.verified_users.toLocaleString("fa-IR")} ایمیل تاییدشده ·{" "}
                {overview.active_specialists.toLocaleString("fa-IR")} متخصص فعال
              </div>
            </div>
          </section>
        )}

        {/* تب‌های پنل مدیریت */}
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["finance", "💳 صف تسویه و حساب واسط"],
              ["users", "👥 مدیریت کاربران و دسترسی‌ها"],
              ["audit", "🛡️ گزارش رویدادها و امنیت"],
              ["settings", "⚙️ تنظیمات مالی و بله"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={
                tab === key
                  ? "px-4 py-2.5 rounded-xl bg-[#1D8B94] text-white text-xs font-bold shadow cursor-pointer"
                  : isDark
                  ? "px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-[#98D8D0] text-xs font-semibold cursor-pointer border border-white/10"
                  : "px-4 py-2.5 rounded-xl bg-white hover:bg-[#E2F4F0] text-[#04222B] text-xs font-semibold cursor-pointer border border-[#98D8D0]/60"
              }
            >
              {label}
            </button>
          ))}
        </div>

        {loading ? (
          <div className={`${cardClass} text-center py-12 text-sm opacity-75`}>در حال بارگذاری اطلاعات...</div>
        ) : tab === "finance" ? (
          <section className={`${cardClass} space-y-4`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5">
                {[
                  ["", "همه تراکنش‌ها"],
                  ["PAID_HELD", "در حساب واسط"],
                  ["REFUND_PENDING", "صف بازگشت وجه"],
                  ["RELEASED", "تسویه‌شده"],
                  ["REFUNDED", "بازگشت‌داده‌شده"],
                ].map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setPaymentFilter(val)}
                    className={
                      paymentFilter === val
                        ? "px-3 py-1.5 rounded-lg bg-[#1D8B94] text-white text-[11px] font-bold cursor-pointer"
                        : isDark
                        ? "px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[#E2F4F0] text-[11px] cursor-pointer"
                        : "px-3 py-1.5 rounded-lg bg-[#F2F8F6] hover:bg-[#E2F4F0] border border-[#98D8D0]/60 text-[#04222B] text-[11px] cursor-pointer"
                    }
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="جستجو (نام، موبایل، ۴ رقم کارت، فیش)..."
                  className={
                    isDark
                      ? "px-3.5 py-2 rounded-xl bg-white/5 border border-white/15 text-xs flex-1 sm:w-64 focus:outline-none focus:border-[#4FB8B4]"
                      : "px-3.5 py-2 rounded-xl bg-white border border-[#98D8D0] text-xs flex-1 sm:w-64 text-[#04222B] focus:outline-none focus:border-[#1D8B94]"
                  }
                />
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className={
                    isDark
                      ? "px-3.5 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 text-emerald-300 text-xs font-bold cursor-pointer whitespace-nowrap transition"
                      : "px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-800 text-xs font-bold cursor-pointer whitespace-nowrap transition"
                  }
                >
                  📥 خروجی اکسل (CSV)
                </button>
              </div>
            </div>

            {bookingsLoading ? (
              <p className="text-center py-8 text-xs opacity-70">در حال جستجو...</p>
            ) : bookings.length === 0 ? (
              <p className="text-center py-8 text-xs opacity-70">هیچ تراکنشی با این فیلتر یافت نشد.</p>
            ) : (
              <>
                {/* نمای کارتی برای موبایل */}
                <div className="md:hidden space-y-3">
                  {bookings.map((b) => {
                    const gross = b.amount_paid || b.price_snapshot || 0;
                    const isPaidEscrow =
                      ["PAID", "PAID_HELD", "RELEASED"].includes((b.payment_status || "").toUpperCase()) &&
                      gross > 0;
                    const fee = b.commission_amount ?? (isPaidEscrow ? Math.round(gross * 0.05) : 0);
                    const netPayout = b.host_net_payout ?? (isPaidEscrow ? Math.max(0, gross - fee) : 0);
                    return (
                      <div
                        key={b.id}
                        className={
                          isDark
                            ? "p-4 rounded-2xl bg-white/5 border border-white/10 space-y-2.5 text-xs"
                            : "p-4 rounded-2xl bg-[#F2F8F6] border border-[#98D8D0]/50 space-y-2.5 text-xs"
                        }
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold">{b.code}</span>
                          <span
                            className={
                              isDark
                                ? "px-2 py-0.5 rounded-lg text-[10px] font-bold bg-white/10"
                                : "px-2 py-0.5 rounded-lg text-[10px] font-bold bg-[#E2F4F0] text-[#0A3D4A]"
                            }
                          >
                            {PAYMENT_STATUS_LABELS[b.payment_status] || b.payment_status}
                          </span>
                        </div>
                        <div className="space-y-1.5">
                          <div>
                            <span className="opacity-70">مبدا (مراجع): </span>
                            <strong>{b.client_name}</strong> ({b.client_phone})
                          </div>
                          {b.payer_card_last4 && (
                            <div className="text-[11px] font-mono opacity-85" dir="ltr">
                              کارت مبدا: ****-{b.payer_card_last4}
                            </div>
                          )}
                          {b.tracking_code && (
                            <div className="text-[11px] font-mono opacity-80">
                              فیش واریزی: {b.tracking_code}
                            </div>
                          )}
                          <div className="pt-1 border-t border-current/10">
                            <span className="opacity-70">مقصد (متخصص): </span>
                            <strong>{b.host_name}</strong> ({b.service_title})
                          </div>
                          {b.host_bank_card_number ? (
                            <button
                              type="button"
                              onClick={() => copyText(b.host_bank_card_number!, "کارت متخصص")}
                              className={`text-[11px] font-mono hover:underline cursor-pointer ${
                                isDark ? "text-[#4FB8B4]" : "text-[#1D8B94]"
                              }`}
                              dir="ltr"
                            >
                              کارت تسویه: {b.host_bank_card_number} ({b.host_bank_card_holder || "کپی"})
                            </button>
                          ) : gross > 0 ? (
                            <div className={`text-[11px] ${isDark ? "text-amber-300" : "text-amber-700"}`}>
                              ⚠️ کارت بانکی متخصص هنوز ثبت نشده است
                            </div>
                          ) : null}
                          {b.client_refund_card && (
                            <button
                              type="button"
                              onClick={() => copyText(b.client_refund_card!, "کارت بازگشت مراجع")}
                              className={`block text-[11px] font-mono hover:underline cursor-pointer ${
                                isDark ? "text-rose-300" : "text-rose-700"
                              }`}
                              dir="ltr"
                            >
                              کارت بازگشت مراجع: {b.client_refund_card}
                            </button>
                          )}
                          <div className="pt-1 border-t border-current/10 space-y-0.5">
                            <div className="font-bold">کل واریز: {formatToman(gross)}</div>
                            {isPaidEscrow && (
                              <div className={`text-[11px] font-semibold ${isDark ? "text-emerald-400" : "text-emerald-700"}`}>
                                سهم متخصص (۹۵٪): {formatToman(netPayout)} · کارمزد ۵٪: {formatToman(fee)}
                              </div>
                            )}
                            {b.refund_amount > 0 && (
                              <div className={`text-[11px] font-semibold ${isDark ? "text-rose-300" : "text-rose-700"}`}>
                                مبلغ بازگشت: {formatToman(b.refund_amount)} (جریمه: {formatToman(b.penalty_amount)})
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2 pt-1">
                          {b.payment_status === "PAID_HELD" && b.status !== "CANCELLED" && (
                            <button
                              type="button"
                              onClick={() => {
                                setSettleTarget({ booking: b, action: "release" });
                                setSettleRef("");
                              }}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold cursor-pointer"
                            >
                              آزادسازی وجه
                            </button>
                          )}
                          {b.payment_status === "REFUND_PENDING" && (
                            <button
                              type="button"
                              onClick={() => {
                                setSettleTarget({ booking: b, action: "refund" });
                                setSettleRef("");
                              }}
                              className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer"
                            >
                              ثبت بازگشت وجه
                            </button>
                          )}
                          {(b.payment_status === "RELEASED" || b.payment_status === "REFUNDED") && (
                            <span className={`text-[11px] font-semibold ${isDark ? "text-emerald-400" : "text-emerald-700"}`}>
                              ✓ تسویه در {formatJalali(b.settled_at)}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* نمای جدولی برای دسکتاپ */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full min-w-[840px] text-xs text-right border-collapse">
                    <thead>
                      <tr className={isDark ? "border-b border-white/10 text-[#98D8D0]" : "border-b border-[#98D8D0]/50 text-[#0A3D4A]"}>
                        <th className="py-2.5 px-2">کد نوبت</th>
                        <th className="py-2.5 px-2">مبدا (پرداخت‌کننده)</th>
                        <th className="py-2.5 px-2">مقصد (متخصص / کارت)</th>
                        <th className="py-2.5 px-2">تفکیک مالی (۹۵٪ / ۵٪)</th>
                        <th className="py-2.5 px-2">وضعیت</th>
                        <th className="py-2.5 px-2">عملیات</th>
                      </tr>
                    </thead>
                    <tbody className={dividerClass}>
                      {bookings.map((b) => {
                        const gross = b.amount_paid || b.price_snapshot || 0;
                        const isPaidEscrow =
                          ["PAID", "PAID_HELD", "RELEASED"].includes((b.payment_status || "").toUpperCase()) &&
                          gross > 0;
                        const fee = b.commission_amount ?? (isPaidEscrow ? Math.round(gross * 0.05) : 0);
                        const netPayout = b.host_net_payout ?? (isPaidEscrow ? Math.max(0, gross - fee) : 0);
                        return (
                          <tr key={b.id} className={rowHoverClass}>
                            <td className="py-3 px-2">
                              <div className="font-mono font-bold">{b.code}</div>
                              <div className="text-[10px] opacity-65 mt-0.5">
                                {formatJalali(b.paid_at || b.created_at)}
                              </div>
                            </td>
                            <td className="py-3 px-2">
                              <div className="font-semibold">{b.client_name}</div>
                              <div className="text-[11px] opacity-70" dir="ltr">
                                {b.client_phone}
                              </div>
                              {b.payer_card_last4 && (
                                <div className={`text-[10px] font-mono mt-0.5 ${isDark ? "text-[#98D8D0]" : "text-[#0A3D4A]"}`} dir="ltr">
                                  کارت مبدا: ****-{b.payer_card_last4}
                                </div>
                              )}
                              {b.tracking_code && (
                                <div className="text-[10px] opacity-75 font-mono">فیش: {b.tracking_code}</div>
                              )}
                              {b.client_refund_card && (
                                <button
                                  type="button"
                                  onClick={() => copyText(b.client_refund_card!, "کارت بازگشت مراجع")}
                                  className={`mt-1 text-[10px] font-mono hover:underline cursor-pointer ${
                                    isDark ? "text-rose-300" : "text-rose-700"
                                  }`}
                                  dir="ltr"
                                >
                                  کارت بازگشت: {b.client_refund_card}
                                </button>
                              )}
                            </td>
                            <td className="py-3 px-2">
                              <div className="font-semibold">{b.host_name}</div>
                              <div className="text-[11px] opacity-70">{b.service_title}</div>
                              {b.host_bank_card_number ? (
                                <button
                                  type="button"
                                  onClick={() => copyText(b.host_bank_card_number!, "کارت متخصص")}
                                  className={`mt-1 text-[10px] font-mono hover:underline cursor-pointer ${
                                    isDark ? "text-[#4FB8B4]" : "text-[#1D8B94]"
                                  }`}
                                  dir="ltr"
                                >
                                  {b.host_bank_card_number} ({b.host_bank_card_holder || "کپی"})
                                </button>
                              ) : gross > 0 ? (
                                <div className={`mt-1 text-[10px] ${isDark ? "text-amber-300" : "text-amber-700"}`}>
                                  ⚠️ کارت متخصص ثبت نشده
                                </div>
                              ) : null}
                            </td>
                            <td className="py-3 px-2">
                              <div className="font-bold">{formatToman(gross)}</div>
                              {isPaidEscrow && (
                                <>
                                  <div className={`text-[10px] font-semibold mt-0.5 ${isDark ? "text-emerald-400" : "text-emerald-700"}`}>
                                    سهم متخصص (۹۵٪): {formatToman(netPayout)}
                                  </div>
                                  <div className="text-[10px] opacity-75">
                                    کارمزد سامانه (۵٪): {formatToman(fee)}
                                  </div>
                                </>
                              )}
                              {b.refund_amount > 0 && (
                                <div className={`text-[10px] mt-0.5 ${isDark ? "text-rose-300" : "text-rose-700"}`}>
                                  بازگشت: {formatToman(b.refund_amount)} (جریمه: {formatToman(b.penalty_amount)})
                                </div>
                              )}
                              {b.settlement_reference && (
                                <div className={`text-[10px] font-mono mt-0.5 ${isDark ? "text-emerald-400" : "text-emerald-700"}`}>
                                  مرجع تسویه: {b.settlement_reference}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-2">
                              <span
                                className={
                                  isDark
                                    ? "inline-block px-2 py-0.5 rounded-lg text-[10px] font-bold bg-white/10"
                                    : "inline-block px-2 py-0.5 rounded-lg text-[10px] font-bold bg-[#E2F4F0] text-[#0A3D4A]"
                                }
                              >
                                {PAYMENT_STATUS_LABELS[b.payment_status] || b.payment_status}
                              </span>
                              <div className="text-[10px] opacity-70 mt-0.5">
                                {BOOKING_STATUS_LABELS[b.status] || b.status}
                              </div>
                            </td>
                            <td className="py-3 px-2">
                              {b.payment_status === "PAID_HELD" && b.status !== "CANCELLED" && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSettleTarget({ booking: b, action: "release" });
                                    setSettleRef("");
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold cursor-pointer"
                                >
                                  آزادسازی وجه
                                </button>
                              )}
                              {b.payment_status === "REFUND_PENDING" && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSettleTarget({ booking: b, action: "refund" });
                                    setSettleRef("");
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer"
                                >
                                  ثبت بازگشت وجه
                                </button>
                              )}
                              {(b.payment_status === "RELEASED" || b.payment_status === "REFUNDED") && (
                                <span className={`text-[11px] font-semibold ${isDark ? "text-emerald-400" : "text-emerald-700"}`}>
                                  ✓ تسویه در {formatJalali(b.settled_at)}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        ) : tab === "users" ? (
          <section className={cardClass}>
            {/* نمای موبایل کاربران */}
            <div className="md:hidden space-y-3">
              {users.map((u) => (
                <div
                  key={u.id}
                  className={
                    isDark
                      ? "p-4 rounded-2xl bg-white/5 border border-white/10 space-y-2 text-xs"
                      : "p-4 rounded-2xl bg-[#F2F8F6] border border-[#98D8D0]/50 space-y-2 text-xs"
                  }
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold">{u.full_name}</span>
                    <span
                      className={
                        u.role === "admin"
                          ? isDark
                            ? "px-2 py-0.5 rounded-lg text-[10px] font-bold bg-purple-500/20 text-purple-300"
                            : "px-2 py-0.5 rounded-lg text-[10px] font-bold bg-purple-100 text-purple-800"
                          : isDark
                          ? "px-2 py-0.5 rounded-lg text-[10px] font-bold bg-white/10 text-[#98D8D0]"
                          : "px-2 py-0.5 rounded-lg text-[10px] font-bold bg-[#E2F4F0] text-[#0A3D4A]"
                      }
                    >
                      {u.role === "admin" ? "مدیر" : "کاربر"}
                    </span>
                  </div>
                  <div className="text-[11px] opacity-75" dir="ltr">
                    {u.email} · /{u.slug}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span>{u.is_email_verified ? "✓ ایمیل تاییدشده" : "⏳ ایمیل تاییدنشده"}</span>
                    <span>·</span>
                    <span className={u.is_active ? (isDark ? "text-emerald-400" : "text-emerald-700") : (isDark ? "text-rose-400" : "text-rose-700")}>
                      {u.is_active ? "فعال" : "مسدود"}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {u.id !== adminId && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleToggleUser(u, { role: u.role === "admin" ? "user" : "admin" })}
                          className={
                            isDark
                              ? "px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] cursor-pointer"
                              : "px-2.5 py-1 rounded-lg bg-white border border-[#98D8D0] hover:bg-[#E2F4F0] text-[11px] cursor-pointer"
                          }
                        >
                          {u.role === "admin" ? "تبدیل به کاربر" : "ارتقا به مدیر"}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleUser(u, { is_active: !u.is_active })}
                          className={
                            isDark
                              ? "px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 text-[11px] cursor-pointer"
                              : "px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] cursor-pointer"
                          }
                        >
                          {u.is_active ? "مسدودسازی" : "فعال‌سازی"}
                        </button>
                      </>
                    )}
                    {!u.is_email_verified && (
                      <button
                        type="button"
                        onClick={() => handleToggleUser(u, { is_email_verified: true })}
                        className={
                          isDark
                            ? "px-2.5 py-1 rounded-lg bg-emerald-600/25 text-emerald-300 text-[11px] cursor-pointer"
                            : "px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] cursor-pointer"
                        }
                      >
                        تایید ایمیل
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* نمای جدولی دسکتاپ */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full min-w-[740px] text-xs text-right border-collapse">
                <thead>
                  <tr className={isDark ? "border-b border-white/10 text-[#98D8D0]" : "border-b border-[#98D8D0]/50 text-[#0A3D4A]"}>
                    <th className="py-2.5 px-2">شناسه</th>
                    <th className="py-2.5 px-2">نام و ایمیل</th>
                    <th className="py-2.5 px-2">شناسه صفحه</th>
                    <th className="py-2.5 px-2">نقش / تایید ایمیل</th>
                    <th className="py-2.5 px-2">وضعیت</th>
                    <th className="py-2.5 px-2">مدیریت</th>
                  </tr>
                </thead>
                <tbody className={dividerClass}>
                  {users.map((u) => (
                    <tr key={u.id} className={rowHoverClass}>
                      <td className="py-2.5 px-2 font-mono">#{u.id}</td>
                      <td className="py-2.5 px-2">
                        <div className="font-semibold">{u.full_name}</div>
                        <div className="text-[11px] opacity-70" dir="ltr">
                          {u.email}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 font-mono" dir="ltr">
                        /{u.slug}
                      </td>
                      <td className="py-2.5 px-2">
                        <span
                          className={`px-2 py-0.5 rounded-lg text-[10px] font-bold ${
                            u.role === "admin"
                              ? isDark
                                ? "bg-purple-500/20 text-purple-300"
                                : "bg-purple-100 text-purple-800"
                              : isDark
                              ? "bg-white/10 text-[#98D8D0]"
                              : "bg-[#E2F4F0] text-[#0A3D4A]"
                          }`}
                        >
                          {u.role === "admin" ? "مدیر" : "کاربر"}
                        </span>
                        <span className="mr-2 text-[10px]">
                          {u.is_email_verified ? "✓ تاییدشده" : "⏳ تاییدنشده"}
                        </span>
                      </td>
                      <td className="py-2.5 px-2">
                        {u.is_active ? (
                          <span className={`font-semibold ${isDark ? "text-emerald-400" : "text-emerald-700"}`}>فعال</span>
                        ) : (
                          <span className={`font-semibold ${isDark ? "text-rose-400" : "text-rose-700"}`}>مسدود</span>
                        )}
                      </td>
                      <td className="py-2.5 px-2 flex flex-wrap gap-1.5">
                        {u.id !== adminId && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                handleToggleUser(u, { role: u.role === "admin" ? "user" : "admin" })
                              }
                              className={
                                isDark
                                  ? "px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] cursor-pointer"
                                  : "px-2.5 py-1 rounded-lg bg-[#F2F8F6] hover:bg-[#E2F4F0] border border-[#98D8D0]/60 text-[11px] cursor-pointer"
                              }
                            >
                              {u.role === "admin" ? "تبدیل به کاربر" : "ارتقا به مدیر"}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleUser(u, { is_active: !u.is_active })}
                              className={
                                isDark
                                  ? "px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 text-[11px] cursor-pointer"
                                  : "px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] cursor-pointer"
                              }
                            >
                              {u.is_active ? "مسدودسازی" : "فعال‌سازی"}
                            </button>
                          </>
                        )}
                        {!u.is_email_verified && (
                          <button
                            type="button"
                            onClick={() => handleToggleUser(u, { is_email_verified: true })}
                            className={
                              isDark
                                ? "px-2.5 py-1 rounded-lg bg-emerald-600/25 text-emerald-300 text-[11px] cursor-pointer"
                                : "px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] cursor-pointer"
                            }
                          >
                            تایید ایمیل
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : tab === "audit" ? (
          <section className={cardClass}>
            {/* نمای موبایل گزارش رویدادها */}
            <div className="md:hidden space-y-2.5">
              {auditLogs.map((log) => (
                <div
                  key={log.id}
                  className={
                    isDark
                      ? "p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-1 text-xs"
                      : "p-3.5 rounded-2xl bg-[#F2F8F6] border border-[#98D8D0]/50 space-y-1 text-xs"
                  }
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`font-bold ${isDark ? "text-[#4FB8B4]" : "text-[#1D8B94]"}`}>
                      {AUDIT_ACTION_LABELS[log.action] || log.action}
                    </span>
                    <span className="text-[10px] opacity-70">{formatJalali(log.created_at)}</span>
                  </div>
                  <div className="text-[11px] opacity-75">
                    بخش: {ENTITY_TYPE_LABELS[log.entity_type] || log.entity_type}
                    {log.entity_id ? ` #${log.entity_id}` : ""}
                  </div>
                  {log.details && (
                    <div className="text-[11px] opacity-75 leading-relaxed">
                      {formatAuditDetails(log.details)}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* نمای جدولی دسکتاپ */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full min-w-[700px] text-xs text-right border-collapse">
                <thead>
                  <tr className={isDark ? "border-b border-white/10 text-[#98D8D0]" : "border-b border-[#98D8D0]/50 text-[#0A3D4A]"}>
                    <th className="py-2.5 px-2">زمان ثبت</th>
                    <th className="py-2.5 px-2">رویداد</th>
                    <th className="py-2.5 px-2">بخش مرتبط</th>
                    <th className="py-2.5 px-2">نشانی شبکه</th>
                    <th className="py-2.5 px-2">جزئیات</th>
                  </tr>
                </thead>
                <tbody className={dividerClass}>
                  {auditLogs.map((log) => (
                    <tr key={log.id} className={rowHoverClass}>
                      <td className="py-2 px-2 whitespace-nowrap text-[11px]">
                        {formatJalali(log.created_at)}
                      </td>
                      <td className={`py-2 px-2 text-[11px] font-semibold ${isDark ? "text-[#4FB8B4]" : "text-[#1D8B94]"}`}>
                        {AUDIT_ACTION_LABELS[log.action] || log.action}
                      </td>
                      <td className="py-2 px-2 text-[11px]">
                        {ENTITY_TYPE_LABELS[log.entity_type] || log.entity_type}
                        {log.entity_id ? ` #${log.entity_id}` : ""}
                      </td>
                      <td className="py-2 px-2 font-mono text-[11px] opacity-75" dir="ltr">
                        {log.ip_address || "—"}
                      </td>
                      <td className="py-2 px-2 text-[11px] opacity-80 max-w-sm truncate" title={formatAuditDetails(log.details)}>
                        {formatAuditDetails(log.details)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            <section className={`${cardClass} space-y-4`}>
              <div>
                <h2 className="text-base font-extrabold">تنظیمات کارت حساب واسط پلتفرم</h2>
                <p className="text-xs opacity-75 mt-1 leading-relaxed">
                  این شماره کارت و نام صاحب حساب به‌صورت زنده در فرم پرداخت تمام مراجعان نمایش داده می‌شود. هر زمان آن را تغییر دهید، بلافاصله بدون نیاز به راه‌اندازی مجدد سرور اعمال خواهد شد.
                </p>
              </div>
              <form onSubmit={handleSaveEscrowSettings} className="space-y-4">
                <div>
                  <label htmlFor="escrow-card" className="block text-xs font-bold mb-1.5">
                    شماره کارت ۱۶ رقمی حساب واسط *
                  </label>
                  <input
                    id="escrow-card"
                    type="text"
                    dir="ltr"
                    value={escrowCardInput}
                    onChange={(e) => setEscrowCardInput(e.target.value.replace(/[^0-9۰-۹٠-٩\-\s]/g, ""))}
                    placeholder="6037-6976-4456-7411"
                    className={
                      isDark
                        ? "w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/20 text-sm text-white text-left font-mono"
                        : "w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#98D8D0] text-sm text-[#04222B] text-left font-mono"
                    }
                  />
                </div>
                <div>
                  <label htmlFor="escrow-holder" className="block text-xs font-bold mb-1.5">
                    نام صاحب حساب واسط *
                  </label>
                  <input
                    id="escrow-holder"
                    type="text"
                    value={escrowHolderInput}
                    onChange={(e) => setEscrowHolderInput(e.target.value)}
                    placeholder="مثلاً: کسرا باقری (حساب واسط تایمینو)"
                    className={
                      isDark
                        ? "w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/20 text-sm text-white"
                        : "w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#98D8D0] text-sm text-[#04222B]"
                    }
                  />
                </div>
                {escrowUpdatedAt && (
                  <p className="text-[11px] opacity-70">
                    آخرین به‌روزرسانی: {formatJalali(escrowUpdatedAt)}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="px-5 py-2.5 rounded-xl bg-[#1D8B94] hover:bg-[#4FB8B4] text-white text-xs font-bold cursor-pointer disabled:opacity-60 transition"
                >
                  {savingSettings ? "در حال ذخیره..." : "ذخیره مشخصات حساب واسط ✓"}
                </button>
              </form>
            </section>

            {/* کارت اتصال رایگان به بازو (بات) پیام‌رسان بله */}
            <section className={`${cardClass} space-y-4`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-extrabold">اعلان آنی مالی در پیام‌رسان بله (رایگان)</h2>
                  <p className="text-xs opacity-75 mt-1 leading-relaxed">
                    با اتصال بازوی بله، گزارش فوری واریزها، لغو نوبت‌های پولی و جلسات آماده تسویه در کمتر از ۱ ثانیه به چت یا گروه مدیران ارسال می‌شود.
                  </p>
                </div>
                <span
                  className={
                    baleConfigured
                      ? isDark
                        ? "px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30"
                        : "px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-300"
                      : baleTokenConfigured
                      ? isDark
                        ? "px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/20 text-amber-300 border border-amber-400/30"
                        : "px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-300"
                      : isDark
                      ? "px-2.5 py-1 rounded-full text-[11px] font-bold bg-white/10 text-[#98D8D0]"
                      : "px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#F2F8F6] text-[#0A3D4A] border border-[#98D8D0]/60"
                  }
                >
                  {baleConfigured
                    ? `✓ فعال (${baleChatCount.toLocaleString("fa-IR")} گفتگو)`
                    : baleTokenConfigured
                    ? "⏳ منتظر شناسه چت"
                    : "غیرفعال"}
                </span>
              </div>

              <div
                className={
                  isDark
                    ? "p-3.5 rounded-2xl bg-white/5 border border-white/10 text-xs space-y-1.5 leading-relaxed"
                    : "p-3.5 rounded-2xl bg-[#F2F8F6] border border-[#98D8D0]/50 text-xs space-y-1.5 leading-relaxed"
                }
              >
                <div className="font-bold">راهنمای راه‌اندازی سریع (۲ دقیقه):</div>
                <div>
                  ۱. در پیام‌رسان بله به <span dir="ltr" className="font-mono font-bold">@botfather</span> پیام{" "}
                  <span dir="ltr" className="font-mono font-bold">/newbot</span> بدهید و توکن بازو را بگیرید.
                </div>
                <div>
                  ۲. توکن را در متغیر محیطی <span dir="ltr" className="font-mono font-bold">BALE_BOT_TOKEN</span> سرویس بک‌اند رانفلر ثبت کنید و یک پیام به بات (یا گروه دارای بات) بفرستید.
                </div>
                <div>
                  ۳. دکمه «شناسایی خودکار چت‌ها» را بزنید، شناسه عددی را کپی کرده و در{" "}
                  <span dir="ltr" className="font-mono font-bold">BALE_ADMIN_CHAT_ID</span> بگذارید (چند شناسه را می‌توانید با کاما جدا کنید).
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={baleDiscovering || !baleTokenConfigured}
                  onClick={handleDiscoverBaleChats}
                  className={
                    isDark
                      ? "px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-50 text-xs font-bold cursor-pointer disabled:cursor-not-allowed transition"
                      : "px-4 py-2 rounded-xl bg-[#E2F4F0] hover:bg-[#98D8D0]/50 disabled:opacity-50 text-[#04222B] text-xs font-bold cursor-pointer disabled:cursor-not-allowed transition"
                  }
                >
                  {baleDiscovering ? "در حال بررسی..." : "🔍 شناسایی خودکار چت‌ها و گروه‌ها"}
                </button>
                <button
                  type="button"
                  disabled={baleTesting || !baleConfigured}
                  onClick={() => handleSendBaleTest()}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer disabled:cursor-not-allowed transition"
                >
                  {baleTesting ? "در حال ارسال..." : "📨 ارسال پیام تست به بله"}
                </button>
              </div>

              {baleChats.length > 0 && (
                <div className="space-y-2 pt-1">
                  <div className="text-[11px] font-bold opacity-80">گفتگوهای شناسایی‌شده:</div>
                  {baleChats.map((c) => (
                    <div
                      key={c.chat_id}
                      className={
                        isDark
                          ? "p-3 rounded-xl bg-white/5 border border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs"
                          : "p-3 rounded-xl bg-white border border-[#98D8D0]/60 flex flex-wrap items-center justify-between gap-2 text-xs"
                      }
                    >
                      <div>
                        <div className="font-bold">
                          {c.title}{" "}
                          <span className="text-[10px] font-normal opacity-70">
                            ({c.type === "private" ? "چت شخصی" : "گروه / کانال"})
                          </span>
                        </div>
                        <div className="text-[11px] font-mono opacity-80" dir="ltr">
                          Chat ID: {c.chat_id}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => copyText(c.chat_id, "شناسه چت بله")}
                          className={
                            isDark
                              ? "px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-bold cursor-pointer"
                              : "px-2.5 py-1 rounded-lg bg-[#E2F4F0] hover:bg-[#98D8D0]/50 text-[#04222B] text-[11px] font-bold cursor-pointer"
                          }
                        >
                          کپی شناسه
                        </button>
                        <button
                          type="button"
                          disabled={baleTesting}
                          onClick={() => handleSendBaleTest(c.chat_id)}
                          className="px-2.5 py-1 rounded-lg bg-[#1D8B94] hover:bg-[#4FB8B4] text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                        >
                          تست ارسال
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      {/* مودال تایید تسویه بانکی */}
      {settleTarget && (
        <div
          onClick={() => setSettleTarget(null)}
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSettleSubmit}
            className={`${cardClass} max-w-md w-full space-y-4`}
          >
            <h2 className="text-base font-extrabold">
              {settleTarget.action === "release"
                ? `آزادسازی وجه نوبت ${settleTarget.booking.code}`
                : `ثبت بازگشت وجه نوبت ${settleTarget.booking.code}`}
            </h2>
            <div
              className={
                isDark
                  ? "p-3.5 rounded-2xl bg-white/5 border border-white/10 text-xs space-y-1.5"
                  : "p-3.5 rounded-2xl bg-[#F2F8F6] border border-[#98D8D0]/50 text-xs space-y-1.5"
              }
            >
              {settleTarget.action === "release" ? (
                <>
                  <div className="flex justify-between">
                    <span className="opacity-75">مقصد (متخصص):</span>
                    <strong>{settleTarget.booking.host_name}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="opacity-75">مبلغ خالص قابل واریز (۹۵٪):</span>
                    <strong className={isDark ? "text-emerald-400" : "text-emerald-700"}>
                      {formatToman(
                        settleTarget.booking.host_net_payout ??
                          Math.max(
                            0,
                            settleTarget.booking.amount_paid -
                              Math.round(settleTarget.booking.amount_paid * 0.05)
                          )
                      )}
                    </strong>
                  </div>
                  <div className="flex justify-between items-center gap-2 pt-1 border-t border-current/10">
                    <span className="opacity-75">شماره کارت متخصص:</span>
                    {settleTarget.booking.host_bank_card_number ? (
                      <button
                        type="button"
                        onClick={() => copyText(settleTarget.booking.host_bank_card_number!, "کارت متخصص")}
                        className={`font-mono font-bold hover:underline cursor-pointer ${
                          isDark ? "text-[#4FB8B4]" : "text-[#1D8B94]"
                        }`}
                        dir="ltr"
                      >
                        {settleTarget.booking.host_bank_card_number}
                      </button>
                    ) : (
                      <span className={isDark ? "text-amber-300" : "text-amber-700"}>ثبت نشده</span>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="flex justify-between">
                    <span className="opacity-75">دریافت‌کننده (مراجع):</span>
                    <strong>{settleTarget.booking.client_name}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="opacity-75">مبلغ قابل بازگشت:</span>
                    <strong className={isDark ? "text-rose-400" : "text-rose-700"}>
                      {formatToman(settleTarget.booking.refund_amount)}
                    </strong>
                  </div>
                  <div className="flex justify-between items-center gap-2 pt-1 border-t border-current/10">
                    <span className="opacity-75">شماره کارت بازگشت:</span>
                    {settleTarget.booking.client_refund_card ? (
                      <button
                        type="button"
                        onClick={() => copyText(settleTarget.booking.client_refund_card!, "کارت بازگشت")}
                        className={`font-mono font-bold hover:underline cursor-pointer ${
                          isDark ? "text-rose-300" : "text-rose-700"
                        }`}
                        dir="ltr"
                      >
                        {settleTarget.booking.client_refund_card}
                      </button>
                    ) : (
                      <span className="opacity-75">ثبت نشده (موبایل: {settleTarget.booking.client_phone})</span>
                    )}
                  </div>
                </>
              )}
            </div>
            <div>
              <label htmlFor="settle-ref" className="block text-xs font-bold mb-1.5">
                کد مرجع / شماره پیگیری بانکی
              </label>
              <input
                id="settle-ref"
                type="text"
                dir="ltr"
                required
                value={settleRef}
                onChange={(e) => setSettleRef(e.target.value)}
                placeholder="مثلاً: PAYA-14051025-9941"
                className={
                  isDark
                    ? "w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/20 text-sm text-white text-left"
                    : "w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#98D8D0] text-sm text-[#04222B] text-left"
                }
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSettleTarget(null)}
                className={
                  isDark
                    ? "px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold cursor-pointer"
                    : "px-4 py-2 rounded-xl bg-[#E2F4F0] hover:bg-[#98D8D0]/50 text-[#04222B] text-xs font-bold cursor-pointer"
                }
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={settling}
                className="px-4 py-2 rounded-xl bg-[#1D8B94] hover:bg-[#4FB8B4] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {settling ? "در حال ثبت..." : "تایید و ثبت نهایی"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

"use client";

import React, { useState, useEffect, useLayoutEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getApiV1Base, getCachedUser, logoutSession, syncSessionUser } from "@/lib/api";

interface SpecialistUser {
  id?: string | number;
  full_name: string;
  headline?: string | null;
  slug: string;
  bio?: string | null;
  avatar_url?: string | null;
  province?: string | null;
  city?: string | null;
  education?: string | null;
  experience_years?: number | null;
  available_slots_count?: number;
  active_services_count?: number;
  next_available_slot?: string | null;
  average_rating?: number;
  total_reviews?: number;
  is_email_verified?: boolean;
}

const QUICK_FILTER_TAGS = ["", "مشاوره", "تدریس", "برنامه‌نویسی", "طراحی"];

const formatShortSlot = (isoString?: string | null) => {
  if (!isoString) return "";
  try {
    return new Date(isoString).toLocaleString("fa-IR", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Tehran",
    });
  } catch {
    return "";
  }
};

interface StoredUser {
  id?: number;
  fullName?: string;
  slug?: string;
  role?: string;
}

const ITEMS_PER_PAGE = 6;

export default function SpecialistsSearchPage() {
  const router = useRouter();
  const [isDark, setIsDark] = useState<boolean>(false);
  const [isMounted, setIsMounted] = useState<boolean>(false);
  const [currentUser, setCurrentUser] = useState<StoredUser | null>(null);

  const [query, setQuery] = useState("");
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [sortBy, setSortBy] = useState<"newest" | "rating" | "soonest">("newest");
  const [users, setUsers] = useState<SpecialistUser[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useLayoutEffect(() => {
    const savedTheme = localStorage.getItem("soloportal_theme");
    if (savedTheme !== null) {
      setIsDark(savedTheme === "dark");
    }

    const initialQuery = new URLSearchParams(window.location.search).get("q");
    if (initialQuery) {
      setQuery(initialQuery);
    }

    const cached = getCachedUser();
    if (cached) {
      setCurrentUser(cached);
    }
    setIsMounted(true);
  }, []);

  useEffect(() => {
    syncSessionUser().then((me) => setCurrentUser(me));
  }, []);

  const toggleTheme = () => {
    const newTheme = !isDark;
    setIsDark(newTheme);
    localStorage.setItem("soloportal_theme", newTheme ? "dark" : "light");
  };

  const handleLogout = async () => {
    await logoutSession();
    setCurrentUser(null);
    router.refresh();
  };

  useEffect(() => {
    if (!isMounted) return;
    const handlePopState = () => {
      const nextQ = new URLSearchParams(window.location.search).get("q") || "";
      setQuery(nextQ);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [isMounted]);

  useEffect(() => {
    if (!isMounted) return;
    const trimmed = query.trim();
    const targetUrl = trimmed ? `/book?q=${encodeURIComponent(trimmed)}` : "/book";
    if (window.location.pathname + window.location.search !== targetUrl) {
      window.history.replaceState({}, "", targetUrl);
    }
  }, [query, isMounted]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const trimmed = query.trim();
        const url = trimmed
          ? `${getApiV1Base()}/users?q=${encodeURIComponent(trimmed)}`
          : `${getApiV1Base()}/users`;

        const res = await fetch(url, {
          cache: "no-store",
          credentials: "include",
          signal: controller.signal,
        });

        if (!res.ok) {
          throw new Error("خطا در دریافت لیست متخصصان");
        }

        const data = await res.json();
        let list: SpecialistUser[] = [];
        if (Array.isArray(data)) {
          list = data;
        } else if (Array.isArray(data.items)) {
          list = data.items;
        } else if (Array.isArray(data.users)) {
          list = data.users;
        }
        setUsers(list);
        setCurrentPage(1);
      } catch (err: unknown) {
        if ((err as Error).name !== "AbortError") {
          setError("امکان برقراری ارتباط با سرور وجود ندارد.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  if (!isMounted) {
    return <div className="min-h-screen bg-transparent" />;
  }

  // حذف خودِ کاربر لاگین‌شده از لیست متخصصان قابل رزرو + فیلتر وقت آزاد + مرتب‌سازی
  const visibleUsers = users
    .filter((u) => {
      if (onlyAvailable && (u.available_slots_count ?? 0) <= 0) {
        return false;
      }
      if (!currentUser) return true;
      if (currentUser.slug && u.slug === currentUser.slug) return false;
      if (currentUser.id !== undefined && u.id !== undefined && Number(u.id) === Number(currentUser.id)) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (sortBy === "rating") {
        const rDiff = (b.average_rating ?? 0) - (a.average_rating ?? 0);
        if (rDiff !== 0) return rDiff;
        return (b.total_reviews ?? 0) - (a.total_reviews ?? 0);
      }
      if (sortBy === "soonest") {
        const aTime = a.next_available_slot ? new Date(a.next_available_slot).getTime() : Number.MAX_SAFE_INTEGER;
        const bTime = b.next_available_slot ? new Date(b.next_available_slot).getTime() : Number.MAX_SAFE_INTEGER;
        return aTime - bTime;
      }
      return 0;
    });

  const totalPages = Math.max(1, Math.ceil(visibleUsers.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedUsers = visibleUsers.slice(
    (safePage - 1) * ITEMS_PER_PAGE,
    safePage * ITEMS_PER_PAGE
  );

  return (
    <div
      dir="rtl"
      className={
        isDark
          ? "min-h-screen bg-gradient-to-br from-[#04222B] via-[#0A3D4A] to-[#10606F] text-[#E2F4F0] font-sans relative overflow-x-clip flex flex-col justify-between dark-color-scheme"
          : "min-h-screen bg-gradient-to-br from-[#E2F4F0] via-[#F2F8F6] to-[#98D8D0]/30 text-[#04222B] font-sans relative overflow-x-clip flex flex-col justify-between light-color-scheme"
      }
    >
      {/* افکت نوری پس‌زمینه */}
      <div
        className={
          isDark
            ? "absolute top-24 right-1/4 w-96 h-96 rounded-full blur-3xl pointer-events-none bg-[#1D8B94]/25"
            : "absolute top-24 right-1/4 w-96 h-96 rounded-full blur-3xl pointer-events-none bg-[#98D8D0]/35"
        }
      />

      {/* هدر یکپارچه */}
      <header
        className={
          isDark
            ? "w-full border-b backdrop-blur-md sticky top-0 z-40 border-white/10 bg-[#04222B]/80"
            : "w-full border-b backdrop-blur-md sticky top-0 z-40 border-white/60 bg-white/85"
        }
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 sm:py-4 flex flex-wrap items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-3">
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
          </Link>

          <div className="flex flex-wrap items-center gap-2.5">
            {currentUser ? (
              <>
                <span className={isDark ? "hidden sm:inline text-xs text-[#98D8D0] ml-1" : "hidden sm:inline text-xs text-[#0A3D4A] ml-1"}>
                  سلام، <strong>{currentUser.fullName}</strong>
                </span>
                {currentUser.role === "admin" && (
                  <Link
                    href="/admin"
                    className={
                      isDark
                        ? "text-xs font-bold px-3.5 py-2 rounded-xl border border-amber-400/35 bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 transition"
                        : "text-xs font-bold px-3.5 py-2 rounded-xl border border-amber-500/40 bg-amber-50 hover:bg-amber-100 text-amber-800 transition"
                    }
                  >
                    🛡️ پنل مدیریت
                  </Link>
                )}
                <Link
                  href="/dashboard?tab=my-bookings"
                  className={
                    isDark
                      ? "text-xs font-medium px-3.5 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/15 text-[#E2F4F0] transition"
                      : "text-xs font-medium px-3.5 py-2 rounded-xl border border-[#1D8B94]/25 bg-white hover:bg-[#E2F4F0] text-[#04222B] transition"
                  }
                >
                  نوبت‌های من
                </Link>
                <Link
                  href="/dashboard"
                  className="text-xs font-bold px-4 py-2 rounded-xl bg-[#1D8B94] hover:bg-[#4FB8B4] text-white shadow-sm transition"
                >
                  داشبورد من
                </Link>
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
              </>
            ) : (
              <>
                <Link
                  href="/login?mode=login&redirect=/book"
                  className={
                    isDark
                      ? "text-xs font-medium px-4 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/15 text-[#E2F4F0] transition"
                      : "text-xs font-medium px-4 py-2 rounded-xl border border-[#1D8B94]/25 bg-white hover:bg-[#E2F4F0] text-[#04222B] transition"
                  }
                >
                  ورود
                </Link>
                <Link
                  href="/login?mode=register&redirect=/book"
                  className="text-xs font-bold px-4 py-2 rounded-xl bg-[#1D8B94] hover:bg-[#4FB8B4] text-white shadow-sm transition"
                >
                  شروع رایگان
                </Link>
              </>
            )}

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
          </div>
        </div>
      </header>

      {/* بخش جستجو و کارت‌ها */}
      <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-10 sm:py-12 relative z-10 flex-1">
        <div className="max-w-2xl mx-auto text-center space-y-4">
          <span
            className={
              isDark
                ? "inline-block text-xs font-semibold px-3.5 py-1.5 rounded-full bg-white/10 border border-white/15 text-[#98D8D0]"
                : "inline-block text-xs font-semibold px-3.5 py-1.5 rounded-full bg-[#1D8B94]/10 border border-[#1D8B94]/20 text-[#1D8B94]"
            }
          >
            فهرست مشاوران و متخصصان
          </span>

          <h1
            className={
              isDark
                ? "text-2xl sm:text-4xl font-extrabold tracking-tight text-white"
                : "text-2xl sm:text-4xl font-extrabold tracking-tight text-[#04222B]"
            }
          >
            جستجو و رزرو نوبت آنلاین
          </h1>

          <p className={isDark ? "text-xs sm:text-sm text-[#98D8D0]/85" : "text-xs sm:text-sm text-[#0A3D4A]/80"}>
            نام مشاور، استاد، آموزشگاه یا شناسه صفحه اختصاصی را جستجو کنید و زمان جلسه خود را رزرو نمایید.
          </p>

          <div className="relative pt-2">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="جستجو بر اساس نام، تخصص، عنوان جلسه یا شناسه صفحه..."
              className={
                isDark
                  ? "w-full rounded-2xl border border-white/15 bg-[#04222B]/80 backdrop-blur-xl pl-20 pr-12 py-3.5 sm:py-4 text-base sm:text-sm text-white placeholder:text-white/40 shadow-xl outline-none transition focus:border-[#4FB8B4]"
                  : "w-full rounded-2xl border border-[#98D8D0]/70 bg-white/95 backdrop-blur-xl pl-20 pr-12 py-3.5 sm:py-4 text-base sm:text-sm text-[#04222B] placeholder:text-[#04222B]/40 shadow-lg outline-none transition focus:border-[#1D8B94]"
              }
            />
            <svg
              className={
                isDark
                  ? "pointer-events-none absolute right-4 top-1/2 mt-1 h-5 w-5 -translate-y-1/2 text-[#98D8D0]/70"
                  : "pointer-events-none absolute right-4 top-1/2 mt-1 h-5 w-5 -translate-y-1/2 text-[#1D8B94]/70"
              }
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M21 21l-4.35-4.35m1.85-5.15a7 7 0 11-14 0 7 7 0 0114 0z"
              />
            </svg>
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className={
                  isDark
                    ? "absolute left-4 top-1/2 mt-1 -translate-y-1/2 text-xs font-medium text-[#98D8D0] hover:text-white cursor-pointer"
                    : "absolute left-4 top-1/2 mt-1 -translate-y-1/2 text-xs font-medium text-[#1D8B94] hover:text-[#04222B] cursor-pointer"
                }
              >
                پاک کردن
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {QUICK_FILTER_TAGS.map((tag) => {
              const isSelectedTag = query.trim() === tag;
              return (
                <button
                  key={tag || "all"}
                  type="button"
                  onClick={() => setQuery(tag)}
                  className={
                    isSelectedTag
                      ? "px-3 py-1 rounded-full text-xs font-bold bg-[#1D8B94] text-white shadow-sm cursor-pointer transition"
                      : isDark
                      ? "px-3 py-1 rounded-full text-xs font-medium bg-white/5 hover:bg-white/15 border border-white/10 text-[#98D8D0] cursor-pointer transition"
                      : "px-3 py-1 rounded-full text-xs font-medium bg-white/90 hover:bg-[#E2F4F0] border border-[#98D8D0]/60 text-[#0A3D4A] cursor-pointer transition"
                  }
                >
                  {tag || "همه متخصصان"}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setOnlyAvailable((prev) => !prev);
                setCurrentPage(1);
              }}
              className={
                onlyAvailable
                  ? isDark
                    ? "px-3 py-1 rounded-full text-xs font-bold bg-emerald-500/25 border border-emerald-400/50 text-emerald-300 shadow-sm cursor-pointer transition"
                    : "px-3 py-1 rounded-full text-xs font-bold bg-emerald-600 border border-emerald-600 text-white shadow-sm cursor-pointer transition"
                  : isDark
                  ? "px-3 py-1 rounded-full text-xs font-medium bg-white/5 hover:bg-emerald-500/15 border border-white/15 text-[#E2F4F0]/80 cursor-pointer transition"
                  : "px-3 py-1 rounded-full text-xs font-medium bg-white/90 hover:bg-emerald-50 border border-[#98D8D0]/60 text-[#0A3D4A] cursor-pointer transition"
              }
            >
              {onlyAvailable ? "✓ فقط دارای وقت آزاد" : "● فقط دارای وقت آزاد"}
            </button>
            <select
              aria-label="مرتب‌سازی متخصصان"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as "newest" | "rating" | "soonest");
                setCurrentPage(1);
              }}
              className={
                isDark
                  ? "px-3 py-1 rounded-full text-xs font-medium bg-[#04222B] border border-white/15 text-[#98D8D0] cursor-pointer focus:outline-none"
                  : "px-3 py-1 rounded-full text-xs font-medium bg-white border border-[#98D8D0]/60 text-[#0A3D4A] cursor-pointer focus:outline-none"
              }
            >
              <option value="newest">مرتب‌سازی: جدیدترین</option>
              <option value="rating">مرتب‌سازی: بالاترین امتیاز ★</option>
              <option value="soonest">مرتب‌سازی: زودترین وقت آزاد</option>
            </select>
          </div>
        </div>

        {/* باکس شفافیت مالی و ضمانت پرداخت امانی */}
        <div
          className={
            isDark
              ? "mt-7 max-w-4xl mx-auto p-4 sm:p-5 rounded-3xl border border-[#4FB8B4]/25 bg-[#04222B]/65 backdrop-blur-xl grid grid-cols-1 sm:grid-cols-3 gap-3.5 text-right shadow-lg"
              : "mt-7 max-w-4xl mx-auto p-4 sm:p-5 rounded-3xl border border-[#1D8B94]/25 bg-white/85 backdrop-blur-xl grid grid-cols-1 sm:grid-cols-3 gap-3.5 text-right shadow-md"
          }
        >
          <div className="flex items-start gap-3">
            <div
              className={
                isDark
                  ? "w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/25 text-emerald-300 flex items-center justify-center shrink-0 mt-0.5"
                  : "w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 flex items-center justify-center shrink-0 mt-0.5"
              }
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
              </svg>
            </div>
            <div>
              <h3 className={isDark ? "text-xs font-bold text-white" : "text-xs font-bold text-[#04222B]"}>
                حساب واسط و امانت وجه
              </h3>
              <p className="text-[11px] opacity-75 mt-0.5 leading-relaxed">
                مبلغ نوبت تا پایان برگزاری جلسه نزد پلتفرم امانت می‌ماند و سپس به متخصص تسویه می‌شود.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <div
              className={
                isDark
                  ? "w-9 h-9 rounded-xl bg-[#1D8B94]/25 border border-[#4FB8B4]/30 text-[#98D8D0] flex items-center justify-center shrink-0 mt-0.5"
                  : "w-9 h-9 rounded-xl bg-[#1D8B94]/10 border border-[#1D8B94]/25 text-[#1D8B94] flex items-center justify-center shrink-0 mt-0.5"
              }
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
              </svg>
            </div>
            <div>
              <h3 className={isDark ? "text-xs font-bold text-white" : "text-xs font-bold text-[#04222B]"}>
                پرداخت سریع کارت‌به‌کارت
              </h3>
              <p className="text-[11px] opacity-75 mt-0.5 leading-relaxed">
                واریز مستقیم به کارت واسط پلتفرم و ثبت آنی کد پیگیری بانکی بدون نیاز به کیف پول.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <div
              className={
                isDark
                  ? "w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-400/25 text-amber-300 flex items-center justify-center shrink-0 mt-0.5"
                  : "w-9 h-9 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-700 flex items-center justify-center shrink-0 mt-0.5"
              }
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <div>
              <h3 className={isDark ? "text-xs font-bold text-white" : "text-xs font-bold text-[#04222B]"}>
                قوانین شفاف لغو نوبت
              </h3>
              <p className="text-[11px] opacity-75 mt-0.5 leading-relaxed">
                لغو تا ۶ ساعت پس از رزرو رایگان است (اگر بیش از ۲۴ ساعت تا جلسه مانده باشد)؛ پس از آن تا ۲۴ ساعت قبل ۱۰٪ و کمتر از ۲۴ ساعت ۲۵٪ جریمه کسر و مابقی عودت داده می‌شود.
              </p>
            </div>
          </div>
        </div>

        {/* نتایج جستجو */}
        <div className="mt-12">
          {loading ? (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className={
                    isDark
                      ? "h-48 animate-pulse rounded-3xl border border-white/10 bg-[#04222B]/60 p-6"
                      : "h-48 animate-pulse rounded-3xl border border-white bg-white/80 p-6"
                  }
                >
                  <div className={isDark ? "h-5 w-2/3 rounded bg-white/10" : "h-5 w-2/3 rounded bg-[#98D8D0]/35"} />
                  <div className={isDark ? "mt-3 h-4 w-1/2 rounded bg-white/10" : "mt-3 h-4 w-1/2 rounded bg-[#98D8D0]/30"} />
                  <div className={isDark ? "mt-10 h-9 w-full rounded-xl bg-white/10" : "mt-10 h-9 w-full rounded-xl bg-[#98D8D0]/30"} />
                </div>
              ))}
            </div>
          ) : error ? (
            <div
              className={
                isDark
                  ? "rounded-3xl border border-rose-500/30 bg-rose-500/15 p-6 text-center text-sm text-rose-300"
                  : "rounded-3xl border border-rose-500/30 bg-rose-500/10 p-6 text-center text-sm text-rose-700"
              }
            >
              {error}
            </div>
          ) : visibleUsers.length === 0 ? (
            <div
              className={
                isDark
                  ? "rounded-3xl border border-white/15 bg-[#04222B]/70 backdrop-blur-xl p-10 text-center space-y-2"
                  : "rounded-3xl border border-white bg-white/90 backdrop-blur-xl p-10 text-center space-y-2 shadow-md"
              }
            >
              <p className={isDark ? "text-base font-bold text-white" : "text-base font-bold text-[#04222B]"}>
                متخصصی با این مشخصات پیدا نشد
              </p>
              <p className="text-xs opacity-75">
                عبارت جستجو را تغییر دهید یا فیلتر را پاک کنید تا همه متخصصان نمایش داده شوند.
              </p>
            </div>
          ) : (
            <div className="space-y-8">
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {paginatedUsers.map((specialist) => (
                  <Link
                    key={specialist.slug}
                    href={`/book/${specialist.slug}`}
                    className={
                      isDark
                        ? "group flex flex-col justify-between rounded-3xl border border-white/15 bg-[#04222B]/75 backdrop-blur-xl p-4 sm:p-6 shadow-xl transition hover:-translate-y-1 hover:border-[#4FB8B4]/60 min-w-0"
                        : "group flex flex-col justify-between rounded-3xl border border-white bg-white/90 backdrop-blur-xl p-4 sm:p-6 shadow-md transition hover:-translate-y-1 hover:border-[#1D8B94]/50 hover:shadow-xl min-w-0"
                    }
                  >
                    <div>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          {specialist.avatar_url ? (
                            <img
                              src={specialist.avatar_url}
                              alt={specialist.full_name}
                              className="h-12 w-12 shrink-0 rounded-2xl object-cover shadow-md border border-white/15"
                            />
                          ) : (
                            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#1D8B94] text-lg font-bold text-white shadow-md">
                              {specialist.full_name ? specialist.full_name.charAt(0) : "س"}
                            </div>
                          )}
                          {(specialist.available_slots_count ?? 0) > 0 ? (
                            <span
                              className={
                                isDark
                                  ? "rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1 text-[11px] font-bold text-emerald-300 whitespace-nowrap"
                                  : "rounded-full bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-1 text-[11px] font-bold text-emerald-700 whitespace-nowrap"
                              }
                            >
                              ● {(specialist.available_slots_count ?? 0).toLocaleString("fa-IR")} وقت آزاد
                            </span>
                          ) : (
                            <span
                              className={
                                isDark
                                  ? "rounded-full bg-white/5 border border-white/10 px-2.5 py-1 text-[11px] text-[#E2F4F0]/55 whitespace-nowrap"
                                  : "rounded-full bg-slate-100 border border-slate-200 px-2.5 py-1 text-[11px] text-slate-500 whitespace-nowrap"
                              }
                            >
                              بدون وقت باز
                            </span>
                          )}
                        </div>
                        <span
                          dir="ltr"
                          className={
                            isDark
                              ? "rounded-full bg-white/10 border border-white/10 px-3 py-1 text-xs font-medium text-[#98D8D0] truncate max-w-[120px]"
                              : "rounded-full bg-[#E2F4F0] border border-[#98D8D0]/50 px-3 py-1 text-xs font-medium text-[#1D8B94] truncate max-w-[120px]"
                          }
                        >
                          @{specialist.slug}
                        </span>
                      </div>

                      <h2
                        className={
                          isDark
                            ? "mt-4 text-lg font-extrabold text-white group-hover:text-[#98D8D0] transition flex items-center gap-1.5 flex-wrap"
                            : "mt-4 text-lg font-extrabold text-[#04222B] group-hover:text-[#1D8B94] transition flex items-center gap-1.5 flex-wrap"
                        }
                      >
                        <span>{specialist.full_name}</span>
                        {specialist.is_email_verified && (
                          <span
                            title="هویت ایمیل تایید شده است"
                            className={
                              isDark
                                ? "inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-sky-500/15 text-sky-300 border border-sky-400/25"
                                : "inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-sky-500/10 text-sky-700 border border-sky-500/30"
                            }
                          >
                            ✓ تاییدشده
                          </span>
                        )}
                        {(specialist.total_reviews ?? 0) > 0 && (
                          <span
                            className={`inline-flex items-center gap-0.5 text-xs font-bold mr-auto ${
                              isDark ? "text-amber-400" : "text-amber-600"
                            }`}
                          >
                            ★ {(specialist.average_rating ?? 0).toLocaleString("fa-IR")}
                            <span className="text-[10px] opacity-75 font-normal">
                              ({(specialist.total_reviews ?? 0).toLocaleString("fa-IR")})
                            </span>
                          </span>
                        )}
                      </h2>

                      <p
                        className={
                          isDark
                            ? "mt-1.5 line-clamp-2 text-xs sm:text-sm text-[#E2F4F0]/75 leading-relaxed"
                            : "mt-1.5 line-clamp-2 text-xs sm:text-sm text-[#0A3D4A]/80 leading-relaxed"
                        }
                      >
                        {specialist.headline ? specialist.headline : "مشاور و متخصص در سولوپورتال"}
                      </p>

                      {(specialist.province ||
                        specialist.city ||
                        (specialist.experience_years !== null && specialist.experience_years !== undefined) ||
                        specialist.education) && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px]">
                          {(specialist.province || specialist.city) && (
                            <span
                              className={
                                isDark
                                  ? "px-2 py-0.5 rounded-lg bg-white/5 border border-white/10 text-[#E2F4F0]/80"
                                  : "px-2 py-0.5 rounded-lg bg-[#F2F8F6] border border-[#98D8D0]/50 text-[#0A3D4A]"
                              }
                            >
                              {[specialist.province, specialist.city].filter(Boolean).join("، ")}
                            </span>
                          )}
                          {specialist.experience_years !== null && specialist.experience_years !== undefined && (
                            <span
                              className={
                                isDark
                                  ? "px-2 py-0.5 rounded-lg bg-white/5 border border-white/10 text-[#98D8D0]"
                                  : "px-2 py-0.5 rounded-lg bg-[#E2F4F0]/70 border border-[#98D8D0]/50 text-[#1D8B94]"
                              }
                            >
                              {specialist.experience_years.toLocaleString("fa-IR")} سال سابقه
                            </span>
                          )}
                          {specialist.education && (
                            <span
                              className={
                                isDark
                                  ? "px-2 py-0.5 rounded-lg bg-white/5 border border-white/10 text-[#E2F4F0]/75 truncate max-w-[180px]"
                                  : "px-2 py-0.5 rounded-lg bg-[#F2F8F6] border border-[#98D8D0]/50 text-[#0A3D4A]/85 truncate max-w-[180px]"
                              }
                            >
                              {specialist.education}
                            </span>
                          )}
                        </div>
                      )}

                      {((specialist.active_services_count ?? 0) > 0 || specialist.next_available_slot) && (
                        <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                          {(specialist.active_services_count ?? 0) > 0 && (
                            <span
                              className={
                                isDark
                                  ? "px-2 py-0.5 rounded-lg bg-white/5 border border-white/10 text-[#98D8D0]"
                                  : "px-2 py-0.5 rounded-lg bg-[#E2F4F0]/70 border border-[#98D8D0]/40 text-[#1D8B94]"
                              }
                            >
                              {(specialist.active_services_count ?? 0).toLocaleString("fa-IR")} خدمت فعال
                            </span>
                          )}
                          {specialist.next_available_slot && (
                            <span
                              className={
                                isDark
                                  ? "px-2 py-0.5 rounded-lg bg-white/5 border border-white/10 text-[#E2F4F0]/80"
                                  : "px-2 py-0.5 rounded-lg bg-[#F2F8F6] border border-[#98D8D0]/40 text-[#0A3D4A]"
                              }
                            >
                              نزدیک‌ترین: {formatShortSlot(specialist.next_available_slot)}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div
                      className={
                        isDark
                          ? "mt-6 flex items-center justify-between border-t border-white/10 pt-4 text-xs sm:text-sm font-bold text-[#98D8D0]"
                          : "mt-6 flex items-center justify-between border-t border-[#98D8D0]/40 pt-4 text-xs sm:text-sm font-bold text-[#1D8B94]"
                      }
                    >
                      <span>مشاهده خدمات و رزرو نوبت</span>
                      <span className="transition-transform group-hover:-translate-x-1">
                        ←
                      </span>
                    </div>
                  </Link>
                ))}
              </div>

              {/* کنترل صفحه‌بندی (Pagination) */}
              {totalPages > 1 && (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                  <button
                    type="button"
                    disabled={safePage === 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className={
                      isDark
                        ? "px-4 py-2 rounded-xl text-xs font-semibold border border-white/15 bg-white/5 hover:bg-white/15 disabled:opacity-40 text-[#E2F4F0] cursor-pointer disabled:cursor-not-allowed transition"
                        : "px-4 py-2 rounded-xl text-xs font-semibold border border-[#1D8B94]/25 bg-white hover:bg-[#E2F4F0] disabled:opacity-40 text-[#04222B] cursor-pointer disabled:cursor-not-allowed transition"
                    }
                  >
                    → صفحه قبل
                  </button>

                  {Array.from({ length: totalPages }, (_, idx) => idx + 1).map((pageNum) => (
                    <button
                      key={pageNum}
                      type="button"
                      onClick={() => setCurrentPage(pageNum)}
                      className={
                        pageNum === safePage
                          ? "w-9 h-9 rounded-xl text-xs font-bold bg-[#1D8B94] text-white shadow-md cursor-pointer transition"
                          : isDark
                          ? "w-9 h-9 rounded-xl text-xs font-semibold border border-white/15 bg-white/5 hover:bg-white/15 text-[#98D8D0] cursor-pointer transition"
                          : "w-9 h-9 rounded-xl text-xs font-semibold border border-[#98D8D0]/50 bg-white hover:bg-[#E2F4F0] text-[#1D8B94] cursor-pointer transition"
                      }
                    >
                      {pageNum.toLocaleString("fa-IR")}
                    </button>
                  ))}

                  <button
                    type="button"
                    disabled={safePage === totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className={
                      isDark
                        ? "px-4 py-2 rounded-xl text-xs font-semibold border border-white/15 bg-white/5 hover:bg-white/15 disabled:opacity-40 text-[#E2F4F0] cursor-pointer disabled:cursor-not-allowed transition"
                        : "px-4 py-2 rounded-xl text-xs font-semibold border border-[#1D8B94]/25 bg-white hover:bg-[#E2F4F0] disabled:opacity-40 text-[#04222B] cursor-pointer disabled:cursor-not-allowed transition"
                    }
                  >
                    صفحه بعد ←
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </main>

      <footer
        className={
          isDark
            ? "border-t border-white/10 bg-[#04222B]/70 py-5 px-6 text-xs relative z-10"
            : "border-t border-[#98D8D0]/40 bg-white/75 py-5 px-6 text-xs relative z-10"
        }
      >
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <span className="opacity-75">© ۱۴۰۵ سولوپورتال · سامانه نوبت‌دهی و پرداخت امن</span>
          <div className="flex flex-wrap items-center gap-5">
            <Link href="/" className={isDark ? "text-[#98D8D0] hover:text-white transition" : "text-[#1D8B94] hover:text-[#04222B] transition"}>
              صفحه اصلی
            </Link>
            {currentUser ? (
              <Link href="/dashboard" className={isDark ? "text-[#98D8D0] hover:text-white transition" : "text-[#1D8B94] hover:text-[#04222B] transition"}>
                داشبورد من
              </Link>
            ) : (
              <Link href="/login?mode=login&redirect=/book" className={isDark ? "text-[#98D8D0] hover:text-white transition" : "text-[#1D8B94] hover:text-[#04222B] transition"}>
                ورود / ثبت‌نام
              </Link>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
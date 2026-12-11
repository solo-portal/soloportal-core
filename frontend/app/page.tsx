"use client";

import { useState, useRef, useLayoutEffect, useEffect } from "react";
import { useRouter } from "next/navigation";

interface ServiceItem {
  id: string;
  tag: string;
  title: string;
  subtitle: string;
  duration: string;
  price: string;
}

interface FeaturedSpecialist {
  id: number;
  full_name: string;
  slug: string;
  headline?: string | null;
  bio?: string | null;
  avatar_url?: string | null;
}

const SERVICES: ServiceItem[] = [
  {
    id: "strategy",
    tag: "پرفروش",
    title: "مشاوره استراتژی کسب‌وکار",
    subtitle: "۶۰ دقیقه جلسه ویدیویی آنلاین",
    duration: "۶۰",
    price: "۸۵۰,۰۰۰ تومان",
  },
  {
    id: "roadmap",
    tag: "عمیق و جامع",
    title: "برنامه‌ریزی و تدوین رودمپ",
    subtitle: "۹۰ دقیقه جلسه تخصصی و تحلیل",
    duration: "۹۰",
    price: "۱,۲۰۰,۰۰۰ تومان",
  },
  {
    id: "followup",
    tag: "سریع",
    title: "جلسه پیگیری و رفع اشکال",
    subtitle: "۳۰ دقیقه بررسی وضعیت پیشرفت",
    duration: "۳۰",
    price: "۴۵۰,۰۰۰ تومان",
  },
];

const HOW_IT_WORKS = [
  {
    step: "گام اول",
    title: "پورتال شخصی خود را بسازید",
    desc: "در کمتر از یک دقیقه ثبت‌نام کنید، عنوان تخصصی بنویسید و لینک اختصاصی خود را دریافت کنید.",
  },
  {
    step: "گام دوم",
    title: "خدمات و تقویم شمسی را تنظیم کنید",
    desc: "مدت زمان جلسات، تعرفه‌ها و بازه‌های آزاد هفتگی خود را در تقویم جلالی مشخص کنید.",
  },
  {
    step: "گام سوم",
    title: "لینک را به اشتراک بگذارید و نوبت بگیرید",
    desc: "مراجعان بدون نیاز به پیام‌های رفت‌وبرگشتی، زمان دلخواه خود را رزرو و لینک جلسه را دریافت می‌کنند.",
  },
];

export default function HomePage() {
  const router = useRouter();
  const [isDark, setIsDark] = useState<boolean>(true);
  const [isMounted, setIsMounted] = useState<boolean>(false);
  const [authUser, setAuthUser] = useState<{ fullName: string; slug: string } | null>(null);
  const [heroSearchQuery, setHeroSearchQuery] = useState<string>("");
  const [featuredUsers, setFeaturedUsers] = useState<FeaturedSpecialist[]>([]);
  const [loadingSpecialists, setLoadingSpecialists] = useState<boolean>(true);

  useLayoutEffect(() => {
    const savedTheme = localStorage.getItem("soloportal_theme");
    if (savedTheme !== null) {
      setIsDark(savedTheme === "dark");
    }
    const token = localStorage.getItem("soloportal_token");
    const savedUser = localStorage.getItem("soloportal_demo_user");
    if (token && savedUser) {
      try {
        const parsed = JSON.parse(savedUser);
        setAuthUser({
          fullName: parsed.fullName || "کاربر",
          slug: parsed.slug || "",
        });
      } catch {
        setAuthUser({ fullName: "کاربر", slug: "" });
      }
    }
    setIsMounted(true);
  }, []);

  useEffect(() => {
    const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8001";
    fetch(`${apiBase}/api/v1/users`)
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (Array.isArray(data)) {
          setFeaturedUsers(data);
        }
      })
      .catch(() => {
        setFeaturedUsers([]);
      })
      .finally(() => {
        setLoadingSpecialists(false);
      });
  }, []);

  const visibleFeaturedUsers = featuredUsers
    .filter((user) => !authUser?.slug || user.slug !== authUser.slug)
    .slice(0, 3);

  const handleHeroSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = heroSearchQuery.trim();
    if (trimmed) {
      router.push(`/book?q=${encodeURIComponent(trimmed)}`);
    } else {
      router.push("/book");
    }
  };

  const handleLogout = () => {
    localStorage.removeItem("soloportal_token");
    localStorage.removeItem("soloportal_demo_user");
    setAuthUser(null);
  };

  const [selectedServiceId, setSelectedServiceId] = useState<string>("strategy");
  const [selectedTime, setSelectedTime] = useState<string>("۱۰:۳۰");
  const [showMoreTimes, setShowMoreTimes] = useState<boolean>(false);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [duration, setDuration] = useState<string>("۶۰");
  const [showCustomSettings, setShowCustomSettings] = useState<boolean>(false);
  const [customTimeInput, setCustomTimeInput] = useState<string>("18:30");
  const [customTimesList, setCustomTimesList] = useState<string[]>([]);
  const [bookingSuccess, setBookingSuccess] = useState<boolean>(false);

  const toggleTheme = () => {
    const newTheme = !isDark;
    setIsDark(newTheme);
    localStorage.setItem("soloportal_theme", newTheme ? "dark" : "light");
  };

  const initialTimes = ["۰۹:۰۰", "۱۰:۳۰", "۱۲:۰۰", "۱۵:۰۰"];
  const extraTimes = ["۱۶:۳۰", "۱۸:۰۰", "۱۹:۳۰", "۲۱:۰۰"];
  const presetDurations = ["۱۵", "۳۰", "۴۵", "۶۰", "۹۰"];

  const baseTimes = showMoreTimes ? [...initialTimes, ...extraTimes] : initialTimes;
  const displayedTimes = [...baseTimes, ...customTimesList];

  const selectedService =
    SERVICES.find((s) => s.id === selectedServiceId) || SERVICES[0];

  const toPersianDigits = (str: string) =>
    str.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]);

  const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const url = URL.createObjectURL(file);
      setAvatarUrl(url);
    }
  };

  const handleSelectService = (service: ServiceItem) => {
    setSelectedServiceId(service.id);
    setDuration(service.duration);
    setBookingSuccess(false);
  };

  const handleAddCustomTime = () => {
    if (!customTimeInput) return;
    const formattedTime = toPersianDigits(customTimeInput);
    if (!displayedTimes.includes(formattedTime)) {
      setCustomTimesList([...customTimesList, formattedTime]);
    }
    setSelectedTime(formattedTime);
    setBookingSuccess(false);
  };

  if (!isMounted) {
    return <div className="min-h-screen bg-[#04222B]" />;
  }

  return (
    <div
      dir="rtl"
      className={
        isDark
          ? "min-h-screen bg-gradient-to-br from-[#04222B] via-[#0A3D4A] to-[#10606F] text-[#E2F4F0] font-sans relative overflow-x-hidden"
          : "min-h-screen bg-gradient-to-br from-[#E2F4F0] via-[#F2F8F6] to-[#98D8D0]/30 text-[#04222B] font-sans relative overflow-x-hidden"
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

      {/* هدر */}
      <header
        className={
          isDark
            ? "w-full border-b backdrop-blur-md sticky top-0 z-50 border-white/10 bg-[#04222B]/65 shadow-lg"
            : "w-full border-b backdrop-blur-md sticky top-0 z-50 border-white/60 bg-white/80 shadow-sm"
        }
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-8">
            <a href="#" className="flex items-center gap-3 shrink-0">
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
                    ? "text-xl font-bold tracking-tight text-white whitespace-nowrap"
                    : "text-xl font-bold tracking-tight text-[#04222B] whitespace-nowrap"
                }
              >
                سولو<span className={isDark ? "text-[#98D8D0]" : "text-[#1D8B94]"}>پورتال</span>
              </span>
            </a>

            <nav
              className={
                isDark
                  ? "hidden xl:flex items-center gap-6 text-sm font-medium text-[#98D8D0]/90 whitespace-nowrap"
                  : "hidden xl:flex items-center gap-6 text-sm font-medium text-[#0A3D4A]/90 whitespace-nowrap"
              }
            >
              <a href="/book" className="hover:opacity-75 transition">لیست متخصصان</a>
              <a href="#how-it-works" className="hover:opacity-75 transition">نحوه کارکرد</a>
              <a href="#demo-preview" className="hover:opacity-75 transition">پیش‌نمایش زنده</a>
              <a href="#features" className="hover:opacity-75 transition">امکانات پلتفرم</a>
            </nav>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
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

            {authUser ? (
              <>
                <a
                  href="/dashboard?tab=my-bookings"
                  className={
                    isDark
                      ? "text-xs sm:text-sm font-medium px-3.5 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/15 text-[#98D8D0] whitespace-nowrap transition"
                      : "text-xs sm:text-sm font-medium px-3.5 py-2 rounded-xl border border-[#1D8B94]/25 bg-white hover:bg-[#E2F4F0] text-[#1D8B94] whitespace-nowrap transition"
                  }
                >
                  نوبت‌های من
                </a>
                <a
                  href="/dashboard"
                  className="text-xs sm:text-sm font-bold px-4 py-2.5 rounded-2xl bg-[#1D8B94] hover:bg-[#4FB8B4] text-white shadow-md whitespace-nowrap transition"
                >
                  پنل {authUser.fullName}
                </a>
                <button
                  type="button"
                  onClick={handleLogout}
                  className={
                    isDark
                      ? "text-xs px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/20 cursor-pointer whitespace-nowrap transition"
                      : "text-xs px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 border border-rose-500/20 cursor-pointer whitespace-nowrap transition"
                  }
                >
                  خروج
                </button>
              </>
            ) : (
              <>
                <a
                  href="/login?mode=login"
                  className={
                    isDark
                      ? "text-sm font-medium px-4 py-2 text-[#E2F4F0]/90 hover:text-white whitespace-nowrap transition"
                      : "text-sm font-medium px-4 py-2 text-[#0A3D4A] hover:text-black whitespace-nowrap transition"
                  }
                >
                  ورود
                </a>
                <a
                  href="/login?mode=register"
                  className="text-sm font-bold px-5 py-2.5 rounded-2xl bg-[#1D8B94] hover:bg-[#4FB8B4] text-white shadow-md whitespace-nowrap transition"
                >
                  شروع رایگان
                </a>
              </>
            )}
          </div>
        </div>
      </header>

      {/* بخش هیرو وسط‌چین */}
      <section className="max-w-5xl mx-auto px-6 pt-14 pb-10 text-center relative z-10 space-y-6">
        <div
          className={
            isDark
              ? "inline-flex items-center gap-2 border px-4 py-1.5 rounded-full text-xs font-semibold bg-white/10 border-white/20 text-[#98D8D0]"
              : "inline-flex items-center gap-2 border px-4 py-1.5 rounded-full text-xs font-semibold bg-white/85 border-[#1D8B94]/20 text-[#1D8B94] shadow-sm"
          }
        >
          <span className="w-2 h-2 rounded-full animate-pulse bg-[#4FB8B4]"></span>
          پلتفرم اختصاصی نوبت‌دهی آنلاین برای فریلنسرها و مشاوران
        </div>

        <h1
          className={
            isDark
              ? "text-3xl sm:text-5xl lg:text-[52px] font-extrabold leading-tight tracking-tight text-white"
              : "text-3xl sm:text-5xl lg:text-[52px] font-extrabold leading-tight tracking-tight text-[#04222B]"
          }
        >
          جلسات کاری خود را بدون پیام‌های رفت‌وبرگشتی، <br />
          <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#4FB8B4] via-[#98D8D0] to-[#1D8B94]">
            هوشمند و خودکار تنظیم کنید
          </span>
        </h1>

        <p
          className={
            isDark
              ? "text-sm sm:text-base lg:text-lg leading-relaxed max-w-2xl mx-auto text-[#E2F4F0]/80"
              : "text-sm sm:text-base lg:text-lg leading-relaxed max-w-2xl mx-auto text-[#0A3D4A]/90"
          }
        >
          لینک اختصاصی خود را بسازید، خدمات و بازه‌های زمانی خالی را تعریف کنید و اجازه دهید مراجعان به سادگی و بدون تداخل، جلسه آنلاین خود را رزرو کنند.
        </p>

        {/* نوار جستجوی سریع متخصصان */}
        <form
          onSubmit={handleHeroSearch}
          className="max-w-2xl mx-auto pt-2"
        >
          <div
            className={
              isDark
                ? "flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-2 rounded-2xl border bg-[#04222B]/80 border-white/20 shadow-2xl backdrop-blur-xl"
                : "flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-2 rounded-2xl border bg-white/95 border-[#1D8B94]/25 shadow-xl backdrop-blur-xl"
            }
          >
            <div className="flex items-center gap-3 flex-1 px-3 py-2">
              <svg
                className={isDark ? "w-5 h-5 text-[#98D8D0] shrink-0" : "w-5 h-5 text-[#1D8B94] shrink-0"}
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                viewBox="0 0 24 24"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 11A6 6 0 115 11a6 6 0 0112 0z" />
              </svg>
              <input
                type="text"
                value={heroSearchQuery}
                onChange={(e) => setHeroSearchQuery(e.target.value)}
                placeholder="جستجوی نام مشاور، تخصص یا عنوان جلسه (مثلاً: مشاوره محصول)..."
                className={
                  isDark
                    ? "w-full bg-transparent text-sm text-white placeholder:text-[#E2F4F0]/50 focus:outline-none"
                    : "w-full bg-transparent text-sm text-[#04222B] placeholder:text-[#0A3D4A]/50 focus:outline-none"
                }
              />
            </div>
            <button
              type="submit"
              className="px-6 py-3 rounded-xl font-bold text-sm bg-[#1D8B94] hover:bg-[#4FB8B4] text-white shadow-md cursor-pointer transition shrink-0"
            >
              جستجو و رزرو نوبت
            </button>
          </div>
        </form>

        <div className="flex flex-wrap items-center justify-center gap-4 pt-2">
          <a
            href={authUser?.slug ? `/book/${authUser.slug}?preview=1` : "/book"}
            className="font-bold px-7 py-3.5 rounded-2xl flex items-center gap-2.5 bg-[#1D8B94] hover:bg-[#4FB8B4] text-white shadow-lg transition"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
            {authUser?.slug ? "مشاهده پورتال رزرو من" : "مشاهده لیست متخصصان و رزرو"}
          </a>

          <a
            href="/dashboard"
            className={
              isDark
                ? "font-semibold px-7 py-3.5 rounded-2xl border flex items-center gap-2 bg-white/10 hover:bg-white/15 text-[#E2F4F0] border-white/20 transition"
                : "font-semibold px-7 py-3.5 rounded-2xl border flex items-center gap-2 bg-white/85 hover:bg-white text-[#04222B] border-[#1D8B94]/25 shadow-sm transition"
            }
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" />
            </svg>
            ورود به داشبورد فریلنسر
          </a>
        </div>

        {/* نوار آمار و اعتماد سریع */}
        <div className="grid grid-cols-3 gap-3 max-w-2xl mx-auto pt-4">
          {[
            { value: "۱۰۰٪ شمسی", label: "تقویم جلالی یکپارچه" },
            { value: "ضد تداخل", label: "کنترل هم‌زمانی رزرو" },
            { value: "لینک اختصاصی", label: "پورتال شخصی هر متخصص" },
          ].map((stat, i) => (
            <div
              key={i}
              className={
                isDark
                  ? "p-3 rounded-2xl border border-white/10 bg-white/5"
                  : "p-3 rounded-2xl border border-[#1D8B94]/15 bg-white/75"
              }
            >
              <div className={isDark ? "text-sm sm:text-base font-extrabold text-[#98D8D0]" : "text-sm sm:text-base font-extrabold text-[#1D8B94]"}>
                {stat.value}
              </div>
              <div className={isDark ? "text-[11px] sm:text-xs text-[#E2F4F0]/70 mt-0.5" : "text-[11px] sm:text-xs text-[#0A3D4A]/75 mt-0.5"}>
                {stat.label}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* بخش متخصصان فعال پلتفرم */}
      {(loadingSpecialists || visibleFeaturedUsers.length > 0) && (
        <section className="max-w-5xl mx-auto px-6 pb-14 relative z-10">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className={isDark ? "text-lg sm:text-xl font-extrabold text-white" : "text-lg sm:text-xl font-extrabold text-[#04222B]"}>
                متخصصان آماده پذیرش نوبت
              </h2>
              <p className={isDark ? "text-xs text-[#E2F4F0]/70 mt-0.5" : "text-xs text-[#0A3D4A]/75 mt-0.5"}>
                پورتال اختصاصی مشاوران فعال در سولوپورتال را مستقیماً بررسی و رزرو کنید
              </p>
            </div>
            <a
              href="/book"
              className={
                isDark
                  ? "text-xs font-bold px-4 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/15 text-[#98D8D0] transition"
                  : "text-xs font-bold px-4 py-2 rounded-xl border border-[#1D8B94]/25 bg-white hover:bg-[#E2F4F0] text-[#1D8B94] transition"
              }
            >
              مشاهده همه ←
            </a>
          </div>

          {loadingSpecialists ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className={
                    isDark
                      ? "h-36 rounded-2xl border border-white/10 bg-white/5 animate-pulse"
                      : "h-36 rounded-2xl border border-white bg-white/70 animate-pulse"
                  }
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {visibleFeaturedUsers.map((user) => (
                <a
                  key={user.id}
                  href={`/book/${user.slug}`}
                  className={
                    isDark
                      ? "p-5 rounded-2xl border border-white/15 bg-[#04222B]/70 hover:bg-[#0A3D4A]/85 transition flex flex-col justify-between gap-4 shadow-lg group"
                      : "p-5 rounded-2xl border border-white bg-white/90 hover:bg-white transition flex flex-col justify-between gap-4 shadow-md group"
                  }
                >
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-2xl bg-[#1D8B94] text-white font-bold flex items-center justify-center shrink-0 overflow-hidden">
                      {user.avatar_url ? (
                        <img src={user.avatar_url} alt={user.full_name} className="w-full h-full object-cover" />
                      ) : (
                        <span>{user.full_name?.charAt(0) || "م"}</span>
                      )}
                    </div>
                    <div className="min-w-0 text-right">
                      <h3 className={isDark ? "font-bold text-sm text-white truncate" : "font-bold text-sm text-[#04222B] truncate"}>
                        {user.full_name}
                      </h3>
                      <p className={isDark ? "text-xs text-[#98D8D0] truncate" : "text-xs text-[#1D8B94] truncate"}>
                        {user.headline || "مشاور و متخصص مستقل"}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs">
                    <span dir="ltr" className={isDark ? "text-[#E2F4F0]/60 truncate" : "text-[#0A3D4A]/65 truncate"}>
                      /book/{user.slug}
                    </span>
                    <span className="font-bold text-[#1D8B94] group-hover:translate-x-[-2px] transition-transform">
                      رزرو نوبت ←
                    </span>
                  </div>
                </a>
              ))}
            </div>
          )}
        </section>
      )}

      {/* کارت پیش‌نمایش رزرو زنده */}
      <section id="demo-preview" className="max-w-5xl mx-auto px-6 pb-20 relative z-10">
        <div
          className={
            isDark
              ? "border-2 border-dashed p-6 sm:p-8 rounded-3xl backdrop-blur-xl bg-[#04222B]/70 border-[#4FB8B4]/45 shadow-2xl space-y-6"
              : "border-2 border-dashed p-6 sm:p-8 rounded-3xl backdrop-blur-xl bg-white/90 border-[#1D8B94]/40 shadow-xl space-y-6"
          }
        >
          <div
            className={
              isDark
                ? "flex flex-wrap items-center justify-between gap-4 border-b pb-5 border-white/10"
                : "flex flex-wrap items-center justify-between gap-4 border-b pb-5 border-[#98D8D0]/40"
            }
          >
            <div className="flex items-center gap-3.5">
              <input
                type="file"
                accept="image/*"
                ref={fileInputRef}
                onChange={handleAvatarChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="کلیک برای تغییر عکس پروفایل"
                className="w-12 h-12 rounded-2xl border bg-[#1D8B94] border-white/30 flex items-center justify-center overflow-hidden relative group cursor-pointer shadow-sm shrink-0"
              >
                {avatarUrl ? (
                  <img src={avatarUrl} alt="پروفایل" className="w-full h-full object-cover" />
                ) : (
                  <span className="text-white font-bold text-base">ش</span>
                )}
                <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                  <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
                  </svg>
                </div>
              </button>

              <div className="text-right">
                <h2 className={isDark ? "font-bold text-base text-white" : "font-bold text-base text-[#04222B]"}>
                  پورتال رزرواسیون نمونه (محیط آزمایشی)
                </h2>
                <p className={isDark ? "text-xs text-[#98D8D0]" : "text-xs text-[#1D8B94]"}>
                  بدون نیاز به ثبت‌نام امتحان کنید • لینک نمونه: soloportal.ir/book/your-name
                </p>
              </div>
            </div>

            <span
              className={
                isDark
                  ? "text-xs px-3.5 py-1.5 rounded-full font-bold border bg-amber-400/15 text-amber-300 border-amber-400/35"
                  : "text-xs px-3.5 py-1.5 rounded-full font-bold border bg-amber-500/10 text-amber-700 border-amber-500/30"
              }
            >
              دمو نمایشی
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {SERVICES.map((service) => {
              const isSelected = selectedServiceId === service.id;
              return (
                <div
                  key={service.id}
                  onClick={() => handleSelectService(service)}
                  className={
                    isSelected
                      ? isDark
                        ? "p-5 rounded-2xl border-2 border-[#4FB8B4] bg-[#1D8B94]/20 text-right flex flex-col justify-between gap-5 cursor-pointer transition shadow-lg"
                        : "p-5 rounded-2xl border-2 border-[#1D8B94] bg-[#E2F4F0]/90 text-right flex flex-col justify-between gap-5 cursor-pointer transition shadow-md"
                      : isDark
                      ? "p-5 rounded-2xl border border-white/10 bg-white/5 hover:bg-white/10 text-right flex flex-col justify-between gap-5 cursor-pointer transition"
                      : "p-5 rounded-2xl border border-[#98D8D0]/50 bg-white/75 hover:bg-white text-right flex flex-col justify-between gap-5 cursor-pointer transition"
                  }
                >
                  <div className="space-y-2.5">
                    <span
                      className={
                        isDark
                          ? "inline-block text-[11px] px-2.5 py-0.5 rounded-lg bg-white/10 text-[#98D8D0]"
                          : "inline-block text-[11px] px-2.5 py-0.5 rounded-lg bg-[#1D8B94]/10 text-[#1D8B94] font-medium"
                      }
                    >
                      {service.tag}
                    </span>
                    <h3 className={isDark ? "font-bold text-base text-white" : "font-bold text-base text-[#04222B]"}>
                      {service.title}
                    </h3>
                    <p className={isDark ? "text-xs text-[#E2F4F0]/70" : "text-xs text-[#0A3D4A]/80"}>
                      {service.subtitle}
                    </p>
                  </div>

                  <div
                    className={
                      isDark
                        ? "pt-3 border-t border-white/10 flex items-center justify-between"
                        : "pt-3 border-t border-[#98D8D0]/40 flex items-center justify-between"
                    }
                  >
                    <span className={isDark ? "text-sm font-bold text-[#98D8D0]" : "text-sm font-bold text-[#04222B]"}>
                      {service.price}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelectService(service);
                      }}
                      className={
                        isSelected
                          ? "text-xs font-bold px-4 py-1.5 rounded-xl bg-[#1D8B94] text-white shadow cursor-pointer"
                          : isDark
                          ? "text-xs font-semibold px-4 py-1.5 rounded-xl bg-white/10 hover:bg-[#1D8B94] text-white cursor-pointer transition"
                          : "text-xs font-semibold px-4 py-1.5 rounded-xl bg-[#1D8B94]/15 hover:bg-[#1D8B94] text-[#04222B] hover:text-white cursor-pointer transition"
                      }
                    >
                      {isSelected ? "انتخاب شد ✓" : "انتخاب"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div
            className={
              isDark
                ? "p-5 rounded-2xl border bg-white/5 border-white/10 space-y-4"
                : "p-5 rounded-2xl border bg-[#E2F4F0]/50 border-[#98D8D0]/50 space-y-4"
            }
          >
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className={isDark ? "text-xs sm:text-sm font-semibold text-white" : "text-xs sm:text-sm font-semibold text-[#04222B]"}>
                ساعت‌های آزاد برای «{selectedService.title}» ({duration} دقیقه):
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowMoreTimes(!showMoreTimes)}
                  className={
                    isDark
                      ? "text-xs text-[#98D8D0] hover:text-white cursor-pointer underline underline-offset-4"
                      : "text-xs text-[#1D8B94] hover:text-[#04222B] cursor-pointer underline underline-offset-4"
                  }
                >
                  {showMoreTimes ? "ساعت‌های کمتر" : "+ ساعت‌های بیشتر"}
                </button>
                <button
                  type="button"
                 onClick={() => setShowCustomSettings(!showCustomSettings)}
                 className={
                   isDark
                     ? "text-xs px-3 py-1.5 rounded-xl bg-[#1D8B94]/35 hover:bg-[#1D8B94]/60 text-white border border-white/20 cursor-pointer transition inline-flex items-center gap-1.5"
                     : "text-xs px-3 py-1.5 rounded-xl bg-[#1D8B94]/15 hover:bg-[#1D8B94]/25 text-[#04222B] border border-[#1D8B94]/30 cursor-pointer transition inline-flex items-center gap-1.5"
                  }
                >
  {!showCustomSettings && (
    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6l4 2m6-2a10 10 0 11-20 0 10 10 0 0120 0z" />
    </svg>
  )}
  <span>{showCustomSettings ? "بستن تنظیم دستی" : "زمان و مدت دلخواه"}</span>
</button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {displayedTimes.map((time) => {
                const isSelected = selectedTime === time;
                return (
                  <button
                    key={time}
                    type="button"
                    onClick={() => {
                      setSelectedTime(time);
                      setBookingSuccess(false);
                    }}
                    className={
                      isSelected
                        ? "text-white text-center py-2.5 rounded-xl text-xs font-bold bg-[#1D8B94] border border-[#4FB8B4] shadow-md cursor-pointer"
                        : isDark
                        ? "border text-center py-2.5 rounded-xl text-xs font-medium bg-white/5 hover:bg-white/15 text-[#98D8D0] border-white/10 cursor-pointer transition"
                        : "border text-center py-2.5 rounded-xl text-xs font-medium bg-white hover:bg-[#E2F4F0] text-[#1D8B94] border-[#98D8D0]/50 cursor-pointer transition"
                    }
                  >
                    {time}
                  </button>
                );
              })}
            </div>

            {showCustomSettings && (
              <div
                className={
                  isDark
                    ? "p-4 rounded-xl border bg-[#04222B]/70 border-white/15 space-y-4 text-xs"
                    : "p-4 rounded-xl border bg-white border-[#98D8D0]/50 space-y-4 text-xs shadow-sm"
                }
              >
                <div className="space-y-2">
                  <label className="font-semibold block">انتخاب مدت زمان جلسه (دقیقه):</label>
                  <div className="flex flex-wrap items-center gap-2">
                    {presetDurations.map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setDuration(d)}
                        className={
                          duration === d
                            ? "px-3 py-1.5 rounded-lg font-bold bg-[#1D8B94] text-white cursor-pointer"
                            : isDark
                            ? "px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[#98D8D0] cursor-pointer"
                            : "px-3 py-1.5 rounded-lg bg-[#E2F4F0] hover:bg-[#98D8D0]/40 text-[#04222B] cursor-pointer"
                        }
                      >
                        {d} دقیقه
                      </button>
                    ))}
                    <input
                      type="number"
                      min="5"
                      max="300"
                      placeholder="مدت دلخواه..."
                      onChange={(e) => {
                        if (e.target.value) setDuration(toPersianDigits(e.target.value));
                      }}
                      className={
                        isDark
                          ? "w-28 px-2.5 py-1.5 rounded-lg border bg-[#04222B] border-white/20 text-white placeholder:text-white/40 focus:outline-none"
                          : "w-28 px-2.5 py-1.5 rounded-lg border bg-white border-[#98D8D0] text-[#04222B] placeholder:text-[#04222B]/40 focus:outline-none"
                      }
                    />
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t border-white/10">
                  <label className="font-semibold block">تعیین ساعت دلخواه جلسه:</label>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="time"
                      value={customTimeInput}
                      onChange={(e) => setCustomTimeInput(e.target.value)}
                      className={
                        isDark
                          ? "px-3 py-1.5 rounded-lg border bg-[#04222B] border-white/20 text-white focus:outline-none cursor-pointer"
                          : "px-3 py-1.5 rounded-lg border bg-white border-[#98D8D0] text-[#04222B] focus:outline-none cursor-pointer"
                      }
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomTime}
                      className="px-4 py-1.5 rounded-lg font-bold bg-[#1D8B94] hover:bg-[#4FB8B4] text-white cursor-pointer transition shadow-sm"
                    >
                      افزودن و انتخاب این ساعت
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div
              className={
                isDark
                  ? "pt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[#98D8D0] border-t border-white/10"
                  : "pt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[#0A3D4A] border-t border-[#98D8D0]/40"
              }
            >
              <span>
                انتخاب فعلی:{" "}
                <strong className={isDark ? "text-white" : "text-[#04222B]"}>
                  {selectedService.title} — ساعت {selectedTime} ({duration} دقیقه)
                </strong>
              </span>

              <button
                type="button"
                onClick={() => setBookingSuccess(true)}
                className="px-5 py-2 rounded-xl font-bold bg-[#1D8B94] hover:bg-[#4FB8B4] text-white shadow cursor-pointer transition"
              >
                {bookingSuccess ? "✓ رزرو آزمایشی ثبت شد" : "تست ثبت این نوبت"}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* بخش نحوه کار در ۳ گام */}
      <section
        id="how-it-works"
        className={
          isDark
            ? "max-w-7xl mx-auto px-6 py-16 border-t relative z-10 border-white/10"
            : "max-w-7xl mx-auto px-6 py-16 border-t relative z-10 border-white/60"
        }
      >
        <div className="text-center max-w-2xl mx-auto mb-12 space-y-2.5">
          <h2
            className={
              isDark
                ? "text-2xl sm:text-3xl font-extrabold tracking-tight text-white"
                : "text-2xl sm:text-3xl font-extrabold tracking-tight text-[#04222B]"
            }
          >
            سولوپورتال چطور کار می‌کند؟
          </h2>
          <p className={isDark ? "text-sm text-[#E2F4F0]/75" : "text-sm text-[#0A3D4A]/80"}>
            شروع به کار برای متخصصان و رزرو وقت برای مراجعان تنها در سه گام ساده انجام می‌شود.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {HOW_IT_WORKS.map((item, index) => (
            <div
              key={index}
              className={
                isDark
                  ? "p-7 rounded-3xl border border-white/15 bg-[#04222B]/65 text-right space-y-3 shadow-lg"
                  : "p-7 rounded-3xl border border-white bg-white/90 text-right space-y-3 shadow-md"
              }
            >
              <span className="inline-block text-xs font-bold px-3 py-1 rounded-full bg-[#1D8B94]/20 text-[#1D8B94] border border-[#1D8B94]/30">
                {item.step}
              </span>
              <h3 className={isDark ? "font-bold text-base text-white" : "font-bold text-base text-[#04222B]"}>
                {item.title}
              </h3>
              <p className={isDark ? "text-xs sm:text-sm leading-relaxed text-[#E2F4F0]/75" : "text-xs sm:text-sm leading-relaxed text-[#0A3D4A]/80"}>
                {item.desc}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* بخش ۴ کارته */}
      <section
        id="features"
        className={
          isDark
            ? "max-w-7xl mx-auto px-6 py-20 border-t relative z-10 border-white/10"
            : "max-w-7xl mx-auto px-6 py-20 border-t relative z-10 border-white/60"
        }
      >
        <div className="text-center max-w-2xl mx-auto mb-16 space-y-3">
          <h2
            className={
              isDark
                ? "text-2xl sm:text-3xl font-extrabold tracking-tight text-white"
                : "text-2xl sm:text-3xl font-extrabold tracking-tight text-[#04222B]"
            }
          >
            چرا متخصصان مستقل سولوپورتال را انتخاب می‌کنند؟
          </h2>
          <p
            className={
              isDark
                ? "text-sm sm:text-base text-[#E2F4F0]/80"
                : "text-sm sm:text-base text-[#0A3D4A]/80"
            }
          >
            تمام ابزارهایی که برای اتوماسیون جلسات و رشد کسب‌وکار مستقل خود نیاز دارید.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          <div
            className={
              isDark
                ? "border p-7 rounded-3xl text-right space-y-4 group bg-[#0A3D4A]/60 hover:bg-[#0A3D4A]/90 border-white/15 shadow-lg transition"
                : "border p-7 rounded-3xl text-right space-y-4 group bg-white/90 hover:bg-white border-white shadow-md transition"
            }
          >
            <div
              className={
                isDark
                  ? "w-12 h-12 rounded-2xl border group-hover:bg-[#1D8B94] group-hover:text-white flex items-center justify-center bg-white/10 border-white/20 text-[#98D8D0] transition"
                  : "w-12 h-12 rounded-2xl border group-hover:bg-[#1D8B94] group-hover:text-white flex items-center justify-center bg-[#98D8D0]/30 border-white text-[#1D8B94] transition"
              }
            >
              <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
              </svg>
            </div>
            <h3 className={isDark ? "font-bold text-base text-white" : "font-bold text-base text-[#04222B]"}>
              تقویم شمسی جلالی
            </h3>
            <p className={isDark ? "text-xs sm:text-sm leading-relaxed text-[#E2F4F0]/75" : "text-xs sm:text-sm leading-relaxed text-[#0A3D4A]/80"}>
              پشتیبانی کامل از تاریخ شمسی و روزهای هفته ایران، با رابط کاربری بهینه‌شده برای تقویم جلالی.
            </p>
          </div>

          <div
            className={
              isDark
                ? "border p-7 rounded-3xl text-right space-y-4 group bg-[#0A3D4A]/60 hover:bg-[#0A3D4A]/90 border-white/15 shadow-lg transition"
                : "border p-7 rounded-3xl text-right space-y-4 group bg-white/90 hover:bg-white border-white shadow-md transition"
            }
          >
            <div
              className={
                isDark
                  ? "w-12 h-12 rounded-2xl border group-hover:bg-[#1D8B94] group-hover:text-white flex items-center justify-center bg-white/10 border-white/20 text-[#98D8D0] transition"
                  : "w-12 h-12 rounded-2xl border group-hover:bg-[#1D8B94] group-hover:text-white flex items-center justify-center bg-[#98D8D0]/30 border-white text-[#1D8B94] transition"
              }
            >
              <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <h3 className={isDark ? "font-bold text-base text-white" : "font-bold text-base text-[#04222B]"}>
              جلوگیری از رزرو دوگانه
            </h3>
            <p className={isDark ? "text-xs sm:text-sm leading-relaxed text-[#E2F4F0]/75" : "text-xs sm:text-sm leading-relaxed text-[#0A3D4A]/80"}>
              قفل همزمانی در سطح پایگاه داده و جلوگیری قطعی از رزرو همزمان یک بازه زمانی توسط دو مراجع.
            </p>
          </div>

          <div
            className={
              isDark
                ? "border p-7 rounded-3xl text-right space-y-4 group bg-[#0A3D4A]/60 hover:bg-[#0A3D4A]/90 border-white/15 shadow-lg transition"
                : "border p-7 rounded-3xl text-right space-y-4 group bg-white/90 hover:bg-white border-white shadow-md transition"
            }
          >
            <div
              className={
                isDark
                  ? "w-12 h-12 rounded-2xl border group-hover:bg-[#1D8B94] group-hover:text-white flex items-center justify-center bg-white/10 border-white/20 text-[#98D8D0] transition"
                  : "w-12 h-12 rounded-2xl border group-hover:bg-[#1D8B94] group-hover:text-white flex items-center justify-center bg-[#98D8D0]/30 border-white text-[#1D8B94] transition"
              }
            >
              <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
              </svg>
            </div>
            <h3 className={isDark ? "font-bold text-base text-white" : "font-bold text-base text-[#04222B]"}>
              پورتال رزرو با اسلاگ یکتا
            </h3>
            <p className={isDark ? "text-xs sm:text-sm leading-relaxed text-[#E2F4F0]/75" : "text-xs sm:text-sm leading-relaxed text-[#0A3D4A]/80"}>
              آدرس اختصاصی مثل soloportal.ir/book/your-name برای اشتراک‌گذاری مستقیم در شبکه‌های اجتماعی.
            </p>
          </div>

          <div
            className={
              isDark
                ? "border p-7 rounded-3xl text-right space-y-4 group bg-[#0A3D4A]/60 hover:bg-[#0A3D4A]/90 border-white/15 shadow-lg transition"
                : "border p-7 rounded-3xl text-right space-y-4 group bg-white/90 hover:bg-white border-white shadow-md transition"
            }
          >
            <div
              className={
                isDark
                  ? "w-12 h-12 rounded-2xl border group-hover:bg-[#1D8B94] group-hover:text-white flex items-center justify-center bg-white/10 border-white/20 text-[#98D8D0] transition"
                  : "w-12 h-12 rounded-2xl border group-hover:bg-[#1D8B94] group-hover:text-white flex items-center justify-center bg-[#98D8D0]/30 border-white text-[#1D8B94] transition"
              }
            >
              <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
            </div>
            <h3 className={isDark ? "font-bold text-base text-white" : "font-bold text-base text-[#04222B]"}>
              احراز هویت JWT امن
            </h3>
            <p className={isDark ? "text-xs sm:text-sm leading-relaxed text-[#E2F4F0]/75" : "text-xs sm:text-sm leading-relaxed text-[#0A3D4A]/80"}>
              محافظت دو سطحی از اطلاعات فریلنسرها و حفظ حریم خصوصی مراجعان با توکن‌های رمزنگاری‌شده.
            </p>
          </div>
        </div>
      </section>

      {/* فوتر */}
      <footer
        className={
          isDark
            ? "border-t border-white/10 bg-[#04222B]/80 py-6 px-6 relative z-10"
            : "border-t border-[#98D8D0]/40 bg-white/75 py-6 px-6 relative z-10"
        }
      >
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4 text-xs">
          <span className={isDark ? "text-[#98D8D0]/80" : "text-[#0A3D4A]/80"}>
            © ۱۴۰۵ سولوپورتال (SoloPortal) - پلتفرم جامع و هوشمند مدیریت جلسات
          </span>
          <div className="flex items-center gap-6">
            <a href="/login?mode=login" className={isDark ? "text-[#98D8D0] hover:text-white transition" : "text-[#1D8B94] hover:text-[#04222B] transition"}>
              ورود اعضا
            </a>
            <a href="/login?mode=register" className={isDark ? "text-[#98D8D0] hover:text-white transition" : "text-[#1D8B94] hover:text-[#04222B] transition"}>
              ثبت‌نام
            </a>
            <a href="/book" className={isDark ? "text-[#98D8D0] hover:text-white transition" : "text-[#1D8B94] hover:text-[#04222B] transition"}>
              جستجوی متخصصان
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
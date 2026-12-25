"use client";

import { useState, useLayoutEffect, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { apiRequest, setCachedUser } from "@/lib/api";

interface UserProfile {
  id: number;
  email: string;
  full_name: string;
  slug: string;
  phone_number?: string | null;
  role?: string;
  is_email_verified?: boolean;
}

interface TokenResponse {
  access_token: string;
  token_type: string;
  user?: UserProfile | null;
}

interface OTPRequestResponse {
  message: string;
  expires_in_seconds?: number;
  dev_otp_preview?: string;
  already_verified?: boolean;
}

type AuthMode = "register" | "login" | "otp-login" | "forgot-password" | "verify-email";

const toEnglishDigits = (val: string) =>
  val
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [isDark, setIsDark] = useState<boolean>(true);
  const [isMounted, setIsMounted] = useState<boolean>(false);

  const [mode, setMode] = useState<AuthMode>("register");
  const [fullName, setFullName] = useState<string>("");
  const [email, setEmail] = useState<string>("");
  const [slug, setSlug] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [showPassword, setShowPassword] = useState<boolean>(false);

  // وضعیت‌های OTP (تایید ایمیل / ورود بدون رمز / بازیابی رمز عبور)
  const [otpSent, setOtpSent] = useState<boolean>(false);
  const [otpCode, setOtpCode] = useState<string>("");
  const [devOtpHint, setDevOtpHint] = useState<string>("");
  const [resendCooldown, setResendCooldown] = useState<number>(0);

  const [errorMsg, setErrorMsg] = useState<string>("");
  const [successMsg, setSuccessMsg] = useState<string>("");
  const [isLoading, setIsLoading] = useState<boolean>(false);

  useLayoutEffect(() => {
    const savedTheme = localStorage.getItem("soloportal_theme");
    if (savedTheme !== null) {
      setIsDark(savedTheme === "dark");
    }
    setIsMounted(true);
  }, []);

  useEffect(() => {
    const urlMode = searchParams.get("mode");
    if (urlMode === "login") {
      setMode("login");
    } else if (urlMode === "register") {
      setMode("register");
    } else if (urlMode === "otp") {
      setMode("otp-login");
    } else if (urlMode === "forgot") {
      setMode("forgot-password");
    }
  }, [searchParams]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const toggleTheme = () => {
    const newTheme = !isDark;
    setIsDark(newTheme);
    localStorage.setItem("soloportal_theme", newTheme ? "dark" : "light");
  };

  const navigateAfterAuth = () => {
    const redirectPath = searchParams.get("redirect");
    if (redirectPath && redirectPath.startsWith("/") && !redirectPath.startsWith("//")) {
      router.push(redirectPath);
    } else {
      router.push("/dashboard");
    }
  };

  const saveSessionCache = async (maybeUser?: UserProfile | null) => {
    const me =
      maybeUser || (await apiRequest<UserProfile>("/auth/me", { method: "GET" }, true));
    setCachedUser({
      id: me.id,
      fullName: me.full_name,
      email: me.email,
      slug: me.slug,
      phoneNumber: me.phone_number || "",
      role: me.role || "user",
      isEmailVerified: Boolean(me.is_email_verified),
    });
    return me;
  };

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setErrorMsg("");
    setSuccessMsg("");
    setOtpSent(false);
    setOtpCode("");
    setDevOtpHint("");
  };

  const handleRequestOtp = async (purpose: "email_verify" | "login_otp" | "password_reset") => {
    setErrorMsg("");
    setSuccessMsg("");
    if (!email.trim()) {
      setErrorMsg("لطفاً نشانی ایمیل را وارد کنید.");
      return;
    }
    setIsLoading(true);
    try {
      const endpoint =
        purpose === "password_reset" ? "/auth/password-reset/request" : "/auth/otp/request";
      const body =
        purpose === "password_reset"
          ? { email: email.trim() }
          : { email: email.trim(), purpose };
      const res = await apiRequest<OTPRequestResponse>(endpoint, {
        method: "POST",
        body: JSON.stringify(body),
      });
      if (res.already_verified) {
        setSuccessMsg("ایمیل شما قبلاً تایید شده است.");
        navigateAfterAuth();
        return;
      }
      setOtpSent(true);
      setResendCooldown(45);
      setDevOtpHint(res.dev_otp_preview || "");
      setSuccessMsg(res.message || "کد تایید ۶ رقمی به ایمیل شما ارسال شد.");
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "خطا در ارسال کد تایید.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");

    if (mode === "register") {
      if (fullName.trim().length < 2) {
        setErrorMsg("نام و نام خانوادگی باید حداقل ۲ کاراکتر باشد.");
        return;
      }
      if (!email.trim()) {
        setErrorMsg("لطفاً نشانی ایمیل را وارد کنید.");
        return;
      }
      if (slug.trim().length < 2) {
        setErrorMsg("اسلاگ اختصاصی پورتال باید حداقل ۲ کاراکتر (حروف انگلیسی، عدد یا خط تیره) باشد.");
        return;
      }
      if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        setErrorMsg("رمز عبور باید حداقل ۸ کاراکتر و ترکیبی از حروف انگلیسی و عدد باشد.");
        return;
      }

      setIsLoading(true);
      try {
        await apiRequest("/users", {
          method: "POST",
          body: JSON.stringify({
            email: email.trim(),
            full_name: fullName.trim(),
            slug: slug.trim(),
            password,
          }),
        });

        const tokenData = await apiRequest<TokenResponse>("/auth/login", {
          method: "POST",
          body: JSON.stringify({
            email: email.trim(),
            password,
          }),
        });
        await saveSessionCache(tokenData.user);

        // انتقال به گام تایید ایمیل (OTP) برای ارتقای امنیت حساب
        setMode("verify-email");
        setOtpSent(true);
        setOtpCode("");
        setResendCooldown(45);
        setSuccessMsg("حساب شما با موفقیت ساخته شد! برای دریافت نشان تایید ایمیل، کد ۶ رقمی ارسال‌شده را وارد کنید.");
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : "خطا در ثبت‌نام.");
      } finally {
        setIsLoading(false);
      }
      return;
    }

    if (mode === "login") {
      if (!email.trim() || !password.trim()) {
        setErrorMsg("لطفاً ایمیل و رمز عبور را وارد کنید.");
        return;
      }
      setIsLoading(true);
      try {
        const tokenData = await apiRequest<TokenResponse>("/auth/login", {
          method: "POST",
          body: JSON.stringify({
            email: email.trim(),
            password,
          }),
        });
        await saveSessionCache(tokenData.user);
        navigateAfterAuth();
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : "خطا در احراز هویت.");
      } finally {
        setIsLoading(false);
      }
      return;
    }

    if (mode === "verify-email") {
      const cleanedCode = toEnglishDigits(otpCode).replace(/\D/g, "");
      if (cleanedCode.length !== 6) {
        setErrorMsg("کد تایید باید دقیقاً ۶ رقم عددی باشد.");
        return;
      }
      setIsLoading(true);
      try {
        await apiRequest("/auth/otp/verify-email", {
          method: "POST",
          body: JSON.stringify({ email: email.trim(), code: cleanedCode }),
        });
        await saveSessionCache();
        navigateAfterAuth();
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : "کد تایید نامعتبر است.");
      } finally {
        setIsLoading(false);
      }
      return;
    }

    if (mode === "otp-login") {
      if (!otpSent) {
        await handleRequestOtp("login_otp");
        return;
      }
      const cleanedCode = toEnglishDigits(otpCode).replace(/\D/g, "");
      if (cleanedCode.length !== 6) {
        setErrorMsg("کد ورود باید دقیقاً ۶ رقم عددی باشد.");
        return;
      }
      setIsLoading(true);
      try {
        const tokenData = await apiRequest<TokenResponse>("/auth/otp/login", {
          method: "POST",
          body: JSON.stringify({ email: email.trim(), code: cleanedCode }),
        });
        await saveSessionCache(tokenData.user);
        navigateAfterAuth();
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : "کد ورود نامعتبر است.");
      } finally {
        setIsLoading(false);
      }
      return;
    }

    if (mode === "forgot-password") {
      if (!otpSent) {
        await handleRequestOtp("password_reset");
        return;
      }
      const cleanedCode = toEnglishDigits(otpCode).replace(/\D/g, "");
      if (cleanedCode.length !== 6) {
        setErrorMsg("کد بازیابی باید دقیقاً ۶ رقم عددی باشد.");
        return;
      }
      if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        setErrorMsg("رمز عبور جدید باید حداقل ۸ کاراکتر و ترکیبی از حروف انگلیسی و عدد باشد.");
        return;
      }
      setIsLoading(true);
      try {
        await apiRequest("/auth/password-reset/confirm", {
          method: "POST",
          body: JSON.stringify({
            email: email.trim(),
            code: cleanedCode,
            new_password: password,
          }),
        });
        setPassword("");
        setOtpCode("");
        setOtpSent(false);
        setDevOtpHint("");
        setMode("login");
        setSuccessMsg("✓ رمز عبور با موفقیت تغییر یافت. اکنون با رمز جدید وارد شوید.");
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : "خطا در تغییر رمز عبور.");
      } finally {
        setIsLoading(false);
      }
    }
  };

  if (!isMounted) {
    return <div className="min-h-screen bg-transparent" />;
  }

  const inputBaseClass = isDark
    ? "w-full px-4 py-2.5 rounded-xl border bg-white/5 border-white/15 text-base sm:text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-[#4FB8B4]"
    : "w-full px-4 py-2.5 rounded-xl border bg-white border-[#98D8D0]/60 text-base sm:text-sm text-[#04222B] placeholder:text-[#04222B]/35 focus:outline-none focus:border-[#1D8B94]";

  const labelClass = isDark
    ? "block text-xs font-semibold text-[#E2F4F0] mb-1.5"
    : "block text-xs font-semibold text-[#04222B] mb-1.5";

  const headingText =
    mode === "register"
      ? "ایجاد حساب کاربری"
      : mode === "login"
      ? "ورود به حساب کاربری"
      : mode === "otp-login"
      ? "ورود با کد یک‌بارمصرف (OTP)"
      : mode === "forgot-password"
      ? "بازیابی رمز عبور"
      : "تایید نشانی ایمیل";

  const subtitleText =
    mode === "register"
      ? "برای ساخت پورتال مدیریت جلسات یا رزرو نوبت ثبت‌نام کنید"
      : mode === "login"
      ? "نشست شما با کوکی امن HttpOnly محافظت می‌شود"
      : mode === "otp-login"
      ? "بدون نیاز به رمز عبور، با کد ۶ رقمی ایمیلی وارد شوید"
      : mode === "forgot-password"
      ? "کد ۶ رقمی بازیابی به ایمیل شما ارسال می‌شود"
      : "کد ۶ رقمی ارسال‌شده به ایمیل خود را وارد کنید";

  return (
    <div
      dir="rtl"
      className={
        isDark
          ? "min-h-screen bg-gradient-to-br from-[#04222B] via-[#0A3D4A] to-[#10606F] text-[#E2F4F0] font-sans relative overflow-x-clip flex flex-col justify-between dark-color-scheme"
          : "min-h-screen bg-gradient-to-br from-[#E2F4F0] via-[#F2F8F6] to-[#98D8D0]/30 text-[#04222B] font-sans relative overflow-x-clip flex flex-col justify-between light-color-scheme"
      }
    >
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

          <div className="flex items-center gap-3">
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
              href="/"
              className={
                isDark
                  ? "text-xs sm:text-sm font-medium px-3.5 sm:px-4 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-[#E2F4F0] whitespace-nowrap transition"
                  : "text-xs sm:text-sm font-medium px-3.5 sm:px-4 py-2 rounded-xl border border-[#1D8B94]/25 bg-white hover:bg-[#E2F4F0] text-[#04222B] whitespace-nowrap transition"
              }
            >
              بازگشت به صفحه اصلی
            </a>
          </div>
        </div>
      </header>

      {/* کارت مرکزی احراز هویت */}
      <main className="max-w-md w-full mx-auto px-4 sm:px-6 py-8 sm:py-12 relative z-10">
        <div
          className={
            isDark
              ? "border p-5 sm:p-8 rounded-3xl backdrop-blur-xl bg-[#04222B]/75 border-white/15 shadow-2xl space-y-6"
              : "border p-5 sm:p-8 rounded-3xl backdrop-blur-xl bg-white/90 border-white shadow-xl space-y-6"
          }
        >
          <div className="text-center space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-[#1D8B94] text-white font-bold text-xl flex items-center justify-center mx-auto shadow-md">
              س
            </div>
            <h1 className={isDark ? "text-xl font-extrabold text-white pt-1" : "text-xl font-extrabold text-[#04222B] pt-1"}>
              {headingText}
            </h1>
            <p className={isDark ? "text-xs text-[#98D8D0]/85" : "text-xs text-[#0A3D4A]/80"}>
              {subtitleText}
            </p>
          </div>

          {mode !== "verify-email" && (
            <div
              className={
                isDark
                  ? "grid grid-cols-3 p-1 rounded-2xl bg-white/5 border border-white/10 gap-1"
                  : "grid grid-cols-3 p-1 rounded-2xl bg-[#E2F4F0] border border-[#98D8D0]/40 gap-1"
              }
            >
              <button
                type="button"
                onClick={() => switchMode("register")}
                className={
                  mode === "register"
                    ? "py-2 rounded-xl text-xs font-bold bg-[#1D8B94] text-white shadow cursor-pointer transition"
                    : isDark
                    ? "py-2 rounded-xl text-xs font-medium text-[#98D8D0] hover:text-white cursor-pointer transition"
                    : "py-2 rounded-xl text-xs font-medium text-[#0A3D4A] hover:text-black cursor-pointer transition"
                }
              >
                ثبت‌نام
              </button>
              <button
                type="button"
                onClick={() => switchMode("login")}
                className={
                  mode === "login"
                    ? "py-2 rounded-xl text-xs font-bold bg-[#1D8B94] text-white shadow cursor-pointer transition"
                    : isDark
                    ? "py-2 rounded-xl text-xs font-medium text-[#98D8D0] hover:text-white cursor-pointer transition"
                    : "py-2 rounded-xl text-xs font-medium text-[#0A3D4A] hover:text-black cursor-pointer transition"
                }
              >
                ورود با رمز
              </button>
              <button
                type="button"
                onClick={() => switchMode("otp-login")}
                className={
                  mode === "otp-login"
                    ? "py-2 rounded-xl text-xs font-bold bg-[#1D8B94] text-white shadow cursor-pointer transition"
                    : isDark
                    ? "py-2 rounded-xl text-xs font-medium text-[#98D8D0] hover:text-white cursor-pointer transition"
                    : "py-2 rounded-xl text-xs font-medium text-[#0A3D4A] hover:text-black cursor-pointer transition"
                }
              >
                ورود OTP
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4 text-right">
            {mode === "register" && (
              <div>
                <label htmlFor="full-name" className={labelClass}>
                  نام و نام خانوادگی
                </label>
                <input
                  id="full-name"
                  name="full-name"
                  type="text"
                  autoComplete="name"
                  enterKeyHint="next"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="مثلاً: علی رضایی"
                  className={inputBaseClass}
                />
              </div>
            )}

            {mode !== "verify-email" && (
              <div>
                <label htmlFor="email" className={labelClass}>
                  نشانی ایمیل
                </label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  dir="ltr"
                  autoComplete="username"
                  spellCheck={false}
                  enterKeyHint="next"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className={`${inputBaseClass} text-left`}
                />
              </div>
            )}

            {mode === "register" && (
              <div>
                <label htmlFor="portal-slug" className={labelClass}>
                  اسلاگ یکتا (آدرس اختصاصی پورتال)
                </label>
                <div
                  dir="ltr"
                  className={
                    isDark
                      ? "flex items-center rounded-xl border bg-white/5 border-white/15 overflow-hidden focus-within:border-[#4FB8B4]"
                      : "flex items-center rounded-xl border bg-white border-[#98D8D0]/60 overflow-hidden focus-within:border-[#1D8B94]"
                  }
                >
                  <span
                    className={
                      isDark
                        ? "px-3 text-xs text-[#98D8D0]/70 bg-white/5 py-2.5 border-r border-white/10"
                        : "px-3 text-xs text-[#1D8B94] bg-[#E2F4F0]/60 py-2.5 border-r border-[#98D8D0]/40"
                    }
                  >
                    /book/
                  </span>
                  <input
                    id="portal-slug"
                    name="slug"
                    type="text"
                    spellCheck={false}
                    autoCapitalize="none"
                    enterKeyHint="next"
                    required
                    value={slug}
                    onChange={(e) => setSlug(e.target.value.replace(/[^a-zA-Z0-9-]/g, ""))}
                    placeholder="ali-rezaei"
                    className={
                      isDark
                        ? "w-full px-3 py-2.5 bg-transparent text-base sm:text-sm text-white placeholder:text-white/35 focus:outline-none"
                        : "w-full px-3 py-2.5 bg-transparent text-base sm:text-sm text-[#04222B] placeholder:text-[#04222B]/35 focus:outline-none"
                    }
                  />
                </div>
              </div>
            )}

            {(mode === "verify-email" || ((mode === "otp-login" || mode === "forgot-password") && otpSent)) && (
              <div>
                <label htmlFor="otp-code" className={labelClass}>
                  کد تایید ۶ رقمی
                </label>
                <p
                  id="otp-hint"
                  className={isDark ? "text-[11px] text-[#98D8D0]/80 mb-1.5" : "text-[11px] text-[#0A3D4A]/75 mb-1.5"}
                >
                  کد ۶ رقمی ارسال‌شده به <span dir="ltr" className="font-mono">{email}</span> را وارد کنید (معتبر تا ۵ دقیقه).
                </p>
                <input
                  id="otp-code"
                  name="otp"
                  type="text"
                  dir="ltr"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="\d{6}"
                  maxLength={6}
                  aria-describedby="otp-hint"
                  enterKeyHint="done"
                  required
                  value={otpCode}
                  onChange={(e) => setOtpCode(toEnglishDigits(e.target.value).replace(/\D/g, "").slice(0, 6))}
                  placeholder="123456"
                  className={`${inputBaseClass} text-center font-mono text-lg tracking-[0.35em]`}
                />
                {devOtpHint && (
                  <p
                    className={
                      isDark
                        ? "mt-2 text-[11px] text-amber-300 bg-amber-500/10 border border-amber-400/25 px-3 py-1.5 rounded-xl"
                        : "mt-2 text-[11px] text-amber-800 bg-amber-50 border border-amber-300 px-3 py-1.5 rounded-xl"
                    }
                  >
                    حالت توسعه (SMTP تنظیم نشده): کد تایید شما <strong dir="ltr" className="font-mono">{devOtpHint}</strong>
                  </p>
                )}
                <div className="mt-2 flex items-center justify-between text-[11px]">
                  <button
                    type="button"
                    disabled={resendCooldown > 0 || isLoading}
                    onClick={() =>
                      handleRequestOtp(
                        mode === "verify-email"
                          ? "email_verify"
                          : mode === "otp-login"
                          ? "login_otp"
                          : "password_reset"
                      )
                    }
                    className={
                      isDark
                        ? "text-[#98D8D0] hover:text-white disabled:opacity-45 cursor-pointer"
                        : "text-[#1D8B94] hover:text-[#04222B] disabled:opacity-45 cursor-pointer"
                    }
                  >
                    {resendCooldown > 0
                      ? `ارسال مجدد تا ${resendCooldown.toLocaleString("fa-IR")} ثانیه دیگر`
                      : "ارسال مجدد کد"}
                  </button>
                  {mode === "verify-email" && (
                    <button
                      type="button"
                      onClick={navigateAfterAuth}
                      className={
                        isDark
                          ? "text-white/65 hover:text-white cursor-pointer underline underline-offset-4"
                          : "text-[#0A3D4A]/70 hover:text-[#04222B] cursor-pointer underline underline-offset-4"
                      }
                    >
                      بعداً تایید می‌کنم ← ورود به داشبورد
                    </button>
                  )}
                </div>
              </div>
            )}

            {(mode === "register" || mode === "login" || (mode === "forgot-password" && otpSent)) && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="password" className={labelClass.replace("mb-1.5", "")}>
                    {mode === "forgot-password" ? "رمز عبور جدید" : "رمز عبور"}
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className={
                      isDark
                        ? "text-[11px] text-[#98D8D0]/85 hover:text-white cursor-pointer"
                        : "text-[11px] text-[#1D8B94] hover:text-[#04222B] cursor-pointer"
                    }
                  >
                    {showPassword ? "مخفی کردن رمز" : "نمایش رمز"}
                  </button>
                </div>
                <input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  dir="ltr"
                  autoComplete={mode === "login" ? "current-password" : "new-password"}
                  enterKeyHint="done"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="حداقل ۸ کاراکتر (حرف و عدد)"
                  className={`${inputBaseClass} text-left`}
                />
                {mode === "login" && (
                  <div className="mt-1.5 text-left">
                    <button
                      type="button"
                      onClick={() => switchMode("forgot-password")}
                      className={
                        isDark
                          ? "text-[11px] text-[#98D8D0]/85 hover:text-white cursor-pointer"
                          : "text-[11px] text-[#1D8B94] hover:text-[#04222B] cursor-pointer"
                      }
                    >
                      رمز عبور خود را فراموش کرده‌اید؟
                    </button>
                  </div>
                )}
              </div>
            )}

            {successMsg && (
              <p
                role="status"
                className={
                  isDark
                    ? "text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 px-3 py-2 rounded-xl"
                    : "text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-2 rounded-xl"
                }
              >
                {successMsg}
              </p>
            )}

            {errorMsg && (
              <p
                role="alert"
                className={
                  isDark
                    ? "text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 px-3 py-2 rounded-xl"
                    : "text-xs text-rose-700 bg-rose-500/10 border border-rose-500/25 px-3 py-2 rounded-xl"
                }
              >
                {errorMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-3 rounded-2xl font-bold text-sm bg-[#1D8B94] hover:bg-[#4FB8B4] disabled:opacity-60 text-white shadow-lg cursor-pointer transition mt-2"
            >
              {isLoading
                ? "در حال پردازش..."
                : mode === "register"
                ? "ثبت‌نام و ساخت پورتال"
                : mode === "login"
                ? "ورود امن به حساب"
                : mode === "verify-email"
                ? "تایید ایمیل و ورود به داشبورد"
                : mode === "otp-login"
                ? otpSent
                  ? "تایید کد و ورود"
                  : "ارسال کد یک‌بارمصرف به ایمیل"
                : otpSent
                ? "ثبت رمز عبور جدید"
                : "ارسال کد بازیابی رمز عبور"}
            </button>
          </form>

          <div
            className={
              isDark
                ? "pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-center"
                : "pt-4 border-t border-[#98D8D0]/40 flex flex-wrap items-center justify-between gap-2 text-center"
            }
          >
            {mode === "forgot-password" && (
              <button
                type="button"
                onClick={() => switchMode("login")}
                className={
                  isDark
                    ? "text-xs text-[#98D8D0] hover:text-white cursor-pointer"
                    : "text-xs text-[#1D8B94] hover:text-[#04222B] cursor-pointer"
                }
              >
                بازگشت به ورود با رمز
              </button>
            )}
            <a
              href="/book"
              className={
                isDark
                  ? "text-xs text-[#98D8D0] hover:text-white underline underline-offset-4 transition mx-auto"
                  : "text-xs text-[#1D8B94] hover:text-[#04222B] underline underline-offset-4 transition mx-auto"
              }
            >
              مشاهده لیست متخصصان و رزرو نوبت
            </a>
          </div>
        </div>
      </main>

      <footer className="py-5 text-center text-xs opacity-70 relative z-10">
        © ۱۴۰۵ سولوپورتال (SoloPortal)
      </footer>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-transparent" />}>
      <LoginFormContent />
    </Suspense>
  );
}

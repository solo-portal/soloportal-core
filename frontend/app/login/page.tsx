"use client";

import { useState, useLayoutEffect, useEffect, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  apiRequest,
  CachedUserInfo,
  getCachedUser,
  logoutSession,
  setCachedUser,
  syncSessionUser,
} from "@/lib/api";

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

interface VerificationRequestResponse {
  message: string;
  expires_in_seconds?: number;
  dev_otp_preview?: string;
  already_verified?: boolean;
}

type AuthMode = "register" | "login" | "email-login" | "forgot-password";

const toEnglishDigits = (val: string) =>
  val
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  // پیش‌فرض روی حالت روشن (Light Mode) تنظیم شده است
  const [isDark, setIsDark] = useState<boolean>(false);
  const [isMounted, setIsMounted] = useState<boolean>(false);
  const [alreadySignedIn, setAlreadySignedIn] = useState<CachedUserInfo | null>(null);

  const getInitialMode = (): AuthMode => {
    const urlMode = searchParams.get("mode");
    if (urlMode === "login") return "login";
    if (urlMode === "register") return "register";
    if (urlMode === "otp" || urlMode === "email") return "email-login";
    if (urlMode === "forgot") return "forgot-password";
    return "register";
  };

  const [mode, setMode] = useState<AuthMode>(getInitialMode);
  const [registerStep, setRegisterStep] = useState<1 | 2>(1);

  const [fullName, setFullName] = useState<string>("");
  const [email, setEmail] = useState<string>("");
  const [slug, setSlug] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [showPassword, setShowPassword] = useState<boolean>(false);

  // وضعیت لمس‌شده برای نمایش اعتبارسنجی لحظه‌ای فقط بعد از تعامل کاربر
  const [touched, setTouched] = useState<{
    fullName: boolean;
    email: boolean;
    slug: boolean;
    password: boolean;
  }>({ fullName: false, email: false, slug: false, password: false });

  // وضعیت کد تایید ایمیلی (ثبت‌نام دو مرحله‌ای / ورود با ایمیل / بازیابی رمز)
  const [codeSent, setCodeSent] = useState<boolean>(false);
  const [verificationCode, setVerificationCode] = useState<string>("");
  const [devCodeHint, setDevCodeHint] = useState<string>("");
  const [resendCooldown, setResendCooldown] = useState<number>(0);

  const [errorMsg, setErrorMsg] = useState<string>("");
  const [successMsg, setSuccessMsg] = useState<string>("");
  const [isLoading, setIsLoading] = useState<boolean>(false);

  // محاسبات اعتبارسنجی لحظه‌ای
  const isEmailValid = EMAIL_REGEX.test(email.trim());
  const isFullNameValid = fullName.trim().length >= 2;
  const trimmedSlug = slug.trim();
  const isSlugValid =
    trimmedSlug.length >= 2 &&
    !trimmedSlug.startsWith("-") &&
    !trimmedSlug.endsWith("-");
  const hasMinLength = password.length >= 8;
  const hasLetter = /[A-Za-z]/.test(password);
  const hasNumber = /\d/.test(password);
  const isPasswordStrong = hasMinLength && hasLetter && hasNumber;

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
    } else if (urlMode === "otp" || urlMode === "email") {
      setMode("email-login");
    } else if (urlMode === "forgot") {
      setMode("forgot-password");
    }
  }, [searchParams]);

  useEffect(() => {
    if (!isMounted) return;
    const cached = getCachedUser();
    if (cached) {
      setAlreadySignedIn(cached);
    }
    let cancelled = false;
    syncSessionUser().then((synced) => {
      if (!cancelled) {
        setAlreadySignedIn(synced);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isMounted]);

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

  const getSafeRedirect = () => {
    const redirectPath = searchParams.get("redirect");
    if (redirectPath && redirectPath.startsWith("/") && !redirectPath.startsWith("//")) {
      return redirectPath;
    }
    return "/dashboard";
  };

  const navigateAfterAuth = () => {
    router.push(getSafeRedirect());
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
    setRegisterStep(1);
    setErrorMsg("");
    setSuccessMsg("");
    setCodeSent(false);
    setVerificationCode("");
    setDevCodeHint("");
    setTouched({ fullName: false, email: false, slug: false, password: false });
  };

  const clearErrorOnChange = () => {
    if (errorMsg) setErrorMsg("");
  };

  const handleRequestEmailCode = async (purpose: "login_otp" | "password_reset") => {
    setErrorMsg("");
    setSuccessMsg("");
    if (!email.trim() || !isEmailValid) {
      setTouched((prev) => ({ ...prev, email: true }));
      setErrorMsg("لطفاً یک نشانی ایمیل معتبر وارد کنید.");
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
      const res = await apiRequest<VerificationRequestResponse>(endpoint, {
        method: "POST",
        body: JSON.stringify(body),
      });
      setCodeSent(true);
      setResendCooldown(45);
      setDevCodeHint(res.dev_otp_preview || "");
      setSuccessMsg(res.message || "کد تایید ۶ رقمی به ایمیل شما ارسال شد.");
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "خطا در ارسال کد تایید.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleRequestRegistrationCode = async () => {
    setErrorMsg("");
    setSuccessMsg("");
    setTouched({ fullName: true, email: true, slug: true, password: true });

    if (!isFullNameValid) {
      setErrorMsg("نام و نام خانوادگی باید حداقل ۲ کاراکتر باشد.");
      return;
    }
    if (!isEmailValid) {
      setErrorMsg("لطفاً یک نشانی ایمیل معتبر وارد کنید.");
      return;
    }
    if (!isSlugValid) {
      setErrorMsg("شناسه صفحه باید حداقل ۲ کاراکتر باشد و با خط تیره (-) شروع یا تمام نشود.");
      return;
    }
    if (!isPasswordStrong) {
      setErrorMsg("رمز عبور باید حداقل ۸ کاراکتر و ترکیبی از حروف انگلیسی و عدد باشد.");
      return;
    }

    setIsLoading(true);
    try {
      const res = await apiRequest<VerificationRequestResponse>("/auth/register/request-code", {
        method: "POST",
        body: JSON.stringify({
          full_name: fullName.trim(),
          email: email.trim(),
          slug: trimmedSlug.toLowerCase(),
          password,
        }),
      });
      setRegisterStep(2);
      setVerificationCode("");
      setResendCooldown(45);
      setDevCodeHint(res.dev_otp_preview || "");
      setSuccessMsg(
        res.message || "کد تایید ۶ رقمی به ایمیل شما ارسال شد. برای تکمیل ثبت‌نام کد را وارد کنید."
      );
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "خطا در ارسال کد تایید ثبت‌نام.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");

    if (mode === "register") {
      if (registerStep === 1) {
        await handleRequestRegistrationCode();
        return;
      }

      const cleanedCode = toEnglishDigits(verificationCode).replace(/\D/g, "");
      if (cleanedCode.length !== 6) {
        setErrorMsg("کد تایید ارسال‌شده به ایمیل باید دقیقاً ۶ رقم عددی باشد.");
        return;
      }

      setIsLoading(true);
      try {
        const tokenData = await apiRequest<TokenResponse>("/auth/register/complete", {
          method: "POST",
          body: JSON.stringify({
            full_name: fullName.trim(),
            email: email.trim(),
            slug: trimmedSlug.toLowerCase(),
            password,
            code: cleanedCode,
          }),
        });
        await saveSessionCache(tokenData.user);
        navigateAfterAuth();
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : "کد تایید نامعتبر است یا منقضی شده است.");
      } finally {
        setIsLoading(false);
      }
      return;
    }

    if (mode === "login") {
      setTouched((prev) => ({ ...prev, email: true, password: true }));
      if (!email.trim() || !password.trim()) {
        setErrorMsg("لطفاً نشانی ایمیل و رمز عبور را وارد کنید.");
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
        setErrorMsg(err instanceof Error ? err.message : "ورود به حساب کاربری ناموفق بود.");
      } finally {
        setIsLoading(false);
      }
      return;
    }

    if (mode === "email-login") {
      if (!codeSent) {
        await handleRequestEmailCode("login_otp");
        return;
      }
      const cleanedCode = toEnglishDigits(verificationCode).replace(/\D/g, "");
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
      if (!codeSent) {
        await handleRequestEmailCode("password_reset");
        return;
      }
      const cleanedCode = toEnglishDigits(verificationCode).replace(/\D/g, "");
      if (cleanedCode.length !== 6) {
        setErrorMsg("کد بازیابی باید دقیقاً ۶ رقم عددی باشد.");
        return;
      }
      if (!isPasswordStrong) {
        setTouched((prev) => ({ ...prev, password: true }));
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
        setVerificationCode("");
        setCodeSent(false);
        setDevCodeHint("");
        setMode("login");
        setTouched({ fullName: false, email: false, slug: false, password: false });
        setSuccessMsg("✓ رمز عبور با موفقیت تغییر یافت. اکنون با رمز جدید وارد شوید.");
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : "خطا در تغییر رمز عبور.");
      } finally {
        setIsLoading(false);
      }
    }
  };

  const getInputClass = (hasError: boolean) => {
    const base =
      "w-full px-4 py-2.5 rounded-xl border text-base sm:text-sm focus:outline-none transition";
    if (hasError) {
      return isDark
        ? `${base} bg-rose-500/5 border-rose-400/70 text-white placeholder:text-white/35 focus:border-rose-400`
        : `${base} bg-rose-50/40 border-rose-400 text-[#04222B] placeholder:text-[#04222B]/35 focus:border-rose-500`;
    }
    return isDark
      ? `${base} bg-white/5 border-white/15 text-white placeholder:text-white/35 focus:border-[#4FB8B4]`
      : `${base} bg-white border-[#98D8D0]/60 text-[#04222B] placeholder:text-[#04222B]/35 focus:border-[#1D8B94]`;
  };

  const labelClass = isDark
    ? "block text-xs font-semibold text-[#E2F4F0] mb-1.5"
    : "block text-xs font-semibold text-[#04222B] mb-1.5";

  const showFullNameError = touched.fullName && !isFullNameValid;
  const showEmailError = touched.email && email.length > 0 && !isEmailValid;
  const showSlugError = touched.slug && slug.length > 0 && !isSlugValid;
  const showPasswordChecklist =
    (mode === "register" && registerStep === 1 && (password.length > 0 || touched.password)) ||
    (mode === "forgot-password" && codeSent && (password.length > 0 || touched.password));

  const headingText =
    mode === "register"
      ? registerStep === 1
        ? "ایجاد حساب کاربری"
        : "تایید نشانی ایمیل"
      : mode === "login"
      ? "ورود به حساب کاربری"
      : mode === "email-login"
      ? "ورود سریع با ایمیل"
      : "بازیابی رمز عبور";

  const subtitleText =
    mode === "register"
      ? registerStep === 1
        ? "مشخصات خود را وارد کنید تا کد تایید به ایمیل شما ارسال شود"
        : "برای ساخت قطعی حساب، کد ۶ رقمی ارسال‌شده به ایمیل خود را وارد کنید"
      : mode === "login"
      ? "ورود ایمن به حساب کاربری سولوپورتال"
      : mode === "email-login"
      ? "بدون نیاز به رمز عبور، با کد تایید ۶ رقمی ارسال‌شده به ایمیل وارد شوید"
      : "کد ۶ رقمی بازیابی به نشانی ایمیل شما ارسال می‌شود";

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
            ? "w-full border-b backdrop-blur-md sticky top-0 z-50 border-white/10 bg-[#04222B]/65 shadow-lg"
            : "w-full border-b backdrop-blur-md sticky top-0 z-50 border-white/60 bg-white/80 shadow-sm"
        }
      >
        <div className="w-full max-w-[1600px] mx-auto px-4 sm:px-8 lg:px-12 h-[72px] flex items-center justify-between gap-3">
          <div className="flex items-center gap-6">
            <Link href="/" className="flex items-center gap-3 shrink-0">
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
            </Link>
            <Link
              href="/book"
              className={
                isDark
                  ? "hidden md:inline-block text-sm font-medium text-[#98D8D0] hover:text-white transition"
                  : "hidden md:inline-block text-sm font-medium text-[#1D8B94] hover:text-[#04222B] transition"
              }
            >
              فهرست متخصصان
            </Link>
          </div>

          <div className="flex items-center justify-end gap-2 sm:gap-3">
            <button
              type="button"
              onClick={toggleTheme}
              title={isDark ? "تغییر به حالت روشن" : "تغییر به حالت تیره"}
              aria-label={isDark ? "تغییر به حالت روشن" : "تغییر به حالت تیره"}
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

            <Link
              href="/"
              className={
                isDark
                  ? "text-xs sm:text-sm font-medium px-3.5 sm:px-4 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-[#E2F4F0] whitespace-nowrap transition"
                  : "text-xs sm:text-sm font-medium px-3.5 sm:px-4 py-2 rounded-xl border border-[#1D8B94]/25 bg-white hover:bg-[#E2F4F0] text-[#04222B] whitespace-nowrap transition"
              }
            >
              صفحه اصلی
            </Link>
          </div>
        </div>
      </header>

      {/* کارت مرکزی */}
      <main className="max-w-md w-full mx-auto px-4 sm:px-6 py-8 sm:py-12 relative z-10">
        {alreadySignedIn ? (
          <div
            className={
              isDark
                ? "border p-6 sm:p-8 rounded-3xl backdrop-blur-xl bg-[#04222B]/80 border-white/15 shadow-2xl space-y-5 text-center"
                : "border p-6 sm:p-8 rounded-3xl backdrop-blur-xl bg-white/95 border-white shadow-xl space-y-5 text-center"
            }
          >
            <div className="w-14 h-14 rounded-2xl bg-[#1D8B94] text-white font-extrabold text-xl flex items-center justify-center mx-auto shadow-md">
              {alreadySignedIn.fullName?.trim()?.charAt(0) || "س"}
            </div>
            <div className="space-y-1.5">
              <h1 className="text-lg font-extrabold">
                خوش آمدید، {alreadySignedIn.fullName}
              </h1>
              <p className="text-xs opacity-75">
                شما هم‌اکنون وارد حساب کاربری خود شده‌اید.
              </p>
              {alreadySignedIn.email && (
                <p className="text-xs font-mono opacity-65" dir="ltr">
                  {alreadySignedIn.email}
                </p>
              )}
            </div>
            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                onClick={navigateAfterAuth}
                className="w-full py-3 rounded-2xl font-bold text-sm bg-[#1D8B94] hover:bg-[#4FB8B4] text-white shadow-lg cursor-pointer transition"
              >
                ورود به داشبورد من ←
              </button>
              {alreadySignedIn.role === "admin" && (
                <Link
                  href="/admin"
                  className={
                    isDark
                      ? "block w-full py-2.5 rounded-2xl font-bold text-xs bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-400/25 transition"
                      : "block w-full py-2.5 rounded-2xl font-bold text-xs bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 transition"
                  }
                >
                  🛡️ ورود به پنل مدیریت
                </Link>
              )}
              <button
                type="button"
                onClick={async () => {
                  await logoutSession();
                  setAlreadySignedIn(null);
                }}
                className={
                  isDark
                    ? "w-full py-2.5 rounded-2xl font-semibold text-xs bg-white/5 hover:bg-white/10 text-[#98D8D0] border border-white/10 cursor-pointer transition"
                    : "w-full py-2.5 rounded-2xl font-semibold text-xs bg-[#F2F8F6] hover:bg-[#E2F4F0] text-[#0A3D4A] border border-[#98D8D0]/50 cursor-pointer transition"
                }
              >
                خروج و ورود با حساب دیگر
              </button>
            </div>
          </div>
        ) : (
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
              <p className={isDark ? "text-xs text-[#98D8D0]/85 leading-relaxed" : "text-xs text-[#0A3D4A]/80 leading-relaxed"}>
                {subtitleText}
              </p>
            </div>

            {!(mode === "register" && registerStep === 2) && (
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
                  onClick={() => switchMode("email-login")}
                  className={
                    mode === "email-login"
                      ? "py-2 rounded-xl text-xs font-bold bg-[#1D8B94] text-white shadow cursor-pointer transition"
                      : isDark
                      ? "py-2 rounded-xl text-xs font-medium text-[#98D8D0] hover:text-white cursor-pointer transition"
                      : "py-2 rounded-xl text-xs font-medium text-[#0A3D4A] hover:text-black cursor-pointer transition"
                  }
                >
                  ورود با ایمیل
                </button>
              </div>
            )}

            {/* نشانگر مراحل ثبت‌نام ۲ مرحله‌ای */}
            {mode === "register" && (
              <div className="flex items-center justify-center gap-2 text-[11px]">
                <span
                  className={
                    registerStep === 1
                      ? "px-2.5 py-1 rounded-full font-bold bg-[#1D8B94] text-white"
                      : isDark
                      ? "px-2.5 py-1 rounded-full font-bold bg-emerald-500/20 text-emerald-400"
                      : "px-2.5 py-1 rounded-full font-bold bg-emerald-500/15 text-emerald-700"
                  }
                >
                  {registerStep === 1 ? "۱. مشخصات حساب" : "✓ ۱. مشخصات حساب"}
                </span>
                <span className="opacity-40">←</span>
                <span
                  className={
                    registerStep === 2
                      ? "px-2.5 py-1 rounded-full font-bold bg-[#1D8B94] text-white"
                      : isDark
                      ? "px-2.5 py-1 rounded-full bg-white/5 text-white/55"
                      : "px-2.5 py-1 rounded-full bg-[#E2F4F0] text-[#0A3D4A]/65"
                  }
                >
                  ۲. تایید ایمیل
                </span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4 text-right" noValidate>
              {mode === "register" && registerStep === 1 && (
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
                    onBlur={() => setTouched((prev) => ({ ...prev, fullName: true }))}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      clearErrorOnChange();
                    }}
                    placeholder="مثلاً: علی رضایی"
                    className={getInputClass(showFullNameError)}
                  />
                  {showFullNameError && (
                    <p className={isDark ? "mt-1 text-[11px] text-rose-400" : "mt-1 text-[11px] text-rose-600"}>
                      نام و نام خانوادگی باید حداقل ۲ کاراکتر باشد.
                    </p>
                  )}
                </div>
              )}

              {!(mode === "register" && registerStep === 2) && (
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
                    onBlur={() => setTouched((prev) => ({ ...prev, email: true }))}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      clearErrorOnChange();
                    }}
                    placeholder="name@gmail.com"
                    className={`${getInputClass(showEmailError)} text-left`}
                  />
                  {showEmailError && (
                    <p className={isDark ? "mt-1 text-[11px] text-rose-400" : "mt-1 text-[11px] text-rose-600"}>
                      فرمت ایمیل واردشده صحیح نیست (مثلاً name@gmail.com).
                    </p>
                  )}
                </div>
              )}

              {mode === "register" && registerStep === 1 && (
                <div>
                  <label htmlFor="portal-slug" className={labelClass}>
                    شناسه صفحه اختصاصی شما
                  </label>
                  <div
                    dir="ltr"
                    className={
                      showSlugError
                        ? isDark
                          ? "flex items-center rounded-xl border bg-rose-500/5 border-rose-400/70 overflow-hidden transition"
                          : "flex items-center rounded-xl border bg-rose-50/40 border-rose-400 overflow-hidden transition"
                        : isDark
                        ? "flex items-center rounded-xl border bg-white/5 border-white/15 overflow-hidden focus-within:border-[#4FB8B4] transition"
                        : "flex items-center rounded-xl border bg-white border-[#98D8D0]/60 overflow-hidden focus-within:border-[#1D8B94] transition"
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
                      onBlur={() => setTouched((prev) => ({ ...prev, slug: true }))}
                      onChange={(e) => {
                        setSlug(e.target.value.replace(/[^a-zA-Z0-9-]/g, ""));
                        clearErrorOnChange();
                      }}
                      placeholder="ali-rezaei"
                      className={
                        isDark
                          ? "w-full px-3 py-2.5 bg-transparent text-base sm:text-sm text-white placeholder:text-white/35 focus:outline-none"
                          : "w-full px-3 py-2.5 bg-transparent text-base sm:text-sm text-[#04222B] placeholder:text-[#04222B]/35 focus:outline-none"
                      }
                    />
                  </div>
                  {showSlugError ? (
                    <p className={isDark ? "mt-1 text-[11px] text-rose-400" : "mt-1 text-[11px] text-rose-600"}>
                      شناسه باید حداقل ۲ کاراکتر باشد و با خط تیره (-) شروع یا تمام نشود.
                    </p>
                  ) : (
                    <p className={isDark ? "mt-1 text-[11px] text-[#98D8D0]/65" : "mt-1 text-[11px] text-[#0A3D4A]/65"}>
                      فقط حروف انگلیسی، عدد و خط تیره (-) مجاز است.
                    </p>
                  )}
                </div>
              )}

              {((mode === "register" && registerStep === 2) ||
                ((mode === "email-login" || mode === "forgot-password") && codeSent)) && (
                <div>
                  <label htmlFor="verification-code" className={labelClass}>
                    کد تایید ۶ رقمی
                  </label>
                  <p
                    id="code-hint"
                    className={
                      isDark
                        ? "text-[11px] text-[#98D8D0]/85 mb-1.5 leading-relaxed"
                        : "text-[11px] text-[#0A3D4A]/80 mb-1.5 leading-relaxed"
                    }
                  >
                    کد ۶ رقمی ارسال‌شده به{" "}
                    <span dir="ltr" className="font-mono font-semibold">
                      {email}
                    </span>{" "}
                    را وارد کنید (معتبر تا ۵ دقیقه). در صورت مشاهده نکردن، پوشه هرزنامه (Spam) را هم بررسی کنید.
                  </p>
                  <input
                    id="verification-code"
                    name="verification-code"
                    type="text"
                    dir="ltr"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="\d{6}"
                    maxLength={6}
                    aria-describedby="code-hint"
                    enterKeyHint="done"
                    required
                    value={verificationCode}
                    onChange={(e) => {
                      setVerificationCode(
                        toEnglishDigits(e.target.value).replace(/\D/g, "").slice(0, 6)
                      );
                      clearErrorOnChange();
                    }}
                    placeholder="123456"
                    className={`${getInputClass(false)} text-center font-mono text-lg tracking-[0.35em]`}
                  />
                  {devCodeHint && (
                    <p
                      className={
                        isDark
                          ? "mt-2 text-[11px] text-amber-300 bg-amber-500/10 border border-amber-400/25 px-3 py-1.5 rounded-xl"
                          : "mt-2 text-[11px] text-amber-800 bg-amber-50 border border-amber-300 px-3 py-1.5 rounded-xl"
                      }
                    >
                      کد آزمایشی محیط تست: <strong dir="ltr" className="font-mono">{devCodeHint}</strong>
                    </p>
                  )}
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <button
                      type="button"
                      disabled={resendCooldown > 0 || isLoading}
                      onClick={() => {
                        if (mode === "register") {
                          handleRequestRegistrationCode();
                        } else if (mode === "email-login") {
                          handleRequestEmailCode("login_otp");
                        } else {
                          handleRequestEmailCode("password_reset");
                        }
                      }}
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

                    {mode === "register" && registerStep === 2 && (
                      <button
                        type="button"
                        onClick={() => {
                          setRegisterStep(1);
                          setErrorMsg("");
                          setSuccessMsg("");
                        }}
                        className={
                          isDark
                            ? "text-white/75 hover:text-white cursor-pointer underline underline-offset-4"
                            : "text-[#0A3D4A]/80 hover:text-[#04222B] cursor-pointer underline underline-offset-4"
                        }
                      >
                        ویرایش ایمیل و مشخصات
                      </button>
                    )}
                  </div>
                </div>
              )}

              {((mode === "register" && registerStep === 1) ||
                mode === "login" ||
                (mode === "forgot-password" && codeSent)) && (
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
                    onBlur={() => setTouched((prev) => ({ ...prev, password: true }))}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      clearErrorOnChange();
                    }}
                    placeholder="حداقل ۸ کاراکتر (حرف انگلیسی و عدد)"
                    className={`${getInputClass(
                      showPasswordChecklist && touched.password && !isPasswordStrong
                    )} text-left`}
                  />

                  {/* چک‌لیست لحظه‌ای قدرت رمز عبور در ثبت‌نام و بازیابی رمز */}
                  {showPasswordChecklist && (
                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
                      <span
                        className={
                          hasMinLength
                            ? isDark
                              ? "text-emerald-400"
                              : "text-emerald-700"
                            : "opacity-60"
                        }
                      >
                        {hasMinLength ? "✓" : "○"} حداقل ۸ کاراکتر
                      </span>
                      <span
                        className={
                          hasLetter
                            ? isDark
                              ? "text-emerald-400"
                              : "text-emerald-700"
                            : "opacity-60"
                        }
                      >
                        {hasLetter ? "✓" : "○"} حرف انگلیسی
                      </span>
                      <span
                        className={
                          hasNumber
                            ? isDark
                              ? "text-emerald-400"
                              : "text-emerald-700"
                            : "opacity-60"
                        }
                      >
                        {hasNumber ? "✓" : "○"} عدد
                      </span>
                    </div>
                  )}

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
                      ? "text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 px-3 py-2 rounded-xl leading-relaxed"
                      : "text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-2 rounded-xl leading-relaxed"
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
                      ? "text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 px-3 py-2 rounded-xl leading-relaxed"
                      : "text-xs text-rose-700 bg-rose-500/10 border border-rose-500/25 px-3 py-2 rounded-xl leading-relaxed"
                  }
                >
                  {errorMsg}
                </p>
              )}

              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-3 rounded-2xl font-bold text-sm bg-[#1D8B94] hover:bg-[#4FB8B4] disabled:opacity-60 text-white shadow-lg cursor-pointer transition mt-2 flex items-center justify-center gap-2"
              >
                {isLoading && (
                  <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                )}
                <span>
                  {isLoading
                    ? "در حال پردازش..."
                    : mode === "register"
                    ? registerStep === 1
                      ? "ارسال کد تایید به ایمیل"
                      : "تایید ایمیل و ساخت حساب کاربری"
                    : mode === "login"
                    ? "ورود به حساب کاربری"
                    : mode === "email-login"
                    ? codeSent
                      ? "تایید کد و ورود به حساب"
                      : "ارسال کد ورود به ایمیل"
                    : codeSent
                    ? "ثبت رمز عبور جدید"
                    : "ارسال کد بازیابی به ایمیل"}
                </span>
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
              <Link
                href="/book"
                className={
                  isDark
                    ? "text-xs text-[#98D8D0] hover:text-white underline underline-offset-4 transition mx-auto"
                    : "text-xs text-[#1D8B94] hover:text-[#04222B] underline underline-offset-4 transition mx-auto"
                }
              >
                مشاهده فهرست متخصصان و رزرو نوبت
              </Link>
            </div>
          </div>
        )}
      </main>

      <footer className="py-5 text-center text-xs opacity-70 relative z-10">
        © ۱۴۰۵ سولوپورتال · سامانه نوبت‌دهی و پرداخت امن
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
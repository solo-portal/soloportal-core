"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function GlobalErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("SoloPortal UI error:", error);
  }, [error]);

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-gradient-to-br from-[#04222B] via-[#0A3D4A] to-[#10606F] text-[#E2F4F0] flex items-center justify-center p-6 font-sans"
    >
      <div className="max-w-md w-full rounded-3xl border border-rose-400/25 bg-[#04222B]/85 backdrop-blur-xl p-8 text-center space-y-5 shadow-2xl">
        <div className="w-16 h-16 rounded-2xl bg-rose-500/20 border border-rose-400/35 text-rose-300 font-extrabold text-2xl flex items-center justify-center mx-auto">
          !
        </div>
        <h1 className="text-xl font-extrabold text-white">خطای غیرمنتظره رخ داد</h1>
        <p className="text-xs text-[#E2F4F0]/80 leading-relaxed">
          متاسفانه در بارگذاری این بخش مشکلی پیش آمد. می‌توانید دوباره تلاش کنید یا به صفحه اصلی برگردید.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
          <button
            type="button"
            onClick={reset}
            className="px-5 py-2.5 rounded-xl bg-[#1D8B94] hover:bg-[#4FB8B4] text-white text-xs font-bold cursor-pointer transition"
          >
            تلاش مجدد
          </button>
          <Link
            href="/"
            className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-[#E2F4F0] border border-white/15 text-xs font-semibold transition"
          >
            بازگشت به صفحه اصلی
          </Link>
        </div>
      </div>
    </div>
  );
}

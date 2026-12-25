import Link from "next/link";

export default function NotFoundPage() {
  return (
    <div
      dir="rtl"
      className="min-h-screen bg-gradient-to-br from-[#04222B] via-[#0A3D4A] to-[#10606F] text-[#E2F4F0] flex items-center justify-center p-6 font-sans"
    >
      <div className="max-w-md w-full rounded-3xl border border-white/15 bg-[#04222B]/80 backdrop-blur-xl p-8 text-center space-y-5 shadow-2xl">
        <div className="w-16 h-16 rounded-2xl bg-[#1D8B94]/25 border border-[#4FB8B4]/40 text-[#98D8D0] font-extrabold text-2xl flex items-center justify-center mx-auto">
          ۴۰۴
        </div>
        <h1 className="text-xl font-extrabold text-white">صفحه مورد نظر یافت نشد</h1>
        <p className="text-xs text-[#98D8D0]/85 leading-relaxed">
          نشانی واردشده وجود ندارد یا ممکن است آدرس اختصاصی پورتال تغییر کرده باشد.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
          <Link
            href="/"
            className="px-5 py-2.5 rounded-xl bg-[#1D8B94] hover:bg-[#4FB8B4] text-white text-xs font-bold transition"
          >
            صفحه اصلی
          </Link>
          <Link
            href="/book"
            className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-[#E2F4F0] border border-white/15 text-xs font-semibold transition"
          >
            لیست متخصصان
          </Link>
          <Link
            href="/dashboard"
            className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-[#98D8D0] border border-white/15 text-xs font-semibold transition"
          >
            داشبورد من
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function AdminLoading() {
  return (
    <div
      dir="rtl"
      className="min-h-screen bg-gradient-to-br from-[#E2F4F0] via-[#F2F8F6] to-white text-[#04222B] p-4 sm:p-6"
    >
      <div className="max-w-7xl mx-auto space-y-6 animate-pulse">
        {/* هدر */}
        <div className="h-16 rounded-2xl bg-white/85 border border-[#98D8D0]/50" />

        {/* ۴ کارت آماری */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 rounded-2xl bg-white/90 border border-[#98D8D0]/50 p-5 space-y-3"
            >
              <div className="h-3 w-28 rounded bg-[#98D8D0]/35" />
              <div className="h-6 w-32 rounded bg-[#98D8D0]/50" />
              <div className="h-3 w-24 rounded bg-[#98D8D0]/25" />
            </div>
          ))}
        </div>

        {/* تب‌ها و جدول */}
        <div className="flex gap-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-10 w-40 rounded-xl bg-white/80 border border-[#98D8D0]/50" />
          ))}
        </div>

        <div className="h-72 rounded-2xl bg-white/90 border border-[#98D8D0]/50 p-5 space-y-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-12 rounded-xl bg-[#98D8D0]/25" />
          ))}
        </div>
      </div>
    </div>
  );
}
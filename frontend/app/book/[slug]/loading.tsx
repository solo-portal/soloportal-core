export default function BookingLoading() {
  return (
    <div
      dir="rtl"
      className="min-h-screen bg-gradient-to-br from-[#E2F4F0] via-[#F2F8F6] to-[#98D8D0]/30 text-[#04222B] p-4 sm:p-8"
    >
      <div className="max-w-5xl mx-auto space-y-6 animate-pulse">
        {/* هدر اسکلتون */}
        <div className="h-14 rounded-2xl bg-white/80 border border-[#98D8D0]/40" />

        {/* کارت پروفایل متخصص */}
        <div className="p-6 rounded-3xl bg-white/85 border border-white shadow-sm flex items-center gap-4">
          <div className="w-16 h-16 rounded-2xl bg-[#98D8D0]/45 shrink-0" />
          <div className="flex-1 space-y-2.5">
            <div className="h-5 w-48 rounded-lg bg-[#98D8D0]/50" />
            <div className="h-3.5 w-72 max-w-full rounded-lg bg-[#98D8D0]/35" />
          </div>
        </div>

        {/* بدنه دو ستونه (خدمات و تقویم) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-3">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-24 rounded-2xl bg-white/85 border border-[#98D8D0]/40 p-4 space-y-2"
              >
                <div className="h-4 w-1/2 rounded bg-[#98D8D0]/45" />
                <div className="h-3 w-3/4 rounded bg-[#98D8D0]/30" />
              </div>
            ))}
          </div>
          <div className="lg:col-span-5 h-72 rounded-3xl bg-white/85 border border-[#98D8D0]/40 p-5 space-y-4">
            <div className="h-4 w-1/3 rounded bg-[#98D8D0]/45" />
            <div className="grid grid-cols-2 gap-2.5">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-10 rounded-xl bg-[#98D8D0]/35" />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
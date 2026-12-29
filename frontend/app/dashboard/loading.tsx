export default function DashboardLoading() {
  return (
    <div
      dir="rtl"
      className="min-h-screen bg-gradient-to-br from-[#E2F4F0] via-[#F2F8F6] to-[#98D8D0]/30 text-[#04222B] p-4 sm:p-6"
    >
      <div className="max-w-7xl mx-auto space-y-6 animate-pulse">
        {/* هدر */}
        <div className="h-14 rounded-2xl bg-white/80 border border-[#98D8D0]/40" />

        {/* بدنه سایدبار + محتوا */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-3 h-80 rounded-3xl bg-white/85 border border-white p-5 space-y-3">
            <div className="flex items-center gap-3 pb-3 border-b border-[#98D8D0]/30">
              <div className="w-11 h-11 rounded-2xl bg-[#98D8D0]/45" />
              <div className="flex-1 space-y-2">
                <div className="h-3.5 w-24 rounded bg-[#98D8D0]/45" />
                <div className="h-3 w-16 rounded bg-[#98D8D0]/30" />
              </div>
            </div>
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-10 rounded-2xl bg-[#98D8D0]/30" />
            ))}
          </div>

          <div className="lg:col-span-9 space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-28 rounded-3xl bg-white/85 border border-white p-5 space-y-3"
                >
                  <div className="h-3 w-20 rounded bg-[#98D8D0]/35" />
                  <div className="h-6 w-24 rounded bg-[#98D8D0]/50" />
                </div>
              ))}
            </div>
            <div className="h-64 rounded-3xl bg-white/85 border border-white p-6 space-y-3">
              <div className="h-4 w-40 rounded bg-[#98D8D0]/45" />
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-12 rounded-2xl bg-[#98D8D0]/25" />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
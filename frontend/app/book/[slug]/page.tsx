import type { Metadata } from "next";
import { Suspense } from "react";
import BookingClient from "./BookingClient";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const backendOrigin = (
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://127.0.0.1:8001"
  ).replace(/\/$/, "");

  try {
    const res = await fetch(`${backendOrigin}/api/v1/users/${encodeURIComponent(slug)}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(2000),
    });
    if (res.ok) {
      const user = (await res.json()) as { full_name?: string; headline?: string | null };
      if (user.full_name) {
        return {
          title: `رزرو نوبت با ${user.full_name} | سولوپورتال`,
          description: user.headline || `مشاهده ساعات آزاد و رزرو آنلاین جلسه با ${user.full_name}`,
        };
      }
    }
  } catch {
    // استفاده از عنوان پیش‌فرض در صورت در دسترس نبودن سرور هنگام بیلد یا خطای موقت
  }

  return {
    title: "صفحه رزرو آنلاین نوبت | سولوپورتال",
    description: "انتخاب خدمت، مشاهده ساعات آزاد و رزرو آنلاین نوبت با پرداخت امن",
  };
}

export default function BookingSlugPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-transparent" />}>
      <BookingClient />
    </Suspense>
  );
}

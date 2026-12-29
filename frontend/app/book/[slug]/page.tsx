import type { Metadata } from "next";
import { cacheLife } from "next/cache";
import { Suspense } from "react";
import BookingClient from "./BookingClient";
import BookingLoading from "./loading";

async function getSpecialistMetadata(
  slug: string
): Promise<{ full_name?: string; headline?: string | null } | null> {
  "use cache";
  cacheLife("minutes");

  const backendOrigin = (
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://127.0.0.1:8001"
  ).replace(/\/$/, "");

  try {
    const res = await fetch(`${backendOrigin}/api/v1/users/${encodeURIComponent(slug)}`, {
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) return null;
    return (await res.json()) as { full_name?: string; headline?: string | null };
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const user = await getSpecialistMetadata(slug);

  if (user?.full_name) {
    return {
      title: `رزرو نوبت با ${user.full_name} | سولوپورتال`,
      description: user.headline || `مشاهده ساعات آزاد و رزرو آنلاین جلسه با ${user.full_name}`,
    };
  }

  return {
    title: "صفحه رزرو آنلاین نوبت | سولوپورتال",
    description: "انتخاب خدمت، مشاهده ساعات آزاد و رزرو آنلاین نوبت با پرداخت امن",
  };
}

export default function BookingSlugPage() {
  return (
    <Suspense fallback={<BookingLoading />}>
      <BookingClient />
    </Suspense>
  );
}
import { Suspense } from "react";
import BookingClient from "./BookingClient";

export function generateStaticParams() {
  return [{ slug: "demo" }];
}

export default function BookingSlugPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-transparent" />}>
      <BookingClient />
    </Suspense>
  );
}
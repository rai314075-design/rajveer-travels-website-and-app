"use client";

import { useSearchParams } from "next/navigation";

export default function PaymentCompletePage() {
  const params = useSearchParams();
  const success = params.get("success") === "1";
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center px-5 py-12">
      <div className="rounded-2xl border border-gray-200 bg-white p-7 shadow-sm">
        <h1 className="text-2xl font-bold text-gray-950">{success ? "Payment received" : "Payment status"}</h1>
        <p className="mt-3 leading-6 text-gray-600">{success ? "Razorpay confirmed your payment. Your ticket is available in My Bookings." : "Your booking is confirmed only after the server receives and verifies Razorpay payment."}</p>
        <a href="/settings" className="mt-5 inline-flex rounded-lg bg-brand-700 px-4 py-3 font-semibold text-white">View bookings</a>
      </div>
    </main>
  );
}

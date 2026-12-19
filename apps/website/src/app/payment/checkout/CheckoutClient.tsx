"use client";

import { useEffect, useState } from "react";
import { BusPhotoFrame } from "@/components/BusPhotoFrame";

type CheckoutDetails = { keyId: string; orderId: string; amount: number; currency: string; bookingId: string; bus?: { operator: string; busNumber: string; route: { source: string; destination: string }; photoUrl: string | null } };
type RazorpayResult = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };

export default function CheckoutClient({ token }: { token: string }) {
  const [message, setMessage] = useState("Preparing secure checkout…");
  const [busy, setBusy] = useState(false);
  const [details, setDetails] = useState<CheckoutDetails | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(`/api/payment/checkout?token=${encodeURIComponent(token)}`, { cache: "no-store" });
        const details = await response.json() as CheckoutDetails & { error?: string };
        if (!response.ok) throw new Error(details.error ?? "Checkout expired");
        setDetails(details);
        const script = document.createElement("script");
        script.src = "https://checkout.razorpay.com/v1/checkout.js";
        script.async = true;
        script.onload = () => {
          if (cancelled) return;
          setMessage("Checkout is ready. Opening Razorpay…");
          openCheckout(details);
        };
        script.onerror = () => { if (!cancelled) setMessage("Unable to load Razorpay Checkout. Check your connection and retry."); };
        document.body.appendChild(script);
      } catch (error) {
        if (!cancelled) setMessage(error instanceof Error ? error.message : "Unable to start checkout");
      }
    })();
    return () => { cancelled = true; };
  }, [token]);

  const openCheckout = (details: CheckoutDetails) => {
    if (!window.Razorpay || busy) return;
    setBusy(true);
    const checkout = new window.Razorpay({
      key: details.keyId,
      order_id: details.orderId,
      amount: details.amount,
      currency: details.currency,
      name: "Rajveer Travels",
      description: `Bus booking ${details.bookingId}`,
      retry: { enabled: true, max_count: 3 },
      handler: async (result: RazorpayResult) => {
        setMessage("Verifying payment securely…");
        try {
          const response = await fetch("/api/payment/checkout", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ token, ...result }),
          });
          const data = await response.json() as { success?: boolean; returnUri?: string; error?: string };
          if (!response.ok || !data.success || !data.returnUri) throw new Error(data.error ?? "Payment verification is pending");
          window.location.assign(data.returnUri.includes("?") ? `${data.returnUri}&success=1` : `${data.returnUri}?success=1`);
        } catch (error) {
          setMessage(error instanceof Error ? error.message : "Payment verification is pending. Your booking will update when Razorpay confirms it.");
          setBusy(false);
        }
      },
      modal: { ondismiss: () => { setBusy(false); setMessage("Payment was not completed. Your seat hold remains active until its timer expires."); } },
    });
    checkout.on("payment.failed", () => { setBusy(false); setMessage("Payment failed. You can retry while your seat hold is active."); });
    checkout.open();
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-5 py-12">
      <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-widest text-brand-700">Rajveer Travels</p>
        <h1 className="mt-2 text-2xl font-bold text-gray-950">Secure payment</h1>
        {details?.bus && <div className="mt-4 flex items-center gap-3 rounded-lg border p-3"><BusPhotoFrame url={details.bus.photoUrl} alt={`${details.bus.operator} ${details.bus.busNumber}`} width={120} aspect="square" className="w-16 shrink-0" /><div className="min-w-0"><p className="truncate text-sm font-semibold text-gray-900">{details.bus.operator} · {details.bus.busNumber}</p><p className="truncate text-xs text-gray-600">{details.bus.route.source} → {details.bus.route.destination}</p></div></div>}
        <p className="mt-3 text-sm leading-6 text-gray-600">{message}</p>
        <button disabled={busy} onClick={() => window.location.reload()} className="mt-5 rounded-lg bg-brand-700 px-4 py-3 font-semibold text-white disabled:opacity-50">Retry checkout</button>
      </div>
    </main>
  );
}

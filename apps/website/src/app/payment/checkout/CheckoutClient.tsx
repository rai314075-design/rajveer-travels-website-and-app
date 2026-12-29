"use client";

import { useEffect, useState } from "react";
import { BusPhotoFrame } from "@/components/BusPhotoFrame";
import { BookingStepIndicator } from "@/components/BookingStepIndicator";
import { uiCard, uiPrimaryAction } from "@/lib/uiTheme";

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
    <main className="flex min-h-screen items-center bg-[#F8F7F3] px-4 py-8 text-[#242321] sm:px-6">
      <div className="mx-auto grid w-full max-w-lg gap-4">
        <BookingStepIndicator current="Payment" />
        <section className={`p-5 sm:p-7 ${uiCard}`}>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-700">Rajveer Travels</p>
          <h1 className="mt-2 font-serif text-3xl font-bold text-[#242321]">Review and pay</h1>
          {details?.bus && <div className="mt-5 flex min-w-0 items-center gap-3 rounded-2xl border border-[#EAE5DD] bg-[#FBF8F3] p-3"><BusPhotoFrame url={details.bus.photoUrl} alt={`${details.bus.operator} ${details.bus.busNumber}`} width={120} aspect="square" className="w-16 shrink-0" /><div className="min-w-0"><p className="break-words text-sm font-semibold text-[#242321]">{details.bus.operator} · {details.bus.busNumber}</p><p className="mt-1 break-words text-sm text-[#68645E]">{details.bus.route.source} → {details.bus.route.destination}</p></div></div>}
          {details && <div className="mt-5 rounded-2xl bg-[#FFF4E8] p-4"><p className="text-sm font-semibold text-[#514A43]">Total payment</p><p className="mt-1 text-3xl font-bold tracking-tight text-brand-700">{new Intl.NumberFormat("en-IN", { style: "currency", currency: details.currency }).format(details.amount / 100)}</p></div>}
          <p aria-live="polite" className="mt-4 text-sm leading-6 text-[#68645E]">{message}</p>
          <button type="button" disabled={busy} onClick={() => window.location.reload()} className={`mt-5 w-full ${uiPrimaryAction} disabled:opacity-50`}>Pay <span aria-hidden="true">→</span></button>
        </section>
      </div>
    </main>
  );
}

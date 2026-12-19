import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getCustomSession } from "@/lib/session";
import CheckoutClient from "./CheckoutClient";

export default async function PaymentCheckoutPage({ searchParams }: { searchParams?: { token?: string } }) {
  const token = searchParams?.token ?? "";
  if (!await getCustomSession()) {
    const returnTo = `/payment/checkout${token ? `?token=${encodeURIComponent(token)}` : ""}`;
    redirect(`/login?message=login_required&returnTo=${encodeURIComponent(returnTo)}`);
  }
  return <Suspense fallback={<main className="p-8">Loading checkout…</main>}><CheckoutClient token={token} /></Suspense>;
}

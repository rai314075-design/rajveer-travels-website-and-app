"use client";

import { usePathname, useRouter } from "next/navigation";

const rootPages = new Set(["/", "/account", "/trips", "/my-bookings", "/settings", "/contact"]);
export default function MobileBackButton() {
  const pathname = usePathname() || "/";
  const router = useRouter();
  if (rootPages.has(pathname)) return <span aria-hidden="true" className="hidden w-8 md:hidden" />;
  return <button type="button" onClick={() => { if (window.history.length > 1) router.back(); else router.push(pathname.startsWith("/contact") || pathname.startsWith("/support") ? "/contact" : pathname.startsWith("/my-bookings") || pathname.startsWith("/settings") || pathname.startsWith("/ticket") ? "/my-bookings" : pathname.startsWith("/trips") ? "/trips" : pathname.startsWith("/search") || pathname.startsWith("/bus") ? "/" : "/account"); }} aria-label="Go back" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#514C46] hover:bg-orange-50 md:hidden">
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6M9 12h11" /></svg>
  </button>;
}

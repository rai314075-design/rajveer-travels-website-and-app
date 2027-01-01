"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";

type Props = { sessionUser: boolean; role: string | null };

const tabs = [
  { id: "home", href: "/", label: "Home", icon: "home" },
  { id: "trips", href: "/trips", label: "Trips", icon: "ticket" },
  { id: "bookings", href: "/my-bookings", label: "My Bookings", icon: "bookings" },
  { id: "help", href: "/contact", label: "Help", icon: "help" },
  { id: "account", href: "/account", label: "Account", icon: "user" },
] as const;

function activeTab(pathname: string) {
  if (pathname === "/" || pathname.startsWith("/search") || pathname.startsWith("/bus")) return "home";
  if (pathname.startsWith("/trips")) return "trips";
  if (pathname.startsWith("/my-bookings") || pathname.startsWith("/settings") || pathname.startsWith("/ticket")) return "bookings";
  if (pathname.startsWith("/trip/")) return "trips";
  if (pathname.startsWith("/contact") || pathname.startsWith("/support")) return "help";
  return "account";
}

function hiddenDuringFlow(pathname: string) {
  return pathname.startsWith("/payment") || pathname.startsWith("/trip/") || /\/select-seats(?:\/|$)/.test(pathname);
}

function TabIcon({ name }: { name: (typeof tabs)[number]["icon"] }) {
  const common = { className: "h-[21px] w-[21px]", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true as const };
  if (name === "home") return <svg {...common}><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z" /></svg>;
  if (name === "ticket") return <svg {...common}><path d="M4 7.5A2.5 2.5 0 0 0 4 12.5v4A1.5 1.5 0 0 0 5.5 18h13a1.5 1.5 0 0 0 1.5-1.5v-4a2.5 2.5 0 0 1 0-5v-.0A1.5 1.5 0 0 0 18.5 6h-13A1.5 1.5 0 0 0 4 7.5Z" /><path strokeDasharray="2 2" d="M12 7v10" /></svg>;
  if (name === "bookings") return <svg {...common}><path d="M6 3.75h9l3 3V20H6z" /><path d="M14.5 4v3h3M9 11h6M9 14h6M9 17h3" /></svg>;
  if (name === "help") return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M9.6 9a2.5 2.5 0 1 1 4.2 1.8c-1.2 1.1-1.8 1.4-1.8 3" /><path d="M12 17h.01" /></svg>;
  return <svg {...common}><circle cx="12" cy="8" r="3.5" /><path d="M5 20a7 7 0 0 1 14 0" /></svg>;
}

export default function MobileAppNavigation({ sessionUser, role }: Props) {
  const pathname = usePathname() || "/";
  const hidden = hiddenDuringFlow(pathname);
  const active = activeTab(pathname);
  useEffect(() => {
    document.body.classList.toggle("mobile-tabs-visible", !hidden);
    return () => document.body.classList.remove("mobile-tabs-visible");
  }, [hidden, pathname]);
  if (hidden) return null;
  return <nav aria-label="App navigation" className="fixed inset-x-0 bottom-0 z-50 border-t border-[#EAE5DD] bg-white/95 shadow-[0_-8px_24px_rgba(40,30,20,0.08)] backdrop-blur md:hidden">
    <div className="mx-auto grid w-full max-w-lg grid-cols-5 gap-0 px-1 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))]">
      {tabs.map((tab) => {
        const selected = active === tab.id;
        return <Link key={tab.id} href={tab.href} aria-current={selected ? "page" : undefined} className={`flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-0 text-[10px] font-semibold tracking-tight transition ${selected ? "bg-[#FFF4E8] text-brand-800" : "text-[#77716A] hover:bg-[#FBF8F3]"}`}>
          <TabIcon name={tab.icon} /><span className="whitespace-nowrap">{tab.label}</span>
        </Link>;
      })}
    </div>
    <span className="sr-only">{sessionUser ? `Signed in${role ? ` as ${role.toLocaleLowerCase().replaceAll("_", " ")}` : ""}` : "Not signed in"}</span>
  </nav>;
}

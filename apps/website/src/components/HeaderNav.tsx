"use client";

import { useState } from "react";
import NotificationBell from "./NotificationBell";
import { useLanguage } from "./LanguageProvider";

type Props = {
  sessionUser: boolean;
  user: { role?: string | null; language?: string | null } | null;
};

export default function HeaderNav({ sessionUser, user }: Props) {
  const [open, setOpen] = useState(false);
  const { hindi } = useLanguage();
  const hasConductorAccess = user?.role === "CONDUCTOR" || user?.role === "SUPER_ADMIN";
  const links = [
    { href: "/search", label: hindi ? "बस बुक करें" : "Book Bus" },
    { href: "/about", label: hindi ? "हमारे बारे में" : "About Us" },
    { href: "/contact", label: hindi ? "संपर्क" : "Contact" },
    ...(sessionUser ? [{ href: "/settings", label: hindi ? "मेरी बुकिंग" : "My Bookings" }] : [{ href: "/login?returnTo=%2Fsettings", label: "My Bookings" }]),
    ...(sessionUser ? [{ href: "/support", label: hindi ? "सहायता" : "Help" }] : []),
    ...(hasConductorAccess ? [{ href: "/conductor/dashboard", label: "Conductor Dashboard" }] : []),
    ...(user?.role === "ADMIN" || user?.role === "SUPER_ADMIN" ? [{ href: "/admin", label: hindi ? "डैशबोर्ड" : "Dashboard" }] : []),
    ...(!sessionUser ? [{ href: "/login", label: "Login" }] : []),
  ];
  const linkClass = (href: string) => href.startsWith("/login")
    ? "whitespace-nowrap rounded-full bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 active:scale-95"
    : "whitespace-nowrap rounded-full px-3 py-2.5 text-sm font-semibold text-[#514C46] transition hover:bg-orange-50 hover:text-brand-700 active:scale-95";

  return (
    <div className="relative flex items-center gap-2">
      <nav aria-label="Main navigation" className="hidden items-center gap-1 md:flex">
        {links.map((link) => <a key={link.href} href={link.href} className={linkClass(link.href)}>{link.label}</a>)}
      </nav>
      {sessionUser && <div className={open ? "hidden md:block" : "block"}><NotificationBell hindi={hindi} /></div>}
      <div className="flex items-center gap-2 md:hidden">
        <button type="button" onClick={() => setOpen((value) => !value)} aria-label={hindi ? "मेनू खोलें" : "Open menu"} aria-expanded={open} className="flex h-10 w-10 items-center justify-center rounded-full border border-[#E9E2D8] bg-white text-[#514C46] transition hover:bg-orange-50">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">{open ? <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M6 18L18 6" /> : <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />}</svg>
        </button>
      </div>
      {open && <nav aria-label="Mobile navigation" className="absolute right-0 top-full z-20 mt-2 w-56 overflow-hidden rounded-2xl border border-[#EAE5DD] bg-white py-1 shadow-xl md:hidden">
        {links.map((link) => <a key={link.href} href={link.href} onClick={() => setOpen(false)} className={`block px-4 py-3 text-sm font-medium transition hover:bg-orange-50 hover:text-brand-700 ${link.href.startsWith("/login") ? "font-semibold text-brand-700" : "text-[#514C46]"}`}>{link.label}</a>)}
      </nav>}
    </div>
  );
}

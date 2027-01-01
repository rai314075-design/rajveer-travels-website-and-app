"use client";

import NotificationBell from "./NotificationBell";
import { useLanguage } from "./LanguageProvider";

type Props = { sessionUser: boolean; user: { role?: string | null; language?: string | null } | null };

export default function HeaderNav({ sessionUser, user }: Props) {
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
  return <div className="relative flex items-center gap-2">
    <nav aria-label="Main navigation" className="hidden items-center gap-1 md:flex">
      {links.map((link) => <a key={link.href} href={link.href} className={linkClass(link.href)}>{link.label}</a>)}
    </nav>
    {sessionUser && <div className="block"><NotificationBell hindi={hindi} /></div>}
  </div>;
}

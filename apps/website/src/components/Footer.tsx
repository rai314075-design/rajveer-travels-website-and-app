"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const exploreLinks = [
  { href: "/", label: "Home" },
  { href: "/bus", label: "Browse Routes" },
  { href: "/about", label: "About Us" },
];
const helpLinks = [
  { href: "/contact", label: "Contact Us" },
  { href: "/support", label: "Support and complaints" },
];
const policyLinks = [
  { href: "/privacy-policy", label: "Privacy Policy" },
  { href: "/terms", label: "Terms & Conditions" },
  { href: "/refund-policy", label: "Cancellation & Refunds" },
];

function isBookingOrStaffPage(pathname: string) {
  return pathname.startsWith("/payment") || pathname.startsWith("/trip/") || /\/select-seats(?:\/|$)/.test(pathname)
    || pathname.startsWith("/admin") || pathname.startsWith("/super-admin") || pathname.startsWith("/conductor");
}

function FooterLinkGroup({ title, links }: { title: string; links: typeof exploreLinks }) {
  return <nav aria-label={title} className="min-w-0">
    <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-brand-800">{title}</h2>
    <ul className="mt-2 space-y-1">
      {links.map((link) => <li key={link.href}><Link href={link.href} className="inline-flex min-h-11 items-center break-words text-sm text-[#514A43] underline-offset-4 hover:text-brand-900 hover:underline">{link.label}</Link></li>)}
    </ul>
  </nav>;
}

export default function Footer() {
  const pathname = usePathname() || "/";
  const hideOnMobile = isBookingOrStaffPage(pathname);
  return <footer id="site-footer" className={`${hideOnMobile ? "hidden md:block" : "block"} border-t border-[#EADFD1] bg-[#FFF9EF] text-[#242321]`}>
    <div className="mx-auto grid max-w-7xl grid-cols-2 gap-x-5 gap-y-5 px-4 py-6 sm:px-6 sm:py-8 md:grid-cols-4 md:gap-8 lg:grid-cols-5 lg:px-8">
      <div className="col-span-2 min-w-0 lg:col-span-1">
        <Link href="/" className="inline-flex min-h-11 items-center font-serif text-xl font-bold text-[#242321]">Rajveer Travels</Link>
        <p className="mt-1 max-w-xs text-sm leading-6 text-[#68645E]">Bus ticket booking across India.</p>
      </div>
      <FooterLinkGroup title="Explore" links={exploreLinks} />
      <FooterLinkGroup title="Help" links={helpLinks} />
      <FooterLinkGroup title="Policies" links={policyLinks} />
      <address className="col-span-2 flex flex-wrap items-center gap-x-4 gap-y-1 not-italic md:col-span-4 md:border-t md:border-[#EADFD1] md:pt-4 lg:col-span-1 lg:flex-col lg:items-start lg:gap-1 lg:border-0 lg:pt-0">
        <h2 className="w-full text-xs font-bold uppercase tracking-[0.14em] text-brand-800 lg:mb-1">Contact</h2>
        <a href="tel:+917065338005" className="inline-flex min-h-11 items-center text-sm font-semibold text-[#514A43] underline underline-offset-4 hover:text-brand-900">+91 7065338005</a>
        <a href="mailto:rair80322@gmail.com" className="inline-flex min-h-11 items-center break-all text-sm font-semibold text-[#514A43] underline underline-offset-4 hover:text-brand-900">rair80322@gmail.com</a>
      </address>
    </div>
    <div className="border-t border-[#EADFD1] px-4 py-3 text-center text-xs text-[#68645E] sm:px-6 lg:px-8">© {new Date().getFullYear()} Rajveer Travels</div>
  </footer>;
}

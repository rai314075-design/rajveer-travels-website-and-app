import Link from "next/link";
import { getCustomSession } from "@/lib/session";

const publicLinks = [
  { href: "/about", label: "About Us", detail: "Learn about Rajveer Travels." },
  { href: "/privacy-policy", label: "Privacy Policy", detail: "How account and booking information is handled." },
  { href: "/terms", label: "Terms & Conditions", detail: "Terms for using the website and booking services." },
  { href: "/refund-policy", label: "Cancellation & Refunds", detail: "Eligibility and refund timelines." },
  { href: "/bus", label: "Browse Routes", detail: "See available routes and upcoming services." },
];

export default async function AccountPage() {
  const user = await getCustomSession();
  const conductor = user?.role === "CONDUCTOR" || user?.role === "SUPER_ADMIN";
  const admin = user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";
  return <section className="mx-auto max-w-2xl px-4 py-6 sm:px-6 sm:py-10">
    <h1 className="font-serif text-3xl font-bold text-[#242321]">Account</h1>
    <p className="mt-2 text-sm text-[#68645E]">Profile, sign-in and website information.</p>
    <div className="mt-5 overflow-hidden rounded-2xl border border-[#EAE5DD] bg-white shadow-sm">
      <Link href="/profile" className="flex min-h-16 items-center justify-between border-b border-[#EEE8DF] px-4 py-3 font-semibold text-[#242321] hover:bg-[#FBF8F3] sm:px-5"><span>Profile</span><span className="text-brand-700">Open →</span></Link>
      {user ? <form action="/api/logout" method="post"><button type="submit" className="flex min-h-16 w-full items-center justify-between border-b border-[#EEE8DF] px-4 py-3 text-left font-semibold text-red-700 hover:bg-red-50 sm:px-5"><span>Log out</span><span>Sign out</span></button></form> : <Link href="/login" className="flex min-h-16 items-center justify-between border-b border-[#EEE8DF] px-4 py-3 font-semibold text-brand-800 hover:bg-[#FBF8F3] sm:px-5"><span>Login</span><span>Sign in →</span></Link>}
      {!user && <Link href="/register" className="flex min-h-16 items-center justify-between border-b border-[#EEE8DF] px-4 py-3 font-semibold text-[#242321] hover:bg-[#FBF8F3] sm:px-5"><span>Create account</span><span className="text-brand-700">Register →</span></Link>}
      {publicLinks.map((link) => <Link key={link.href} href={link.href} className="flex min-h-16 items-center justify-between gap-3 border-b border-[#EEE8DF] px-4 py-3 last:border-b-0 hover:bg-[#FBF8F3] sm:px-5"><span className="min-w-0"><strong className="block text-sm text-[#242321]">{link.label}</strong><span className="mt-0.5 block text-xs text-[#77716A]">{link.detail}</span></span><span className="shrink-0 text-brand-700" aria-hidden="true">→</span></Link>)}
    </div>
    {(conductor || admin) && <section className="mt-5 rounded-2xl border border-brand-200 bg-brand-50 p-4 sm:p-5"><h2 className="font-semibold text-brand-950">Dashboards</h2><div className="mt-3 flex flex-wrap gap-2">{conductor && <Link href="/conductor/dashboard" className="inline-flex min-h-11 items-center rounded-xl bg-white px-4 text-sm font-semibold text-brand-800 shadow-sm">Conductor Dashboard</Link>}{admin && <Link href="/admin" className="inline-flex min-h-11 items-center rounded-xl bg-white px-4 text-sm font-semibold text-brand-800 shadow-sm">Admin Dashboard</Link>}{user?.role === "SUPER_ADMIN" && <Link href="/super-admin/dashboard" className="inline-flex min-h-11 items-center rounded-xl bg-white px-4 text-sm font-semibold text-brand-800 shadow-sm">Super Admin Dashboard</Link>}</div></section>}
  </section>;
}

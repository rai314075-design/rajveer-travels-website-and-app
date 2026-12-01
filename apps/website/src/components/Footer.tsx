const links = [
  { href: "/about", label: "About Us" },
  { href: "/contact", label: "Contact Us" },
  { href: "/privacy-policy", label: "Privacy Policy" },
  { href: "/terms", label: "Terms & Conditions" },
  { href: "/refund-policy", label: "Cancellation & Refunds" },
];

export default function Footer() {
  return (
    <footer className="border-t border-gray-800 bg-gray-950 text-gray-300">
      <div className="mx-auto flex max-w-6xl flex-col gap-5 px-6 py-8 sm:px-10 md:flex-row md:items-center md:justify-between">
        <div>
          <a href="/" className="font-semibold text-white">Rajveer Travels</a>
          <p className="mt-1 text-sm">Bus ticket booking across India.</p>
        </div>
        <nav aria-label="Company and legal" className="flex flex-wrap gap-x-5 gap-y-3 text-sm">
          {links.map((link) => (
            <a key={link.href} href={link.href} className="transition hover:text-white">
              {link.label}
            </a>
          ))}
        </nav>
      </div>
    </footer>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { getCustomSession } from "@/lib/session";
import HeaderNav from "@/components/HeaderNav";
import MobileAppNavigation from "@/components/MobileAppNavigation";
import MobileBackButton from "@/components/MobileBackButton";
import Footer from "@/components/Footer";
import LanguageProvider from "@/components/LanguageProvider";
import QueryClientProvider from "./QueryClientProvider";
import ReduxProvider from "./ReduxProvider";
import { Toaster } from "sonner";
import "./globals.css";

export const metadata: Metadata = {
  title: "Rajveer Travels",
  description: "Book bus tickets across India with Rajveer Travels",
  verification: {
    google: "24VweNXJWkTt7Qx2sNEf2Nz-4h_2Zp8SAxtJj7S3kmc",
  },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const sessionUser = await getCustomSession();
  const user = sessionUser;
  const initialLanguage = (user?.language as "ENGLISH" | "HINDI") || "ENGLISH";

  return (
    <html lang={initialLanguage === "HINDI" ? "hi" : "en"}>
      <body className="flex min-h-screen flex-col">
        <ReduxProvider>
          <LanguageProvider initialLanguage={initialLanguage}>
            <header className="relative z-20 border-b border-[#EEE8DF] bg-white text-[#242321]">
              <div className="mx-auto flex min-h-[56px] max-w-7xl flex-wrap items-center justify-between gap-3 px-3 py-2 sm:px-6 md:min-h-[76px] md:px-6 md:py-3 lg:px-8">
                <MobileBackButton />
                <Link href="/" aria-label="Rajveer Travels home" className="inline-flex min-w-0 items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-600 text-base font-bold text-white md:h-10 md:w-10 md:text-lg">R</span>
                  <span className="leading-none"><span className="block text-base font-bold tracking-tight md:text-lg">RAJVEER</span><span className="mt-1 block text-[8px] font-bold tracking-[0.28em] text-brand-700 md:text-[9px]">TRAVELS</span></span>
                </Link>
                <HeaderNav sessionUser={!!sessionUser} user={user} />
              </div>
            </header>

            <QueryClientProvider>
              <main id="site-main" className="flex-1">{children}</main>
            </QueryClientProvider>
            <Toaster position="top-right" richColors />
            <Footer />
            <MobileAppNavigation sessionUser={!!sessionUser} role={sessionUser?.role ?? null} />
          </LanguageProvider>
        </ReduxProvider>
      </body>
    </html>
  );
}

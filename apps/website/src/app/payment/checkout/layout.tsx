import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Secure payment | Rajveer Travels",
  referrer: "no-referrer",
};

export default function CheckoutLayout({ children }: { children: React.ReactNode }) {
  return children;
}

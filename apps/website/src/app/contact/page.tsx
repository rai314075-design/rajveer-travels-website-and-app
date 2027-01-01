import type { Metadata } from "next";
import PublicInfoPage from "@/components/PublicInfoPage";

export const metadata: Metadata = {
  title: "Contact Us | Rajveer Travels",
  description: "Contact Rajveer Travels customer support about bookings, payments, and cancellations.",
};

export default function ContactPage() {
  return (
    <PublicInfoPage
      title="Contact Us"
      introduction="Our support team can help with trip details, booking status, payment questions, and cancellation requests."
      sections={[
        {
          title: "Customer support",
          content: (
            <address className="not-italic">
              <p>Email: <a className="font-semibold text-brand-700 underline" href="mailto:rair80322@gmail.com">rair80322@gmail.com</a></p>
              <p>Phone: <a className="font-semibold text-brand-700 underline" href="tel:+917065338005">+91 7065338005</a></p>
            </address>
          ),
        },
        {
          title: "Support and complaints",
          content: <p>For a booking or service issue, <a className="font-semibold text-brand-700 underline" href="/support">send a support request or complaint</a>. You can also call or email the support team above.</p>,
        },
        {
          title: "Operational address",
          content: <address className="not-italic">S O Bipin Ray House No 875 Gali No 1 Meethapur Ext, N Badarpur Ekta Vihar Badarpur Badarpur South Delh, I Delhi, Delhi, DL, IN, 110044</address>,
        },
        {
          title: "When contacting us",
          content: <p>Please include your booking ID when asking about an existing booking. Never send your card number, UPI PIN, password, or one-time password to support.</p>,
        },
      ]}
    />
  );
}

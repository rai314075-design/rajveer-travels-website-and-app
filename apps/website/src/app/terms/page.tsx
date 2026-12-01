import type { Metadata } from "next";
import PublicInfoPage from "@/components/PublicInfoPage";

export const metadata: Metadata = {
  title: "Terms & Conditions | Rajveer Travels",
  description: "Terms for using Rajveer Travels to search and book bus journeys.",
};

export default function TermsPage() {
  return (
    <PublicInfoPage
      title="Terms & Conditions"
      introduction="By using Rajveer Travels, you agree to these terms for account use, trip searches, bookings, payments, and cancellations."
      sections={[
        {
          title: "Accounts and accurate information",
          content: <p>Keep your account credentials private and provide accurate passenger and contact details. You are responsible for activity made through your account and for checking the trip, travel date, boarding details, and selected seats before placing a booking.</p>,
        },
        {
          title: "Bookings and fares",
          content: <p>Fares are displayed in INR and are based on the trip and seats selected. A temporary seat hold is not a confirmed ticket. A booking is confirmed only after the payment is verified by our server and the ticket is issued. Do not treat a payment-screen success message alone as confirmation.</p>,
        },
        {
          title: "Transport services",
          content: <p>The bus operator shown for a trip provides the transport service. Schedules, boarding arrangements, and service delivery are subject to the operator and operational conditions. Contact support promptly if the trip details shown in your booking appear incorrect.</p>,
        },
        {
          title: "Payments and cancellations",
          content: <p>Online payments are processed through Razorpay. Cancellation eligibility and refund handling are described in our <a className="font-semibold text-brand-700 underline" href="/refund-policy">Cancellation & Refund Policy</a>. Payment, refund, and ticket records may be retained to administer the booking and address disputes.</p>,
        },
        {
          title: "Acceptable use and changes",
          content: <p>Do not misuse the service, attempt unauthorized access, submit false booking information, or interfere with other passengers’ use of the platform. We may update these terms when the service or applicable requirements change. The version published here applies from its publication.</p>,
        },
        {
          title: "Questions",
          content: <p>For questions about these terms, contact <a className="font-semibold text-brand-700 underline" href="mailto:rair80322@gmail.com">rair80322@gmail.com</a>.</p>,
        },
      ]}
    />
  );
}

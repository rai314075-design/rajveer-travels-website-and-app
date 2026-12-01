import type { Metadata } from "next";
import PublicInfoPage from "@/components/PublicInfoPage";

export const metadata: Metadata = {
  title: "Privacy Policy | Rajveer Travels",
  description: "How Rajveer Travels collects, uses, and protects personal and payment-related information.",
};

export default function PrivacyPolicyPage() {
  return (
    <PublicInfoPage
      title="Privacy Policy"
      introduction="This policy explains how Rajveer Travels handles information when you browse, create an account, search for trips, or make a booking."
      sections={[
        {
          title: "Information we use",
          content: (
            <>
              <p>We use account details such as your name, email address, and phone number; booking details such as your selected trip, seats, passenger information, and booking status; and information you send when requesting support or a cancellation.</p>
              <p>Authentication providers may process information needed to verify your account. We use account and booking information to provide the service, send booking updates, help prevent misuse, and respond to support requests.</p>
            </>
          ),
        },
        {
          title: "Payments",
          content: <p>Payments are processed by Razorpay. Rajveer Travels receives payment identifiers, order details, amount, status, and verification information needed to confirm a booking, prevent duplicate processing, and resolve payment or refund issues. Card credentials, UPI PINs, and bank authentication are handled by the payment provider and should never be shared with us.</p>,
        },
        {
          title: "Sharing and service providers",
          content: <p>We share only information needed to complete the service with payment, authentication, hosting, communications, and transport-service providers. A bus operator may receive passenger and booking details needed to provide the booked journey. We do not sell personal information.</p>,
        },
        {
          title: "Security and retention",
          content: <p>We use access controls and server-side safeguards to protect account and booking records. Information is retained while needed to provide the service, manage bookings and disputes, and meet applicable record-keeping obligations. No internet transmission or storage method can be guaranteed completely secure.</p>,
        },
        {
          title: "Your choices and contact",
          content: <p>You may request access, correction, or deletion of account information, subject to information that must be retained for completed bookings or legal requirements. Contact <a className="font-semibold text-brand-700 underline" href="mailto:rair80322@gmail.com">rair80322@gmail.com</a> for privacy requests.</p>,
        },
      ]}
    />
  );
}

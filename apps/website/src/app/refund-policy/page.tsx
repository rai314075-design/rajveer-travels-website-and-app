import type { Metadata } from "next";
import PublicInfoPage from "@/components/PublicInfoPage";

export const metadata: Metadata = {
  title: "Cancellation & Refund Policy | Rajveer Travels",
  description: "Cancellation eligibility and refund timelines for Rajveer Travels bookings.",
};

export default function RefundPolicyPage() {
  return (
    <PublicInfoPage
      title="Cancellation & Refund Policy"
      introduction="This policy explains how to request cancellation and how eligible refunds are calculated for paid bookings."
      sections={[
        {
          title: "How to request cancellation",
          content: <p>Submit a cancellation request from your booking or account support flow before the scheduled departure. You may request cancellation for eligible seats on a booking. A request is subject to review and confirmation; submitting it does not itself mean a refund has been approved.</p>,
        },
        {
          title: "Refund eligibility",
          content: (
            <ul className="list-disc space-y-2 pl-5">
              <li>More than 24 hours before departure: a request for a full refund of the cancelled seat amount is eligible for administrative review.</li>
              <li>Within 24 hours before departure: the eligible refund is 50% of the cancelled seat amount.</li>
              <li>After the trip has departed: cancellation and refund requests are not accepted.</li>
            </ul>
          ),
        },
        {
          title: "Review and processing time",
          content: <p>Approved refunds are submitted through the original payment method where available, or through the refund method confirmed during support review. Allow 5–7 business days from approval for the refund to be processed. Your bank or payment provider may take additional time to post it.</p>,
        },
        {
          title: "Payment issues and help",
          content: <p>If payment was debited but your booking is not confirmed, do not immediately pay again. Check My Bookings and contact support with your booking ID and payment reference so we can reconcile the status. Contact <a className="font-semibold text-brand-700 underline" href="mailto:rair80322@gmail.com">rair80322@gmail.com</a> or call <a className="font-semibold text-brand-700 underline" href="tel:+917065338005">+91 7065338005</a>.</p>,
        },
      ]}
    />
  );
}

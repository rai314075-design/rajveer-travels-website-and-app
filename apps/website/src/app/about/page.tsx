import type { Metadata } from "next";
import PublicInfoPage from "@/components/PublicInfoPage";

export const metadata: Metadata = {
  title: "About Us | Rajveer Travels",
  description: "Learn about Rajveer Travels and how to book bus seats across India.",
};

export default function AboutPage() {
  return (
    <PublicInfoPage
      title="About Us"
      introduction="Rajveer Travels helps passengers find bus journeys, compare available services, choose seats, and manage bookings online."
      sections={[
        {
          title: "What we do",
          content: (
            <>
              <p>Search available routes and departure times, review bus and boarding details, select seats, and pay securely online. A ticket is issued after the payment is confirmed by our server.</p>
              <p>Bus services are provided by the operators shown with each trip. Rajveer Travels provides the booking and customer-support experience connecting passengers with those services.</p>
            </>
          ),
        },
        {
          title: "Pricing in INR",
          content: (
            <>
              <p>Every trip displays its fare in Indian rupees (INR) per seat. The booking total is calculated from the displayed fare and the seats selected, and is shown for review before payment.</p>
              <p>Fares can differ by route, operator, travel date, and available service. The amount shown at checkout is the amount submitted for payment; do not pay an amount requested outside the booking flow.</p>
            </>
          ),
        },
        {
          title: "Booking support",
          content: <p>For questions about a booking, payment, or cancellation, contact our support team using the details on the <a className="font-semibold text-brand-700 underline" href="/contact">Contact Us</a> page.</p>,
        },
      ]}
    />
  );
}

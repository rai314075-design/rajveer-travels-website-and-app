export type LegalPageSlug = 'about' | 'contact' | 'privacy-policy' | 'terms' | 'refund-policy';

export type LegalAction = {
  label: string;
  url: string;
};

export type LegalSection = {
  title: string;
  paragraphs?: readonly string[];
  bullets?: readonly string[];
  actions?: readonly LegalAction[];
};

export type LegalPageContent = {
  title: string;
  introduction: string;
  sections: readonly LegalSection[];
};

export const legalLinks = [
  { href: '/about', label: 'About Us' },
  { href: '/contact', label: 'Contact Us' },
  { href: '/privacy-policy', label: 'Privacy Policy' },
  { href: '/terms', label: 'Terms & Conditions' },
  { href: '/refund-policy', label: 'Cancellation & Refunds' },
] as const;

export const legalPages: Record<LegalPageSlug, LegalPageContent> = {
  about: {
    title: 'About Us',
    introduction: 'Rajveer Travels helps passengers find bus journeys, compare available services, choose seats, and manage bookings online.',
    sections: [
      {
        title: 'What we do',
        paragraphs: [
          'Search available routes and departure times, review bus and boarding details, select seats, and pay securely online. A ticket is issued after the payment is confirmed by our server.',
          'Bus services are provided by the operators shown with each trip. Rajveer Travels provides the booking and customer-support experience connecting passengers with those services.',
        ],
      },
      {
        title: 'Pricing in INR',
        paragraphs: [
          'Every trip displays its fare in Indian rupees (INR) per seat. The booking total is calculated from the displayed fare and the seats selected, and is shown for review before payment.',
          'Fares can differ by route, operator, travel date, and available service. The amount shown at checkout is the amount submitted for payment; do not pay an amount requested outside the booking flow.',
        ],
      },
      {
        title: 'Booking support',
        paragraphs: [
          'For questions about a booking, payment, or cancellation, contact our support team using the details on the Contact Us page.',
        ],
      },
    ],
  },
  contact: {
    title: 'Contact Us',
    introduction: 'Our support team can help with trip details, booking status, payment questions, and cancellation requests.',
    sections: [
      {
        title: 'Customer support',
        actions: [
          { label: 'Email: rair80322@gmail.com', url: 'mailto:rair80322@gmail.com' },
          { label: 'Phone: +91 7065338005', url: 'tel:+917065338005' },
        ],
      },
      {
        title: 'Operational address',
        paragraphs: ['Surabh Vihar, H Block, near Peer Baba, Gali No. 8, Jaitput, New Delhi, India'],
      },
      {
        title: 'When contacting us',
        paragraphs: [
          'Please include your booking ID when asking about an existing booking. Never send your card number, UPI PIN, password, or one-time password to support.',
        ],
      },
    ],
  },
  'privacy-policy': {
    title: 'Privacy Policy',
    introduction: 'This policy explains how Rajveer Travels handles information when you browse, create an account, search for trips, or make a booking.',
    sections: [
      {
        title: 'Information we use',
        paragraphs: [
          'We use account details such as your name, email address, and phone number; booking details such as your selected trip, seats, passenger information, and booking status; and information you send when requesting support or a cancellation.',
          'Authentication providers may process information needed to verify your account. We use account and booking information to provide the service, send booking updates, help prevent misuse, and respond to support requests.',
        ],
      },
      {
        title: 'Payments',
        paragraphs: [
          'Payments are processed by Razorpay. Rajveer Travels receives payment identifiers, order details, amount, status, and verification information needed to confirm a booking, prevent duplicate processing, and resolve payment or refund issues. Card credentials, UPI PINs, and bank authentication are handled by the payment provider and should never be shared with us.',
        ],
      },
      {
        title: 'Sharing and service providers',
        paragraphs: [
          'We share only information needed to complete the service with payment, authentication, hosting, communications, and transport-service providers. A bus operator may receive passenger and booking details needed to provide the booked journey. We do not sell personal information.',
        ],
      },
      {
        title: 'Security and retention',
        paragraphs: [
          'We use access controls and server-side safeguards to protect account and booking records. Information is retained while needed to provide the service, manage bookings and disputes, and meet applicable record-keeping obligations. No internet transmission or storage method can be guaranteed completely secure.',
        ],
      },
      {
        title: 'Your choices and contact',
        paragraphs: [
          'You may request access, correction, or deletion of account information, subject to information that must be retained for completed bookings or legal requirements. Contact rair80322@gmail.com for privacy requests.',
        ],
        actions: [{ label: 'Email our privacy support', url: 'mailto:rair80322@gmail.com' }],
      },
    ],
  },
  terms: {
    title: 'Terms & Conditions',
    introduction: 'By using Rajveer Travels, you agree to these terms for account use, trip searches, bookings, payments, and cancellations.',
    sections: [
      {
        title: 'Accounts and accurate information',
        paragraphs: [
          'Keep your account credentials private and provide accurate passenger and contact details. You are responsible for activity made through your account and for checking the trip, travel date, boarding details, and selected seats before placing a booking.',
        ],
      },
      {
        title: 'Bookings and fares',
        paragraphs: [
          'Fares are displayed in INR and are based on the trip and seats selected. A temporary seat hold is not a confirmed ticket. A booking is confirmed only after the payment is verified by our server and the ticket is issued. Do not treat a payment-screen success message alone as confirmation.',
        ],
      },
      {
        title: 'Transport services',
        paragraphs: [
          'The bus operator shown for a trip provides the transport service. Schedules, boarding arrangements, and service delivery are subject to the operator and operational conditions. Contact support promptly if the trip details shown in your booking appear incorrect.',
        ],
      },
      {
        title: 'Payments and cancellations',
        paragraphs: [
          'Online payments are processed through Razorpay. Cancellation eligibility and refund handling are described in our Cancellation & Refund Policy. Payment, refund, and ticket records may be retained to administer the booking and address disputes.',
        ],
      },
      {
        title: 'Acceptable use and changes',
        paragraphs: [
          'Do not misuse the service, attempt unauthorized access, submit false booking information, or interfere with other passengers’ use of the platform. We may update these terms when the service or applicable requirements change. The version published here applies from its publication.',
        ],
      },
      {
        title: 'Questions',
        paragraphs: ['For questions about these terms, contact rair80322@gmail.com.'],
        actions: [{ label: 'Email us', url: 'mailto:rair80322@gmail.com' }],
      },
    ],
  },
  'refund-policy': {
    title: 'Cancellation & Refund Policy',
    introduction: 'This policy explains how to request cancellation and how eligible refunds are calculated for paid bookings.',
    sections: [
      {
        title: 'How to request cancellation',
        paragraphs: [
          'Submit a cancellation request from your booking or account support flow before the scheduled departure. You may request cancellation for eligible seats on a booking. A request is subject to review and confirmation; submitting it does not itself mean a refund has been approved.',
        ],
      },
      {
        title: 'Refund eligibility',
        bullets: [
          'More than 24 hours before departure: a request for a full refund of the cancelled seat amount is eligible for administrative review.',
          'Within 24 hours before departure: the eligible refund is 50% of the cancelled seat amount.',
          'After the trip has departed: cancellation and refund requests are not accepted.',
        ],
      },
      {
        title: 'Review and processing time',
        paragraphs: [
          'Approved refunds are submitted through the original payment method where available, or through the refund method confirmed during support review. Allow 5–7 business days from approval for the refund to be processed. Your bank or payment provider may take additional time to post it.',
        ],
      },
      {
        title: 'Payment issues and help',
        paragraphs: [
          'If payment was debited but your booking is not confirmed, do not immediately pay again. Check My Bookings and contact support with your booking ID and payment reference so we can reconcile the status.',
        ],
        actions: [
          { label: 'Email: rair80322@gmail.com', url: 'mailto:rair80322@gmail.com' },
          { label: 'Phone: +91 7065338005', url: 'tel:+917065338005' },
        ],
      },
    ],
  },
};

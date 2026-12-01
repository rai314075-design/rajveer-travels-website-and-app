import { useLanguage } from '@/components/LanguageProvider';

export type Key = keyof typeof en;

const en = {
  // Navigation & branding
  brand: 'Rajveer Travels',
  tabHome: 'Home', tabBookings: 'Bookings', tabHelp: 'Help', tabProfile: 'Profile', tabSettings: 'Settings',
  heroTitle: 'Your next journey starts here.',
  heroSub: 'Find buses across India, choose the seat you want, and travel with confidence.',

  // Search
  searchBuses: 'Search buses', enterCities: 'Enter both cities to search.',
  popular: 'Available routes', familiar: 'Choose a route to view scheduled buses', viewBuses: 'View available buses',
  routeLoadError: 'Live routes could not be loaded. You can still search by city.', noRoutes: 'No active routes are available yet.',
  startingFrom: 'Starting from', noBuses: 'No buses found for this route/date.',
  tripTitle: 'Choose your seat', layoutUnavailable: 'The seat layout for this trip is not available yet.', maxSeats: 'You can book up to 6 seats at a time.',

  // Booking actions
  departure: 'Departure', arrival: 'Arrival', selectSeats: 'Select seats', selectYourSeats: 'Select your seats',
  tapSeat: 'Tap a seat to select it', selectedCount: 'selected', fare: 'Fare', total: 'Total',
  fareUnit: '', bookTicket: 'Book ticket', bookingConfirmed: 'Booking confirmed', ticketBooked: 'Your ticket is booked',
  ownerCallSoon: 'The bus owner will call you soon with the final travel details.',
  loginRequired: 'Please log in to select seats', loginRequiredSub: 'You need an account to book seats.',
  verifyRequired: 'Verify your email and phone to book', verifyRequiredSub: 'Open your profile to finish verification. Phone OTP is completed on the website.',

  // Seat labels
  legendSeat: 'Seat', legendSleeper: 'Sleeper', legendSelected: 'Selected', legendLocked: 'Locked (10 min)', legendBooked: 'Booked',

  // Booking history
  bookedTickets: 'Booked tickets', bookingHistorySub: 'See previous and cancelled bookings.', upcomingTicketsSub: 'View tickets for upcoming trips.',
  noBookedTickets: 'No upcoming tickets yet.', bookingHistory: 'Booking history', bookingsSub: 'View your trips and manage your bookings.',
  noBookings: 'No bookings yet.', soldOut: 'Sold out', available: 'Available', takenSeats: 'Taken', totalSeats: 'Seats',
};

const hi: Record<Key, string> = {
  // Navigation & branding
  brand: 'राजवीर ट्रैवल्स',
  tabHome: 'होम', tabBookings: 'बुकिंग', tabHelp: 'सहायता', tabProfile: 'प्रोफ़ाइल', tabSettings: 'सेटिंग्स',
  heroTitle: 'आपका अगला सफ़र यहीं से शुरू होता है।',
  heroSub: 'भारत भर में बसें खोजें, अपनी पसंदीदा सीट चुनें और भरोसे के साथ सफ़र करें।',

  // Search
  searchBuses: 'बसें खोजें', enterCities: 'दोनों शहर खोजने के लिए दर्ज करें।',
  popular: 'उपलब्ध रूट', familiar: 'शेड्यूल की गई बसें देखने के लिए रूट चुनें', viewBuses: 'उपलब्ध बसें देखें',
  routeLoadError: 'लाइव रूट लोड नहीं हो सके। आप शहर का नाम डालकर खोज सकते हैं।', noRoutes: 'अभी कोई सक्रिय रूट उपलब्ध नहीं है।',
  startingFrom: 'शुरुआती किराया', noBuses: 'इस मार्ग और तारीख के लिए कोई बस नहीं मिली।',
  tripTitle: 'अपनी सीट चुनें', layoutUnavailable: 'इस ट्रिप का सीट लेआउट अभी उपलब्ध नहीं है।', maxSeats: 'आप एक बार में अधिकतम 6 सीटें बुक कर सकते हैं।',

  // Booking actions
  departure: 'प्रस्थान', arrival: 'आगमन', selectSeats: 'सीट चुनें', selectYourSeats: 'अपनी सीटें चुनें',
  tapSeat: 'चुनने के लिए सीट पर टैप करें', selectedCount: 'चुनी गईं', fare: 'किराया', total: 'कुल',
  fareUnit: '', bookTicket: 'टिकट बुक करें', bookingConfirmed: 'बुकिंग पुष्टि', ticketBooked: 'आपका टिकट बुक हो गया है',
  ownerCallSoon: 'बस मालिक यात्रा की अंतिम जानकारी के लिए जल्द आपको कॉल करेंगे।',
  loginRequired: 'सीट चुनने के लिए कृपया लॉग इन करें', loginRequiredSub: 'सीट बुक करने के लिए खाता ज़रूरी है।',
  verifyRequired: 'बुकिंग के लिए ईमेल और फोन सत्यापित करें', verifyRequiredSub: 'सत्यापन पूरा करने के लिए प्रोफ़ाइल खोलें। फोन OTP वेबसाइट पर पूरा होता है।',

  // Seat labels
  legendSeat: 'सीट', legendSleeper: 'स्लीपर', legendSelected: 'चुनी हुई', legendLocked: 'लॉक (10 मिनट)', legendBooked: 'बुक',

  // Booking history
  bookedTickets: 'बुक किए गए टिकट', bookingHistorySub: 'पिछली और रद्द बुकिंग देखें।', upcomingTicketsSub: 'आगामी यात्राओं के टिकट देखें।',
  noBookedTickets: 'आगामी यात्रा का कोई टिकट नहीं है।', bookingHistory: 'बुकिंग इतिहास', bookingsSub: 'अपनी यात्राएं देखें और बुकिंग प्रबंधित करें।',
  noBookings: 'अभी कोई बुकिंग नहीं है।', soldOut: 'सौदा हो गया', available: 'उपलब्ध', takenSeats: 'किये गए', totalSeats: 'सीटें',
};

export function useT() {
  const { hindi } = useLanguage();
  return (key: Key) => (hindi ? hi[key] : en[key]);
}

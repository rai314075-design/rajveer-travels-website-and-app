"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookingJourneyDetailsResponseSchema, formatSeatLockCountdown } from "@rajveer/shared";
import { useLanguage } from "./LanguageProvider";
import { formatDateTime } from "@/lib/formatDate";
import BookingJourneyInfo from "@/components/BookingJourneyInfo";
import { RazorpayCheckoutButton } from "@/components/RazorpayCheckoutButton";
import { BusPhotoFrame } from "@/components/BusPhotoFrame";
import { toast } from "sonner";
import { getHistoryDeleteEligibility } from "@/lib/bookingHistoryEligibility";
import { useRouter } from "next/navigation";

const TIME_FORMAT = new Intl.DateTimeFormat("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

type Booking = {
  id: string;
  status: string;
  paymentStatus: string;
  refundStatus?: string;
  bookingCode: string | null;
  holdExpiresAt: string | null;
  totalAmount: number | string;
  passengerInfo: unknown;
  payment?: { status: string } | null;
  refundRequest?: { status: string } | null;
  createdAt: string;
  trip: {
    departureTime: string;
    arrivalTime: string;
    id?: string;
    bus: { operator?: string; busNumber: string; ownerPhone?: string | null; imageGallery?: import("@rajveer/shared").BusImage[]; routePoints?: Array<{ name: string; city: string; type: string; time: string | null }> };
    route: { source: string; destination: string; pickupPoint?: string | null; dropPoint?: string | null };
  };
};

type BookingFilter = "upcoming" | "completed" | "cancelled";
const CANCELLED_STATUSES = new Set(["CANCELLED", "REFUNDED", "EXPIRED", "FAILED"]);
const KNOWN_STATUSES = new Set(["PENDING", "CONFIRMED", "CANCELLATION_REQUESTED", "BOARDED", "COMPLETED", ...CANCELLED_STATUSES]);

function isBooking(value: unknown): value is Booking {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<Booking>;
  return typeof item.id === "string" && typeof item.status === "string" && Boolean(item.trip && typeof item.trip.departureTime === "string" && typeof item.trip.arrivalTime === "string" && item.trip.route && typeof item.trip.route.source === "string" && typeof item.trip.route.destination === "string" && item.trip.bus && typeof item.trip.bus.busNumber === "string");
}

function bookingGroup(booking: Booking, now: number): BookingFilter {
  if (CANCELLED_STATUSES.has(booking.status)) return "cancelled";
  if (booking.status === "COMPLETED" || (booking.status === "BOARDED" && Date.parse(booking.trip.arrivalTime) < now)) return "completed";
  return "upcoming";
}

function displayStatus(status: string) {
  return KNOWN_STATUSES.has(status) ? status.replace(/_/g, " ") : `Other: ${status.replace(/_/g, " ")}`;
}

function formatBookingDate(value: string) {
  return formatDateTime(value);
}

export default function BookingHistoryClient({ initialBookings }: { hindi?: boolean; initialBookings?: Booking[] }) {
  // Read the active language from context so a language change on the profile
  // page re-renders this section immediately, with no refresh.
  const { hindi } = useLanguage();
  const router = useRouter();
  const [bookings, setBookings] = useState((initialBookings || []).filter(isBooking));
  const [activeFilter, setActiveFilter] = useState<BookingFilter>("upcoming");
  const [selectedBooking, setSelectedBooking] = useState<string | null>(null);
  const [cancelSeats, setCancelSeats] = useState<string[]>([]);
  const [upiId, setUpiId] = useState("");
  const [cancelReason, setCancelReason] = useState("CHANGE_OF_PLANS");
  const [cancelNote, setCancelNote] = useState("");
  const [acceptedCancelTerms, setAcceptedCancelTerms] = useState(false);
  const [refundEstimate, setRefundEstimate] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [paymentMessage, setPaymentMessage] = useState<{ bookingId: string; text: string } | null>(null);
  const [expandedJourney, setExpandedJourney] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const journeyDetails = useQuery({
    queryKey: ["booking-journey-details"],
    queryFn: async () => {
      const response = await fetch("/api/bookings/journey-details", { cache: "no-store" });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(hindi ? "यात्रा विवरण लोड नहीं हो सका।" : "Could not load journey details.");
      return BookingJourneyDetailsResponseSchema.parse(body).items;
    },
    retry: false,
    staleTime: 30_000,
  });
  const journeyByBookingId = new Map((journeyDetails.data ?? []).map((item) => [item.bookingId, item]));

  useEffect(() => {
    if (!selectedBooking || cancelSeats.length === 0) { setRefundEstimate(null); return; }
    const controller = new AbortController();
    const query = new URLSearchParams({ seats: cancelSeats.join(",") });
    fetch(`/api/bookings/${encodeURIComponent(selectedBooking)}/cancel?${query}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => response.ok ? response.json() : null)
      .then((data) => setRefundEstimate(typeof data?.estimatedRefund === "number" ? data.estimatedRefund : null))
      .catch(() => setRefundEstimate(null));
    return () => controller.abort();
  }, [selectedBooking, cancelSeats]);

  useEffect(() => {
    if (initialBookings) return;
    fetch("/api/bookings").then((response) => response.ok ? response.json() : []).then((value) => setBookings(Array.isArray(value) ? value.filter(isBooking) : []));
  }, [initialBookings]);

  useEffect(() => {
    if (!bookings.some((booking) => booking.status === "PENDING" && booking.paymentStatus === "UNPAID" && booking.holdExpiresAt)) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [bookings]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  async function refreshBookings() {
    const response = await fetch("/api/bookings", { cache: "no-store" });
    if (response.ok) {
      const value: unknown = await response.json();
      const fresh = Array.isArray(value) ? value.filter(isBooking) : [];
      setBookings((current) => fresh.map((booking) => {
        const previous = current.find((item) => item.id === booking.id);
        return previous ? { ...booking, trip: { ...booking.trip, id: previous.trip.id, bus: { ...booking.trip.bus, operator: booking.trip.bus.operator ?? previous.trip.bus.operator, routePoints: booking.trip.bus.routePoints ?? previous.trip.bus.routePoints } } } : booking;
      }));
    }
  }

  async function requestCancellation(event: React.FormEvent) {
    event.preventDefault();
    if (!selectedBooking) return;
    setBusy(true);
    setMessage("");
    const response = await fetch(`/api/bookings/${selectedBooking}/cancel`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ upiId: upiId || undefined, seatNumbers: cancelSeats.length ? cancelSeats : undefined, reason: cancelReason, note: cancelNote || undefined, acceptedTerms: acceptedCancelTerms }),
    });
    const data = await response.json().catch(() => ({}));
    setMessage(response.ok ? (hindi ? "रद्दीकरण अनुरोध भेज दिया गया है।" : "Cancellation request sent for admin review.") : data.error || "Could not request cancellation.");
    if (response.ok) {
      setSelectedBooking(null);
      setUpiId("");
    }
    setBusy(false);
  }

  function seatsFor(bookingId: string) {
    const info = bookings.find((booking) => booking.id === bookingId)?.passengerInfo;
    if (!info || typeof info !== "object" || !("seatNumbers" in info)) return [] as string[];
    const seats = (info as { seatNumbers?: unknown }).seatNumbers;
    return Array.isArray(seats) ? seats.filter((seat): seat is string => typeof seat === "string") : [];
  }

  async function deleteBooking(booking: Booking) {
    const route = `${booking.trip.route.source} -> ${booking.trip.route.destination}`;
    const departureDate = formatBookingDate(booking.trip.departureTime);
    if (!window.confirm(`Remove ${route}, ${departureDate} from your history? This cannot be undone from the app. Your ticket records stay with Rajveer Travels for payment and support purposes.`)) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/bookings/${encodeURIComponent(booking.id)}`, { method: "DELETE" });
      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        setBookings((current) => current.filter((item) => item.id !== booking.id));
        toast.success("Booking history removed.");
      } else {
        setMessage(data.error || "Could not delete booking.");
        toast.error(data.error || "Could not delete booking.");
      }
    } catch {
      setMessage("Could not delete booking.");
      toast.error("Could not delete booking.");
    } finally {
      setBusy(false);
    }
  }

  const eligibleCount = bookings.filter((booking) => getHistoryDeleteEligibility(booking, booking.trip, new Date(now)).eligible).length;
  const filterCounts = {
    upcoming: bookings.filter((booking) => bookingGroup(booking, now) === "upcoming").length,
    completed: bookings.filter((booking) => bookingGroup(booking, now) === "completed").length,
    cancelled: bookings.filter((booking) => bookingGroup(booking, now) === "cancelled").length,
  };
  const visibleBookings = bookings.filter((booking) => bookingGroup(booking, now) === activeFilter);
  useEffect(() => {
    if (filterCounts[activeFilter] > 0) return;
    const nextFilter = (["upcoming", "completed", "cancelled"] as const).find((filter) => filterCounts[filter] > 0);
    if (nextFilter) setActiveFilter(nextFilter);
  }, [activeFilter, filterCounts.upcoming, filterCounts.completed, filterCounts.cancelled]);

  async function clearOldHistory() {
    if (eligibleCount === 0) return;
    if (!window.confirm(`Clear ${eligibleCount} old booking${eligibleCount === 1 ? "" : "s"} from your history? Your ticket records stay with Rajveer Travels for payment and support purposes.`)) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/bookings/history/clear", { method: "POST" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setMessage(data.error || "Could not clear old history.");
        toast.error(data.error || "Could not clear old history.");
        return;
      }
      const hiddenIds = new Set(bookings.filter((booking) => getHistoryDeleteEligibility(booking, booking.trip, new Date()).eligible).map((booking) => booking.id));
      setBookings((current) => current.filter((booking) => !hiddenIds.has(booking.id)));
      toast.success(`${data.count ?? hiddenIds.size} booking${data.count === 1 ? "" : "s"} removed from history.`);
    } catch {
      setMessage("Could not clear old history.");
      toast.error("Could not clear old history.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-8 rounded-2xl border border-[#EAE5DD] bg-white p-5 shadow-[0_8px_24px_rgba(80,55,30,0.06)] sm:p-7">
      <div className="mb-5 flex flex-col gap-3 border-b border-gray-100 pb-4 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
        <div>
          <h2 className="text-xl font-semibold text-gray-900">{hindi ? "बुकिंग इतिहास" : "Booking history"}</h2>
          <p className="mt-1 text-sm text-gray-500">{hindi ? "अपनी यात्राएं देखें और बुकिंग प्रबंधित करें।" : "View your trips and manage your bookings."}</p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3"><button type="button" disabled={busy || eligibleCount === 0} onClick={() => void clearOldHistory()} className="inline-flex min-h-10 items-center rounded-full border border-[#E5DED4] bg-white px-4 text-sm font-semibold text-[#514A43] transition hover:border-orange-300 hover:bg-[#FFF7ED] disabled:cursor-not-allowed disabled:opacity-50">Clear old history ({eligibleCount})</button><span className="text-sm text-gray-400">{bookings.length}</span></div>
      </div>
      <nav aria-label="Booking status" className="mb-5 flex flex-wrap gap-2">{(["upcoming", "completed", "cancelled"] as const).filter((filter) => filterCounts[filter] > 0).map((filter) => <button key={filter} type="button" onClick={() => setActiveFilter(filter)} aria-pressed={activeFilter === filter} className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold transition ${activeFilter === filter ? "border-brand-700 bg-brand-700 text-white" : "border-[#E5DED4] bg-white text-[#514A43] hover:border-orange-300 hover:bg-[#FFF7ED]"}`}>{filter === "upcoming" ? "Upcoming" : filter === "completed" ? "Completed" : "Cancelled"}<span className="ml-1.5 opacity-75">{filterCounts[filter]}</span></button>)}</nav>
      {bookings.length === 0 ? <div className="rounded-xl border border-dashed border-[#E5DED4] bg-[#FBFAF8] p-6 text-center"><p className="text-sm text-gray-600">{hindi ? "अभी कोई बुकिंग नहीं है।" : "No bookings yet."}</p><a href="/trips?tab=search" className="mt-4 inline-flex min-h-11 items-center justify-center rounded-full bg-brand-600 px-5 text-sm font-bold text-white transition hover:bg-brand-700">{hindi ? "बस खोजें" : "Book a Bus"}</a></div> : (
        <div className="space-y-4">
          {visibleBookings.length === 0 && <p className="rounded-xl border border-dashed border-[#E5DED4] bg-[#FBFAF8] p-6 text-center text-sm text-gray-600">No {activeFilter} bookings right now.</p>}
          {visibleBookings.map((booking) => {
            const canCancel = booking.status === "CONFIRMED" && booking.payment?.status === "PAID" && !booking.refundRequest;
            const deleteEligibility = getHistoryDeleteEligibility(booking, booking.trip, new Date(now));
            const cancellationStep = ({ REQUESTED: 1, PROCESSING: 2, APPROVED: 3, PAID: 4 } as Record<string, number>)[booking.refundRequest?.status ?? ""];
            const seats = booking.passengerInfo && typeof booking.passengerInfo === "object" && "seatNumbers" in booking.passengerInfo
              ? String((booking.passengerInfo as { seatNumbers?: string[] }).seatNumbers?.join(", ") || "-")
              : "-";
            const passengerDetails = booking.passengerInfo && typeof booking.passengerInfo === "object" && "passengerDetails" in booking.passengerInfo
              ? (booking.passengerInfo as { passengerDetails?: Array<{ name?: unknown }> }).passengerDetails
              : undefined;
            const passengerNames = Array.isArray(passengerDetails) ? passengerDetails.flatMap((passenger) => typeof passenger?.name === "string" && passenger.name.trim() ? [passenger.name.trim()] : []) : [];
            const journey = journeyByBookingId.get(booking.id);
            const operatorName = booking.trip.bus.operator || journey?.operator.name;
            const pickupName = booking.trip.route.pickupPoint || booking.trip.route.source;
            const dropName = booking.trip.route.dropPoint || booking.trip.route.destination;
            const pickupPoint = booking.trip.bus.routePoints?.find((point) => point.type === "PICKUP" && (point.name.toLocaleLowerCase() === pickupName.toLocaleLowerCase() || point.city.toLocaleLowerCase() === booking.trip.route.source.toLocaleLowerCase()));
            const dropPoint = booking.trip.bus.routePoints?.find((point) => point.type === "DROP" && (point.name.toLocaleLowerCase() === dropName.toLocaleLowerCase() || point.city.toLocaleLowerCase() === booking.trip.route.destination.toLocaleLowerCase()));
            const isPaidTicket = booking.paymentStatus === "PAID" && booking.payment?.status === "PAID" && ["CONFIRMED", "CANCELLATION_REQUESTED", "BOARDED", "COMPLETED"].includes(booking.status);
            const detailHref = isPaidTicket ? `/ticket/${encodeURIComponent(booking.id)}` : booking.trip.id ? `/trip/${encodeURIComponent(booking.trip.id)}` : "/trips?tab=bookings";
            const statusClass = booking.status === "CONFIRMED" || booking.status === "BOARDED" ? "bg-emerald-50 text-emerald-700" : booking.status === "COMPLETED" ? "bg-blue-50 text-blue-700" : CANCELLED_STATUSES.has(booking.status) ? "bg-gray-100 text-gray-600" : "bg-amber-50 text-amber-800";
            return (
              <article key={booking.id} role="link" tabIndex={0} aria-label={`Open booking for ${booking.trip.route.source} to ${booking.trip.route.destination}`} onClick={(event) => { if (!(event.target as HTMLElement).closest("a,button,input,select,textarea,form")) router.push(detailHref); }} onKeyDown={(event) => { if ((event.key === "Enter" || event.key === " ") && event.target === event.currentTarget) { event.preventDefault(); router.push(detailHref); } }} className="cursor-pointer rounded-2xl border border-[#EAE5DD] p-4 outline-none transition hover:border-orange-200 hover:shadow-sm focus-visible:ring-2 focus-visible:ring-brand-600">
                <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 break-words">
                    <BusPhotoFrame url={booking.trip.bus.imageGallery?.[0]?.url} alt={booking.trip.bus.busNumber} width={120} aspect="square" className="mb-2 w-16" />
                    <h3 className="font-semibold text-gray-900">{booking.trip.route.source} <span className="text-gray-400">→</span> {booking.trip.route.destination}</h3>
                    <p className="mt-1 text-sm text-gray-600">{formatBookingDate(booking.trip.departureTime)} · Departs {TIME_FORMAT.format(new Date(booking.trip.departureTime))} · Arrives {TIME_FORMAT.format(new Date(booking.trip.arrivalTime))}</p>
                    <p className="mt-1 text-sm text-gray-600">Boarding: {pickupName}{pickupPoint?.time ? ` · ${pickupPoint.time}` : ""} · Dropping: {dropName}{dropPoint?.time ? ` · ${dropPoint.time}` : ""}</p>
                    <p className="mt-1 text-sm text-gray-600">{operatorName && <>{operatorName} · </>}{booking.trip.bus.busNumber}</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">{(seats === "-" ? [] : seats.split(", ")).map((seat) => <span key={seat} className="rounded-full bg-[#FFF4E8] px-2.5 py-1 text-xs font-semibold text-brand-900">{seat}</span>)}</div>
                    {passengerNames.length > 0 && <p className="mt-2 text-sm text-gray-600">Passengers: {passengerNames.join(", ")}</p>}
                    <p className="mt-2 text-sm font-semibold text-gray-800">{booking.paymentStatus === "PAID" && booking.payment?.status === "PAID" ? "Amount paid" : "Total amount"}: INR {Number(booking.totalAmount).toFixed(2)}</p>
                    {booking.paymentStatus === "PAID" && booking.payment?.status === "PAID" && ["CONFIRMED", "CANCELLATION_REQUESTED", "BOARDED", "COMPLETED"].includes(booking.status) && booking.bookingCode && <p className="mt-1 break-all text-sm font-semibold text-emerald-700">Booking ID: {booking.bookingCode}</p>}
                    {booking.status === "CANCELLATION_REQUESTED" && <p className="mt-2 text-sm font-semibold text-amber-700">Cancellation requested · Your selected seats remain booked while an admin verifies the request.</p>}
                    {cancellationStep !== undefined && <p className="mt-2 text-xs text-gray-600">Cancellation timeline: {(["Confirmed", "Request received", "Verified", "Refund initiated", "Refunded"] as const).map((step, index) => <span key={step} className={index <= cancellationStep ? "font-semibold text-brand-700" : "text-gray-400"}>{index ? " · " : ""}{step}</span>)}</p>}
                    {booking.status === "PENDING" && booking.paymentStatus === "UNPAID" && <p className="mt-2 text-sm font-semibold text-amber-700">{hindi ? "भुगतान लंबित" : "Payment pending"}{booking.holdExpiresAt ? Date.parse(booking.holdExpiresAt) > now ? ` · ${hindi ? "होल्ड समाप्त" : "Hold expires in"} ${formatSeatLockCountdown((Date.parse(booking.holdExpiresAt) - now) / 1000)}` : ` · ${hindi ? "सीट होल्ड समाप्त" : "Seat hold expired; no ticket was issued"}` : ""}</p>}
                    <p className="mt-2 text-sm text-gray-600">{hindi ? "बस मालिक" : "Bus owner"}: {booking.trip.bus.ownerPhone ? <a href={`tel:${booking.trip.bus.ownerPhone}`} className="font-semibold text-brand-700 hover:text-brand-900">{booking.trip.bus.ownerPhone}</a> : (hindi ? "नंबर उपलब्ध नहीं" : "Phone not available")}</p>
                  </div>
                  <span className={`w-fit rounded-full px-3 py-1 text-xs font-semibold ${statusClass}`}>{displayStatus(booking.status)}</span>
                </div>
                <div className="mt-4 flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => setExpandedJourney((current) => current === booking.id ? null : booking.id)}
                    className="rounded-lg border border-brand-200 px-3 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50"
                  >
                    {expandedJourney === booking.id
                      ? (hindi ? "यात्रा विवरण छिपाएं" : "Hide trip details")
                      : (hindi ? "ऑपरेटर और यात्रा विवरण" : "Operator and trip details")}
                  </button>
                  {canCancel && <button type="button" onClick={() => { setSelectedBooking(booking.id); setCancelSeats(seatsFor(booking.id)); setCancelReason("CHANGE_OF_PLANS"); setCancelNote(""); setAcceptedCancelTerms(false); setMessage(""); }} className="rounded-lg bg-amber-500 px-3 py-2 text-sm font-semibold text-white hover:bg-amber-600 disabled:opacity-60" disabled={busy}>{hindi ? "रद्द करने का अनुरोध" : "Request cancellation"}</button>}
                  {booking.status === "PENDING" && booking.paymentStatus === "UNPAID" && booking.holdExpiresAt && Date.parse(booking.holdExpiresAt) > now && <RazorpayCheckoutButton bookingId={booking.id} idempotencyKey={`history-pay-${booking.id}`} onSuccess={() => { setPaymentMessage(null); void refreshBookings(); }} onError={(text) => { setPaymentMessage({ bookingId: booking.id, text }); void refreshBookings(); }} />}
                  {["CONFIRMED", "CANCELLATION_REQUESTED", "BOARDED", "COMPLETED"].includes(booking.status) && booking.paymentStatus === "PAID" && booking.payment?.status === "PAID" && <a href={`/ticket/${encodeURIComponent(booking.id)}`} className="rounded-lg border border-brand-200 px-3 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50">{hindi ? "टिकट देखें" : "View ticket"}</a>}
                  <button type="button" disabled={busy || !deleteEligibility.eligible} title={!deleteEligibility.eligible && deleteEligibility.eligibleAt ? `Can be deleted on ${formatBookingDate(deleteEligibility.eligibleAt.toISOString())}` : undefined} onClick={() => void deleteBooking(booking)} className={`inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-55 ${deleteEligibility.eligible ? "border-red-200 text-red-700 hover:bg-red-50" : "border-[#E5DED4] text-gray-500"}`}><svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="size-4" stroke="currentColor" strokeWidth="1.6"><path d="M3.5 5.5h13M8 5.5V3.8h4v1.7m3.4 0-.6 10.4a1.2 1.2 0 0 1-1.2 1.1H6.4a1.2 1.2 0 0 1-1.2-1.1L4.6 5.5m3 3v5.2m4.8-5.2v5.2" strokeLinecap="round" strokeLinejoin="round" /></svg>{deleteEligibility.eligible ? "Delete" : `Can be deleted on ${deleteEligibility.eligibleAt ? formatBookingDate(deleteEligibility.eligibleAt.toISOString()) : "unavailable"}`}</button>
                </div>
                {paymentMessage?.bookingId === booking.id && <p className="mt-3 text-sm text-red-700">{paymentMessage.text}</p>}
                {expandedJourney === booking.id && (
                  journeyDetails.isLoading ? <p className="mt-3 text-sm text-gray-500">{hindi ? "यात्रा विवरण लोड हो रहे हैं…" : "Loading trip details…"}</p>
                    : journeyDetails.isError ? <p className="mt-3 text-sm text-red-700">{journeyDetails.error.message}</p>
                      : journeyByBookingId.has(booking.id) ? <BookingJourneyInfo details={journeyByBookingId.get(booking.id)!} />
                        : <p className="mt-3 text-sm text-gray-500">{hindi ? "विवरण उपलब्ध नहीं हैं।" : "Journey details are unavailable."}</p>
                )}
              </article>
            );
          })}
        </div>
      )}
      <p className="mt-5 rounded-lg bg-gray-50 p-3 text-xs text-gray-500">{hindi ? "रद्दीकरण के लिए टिकट चुनें और UPI ID दर्ज करें। अनुरोध एडमिन की समीक्षा के बाद पूरा होगा।" : "To cancel, choose a ticket and enter your UPI ID. Your request will be completed after admin review."}</p>
      {selectedBooking && <form onSubmit={requestCancellation} className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4">
        <div className="flex items-start justify-between gap-4">
          <div><h3 className="font-semibold text-amber-900">{hindi ? "रिफंड के लिए UPI ID" : "UPI ID for refund"}</h3><p className="mt-1 text-sm text-amber-800">{hindi ? "एडमिन अनुरोध की समीक्षा करेगा।" : "An admin will review the cancellation request."}</p></div>
          <button type="button" onClick={() => setSelectedBooking(null)} className="text-sm font-semibold text-amber-900">{hindi ? "बंद करें" : "Close"}</button>
        </div>
        <label className="mt-3 block text-sm font-medium text-amber-950">Reason for cancellation
          <select value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} className="mt-1 block w-full rounded-lg border border-amber-300 bg-white px-3 py-2">
            <option value="CHANGE_OF_PLANS">Change of plans</option><option value="WRONG_DATE_ROUTE">Wrong date or route</option><option value="EMERGENCY">Emergency</option><option value="FOUND_ALTERNATIVE">Found another option</option><option value="OTHER">Other</option>
          </select>
        </label>
        {cancelReason === "OTHER" && <textarea value={cancelNote} onChange={(event) => setCancelNote(event.target.value.slice(0, 300))} maxLength={300} placeholder="Please tell us why (up to 300 characters)" className="mt-2 w-full rounded-lg border border-amber-300 bg-white px-3 py-2" />}
        <div className="mt-3 flex flex-wrap gap-2">{seatsFor(selectedBooking).map((seat) => <label key={seat} className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm"><input type="checkbox" checked={cancelSeats.includes(seat)} onChange={() => setCancelSeats((current) => current.includes(seat) ? current.filter((item) => item !== seat) : [...current, seat])} />Seat {seat}</label>)}</div>
        <p className="text-sm font-semibold text-amber-900">Estimated refund: {refundEstimate === null ? "Calculating…" : `INR ${refundEstimate.toFixed(2)}`}. The final amount is calculated by the server and confirmed by an admin.</p>
        <label className="mt-3 flex items-start gap-2 text-sm text-amber-950"><input type="checkbox" checked={acceptedCancelTerms} onChange={(event) => setAcceptedCancelTerms(event.target.checked)} />I understand this is a cancellation request. The selected seats remain booked until an admin verifies and processes it.</label>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row"><input value={upiId} onChange={(event) => setUpiId(event.target.value)} placeholder="UPI ID (manual payments only)" className="min-w-0 flex-1 rounded-lg border border-amber-300 bg-white px-3 py-2" /><button type="submit" disabled={busy || cancelSeats.length === 0 || !acceptedCancelTerms || (cancelReason === "OTHER" && !cancelNote.trim())} className="rounded-lg bg-brand-600 px-4 py-2 font-semibold text-white hover:bg-brand-700 disabled:opacity-60">{hindi ? "भेजें" : "Submit request"}</button></div>
      </form>}
      {message && <p className="mt-4 text-sm text-gray-700">{message}</p>}
    </section>
  );
}

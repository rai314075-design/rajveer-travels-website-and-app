"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookingJourneyDetailsResponseSchema, formatSeatLockCountdown } from "@rajveer/shared";
import { useLanguage } from "./LanguageProvider";
import { formatDateTime } from "@/lib/formatDate";
import BookingJourneyInfo from "@/components/BookingJourneyInfo";
import { RazorpayCheckoutButton } from "@/components/RazorpayCheckoutButton";
import { BusPhotoFrame } from "@/components/BusPhotoFrame";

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
    bus: { busNumber: string; ownerPhone?: string | null; imageGallery?: import("@rajveer/shared").BusImage[] };
    route: { source: string; destination: string };
  };
};

function formatBookingDate(value: string) {
  return formatDateTime(value);
}

function canHideBooking(booking: Booking, now: number) {
  const tripHasEnded = Date.parse(booking.trip.departureTime) <= now
    && ["CONFIRMED", "BOARDED", "COMPLETED"].includes(booking.status)
    && booking.paymentStatus === "PAID"
    && booking.payment?.status === "PAID";
  const refundSettled = ["CANCELLED", "REFUNDED"].includes(booking.status)
    && booking.refundStatus === "REFUNDED"
    && booking.payment?.status === "REFUNDED"
    && booking.refundRequest?.status === "PAID";
  const expiredUnpaid = booking.status === "EXPIRED"
    && booking.paymentStatus === "UNPAID"
    && (!booking.payment || booking.payment.status === "FAILED");
  return tripHasEnded || refundSettled || expiredUnpaid;
}

export default function BookingHistoryClient({ initialBookings }: { hindi?: boolean; initialBookings?: Booking[] }) {
  // Read the active language from context so a language change on the profile
  // page re-renders this section immediately, with no refresh.
  const { hindi } = useLanguage();
  const [bookings, setBookings] = useState(initialBookings || []);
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
    fetch("/api/bookings").then((response) => response.ok ? response.json() : []).then(setBookings);
  }, [initialBookings]);

  useEffect(() => {
    if (!bookings.some((booking) => booking.status === "PENDING" && booking.paymentStatus === "UNPAID" && booking.holdExpiresAt)) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [bookings]);

  async function refreshBookings() {
    const response = await fetch("/api/bookings", { cache: "no-store" });
    if (response.ok) setBookings(await response.json());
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

  async function deleteBooking(id: string) {
    if (!window.confirm("Remove this ticket from your history? This cannot be undone from your side.")) return;
    setBusy(true);
    setMessage("");
    const response = await fetch(`/api/bookings/${id}`, { method: "DELETE" });
    const data = await response.json().catch(() => ({}));
    if (response.ok) setBookings((current) => current.filter((booking) => booking.id !== id));
    else setMessage(data.error || "Could not delete booking.");
    setBusy(false);
  }

  return (
    <section className="mt-8 rounded-2xl border border-[#EAE5DD] bg-white p-5 shadow-[0_8px_24px_rgba(80,55,30,0.06)] sm:p-7">
      <div className="mb-5 flex items-end justify-between gap-4 border-b border-gray-100 pb-4">
        <div>
          <h2 className="text-xl font-semibold text-gray-900">{hindi ? "बुकिंग इतिहास" : "Booking history"}</h2>
          <p className="mt-1 text-sm text-gray-500">{hindi ? "अपनी यात्राएं देखें और बुकिंग प्रबंधित करें।" : "View your trips and manage your bookings."}</p>
        </div>
        <span className="text-sm text-gray-400">{bookings.length}</span>
      </div>
      {bookings.length === 0 ? <div className="rounded-xl border border-dashed border-[#E5DED4] bg-[#FBFAF8] p-6 text-center"><p className="text-sm text-gray-600">{hindi ? "अभी कोई बुकिंग नहीं है।" : "No bookings yet."}</p><a href="/search" className="mt-4 inline-flex min-h-11 items-center justify-center rounded-full bg-brand-600 px-5 text-sm font-bold text-white transition hover:bg-brand-700">{hindi ? "बस खोजें" : "Search buses"}</a></div> : (
        <div className="space-y-4">
          {bookings.map((booking) => {
            const canCancel = booking.status === "CONFIRMED" && booking.payment?.status === "PAID" && !booking.refundRequest;
            const canDelete = canHideBooking(booking, now);
            const cancellationStep = ({ REQUESTED: 1, PROCESSING: 2, APPROVED: 3, PAID: 4 } as Record<string, number>)[booking.refundRequest?.status ?? ""];
            const seats = booking.passengerInfo && typeof booking.passengerInfo === "object" && "seatNumbers" in booking.passengerInfo
              ? String((booking.passengerInfo as { seatNumbers?: string[] }).seatNumbers?.join(", ") || "-")
              : "-";
            return (
              <article key={booking.id} className="rounded-2xl border border-[#EAE5DD] p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <BusPhotoFrame url={booking.trip.bus.imageGallery?.[0]?.url} alt={booking.trip.bus.busNumber} width={120} aspect="square" className="mb-2 w-16" />
                    <h3 className="font-semibold text-gray-900">{booking.trip.route.source} <span className="text-gray-400">to</span> {booking.trip.route.destination}</h3>
                    <p className="mt-1 text-sm text-gray-500">{booking.trip.bus.busNumber} · {formatBookingDate(booking.trip.departureTime)}</p>
                    <p className="mt-1 text-sm text-gray-500">{hindi ? "सीटें" : "Seats"}: {seats} · INR {Number(booking.totalAmount).toFixed(2)}</p>
                    {booking.paymentStatus === "PAID" && booking.payment?.status === "PAID" && ["CONFIRMED", "CANCELLATION_REQUESTED", "BOARDED", "COMPLETED"].includes(booking.status) && booking.bookingCode && <p className="mt-1 text-sm font-semibold text-emerald-700">Booking ID: {booking.bookingCode}</p>}
                    {booking.status === "CANCELLATION_REQUESTED" && <p className="mt-2 text-sm font-semibold text-amber-700">Cancellation requested · Your selected seats remain booked while an admin verifies the request.</p>}
                    {cancellationStep !== undefined && <p className="mt-2 text-xs text-gray-600">Cancellation timeline: {(["Confirmed", "Request received", "Verified", "Refund initiated", "Refunded"] as const).map((step, index) => <span key={step} className={index <= cancellationStep ? "font-semibold text-brand-700" : "text-gray-400"}>{index ? " · " : ""}{step}</span>)}</p>}
                    {booking.status === "PENDING" && booking.paymentStatus === "UNPAID" && <p className="mt-2 text-sm font-semibold text-amber-700">{hindi ? "भुगतान लंबित" : "Payment pending"}{booking.holdExpiresAt ? Date.parse(booking.holdExpiresAt) > now ? ` · ${hindi ? "होल्ड समाप्त" : "Hold expires in"} ${formatSeatLockCountdown((Date.parse(booking.holdExpiresAt) - now) / 1000)}` : ` · ${hindi ? "सीट होल्ड समाप्त" : "Seat hold expired; no ticket was issued"}` : ""}</p>}
                    <p className="mt-2 text-sm text-gray-600">{hindi ? "बस मालिक" : "Bus owner"}: {booking.trip.bus.ownerPhone ? <a href={`tel:${booking.trip.bus.ownerPhone}`} className="font-semibold text-brand-700 hover:text-brand-900">{booking.trip.bus.ownerPhone}</a> : (hindi ? "नंबर उपलब्ध नहीं" : "Phone not available")}</p>
                  </div>
                  <span className={`w-fit rounded-full px-3 py-1 text-xs font-semibold ${booking.status === "CONFIRMED" ? "bg-emerald-50 text-emerald-700" : booking.status === "REFUNDED" ? "bg-blue-50 text-blue-700" : "bg-gray-100 text-gray-600"}`}>{booking.status}</span>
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
                  {canDelete && <button type="button" onClick={() => deleteBooking(booking.id)} className="rounded-lg border border-red-200 px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60" disabled={busy}>Delete</button>}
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

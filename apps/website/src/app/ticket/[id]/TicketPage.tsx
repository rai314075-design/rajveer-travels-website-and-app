"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { BusPhotoFrame } from "@/components/BusPhotoFrame";
import type { BusImage } from "@rajveer/shared";
import { formatDateTime } from "@/lib/formatDate";

type Ticket = {
  id: string;
  ticketCode: string;
  status: string;
  totalAmount: number;
  trip: {
    departureTime: string;
    arrivalTime: string;
    bus: { busNumber: string; operator: string; type: string; imageGallery?: BusImage[] };
    route: { source: string; destination: string; pickupPoint: string | null; dropPoint: string | null };
  };
  seatNumbers: string[];
  boardedSeatNumbers: string[];
  remainingSeatNumbers: string[];
  qrToken?: string;
  boardedAt: string | null;
};

export default function TicketPage({ bookingId }: { bookingId: string }) {
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [qr, setQr] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch(`/api/tickets/${encodeURIComponent(bookingId)}`, { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not load ticket.");
        if (active) setTicket(data.ticket);
      })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Could not load ticket."); });
    return () => { active = false; };
  }, [bookingId]);

  useEffect(() => {
    if (!ticket?.qrToken || ticket.remainingSeatNumbers.length === 0) return;
    let active = true;
    QRCode.toDataURL(ticket.qrToken, { width: 280, margin: 2, errorCorrectionLevel: "M" })
      .then((value) => { if (active) setQr(value); })
      .catch(() => { if (active) setError("Could not display the ticket QR code."); });
    return () => { active = false; };
  }, [ticket?.qrToken, ticket?.remainingSeatNumbers.length]);

  return (
    <main className="mx-auto max-w-2xl space-y-4 px-3 py-6 sm:px-6 sm:py-10">
      <a href="/trips?tab=bookings" className="text-sm font-semibold text-brand-700">← My bookings</a>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {!ticket && !error ? <p className="rounded-xl bg-white p-6 text-gray-600">Loading ticket…</p> : null}
      {ticket && <>
        <section className="rounded-2xl bg-gray-950 p-5 text-white sm:p-8">
          <div className="flex items-center gap-3"><BusPhotoFrame url={ticket.trip.bus.imageGallery?.[0]?.url} alt={`${ticket.trip.bus.operator} ${ticket.trip.bus.busNumber}`} width={120} aspect="square" className="w-16 shrink-0" /><div className="min-w-0"><p className="text-xs font-semibold uppercase tracking-[0.18em] text-orange-300">{ticket.trip.bus.operator}</p><h1 className="mt-2 text-xl font-bold">{ticket.trip.bus.busNumber}</h1></div></div>
          <h2 className="mt-3 text-2xl font-bold">{ticket.trip.route.source} → {ticket.trip.route.destination}</h2>
          <p className="mt-2 text-gray-300">{formatDateTime(ticket.trip.departureTime)}</p>
          <p className="mt-1 text-sm text-gray-300">{ticket.trip.route.pickupPoint || ticket.trip.route.source} → {ticket.trip.route.dropPoint || ticket.trip.route.destination}</p>
        </section>
        <section className="space-y-2 rounded-2xl border bg-white p-5">
          <p><strong>Ticket:</strong> {ticket.ticketCode}</p>
          <p><strong>Status:</strong> {ticket.status}</p>
          <p><strong>Seats:</strong> {ticket.seatNumbers.join(", ")}</p>
          <p><strong>Used:</strong> {ticket.boardedSeatNumbers.length ? ticket.boardedSeatNumbers.join(", ") : "None"}</p>
          <p><strong>Remaining:</strong> {ticket.remainingSeatNumbers.length ? ticket.remainingSeatNumbers.join(", ") : "None"}</p>
          <p><strong>Amount paid:</strong> Rs. {ticket.totalAmount}</p>
          <p><strong>Bus type:</strong> {ticket.trip.bus.type.replace(/_/g, " ")}</p>
        </section>
        {ticket.remainingSeatNumbers.length > 0 && qr && <section className="flex flex-col items-center gap-3 rounded-2xl border bg-white p-5 text-center">
          <h2 className="font-bold">Show this QR code when boarding</h2>
          <img src={qr} alt="Signed ticket QR code" className="h-64 w-64 max-w-full" />
          <p className="max-w-sm text-xs text-gray-500">This QR contains a signed ticket identifier only, not passenger details.</p>
        </section>}
        {ticket.boardedSeatNumbers.length > 0 && <p className="rounded-lg bg-green-50 p-3 text-sm text-green-800">Used seats: {ticket.boardedSeatNumbers.join(", ")}.</p>}
      </>}
    </main>
  );
}

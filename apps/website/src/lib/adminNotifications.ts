import { formatDate, formatDateTime, formatTime } from "@/lib/formatDate";
import { prisma } from "@/lib/prisma";

type BookingAlert = {
  bookingId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string | null;
  busNumber: string;
  busOwnerPhone: string | null;
  pickupPoint: string | null;
  dropPoint: string | null;
  departureTime: Date;
  source: string;
  destination: string;
};

export type NewBookingAlert = BookingAlert & {
  customerName: string;
  customerEmail: string;
};

function messageFor(alert: BookingAlert) {
  const lines = [
    `New booking ${alert.bookingId}`,
    `Customer: ${alert.customerName}`,
    `Customer phone: ${alert.customerPhone || "Not provided"}`,
    `Call the customer for further information: ${alert.customerPhone || "Phone number not provided"}`,
    `Bus: ${alert.busNumber}`,
  ];
  if (alert.busOwnerPhone) lines.push(`Bus Owner: ${alert.busOwnerPhone}`);
  if (alert.pickupPoint) lines.push(`Pickup: ${alert.pickupPoint}`);
  if (alert.dropPoint) lines.push(`Drop: ${alert.dropPoint}`);
  lines.push(`Time: ${formatDateTime(alert.departureTime)}`, `Route: ${alert.source} to ${alert.destination}`);
  return lines.join("\n");
}

async function sendEmail(to: string, body: string, subject = "New Rajveer Travels booking") {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) return false;
  const response = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" }, body: JSON.stringify({ from, to: [to], subject, text: body }) });
  return response.ok;
}

async function sendSms(to: string, body: string) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER;
  if (!sid || !token || !from) return false;
  const form = new URLSearchParams({ To: to, From: from, Body: body });
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, { method: "POST", headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" }, body: form });
  return response.ok;
}

export async function sendPassengerTickets(input: { bookingId: string; bookingCode: string; accountEmail: string; contactEmail: string | null; passengers: unknown; seats: Array<{ seatNumber: string }>; pickup: string; drop: string; departureTime: Date }) {
  const origin = (process.env.NEXT_PUBLIC_APP_URL || process.env.AUTH0_BASE_URL || "https://rajveertravels.com").replace(/\/$/, "");
  const ticketUrl = `${origin}/ticket/${encodeURIComponent(input.bookingId)}`;
  const message = `Your Rajveer Travels booking ${input.bookingCode} is confirmed. ${input.pickup} to ${input.drop}, ${formatDateTime(input.departureTime)}. Seats: ${input.seats.map((seat) => seat.seatNumber).join(", ")}. View ticket: ${ticketUrl}`;
  const emails = [...new Set([input.accountEmail, input.contactEmail].filter((email): email is string => Boolean(email?.trim())))];
  const passengerRows = Array.isArray(input.passengers) ? input.passengers : [];
  const phoneTickets = new Map<string, string[]>();
  for (const row of passengerRows) {
    if (!row || typeof row !== "object" || !("phone" in row) || typeof row.phone !== "string") continue;
    const digits = row.phone.replace(/\D/g, "");
    if (digits.length !== 10) continue;
    const phone = `+91${digits}`;
    const seat = "seatNumber" in row && typeof row.seatNumber === "string" ? row.seatNumber : "";
    phoneTickets.set(phone, [...(phoneTickets.get(phone) ?? []), seat]);
  }
  await Promise.all([
    ...emails.map(async (email) => { if (!await sendEmail(email, message, "Your Rajveer Travels ticket")) console.warn("Ticket email delivery failed."); }),
    ...[...phoneTickets].map(async ([phone, seats]) => {
      const sms = `Rajveer Travels ticket ${input.bookingCode}. ${input.pickup} to ${input.drop}, ${formatDateTime(input.departureTime)}. Seat${seats.length === 1 ? "" : "s"}: ${seats.filter(Boolean).join(", ") || "see booking"}. Show this ticket code when boarding.`;
      if (!await sendSms(phone, sms)) console.warn("Passenger ticket SMS delivery failed.");
    }),
  ]);
}

export async function sendAdminBookingAlerts(alert: BookingAlert) {
  const admins = await prisma.user.findMany({ where: { role: "ADMIN", notificationChannel: { not: null } }, select: { id: true, email: true, phone: true, notificationChannel: true } });
  const body = messageFor(alert);
  await Promise.all(admins.map(async (admin) => {
    const delivered = admin.notificationChannel === "EMAIL" ? await sendEmail(admin.email, body) : Boolean(admin.phone) && await sendSms(admin.phone as string, body);
    if (!delivered) console.warn(`Booking alert was not delivered to admin ${admin.id}.`);
  }));
}

export async function notifyAdminsByEmailAndSms(subject: string, body: string) {
  const admins = await prisma.user.findMany({
    where: { role: "ADMIN" },
    select: { id: true, email: true, phone: true },
  });

  await Promise.all(admins.flatMap((admin) => [
    sendEmail(admin.email, body).then((delivered) => {
      if (!delivered) console.warn(`Email alert was not delivered to admin ${admin.id}.`);
    }),
    admin.phone
      ? sendSms(admin.phone, `${subject}\n${body}`).then((delivered) => {
          if (!delivered) console.warn(`SMS alert was not delivered to admin ${admin.id}.`);
        })
      : Promise.resolve(),
  ]));
}

export async function notifyCancellationRequest({
  busOwnerAdminId,
  busOwnerPhone,
  bookingId,
  customerName,
  customerEmail,
  customerPhone,
  busNumber,
  source,
  destination,
  departureTime,
}: {
  busOwnerAdminId: string;
  busOwnerPhone: string | null;
  bookingId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string | null;
  busNumber: string;
  source: string;
  destination: string;
  departureTime: Date;
}) {
  const body = [
    `Cancellation request for booking ${bookingId}`,
    `Customer: ${customerName}`,
    `Customer email: ${customerEmail}`,
    `Customer phone: ${customerPhone || "Not provided"}`,
    `Bus: ${busNumber}`,
    `Route: ${source} to ${destination}`,
    `Departure: ${formatDateTime(departureTime)}`,
    "Please call the passenger to verify before approving the cancellation.",
  ].join("\n");

  const [busOwner, mainAdmins] = await Promise.all([
    prisma.user.findUnique({ where: { id: busOwnerAdminId }, select: { email: true } }),
    prisma.user.findMany({ where: { role: "SUPER_ADMIN", isActive: true }, select: { id: true, email: true } }),
  ]);
  await Promise.all([
    busOwner ? sendEmail(busOwner.email, body) : Promise.resolve(false),
    ...mainAdmins.map((admin) => sendEmail(admin.email, body)),
    busOwnerPhone ? sendSms(busOwnerPhone, `Cancellation request ${bookingId}. Please call ${customerName} at ${customerPhone || "the phone number in your admin queue"} to verify.`) : Promise.resolve(false),
  ]);
}

export async function sendRefundEmail(to: string, customerName: string, amount: string, message: string) {
  return sendEmail(
    to,
    `Dear ${customerName},\n\nWe are sorry for the inconvenience. ${message}\n\nRefund amount: INR ${amount}\n\nRajveer Travels`,
  );
}

export async function sendCancellationReceivedEmail(to: string, customerName: string, bookingId: string) {
  return sendEmail(to, `Dear ${customerName},\n\nWe received your cancellation request for booking ${bookingId}. An admin will call to verify it. Your selected seats remain booked while the request is reviewed.\n\nRajveer Travels`);
}

export async function notifyUserAdminCancellation({
  email,
  phone,
  name,
  bookingId,
  refundAmount,
}: {
  email: string;
  phone: string | null;
  name: string;
  bookingId: string;
  refundAmount: string;
}) {
  const message = `Dear ${name},\n\nYour booking ${bookingId} was cancelled by Rajveer Travels. Since your payment was received, your refund of INR ${refundAmount} will be processed soon.\n\nRajveer Travels`;
  await Promise.all([
    sendEmail(email, message),
    phone ? sendSms(phone, `Booking ${bookingId} was cancelled by Rajveer Travels. Your refund of INR ${refundAmount} will be processed soon.`) : Promise.resolve(false),
  ]);
}

export async function notifyUnpaidBookingCancellation({
  ownerPhone,
  bookingId,
  customerName,
  customerPhone,
  busNumber,
}: {
  ownerPhone: string | null;
  bookingId: string;
  customerName: string;
  customerPhone: string | null;
  busNumber: string;
}) {
  const message = `Booking ${bookingId} was cancelled by ${customerName} without contacting the bus owner. Customer phone: ${customerPhone || "Not provided"}. Bus: ${busNumber}.`;
  await Promise.all([
    notifyAdminsByEmailAndSms("Unpaid booking cancelled", message),
    ownerPhone ? sendSms(ownerPhone, `Booking ${bookingId} was cancelled by ${customerName} without contacting you. Customer phone: ${customerPhone || "Not provided"}.`) : Promise.resolve(false),
  ]);
}

export async function sendBookingCreatedAlerts(alert: NewBookingAlert) {
  const body = messageFor(alert);
  const admins = await prisma.user.findMany({
    where: { role: "ADMIN", notificationChannel: { not: null } },
    select: { id: true, email: true, phone: true, notificationChannel: true },
  });

  await Promise.all([
    ...admins.map(async (admin) => {
      const delivered = admin.notificationChannel === "EMAIL"
        ? await sendEmail(admin.email, body)
        : Boolean(admin.phone) && await sendSms(admin.phone as string, body);
      if (!delivered) console.warn(`Booking alert was not delivered to admin ${admin.id}.`);
    }),
    alert.busOwnerPhone
      ? sendSms(alert.busOwnerPhone, `New ticket booked for ${alert.busNumber}\n${body}`).then((delivered) => {
          if (!delivered) console.warn(`Booking alert was not delivered to bus owner for ${alert.busNumber}.`);
        })
      : Promise.resolve(),
  ]);
}

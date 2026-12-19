import { useEffect, useRef } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import QRCode from 'react-native-qrcode-svg';
import * as Brightness from 'expo-brightness';
import { useQuery } from '@tanstack/react-query';
import { fetchTicket, type PassengerTicket } from '@/lib/tickets';
import { formatDateTime, formatINR } from '@/lib/format';
import { BookingJourneyDetailsResponseSchema } from '@rajveer/shared';
import { BookingJourneyInfo } from '@/components/BookingJourneyInfo';
import { api } from '@/lib/api';
import { Badge, Card, Heading, Notice, Row, Screen, Spinner } from '@/components/ui';
import { colors } from '@/lib/theme';
import { BusPhotoThumbnail } from '@/components/BusPhotoThumbnail';

function statusLabel(status: PassengerTicket['status']) {
  return status === 'CANCELLED' || status === 'REFUNDED' ? 'Cancelled' : status.charAt(0) + status.slice(1).toLowerCase();
}

export default function TicketScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const brightness = useRef<number | null>(null);
  const query = useQuery({
    queryKey: ['ticket', id],
    queryFn: () => fetchTicket(id),
    enabled: Boolean(id),
    staleTime: 5_000,
    refetchOnReconnect: true,
  });
  const journeyDetails = useQuery({
    queryKey: ['booking-journey-details', id],
    queryFn: () => api(`/api/bookings/journey-details?bookingId=${encodeURIComponent(id)}`, { schema: BookingJourneyDetailsResponseSchema }),
    enabled: Boolean(id),
    staleTime: 30_000,
    retry: false,
  });
  const ticket = query.data?.ticket;
  const boardedSeatNumbers = ticket?.boardedSeatNumbers ?? (ticket?.status === 'BOARDED' ? ticket.seatNumbers : []);
  const remainingSeatNumbers = ticket?.remainingSeatNumbers ?? (ticket?.status === 'BOARDED' ? [] : ticket?.seatNumbers ?? []);
  const showQr = Boolean(ticket?.qrToken) && remainingSeatNumbers.length > 0;

  useEffect(() => {
    if (!showQr) return;
    let active = true;
    void (async () => {
      try {
        const current = await Brightness.getBrightnessAsync();
        if (active) brightness.current = current;
        await Brightness.setBrightnessAsync(1);
      } catch {
        // Brightness permission is optional; the ticket remains usable.
      }
    })();
    return () => {
      active = false;
      if (brightness.current !== null) void Brightness.setBrightnessAsync(brightness.current).catch(() => undefined);
    };
  }, [showQr]);

  if (query.isLoading) return <Screen><Spinner /></Screen>;
  if (query.isError || !ticket) {
    return (
      <Screen>
        <Notice tone="error">Could not load this ticket right now. Check your connection and try again.</Notice>
        <Pressable onPress={() => void query.refetch()}><Text style={{ color: colors.brand700, fontWeight: '700' }}>Retry</Text></Pressable>
      </Screen>
    );
  }

  return (
    <Screen refreshing={query.isRefetching || journeyDetails.isRefetching} onRefresh={() => { void query.refetch(); void journeyDetails.refetch(); }}>
      <Heading>{ticket.trip.route.source} → {ticket.trip.route.destination}</Heading>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ color: colors.gray500 }}>{ticket.trip.bus.busNumber} · {formatDateTime(ticket.trip.departureTime)}</Text>
        <Badge label={statusLabel(ticket.status)} tone={ticket.status === 'CONFIRMED' ? 'green' : ticket.status === 'CANCELLED' || ticket.status === 'EXPIRED' ? 'danger' : 'blue'} />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><BusPhotoThumbnail url={ticket.trip.bus.imageGallery?.[0]?.url} width={56} /><Text style={{ color: colors.gray700, fontWeight: '600' }}>{ticket.trip.bus.operator} · {ticket.trip.bus.busNumber}</Text></View>
      <Card>
        <Row label="Passenger" value={typeof ticket.passengerInfo === 'object' && ticket.passengerInfo && 'name' in ticket.passengerInfo ? String((ticket.passengerInfo as { name?: string }).name ?? 'Passenger') : 'Passenger'} />
        <Row label="Seats" value={ticket.seatNumbers.join(', ')} />
        <Row label="Used" value={boardedSeatNumbers.length ? boardedSeatNumbers.join(', ') : 'None'} />
        <Row label="Remaining" value={remainingSeatNumbers.length ? remainingSeatNumbers.join(', ') : 'None'} />
        <Row label="Departure" value={formatDateTime(ticket.trip.departureTime)} />
        <Row label="Amount" value={formatINR(ticket.totalAmount)} />
        <Row label="Ticket code" value={ticket.ticketCode} />
      </Card>
      {boardedSeatNumbers.length > 0 ? <Notice tone="info">Used seats: {boardedSeatNumbers.join(', ')}.</Notice> : null}
      {ticket.cancellation ? <Notice tone="warn">Refund: {ticket.cancellation.status}{ticket.cancellation.message ? ` · ${ticket.cancellation.message}` : ''}</Notice> : null}
      {journeyDetails.isLoading ? <Notice tone="info">Loading operator and route details…</Notice> : null}
      {journeyDetails.isError ? <Notice tone="warn">Operator and route details could not be loaded. Pull down to retry.</Notice> : null}
      {journeyDetails.data?.items[0] ? <BookingJourneyInfo details={journeyDetails.data.items[0]} /> : null}
      {showQr ? (
        <Card style={{ alignItems: 'center', gap: 16 }}>
          <Text style={{ fontWeight: '700', color: colors.gray950 }}>Show this QR code at boarding</Text>
          <QRCode value={ticket.qrToken!} size={220} backgroundColor="white" color="black" />
          <Text style={{ color: colors.gray500, textAlign: 'center' }}>The QR is signed by Rajveer Travels and refreshed from the server.</Text>
        </Card>
      ) : null}
    </Screen>
  );
}

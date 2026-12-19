import { useMemo, useState } from 'react';
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Badge, Card, Chip, Heading, Notice, Screen, Spinner } from '@/components/ui';
import { formatDateTime, formatINR } from '@/lib/format';
import { fetchTickets, type PassengerTicket } from '@/lib/tickets';
import { colors } from '@/lib/theme';
import { useAuth } from '@/lib/auth';
import { ApiError, api } from '@/lib/api';
import { BookingJourneyDetailsResponseSchema } from '@rajveer/shared';
import { BookingJourneyInfo } from '@/components/BookingJourneyInfo';
import { BusPhotoThumbnail } from '@/components/BusPhotoThumbnail';

type Filter = 'upcoming' | 'past' | 'cancelled';

function isCancelled(ticket: PassengerTicket) {
  return ['CANCELLED', 'REFUNDED', 'EXPIRED'].includes(ticket.status);
}

export default function TicketsScreen() {
  const [filter, setFilter] = useState<Filter>('upcoming');
  const [expandedJourney, setExpandedJourney] = useState<string | null>(null);
  const [now] = useState(() => Date.now());
  const { user, ready } = useAuth();
  const query = useQuery({
    queryKey: ['tickets'],
    queryFn: fetchTickets,
    enabled: ready && Boolean(user),
    retry: (failureCount, error) => !(error instanceof ApiError && error.status === 401) && failureCount < 1,
    staleTime: 5_000,
    refetchOnReconnect: true,
  });
  const journeyDetails = useQuery({
    queryKey: ['booking-journey-details'],
    queryFn: () => api('/api/bookings/journey-details', { schema: BookingJourneyDetailsResponseSchema }),
    enabled: ready && Boolean(user),
    staleTime: 30_000,
    retry: false,
  });
  const journeyByBookingId = new Map((journeyDetails.data?.items ?? []).map((item) => [item.bookingId, item]));
  const tickets = useMemo(() => (query.data ?? []).filter((ticket) => {
    if (filter === 'cancelled') return isCancelled(ticket);
    const future = new Date(ticket.trip.departureTime).getTime() >= now;
    return filter === 'upcoming' ? future && !isCancelled(ticket) : !future && !isCancelled(ticket);
  }), [filter, now, query.data]);

  return (
    <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      <Heading>My Tickets</Heading>
      <Text style={{ color: colors.gray500 }}>Your latest ticket status comes from the server.</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Chip label="Upcoming" selected={filter === 'upcoming'} onPress={() => setFilter('upcoming')} />
        <Chip label="Past" selected={filter === 'past'} onPress={() => setFilter('past')} />
        <Chip label="Cancelled" selected={filter === 'cancelled'} onPress={() => setFilter('cancelled')} />
      </View>
      {query.isLoading ? <Spinner /> : null}
      {query.isError ? (
        <View style={{ gap: 8 }}>
          <Notice tone="error">Could not load your tickets right now. Check your connection and try again.</Notice>
          <Pressable onPress={() => void query.refetch()} style={{ alignSelf: 'flex-start' }}>
            <Text style={{ color: colors.red700, fontWeight: '700' }}>Retry</Text>
          </Pressable>
        </View>
      ) : null}
      {query.isSuccess && tickets.length === 0 ? <Notice tone="info">No tickets in this section.</Notice> : null}
      {tickets.map((ticket) => (
        <Card key={ticket.id}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><BusPhotoThumbnail url={ticket.trip.bus.imageGallery?.[0]?.url} width={56} /><Text style={{ color: colors.gray700, fontWeight: '600' }}>{ticket.trip.bus.operator} · {ticket.trip.bus.busNumber}</Text></View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <Text style={{ flex: 1, fontSize: 16, fontWeight: '700', color: colors.gray950 }}>
              {ticket.trip.route.source} → {ticket.trip.route.destination}
            </Text>
            <Badge label={ticket.status === 'CONFIRMED' ? 'Confirmed' : ticket.status === 'CANCELLATION_REQUESTED' ? 'Cancellation requested' : ticket.status === 'BOARDED' ? 'Boarded' : ticket.status === 'EXPIRED' ? 'Expired' : 'Cancelled'} tone={ticket.status === 'CONFIRMED' ? 'green' : isCancelled(ticket) ? 'danger' : 'blue'} />
          </View>
          <Text style={{ color: colors.gray500 }}>{ticket.trip.bus.busNumber} · {formatDateTime(ticket.trip.departureTime)}</Text>
          <Text style={{ color: colors.gray500 }}>Seats: {ticket.seatNumbers.join(', ')} · {formatINR(ticket.totalAmount)}</Text>
          <Text onPress={() => router.push({ pathname: '/ticket/[id]', params: { id: ticket.id } })} style={{ color: colors.brand700, fontWeight: '700', marginTop: 4 }}>
            View ticket
          </Text>
          <Text
            onPress={() => setExpandedJourney((current) => current === ticket.id ? null : ticket.id)}
            style={{ color: colors.brand700, fontWeight: '700', marginTop: 8 }}
          >
            {expandedJourney === ticket.id ? 'Hide operator and trip details' : 'Operator and trip details'}
          </Text>
          {expandedJourney === ticket.id ? (
            journeyDetails.isLoading ? <Notice tone="info">Loading trip details…</Notice>
              : journeyDetails.isError ? <Notice tone="warn">Trip details could not be loaded. Pull down to retry.</Notice>
                : journeyByBookingId.has(ticket.id) ? <BookingJourneyInfo details={journeyByBookingId.get(ticket.id)!} />
                  : <Notice tone="info">Trip details are unavailable.</Notice>
          ) : null}
        </Card>
      ))}
    </Screen>
  );
}

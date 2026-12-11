import { useEffect, useRef, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { io } from 'socket.io-client';
import { Linking, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LoginPrompt } from '@/components/LoginPrompt';
import { SeatMap } from '@/components/SeatMap';
import { BookingJourneyInfo } from '@/components/BookingJourneyInfo';
import { Button, Card, Eyebrow, Heading, Notice, Row, Screen, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDate, formatINR, formatTime } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { colors, radius } from '@/lib/theme';
import {
  CreateBookingResponseSchema,
  CreateBookingSchema,
  BookingPaymentStateSchema,
  BookingJourneyDetailsResponseSchema,
  TripPublicInfoSchema,
  type CreateBookingResponse,
} from '@rajveer/shared';
import { payForBooking } from '@/lib/payments';
import { clearSeatCart, toggleSeat } from '@rajveer/shared';
import { useDispatch, useSelector } from 'react-redux';
import type { RootState } from '@/lib/store';
import type { SeatState, TripDetail } from '@/lib/types';
import { useSeatLock } from '@/hooks/useSeatLock';

const MAX_SEATS = 6; // same cap the booking API enforces
const EMPTY_SEATS: SeatState[] = [];

export default function TripScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useT();
  const { user, canBook } = useAuth();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const [now, setNow] = useState(0);

  const trip = useQuery({ queryKey: ['trip', id], queryFn: () => api<TripDetail>(`/api/trips/${id}`) });
  const publicInfo = useQuery({
    queryKey: ['trip-public-info', id],
    queryFn: () => api(`/api/trips/${encodeURIComponent(id)}/info`, { schema: TripPublicInfoSchema }),
    enabled: Boolean(id),
    staleTime: 60_000,
    retry: false,
  });
  const [result, setResult] = useState<CreateBookingResponse | null>(null);
  useEffect(() => {
    const initialUpdate = setTimeout(() => setNow(Date.now()), 0);
    if (!result?.bookingId) return () => clearTimeout(initialUpdate);
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearTimeout(initialUpdate);
      clearInterval(timer);
    };
  }, [result?.bookingId]);
  const [paymentComplete, setPaymentComplete] = useState(false);
  const [heldPricing, setHeldPricing] = useState<{ seatNumber: string; seatType: string; baseFare: number; addOn: number; total: number }[]>([]);
  const bookingStatus = useQuery({
    queryKey: ['booking-payment-state', result?.bookingId],
    queryFn: () => api(`/api/bookings/${encodeURIComponent(result!.bookingId)}`, { schema: BookingPaymentStateSchema }),
    enabled: Boolean(result?.bookingId),
    refetchInterval: (query) => query.state.data && query.state.data.status !== 'PENDING' ? false : 1500,
    retry: 3,
  });
  const isConfirmed = Boolean(
    bookingStatus.data?.paymentStatus === 'PAID' &&
    ['CONFIRMED', 'BOARDED', 'COMPLETED'].includes(bookingStatus.data.status)
  );
  const paymentFailed = ['FAILED', 'EXPIRED'].includes(bookingStatus.data?.status ?? '');
  const canPay = Boolean(
    bookingStatus.data?.status === 'PENDING' &&
    bookingStatus.data.paymentStatus === 'UNPAID' &&
    bookingStatus.data.holdExpiresAt &&
    Date.parse(bookingStatus.data.holdExpiresAt) > now
  );
  const journeyDetails = useQuery({
    queryKey: ['booking-journey-details', result?.bookingId],
    queryFn: () => api(`/api/bookings/journey-details?bookingId=${encodeURIComponent(result!.bookingId)}`, { schema: BookingJourneyDetailsResponseSchema }),
    enabled: isConfirmed && Boolean(result?.bookingId),
    retry: false,
  });
  const seatQuery = useQuery({
    queryKey: ['seats', id],
    queryFn: () => api<{ seats: SeatState[]; remainingSeats: number }>(`/api/seats/status?tripId=${id}`),
    refetchInterval: 5_000,
  });
  useEffect(() => {
    const realtimeUrl = process.env.EXPO_PUBLIC_REALTIME_URL;
    if (!realtimeUrl || !id) return;
    const socket = io(realtimeUrl, { transports: ['websocket', 'polling'], reconnection: true });
    const join = () => socket.emit('trip:join', id);
    const refresh = () => { void queryClient.invalidateQueries({ queryKey: ['seats', id] }); };
    const events = ['seat_held', 'seat_released', 'seat_booked', 'payment_started', 'payment_success', 'payment_failed'];
    socket.on('connect', join);
    events.forEach((event) => socket.on(event, refresh));
    return () => {
      socket.emit('trip:leave', id);
      events.forEach((event) => socket.off(event, refresh));
      socket.off('connect', join);
      socket.disconnect();
    };
  }, [id, queryClient]);
  const seats = seatQuery.data?.seats ?? EMPTY_SEATS;
  const remainingSeats = seatQuery.data?.remainingSeats ?? seats.filter((seat) => seat.status === 'AVAILABLE').length;

  const dispatch = useDispatch();
  const selectedIds = useSelector((state: RootState) => state.seatCart.tripId === id ? state.seatCart.seatTemplateIds : []);
  const selected = seats.length
    ? selectedIds.filter((sid) => seats.some((seat) => seat.seatTemplateId === sid && seat.status === 'AVAILABLE'))
    : selectedIds;
  const [error, setError] = useState('');
  const idempotencyKey = useRef<string | null>(null);
  const getIdempotencyKey = () => {
    if (!idempotencyKey.current) idempotencyKey.current = `booking-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    return idempotencyKey.current;
  };
  const seatLock = useSeatLock(id, { cleanupOnUnmount: true, onExpired: () => setError("Your seat hold expired. Select the seats again.") });

  const book = useMutation({
    mutationFn: async () => {
      await seatLock.lockSeats(selected);
      return api('/api/bookings', {
      method: 'POST',
      body: CreateBookingSchema.parse({ tripId: id, seatTemplateIds: selected }),
      schema: CreateBookingResponseSchema,
      headers: { 'Idempotency-Key': getIdempotencyKey() },
      });
    },
    onSuccess: (data) => {
      setResult(data);
      setHeldPricing(selectedPricing);
      dispatch(clearSeatCart());
      void queryClient.invalidateQueries({ queryKey: ['bookings'] });
      void queryClient.invalidateQueries({ queryKey: ['seats', id] });
    },
    onError: (e: Error) => {
      setError(e.message);
      void queryClient.invalidateQueries({ queryKey: ['seats', id] });
    },
  });

  const pay = useMutation({
    mutationFn: async () => {
      if (!result) throw new Error('Create a booking before starting payment.');
      await payForBooking({
        bookingId: result.bookingId,
        idempotencyKey: getIdempotencyKey(),
        customer: user ?? undefined,
      });
      return true;
    },
    onSuccess: () => {
      setPaymentComplete(true);
      void queryClient.invalidateQueries({ queryKey: ['bookings'] });
      void queryClient.invalidateQueries({ queryKey: ['seats', id] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const toggle = (seat: SeatState) => {
    setError('');
    if (!selectedIds.includes(seat.seatTemplateId) && selectedIds.length >= MAX_SEATS) {
      setError(t('maxSeats'));
      return;
    }
    dispatch(toggleSeat({ tripId: id, seatTemplateId: seat.seatTemplateId }));
  };

  if (trip.isLoading) return <Spinner />;
  if (trip.isError || !trip.data) {
    return (
      <Screen>
        <Notice tone="error">{trip.error instanceof Error ? trip.error.message : t('tripNotFound')}</Notice>
      </Screen>
    );
  }

  const data = trip.data;
  const fare = Number(data.baseFare ?? data.fare);
  const names = selected.map((sid) => seats.find((x) => x.seatTemplateId === sid)?.seatNumber).filter(Boolean) as string[];
  const selectedPricing = selected.flatMap((id) => {
    const seat = seats.find((item) => item.seatTemplateId === id);
    return seat ? [{
      seatNumber: seat.seatNumber,
      seatType: seat.type === 'SLEEPER' ? 'Sleeper' : 'Seater',
      baseFare: seat.baseFare ?? fare,
      addOn: seat.addOn ?? 0,
      total: seat.amount ?? fare + (seat.addOn ?? 0),
    }] : [];
  });
  const selectedTotal = selectedPricing.reduce((sum, item) => sum + item.total, 0);

  const footer =
    selected.length > 0 && !result ? (
      <View style={{ backgroundColor: colors.white, borderTopWidth: 1, borderTopColor: colors.gray200, padding: 16, paddingBottom: 16 + insets.bottom, gap: 10 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.gray500, fontSize: 13 }}>{names.join(', ')}</Text>
            {seatLock.secondsRemaining > 0 ? <Text style={{ color: colors.brand700, fontSize: 13 }}>Seat hold: {seatLock.formatCountdown}</Text> : null}
            <Text style={{ color: colors.gray950, fontSize: 13 }}>{t('total')}</Text>
          </View>
          <Text style={{ fontSize: 26, fontWeight: '800', color: colors.brand700 }}>{formatINR(selectedTotal)}</Text>
        </View>
        <View style={{ gap: 4 }}>
          {selectedPricing.map((line) => (
            <Text key={line.seatNumber} style={{ color: colors.gray600, fontSize: 12 }}>
              {line.seatNumber} · {line.seatType}: {formatINR(line.baseFare)} base + {formatINR(line.addOn)} extra = {formatINR(line.total)}
            </Text>
          ))}
        </View>
        <Button title={book.isPending ? t('booking') : t('bookTicket')} loading={book.isPending} onPress={() => { setError(''); book.mutate(); }} />
      </View>
    ) : null;

  return (
    <Screen footer={footer} refreshing={seatQuery.isRefetching} onRefresh={() => { void seatQuery.refetch(); void trip.refetch(); }}>
      <View style={{ backgroundColor: colors.gray950, borderRadius: radius.lg, padding: 20, gap: 8 }}>
        <Eyebrow light>{t('tripTitle')}</Eyebrow>
        <Text style={{ color: colors.white, fontSize: 22, fontWeight: '700' }}>{data.bus.operator} · {data.bus.busNumber}</Text>
        <Text style={{ color: colors.gray300, fontSize: 17 }}>{data.route.source} <Text style={{ color: colors.orange300 }}>→</Text> {data.route.destination}</Text>
        <Text style={{ color: colors.gray300 }}>{formatDate(data.departureTime)} · {formatTime(data.departureTime)} – {formatTime(data.arrivalTime)}</Text>
        <Text style={{ color: colors.gray300 }}>Starting from {formatINR(fare)} {t('perSeat')}{seats.length ? ` · ${remainingSeats} remaining` : ''}</Text>
        {data.bus.description ? (
          <Text style={{ color: colors.gray300, backgroundColor: colors.gray900, borderRadius: radius.sm, padding: 10, marginTop: 4 }}>{data.bus.description}</Text>
        ) : null}
      </View>
      {publicInfo.data ? (
        <Card style={{ gap: 8 }}>
          <Text style={{ color: colors.gray950, fontWeight: '700' }}>Bus and route details</Text>
          <Text style={{ color: colors.gray600 }}>{publicInfo.data.bus.type.replace(/_/g, ' ')} · {publicInfo.data.bus.amenities.join(' · ') || 'No amenities listed'}{publicInfo.data.bus.hasWifi ? ' · Wi-Fi' : ''}{publicInfo.data.bus.hasChargingPoints ? ' · Charging points' : ''}</Text>
          <Text style={{ color: colors.gray700, fontWeight: '600' }}>Boarding · {publicInfo.data.route.pickupPoint || publicInfo.data.route.source}</Text>
          {publicInfo.data.route.pickupAddress ? <Text style={{ color: colors.gray500 }}>{publicInfo.data.route.pickupAddress}</Text> : null}
          {publicInfo.data.route.pickupMapsUrl ? <Text onPress={() => void Linking.openURL(publicInfo.data!.route.pickupMapsUrl!)} style={{ color: colors.brand700, fontWeight: '600' }}>Open pickup in Google Maps</Text> : null}
          <Text style={{ color: colors.gray700, fontWeight: '600' }}>Drop · {publicInfo.data.route.dropPoint || publicInfo.data.route.destination}</Text>
          {publicInfo.data.route.dropAddress ? <Text style={{ color: colors.gray500 }}>{publicInfo.data.route.dropAddress}</Text> : null}
          {publicInfo.data.route.dropMapsUrl ? <Text onPress={() => void Linking.openURL(publicInfo.data!.route.dropMapsUrl!)} style={{ color: colors.brand700, fontWeight: '600' }}>Open drop in Google Maps</Text> : null}
        </Card>
      ) : publicInfo.isError ? <Notice tone="warn">Additional bus information is temporarily unavailable.</Notice> : null}

      {!user ? (
        <LoginPrompt title={t('loginRequired')} subtitle={t('loginRequiredSub')} />
      ) : !canBook ? (
        <Card style={{ gap: 12 }}>
          <Heading>{t('verifyRequired')}</Heading>
          <Text style={{ color: colors.gray500, lineHeight: 20 }}>{t('verifyRequiredSub')}</Text>
          <Button title={t('verifyToBook')} onPress={() => router.push('/settings/profile')} />
        </Card>
      ) : result ? (
        <Card style={{ backgroundColor: colors.green50, borderColor: colors.green200, gap: 12 }}>
          <Text style={{ color: colors.green700, fontWeight: '700', letterSpacing: 1.5, fontSize: 12, textTransform: 'uppercase' }}>{isConfirmed ? t('bookingConfirmed') : paymentFailed ? `PAYMENT ${bookingStatus.data?.status}` : 'SEATS HELD'}</Text>
          <Text style={{ color: colors.green900, fontSize: 22, fontWeight: '700' }}>{isConfirmed ? t('ticketBooked') : paymentFailed ? 'Payment failed or expired. No ticket was issued.' : 'Complete payment to confirm your ticket'}</Text>
          <Text style={{ color: colors.green900 }}>{paymentComplete ? t('ownerCallSoon') : seatLock.secondsRemaining > 0 ? `Hold expires in ${seatLock.formatCountdown}.` : 'The seat hold has expired.'}</Text>
          <Card style={{ gap: 10 }}>
            {isConfirmed && bookingStatus.data?.bookingCode ? <Row label={t('bookingId')} value={bookingStatus.data.bookingCode} /> : null}
            <Row label={t('seatsLabel')} value={heldPricing.map((seat) => seat.seatNumber).join(', ') || '-'} />
            <Row label={t('totalFare')} value={formatINR(result.total)} />
            {heldPricing.map((seat) => <Row key={seat.seatNumber} label={`${seat.seatNumber} · ${seat.seatType}`} value={`${formatINR(seat.baseFare)} + ${formatINR(seat.addOn)} = ${formatINR(seat.total)}`} />)}
          </Card>
          {paymentComplete && !isConfirmed ? <Notice tone="info">Payment received. Waiting for server confirmation…</Notice> : null}
          {bookingStatus.isError ? <Notice tone="warn">Payment verification is still processing. We are checking the booking status.</Notice> : null}
          {canPay ? <Button title={pay.isPending ? 'Opening secure checkout…' : 'Pay securely with Razorpay'} loading={pay.isPending} onPress={() => { setError(''); pay.mutate(); }} /> : null}
          {isConfirmed && journeyDetails.isLoading ? <Text style={{ color: colors.gray500 }}>Loading operator contacts and trip updates…</Text> : null}
          {isConfirmed && journeyDetails.isError ? <Notice tone="warn">Operator details could not be loaded. You can try again from My Tickets.</Notice> : null}
          {isConfirmed && journeyDetails.data?.items[0] ? <BookingJourneyInfo details={journeyDetails.data.items[0]} /> : null}
          {error ? <Notice tone="error">{error}</Notice> : null}
          {isConfirmed ? <Button title="View confirmed ticket and QR" onPress={() => router.replace(`/ticket/${encodeURIComponent(result.bookingId)}`)} /> : null}
          <Button title={t('viewBookings')} variant="outline" onPress={() => router.replace('/settings/bookings?view=tickets')} />
        </Card>
      ) : (
        <Card style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <Heading style={{ fontSize: 20 }}>{t('selectYourSeats')}</Heading>
            <Text style={{ color: colors.gray500, fontSize: 13 }}>{selected.length ? `${selected.length} ${t('selectedCount')}` : t('tapSeat')}</Text>
          </View>
          {seatQuery.isLoading ? (
            <Spinner />
          ) : seats.length === 0 ? (
            <Notice tone="info">{t('layoutUnavailable')}</Notice>
          ) : (
            <SeatMap seats={seats} selected={selected} onToggle={toggle} />
          )}
          {error ? <Notice tone="error">{error}</Notice> : null}
        </Card>
      )}
    </Screen>
  );
}

import { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Alert, Linking, Pressable, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LoginPrompt } from '@/components/LoginPrompt';
import { Badge, Button, Card, Chip, Field, Heading, Notice, Screen, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDateTime, formatINR, seatNumbers } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { colors } from '@/lib/theme';
import { BookingListSchema, BookingPaymentStateSchema, formatSeatLockCountdown, type Booking } from '@rajveer/shared';
import { payForBooking } from '@/lib/payments';
import { BusPhotoThumbnail } from '@/components/BusPhotoThumbnail';

function canHideBooking(booking: Booking, now: number) {
  const tripHasEnded = Date.parse(booking.trip.departureTime) <= now
    && ['CONFIRMED', 'BOARDED', 'COMPLETED'].includes(booking.status)
    && booking.paymentStatus === 'PAID'
    && booking.payment?.status === 'PAID';
  const refundSettled = ['CANCELLED', 'REFUNDED'].includes(booking.status)
    && booking.refundStatus === 'REFUNDED'
    && booking.payment?.status === 'REFUNDED'
    && booking.refundRequest?.status === 'PAID';
  const expiredUnpaid = booking.status === 'EXPIRED'
    && booking.paymentStatus === 'UNPAID'
    && (!booking.payment || booking.payment.status === 'FAILED');
  return tripHasEnded || refundSettled || expiredUnpaid;
}

export default function Bookings() {
  const t = useT();
  const { view } = useLocalSearchParams<{ view?: string }>();
  const showingHistory = view === 'history';
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['bookings'],
    queryFn: () => api('/api/bookings', { schema: BookingListSchema }),
    enabled: Boolean(user),
  });
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [upiId, setUpiId] = useState('');
  const [cancelSeats, setCancelSeats] = useState<string[]>([]);
  const [cancelReason, setCancelReason] = useState('CHANGE_OF_PLANS');
  const [cancelNote, setCancelNote] = useState('');
  const [acceptedCancelTerms, setAcceptedCancelTerms] = useState(false);
  const refundEstimate = useQuery({
    queryKey: ['cancellation-refund-estimate', cancelId, cancelSeats],
    queryFn: () => api<{ estimatedRefund: number; refundPercent: number }>(`/api/bookings/${encodeURIComponent(cancelId ?? '')}/cancel?seats=${encodeURIComponent(cancelSeats.join(','))}`),
    enabled: Boolean(cancelId && cancelSeats.length),
    retry: false,
  });
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [now, setNow] = useState(0);
  useEffect(() => {
    const initialUpdate = setTimeout(() => setNow(Date.now()), 0);
    if (!query.data?.some((booking) => booking.status === 'PENDING' && booking.paymentStatus === 'UNPAID' && booking.holdExpiresAt)) {
      return () => clearTimeout(initialUpdate);
    }
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearTimeout(initialUpdate);
      clearInterval(timer);
    };
  }, [query.data]);

  const cancel = useMutation({
    mutationFn: (vars: { id: string; upiId: string; seatNumbers: string[] }) =>
      api(`/api/bookings/${vars.id}/cancel`, { method: 'POST', body: { upiId: vars.upiId.trim() || undefined, seatNumbers: vars.seatNumbers, reason: cancelReason, note: cancelNote.trim() || undefined, acceptedTerms: acceptedCancelTerms } }),
    onSuccess: () => {
      setMessage({ tone: 'success', text: t('cancelSent') });
      setCancelId(null);
      setUpiId('');
      setCancelSeats([]);
      setCancelNote('');
      setAcceptedCancelTerms(false);
      void queryClient.invalidateQueries({ queryKey: ['bookings'] });
    },
    onError: (e: Error) => setMessage({ tone: 'error', text: e.message }),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api(`/api/bookings/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setMessage(null);
      void queryClient.invalidateQueries({ queryKey: ['bookings'] });
    },
    onError: async (e: Error) => {
      setMessage({ tone: 'error', text: e.message });
      await queryClient.invalidateQueries({ queryKey: ['bookings'] });
    },
  });
  const pay = useMutation({
    mutationFn: async (bookingId: string) => {
      await payForBooking({ bookingId, idempotencyKey: `history-pay-${bookingId}`, customer: user ?? undefined });
      return api(`/api/bookings/${encodeURIComponent(bookingId)}`, { schema: BookingPaymentStateSchema });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['bookings'] });
      await queryClient.invalidateQueries({ queryKey: ['tickets'] });
      setMessage({ tone: 'success', text: 'Payment confirmed. Your ticket is ready.' });
    },
    onError: (e: Error) => setMessage({ tone: 'error', text: e.message }),
  });

  if (!user) {
    return (
      <Screen>
        <LoginPrompt />
      </Screen>
    );
  }

  const bookings = query.data ?? [];
  const visibleBookings = bookings.filter((booking) => {
    const upcoming = ['PENDING', 'CONFIRMED', 'CANCELLATION_REQUESTED', 'REFUND_PROCESSING'].includes(booking.status) && new Date(booking.trip.departureTime).getTime() >= now;
    return showingHistory ? !upcoming : upcoming;
  });

  const confirmDelete = (b: Booking) => {
    Alert.alert(t('bookingHistory'), 'Remove this ticket from your history? This cannot be undone from your side.', [
      { text: t('cancel'), style: 'cancel' },
      { text: t('remove'), style: 'destructive', onPress: () => remove.mutate(b.id) },
    ]);
  };

  return (
    <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      <Heading>{showingHistory ? t('bookingHistory') : t('bookedTickets')}</Heading>
      <Text style={{ color: colors.gray500 }}>{t('bookingsSub')}</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Chip label={t('bookedTickets')} selected={!showingHistory} onPress={() => router.replace('/settings/bookings?view=tickets')} />
        <Chip label={t('bookingHistory')} selected={showingHistory} onPress={() => router.replace('/settings/bookings?view=history')} />
      </View>
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      {query.isLoading ? <Spinner /> : null}
      {query.isError ? <Notice tone="error">{query.error instanceof Error ? query.error.message : t('error')}</Notice> : null}
      {query.isSuccess && visibleBookings.length === 0 ? (
        <Card style={{ alignItems: 'center', padding: 32 }}><Text style={{ color: colors.gray500 }}>{showingHistory ? t('noBookings') : t('noBookedTickets')}</Text></Card>
      ) : null}

      {visibleBookings.map((b) => {
        const isPaid = b.paymentStatus === 'PAID' && b.payment?.status === 'PAID';
        const canCancel = b.status === 'CONFIRMED' && isPaid && !b.refundRequest;
        const canDelete = canHideBooking(b, now);
        const cancellationStep = ({ REQUESTED: 1, PROCESSING: 2, APPROVED: 3, PAID: 4 } as Record<string, number>)[b.refundRequest?.status ?? ''];
        const holdSecondsRemaining = b.holdExpiresAt ? Math.max(0, Math.ceil((Date.parse(b.holdExpiresAt) - now) / 1000)) : 0;
        const canPay = b.status === 'PENDING' && b.paymentStatus === 'UNPAID' && holdSecondsRemaining > 0;
        const phone = isPaid ? b.trip.bus.ownerPhone : null;
        return (
          <Card key={b.id} style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <BusPhotoThumbnail url={b.trip.bus.imageGallery?.[0]?.url} width={56} />
              <Text style={{ flex: 1, fontWeight: '700', fontSize: 16, color: colors.gray950 }}>
                {b.trip.route.source} <Text style={{ color: colors.gray400, fontWeight: '400' }}>â†’</Text> {b.trip.route.destination}
              </Text>
              <Badge label={b.status === 'PENDING' && b.paymentStatus === 'UNPAID' ? 'Payment pending' : b.status} tone={b.status === 'CONFIRMED' && isPaid ? 'green' : b.status === 'CANCELLATION_REQUESTED' ? 'brand' : b.status === 'REFUNDED' ? 'blue' : 'gray'} />
            </View>
            {b.status === 'CANCELLATION_REQUESTED' ? <Text style={{ color: colors.amber900 }}>Cancellation requested. Your selected seats remain booked while an admin verifies the request.</Text> : null}
            {cancellationStep !== undefined ? <Text style={{ color: colors.brand700, fontSize: 12 }}>Cancellation timeline: {['Confirmed', 'Request received', 'Verified', 'Refund initiated', 'Refunded'].map((step, index) => `${index <= cancellationStep ? '✓ ' : ''}${step}`).join(' · ')}</Text> : null}
            <Text style={{ color: colors.gray500 }}>{b.trip.bus.busNumber} Â· {formatDateTime(b.trip.departureTime)}</Text>
            <Text style={{ color: colors.gray500 }}>{t('seatsLabel')}: {seatNumbers(b.passengerInfo)} Â· {formatINR(b.totalAmount)}</Text>
            {b.status === 'PENDING' && b.paymentStatus === 'UNPAID' ? <Text style={{ color: colors.amber900, fontWeight: '600' }}>{holdSecondsRemaining > 0 ? `Complete payment to confirm your ticket. Hold expires in ${formatSeatLockCountdown(holdSecondsRemaining)}.` : 'Seat hold expired. No ticket was issued.'}</Text> : null}
            {isPaid && b.bookingCode ? <Text style={{ color: colors.green700, fontWeight: '700' }}>Booking ID: {b.bookingCode}</Text> : null}
            <Pressable disabled={!phone} onPress={() => phone && void Linking.openURL(`tel:${phone}`)}>
              <Text style={{ color: colors.gray600 }}>
                {t('busOwner')}: <Text style={{ color: phone ? colors.brand700 : colors.gray500, fontWeight: '600' }}>{phone ?? t('phoneNA')}</Text>
              </Text>
            </Pressable>

            <View style={{ gap: 8, marginTop: 8 }}>
              {canCancel ? <Button small variant="amber" title={t('requestCancel')} onPress={() => { setCancelId(b.id); setCancelSeats((b.passengerInfo as { seatNumbers?: string[] }).seatNumbers ?? []); setCancelReason('CHANGE_OF_PLANS'); setCancelNote(''); setAcceptedCancelTerms(false); setMessage(null); }} /> : null}
              {canPay ? <Button small title={pay.isPending ? 'Opening secure checkout…' : 'Pay now'} loading={pay.isPending} onPress={() => pay.mutate(b.id)} /> : null}
              {['CONFIRMED', 'CANCELLATION_REQUESTED', 'BOARDED', 'COMPLETED'].includes(b.status) && isPaid ? <Button small variant="outline" title="View ticket" onPress={() => router.push(`/ticket/${b.id}`)} /> : null}
              {canDelete ? <Button small variant="danger" title="Delete" disabled={remove.isPending} onPress={() => confirmDelete(b)} /> : null}
              <Button small variant="outline" title={t('reportIssue')} onPress={() => router.push({ pathname: '/support', params: { bookingId: b.id } })} />
            </View>

            {cancelId === b.id ? (
              <View style={{ backgroundColor: colors.amber50, borderColor: colors.amber200, borderWidth: 1, borderRadius: 12, padding: 12, gap: 10, marginTop: 8 }}>
                <Text style={{ fontWeight: '700', color: colors.amber900 }}>{t('upiTitle')}</Text>
                <Text style={{ color: colors.amber900 }}>{t('upiSub')}</Text>
                <Text style={{ color: colors.amber900, fontWeight: '600' }}>{refundEstimate.data ? `Estimated refund: ${formatINR(refundEstimate.data.estimatedRefund)} (${refundEstimate.data.refundPercent}%). The server confirms the final amount.` : refundEstimate.isError ? 'Refund estimate unavailable. The server will calculate it when you submit.' : 'Calculating estimated refund…'}</Text>
                <Text style={{ color: colors.gray900, fontWeight: '600' }}>Reason for cancellation</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{[
                  ['CHANGE_OF_PLANS', 'Change of plans'], ['WRONG_DATE_ROUTE', 'Wrong date or route'], ['EMERGENCY', 'Emergency'], ['FOUND_ALTERNATIVE', 'Found another option'], ['OTHER', 'Other'],
                ].map(([value, label]) => <Pressable key={value} onPress={() => setCancelReason(value)} style={{ borderRadius: 8, borderWidth: 1, borderColor: cancelReason === value ? colors.brand600 : colors.gray300, backgroundColor: cancelReason === value ? colors.brand100 : colors.white, paddingHorizontal: 10, paddingVertical: 7 }}><Text style={{ color: colors.gray900 }}>{label}</Text></Pressable>)}</View>
                {cancelReason === 'OTHER' ? <Field label="Reason (up to 300 characters)" value={cancelNote} onChangeText={(value) => setCancelNote(value.slice(0, 300))} multiline /> : null}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{((b.passengerInfo as { seatNumbers?: string[] }).seatNumbers ?? []).map((seat) => (
                  <Pressable key={seat} onPress={() => setCancelSeats((current) => current.includes(seat) ? current.filter((item) => item !== seat) : [...current, seat])} style={{ borderRadius: 8, borderWidth: 1, borderColor: cancelSeats.includes(seat) ? colors.brand600 : colors.gray300, backgroundColor: cancelSeats.includes(seat) ? colors.brand100 : colors.white, paddingHorizontal: 12, paddingVertical: 8 }}>
                    <Text style={{ color: colors.gray900 }}>{cancelSeats.includes(seat) ? '✓ ' : ''}{seat}</Text>
                  </Pressable>
                ))}</View>
                <Field label="UPI ID (manual payments only)" value={upiId} onChangeText={setUpiId} placeholder="name@upi" autoCapitalize="none" autoCorrect={false} />
                <Pressable onPress={() => setAcceptedCancelTerms((value) => !value)} style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}><Text style={{ color: colors.brand700, fontWeight: '700' }}>{acceptedCancelTerms ? '☑' : '□'}</Text><Text style={{ flex: 1, color: colors.gray700 }}>This is a request. Selected seats stay booked until an admin verifies and processes it.</Text></Pressable>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}><Button small title={t('submit')} loading={cancel.isPending} disabled={cancelSeats.length === 0 || !acceptedCancelTerms || (cancelReason === 'OTHER' && !cancelNote.trim())} onPress={() => cancel.mutate({ id: b.id, upiId, seatNumbers: cancelSeats })} /></View>
                  <View style={{ flex: 1 }}><Button small variant="outline" title={t('close')} onPress={() => setCancelId(null)} /></View>
                </View>
              </View>
            ) : null}
          </Card>
        );
      })}
      <Text style={{ backgroundColor: colors.gray100, color: colors.gray500, fontSize: 12, padding: 12, borderRadius: 8 }}>{t('cancelHint')}</Text>
    </Screen>
  );
}


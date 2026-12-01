import { useRef, useState } from 'react';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Pressable, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Badge, Button, Card, Field, Heading, Notice, Screen, Spinner } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { colors } from '@/lib/theme';

type Trip = {
  id: string;
  departureTime: string;
  bus: { busNumber: string };
  route: { source: string; destination: string };
};
type ScanResult = {
  success: boolean;
  message?: string;
  error?: string;
  passenger?: string;
  phone?: string | null;
  seatNumber?: string;
  trip?: { bus: { busNumber: string }; route: { source: string; destination: string } };
};

export default function AdminScanScreen() {
  const { user, ready } = useAuth();
  const [permission, requestPermission] = useCameraPermissions();
  const [selectedTripId, setSelectedTripId] = useState('');
  const [manualTicketCode, setManualTicketCode] = useState('');
  const [manualReason, setManualReason] = useState('');
  const [result, setResult] = useState<ScanResult | null>(null);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');
  const scanLock = useRef(false);
  const canScan = user?.role === 'ADMIN' || user?.role === 'CONDUCTOR';
  const tripsQuery = useQuery({
    queryKey: ['admin-trips'],
    queryFn: () => api<Trip[]>('/api/admin/trips'),
    enabled: ready && canScan,
    staleTime: 30_000,
  });
  const trips = tripsQuery.data ?? [];
  const effectiveTripId = selectedTripId || trips[0]?.id || '';

  async function submitScan(ticketCode: string, manual: boolean) {
    if (scanLock.current || !ticketCode.trim()) return;
    if (manual && (!effectiveTripId || !manualReason.trim())) {
      setResult({ success: false, error: 'Select the trip and enter a reason for manual check-in.' });
      return;
    }

    scanLock.current = true;
    setScanning(true);
    setResult(null);
    setError('');
    try {
      const data = await api<ScanResult>('/api/admin/scan', {
        method: 'POST',
        body: {
          ticketCode: ticketCode.trim(),
          ...(manual ? { tripId: effectiveTripId, manualReason: manualReason.trim() } : {}),
        },
      });
      setResult(data);
      if (manual) {
        setManualTicketCode('');
        setManualReason('');
      }
    } catch (cause) {
      setResult({ success: false, error: cause instanceof Error ? cause.message : 'Ticket scan failed.' });
    } finally {
      setScanning(false);
    }
  }

  function resetScanner() {
    scanLock.current = false;
    setResult(null);
  }

  if (!ready || tripsQuery.isLoading) return <Screen><Spinner /></Screen>;
  if (!canScan) {
    return <Screen><Heading>Boarding access required</Heading><Notice tone="error">Ticket scanning is available to administrators and conductors only.</Notice></Screen>;
  }

  return (
    <Screen onRefresh={() => void tripsQuery.refetch()} refreshing={tripsQuery.isRefetching}>
      <Text style={{ color: colors.brand700, fontSize: 12, fontWeight: '700', letterSpacing: 1.5 }}>BOARDING CONTROL</Text>
      <Heading>Scan / board tickets</Heading>
      <Notice tone="info">A passenger is marked boarded only after the server verifies the signed QR or a manual ticket check-in.</Notice>

      <Card style={{ padding: 0, overflow: 'hidden' }}>
        {permission?.granted ? (
          <View style={{ height: 300, backgroundColor: colors.gray950 }}>
            <CameraView
              style={{ flex: 1 }}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={result || scanning ? undefined : ({ data }) => void submitScan(data, false)}
              onMountError={(event) => setError(`Camera could not start: ${event.message}`)}
            />
          </View>
        ) : (
          <View style={{ padding: 20, gap: 12 }}>
            <Text style={{ color: colors.gray700, lineHeight: 21 }}>Allow camera access to scan the signed QR shown on the passenger ticket.</Text>
            <Button title="Allow camera access" onPress={() => void requestPermission()} />
          </View>
        )}
        {scanning ? <Text style={{ padding: 12, color: colors.gray700, textAlign: 'center' }}>Checking ticket…</Text> : null}
      </Card>

      {error || tripsQuery.error ? <Notice tone="error">{error || (tripsQuery.error instanceof Error ? tripsQuery.error.message : 'Could not load active trips.')}</Notice> : null}
      {result ? (
        <Card>
          <Badge label={result.success ? 'VALID · BOARDED' : 'SCAN REJECTED'} tone={result.success ? 'green' : 'danger'} />
          <Heading style={{ fontSize: 19 }}>{result.success ? 'Passenger checked in' : 'Could not board passenger'}</Heading>
          <Text style={{ color: result.success ? colors.green700 : colors.red700 }}>{result.success ? result.message : result.error}</Text>
          {result.success ? (
            <View style={{ gap: 5 }}>
              <Text style={{ color: colors.gray700 }}>Passenger: {result.passenger || 'Passenger'}</Text>
              <Text style={{ color: colors.gray700 }}>Seat(s): {result.seatNumber || '—'}</Text>
              <Text style={{ color: colors.gray700 }}>
                Trip: {result.trip?.bus.busNumber} · {result.trip?.route.source} → {result.trip?.route.destination}
              </Text>
            </View>
          ) : null}
          <Button title="Scan next ticket" variant="outline" onPress={resetScanner} />
        </Card>
      ) : null}

      <Card>
        <Heading style={{ fontSize: 19 }}>Manual check-in</Heading>
        <Notice tone="warn">Use only if the QR cannot be scanned. A trip and a reason are required, and the attempt is recorded.</Notice>
        <Text style={{ color: colors.gray700, fontWeight: '600' }}>Select the trip</Text>
        {trips.map((trip) => (
          <Pressable
            key={trip.id}
            onPress={() => setSelectedTripId(trip.id)}
            style={{ borderWidth: 1, borderColor: effectiveTripId === trip.id ? colors.brand600 : colors.gray200, backgroundColor: effectiveTripId === trip.id ? colors.brand50 : colors.white, borderRadius: 10, padding: 12 }}
          >
            <Text style={{ color: colors.gray700, fontWeight: '700' }}>{trip.bus.busNumber} · {trip.route.source} → {trip.route.destination}</Text>
            <Text style={{ color: colors.gray500, fontSize: 12 }}>{formatDateTime(trip.departureTime)}</Text>
          </Pressable>
        ))}
        {trips.length === 0 ? <Notice tone="warn">No upcoming trips are available for boarding.</Notice> : null}
        <Field label="Ticket code" value={manualTicketCode} onChangeText={setManualTicketCode} autoCapitalize="characters" />
        <Field label="Manual check-in reason" value={manualReason} onChangeText={setManualReason} maxLength={500} placeholder="Why is manual check-in required?" />
        <Button
          title="Verify and board manually"
          onPress={() => void submitScan(manualTicketCode, true)}
          loading={scanning}
          disabled={!manualTicketCode.trim() || !effectiveTripId || !manualReason.trim()}
        />
      </Card>
    </Screen>
  );
}

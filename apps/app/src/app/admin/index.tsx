import { useState } from 'react';
import { router } from 'expo-router';
import { Alert, Text, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Card, Chip, Field, Heading, Notice, Screen, Spinner } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { colors } from '@/lib/theme';

type BusType = 'AC_SEATER' | 'AC_SLEEPER' | 'NON_AC_SEATER' | 'NON_AC_SLEEPER';
type Bus = {
  id: string;
  busNumber: string;
  type: BusType;
  totalSeats: number;
  operator?: string;
  description?: string | null;
  upiId?: string | null;
  paymentQrUrl?: string | null;
  ownerPhone?: string | null;
  routeId: string | null;
  route: RouteOption | null;
};

type RouteOption = { id: string; source: string; destination: string; pickupPoint?: string | null; dropPoint?: string | null };

const busTypes: { value: BusType; label: string }[] = [
  { value: 'AC_SEATER', label: 'AC seater' },
  { value: 'AC_SLEEPER', label: 'AC sleeper' },
  { value: 'NON_AC_SEATER', label: 'Non-AC seater' },
  { value: 'NON_AC_SLEEPER', label: 'Non-AC sleeper' },
];

export default function AdminBusesScreen() {
  const { user, ready } = useAuth();
  const queryClient = useQueryClient();
  const busesQuery = useQuery({
    queryKey: ['admin-buses'],
    queryFn: () => api<Bus[]>('/api/admin/buses'),
    enabled: ready && user?.role === 'ADMIN',
    staleTime: 30_000,
  });
  const routesQuery = useQuery({
    queryKey: ['admin-routes'],
    queryFn: () => api<RouteOption[]>('/api/admin/routes'),
    enabled: ready && user?.role === 'ADMIN',
    staleTime: 30_000,
  });
  const buses = busesQuery.data ?? [];
  const routes = routesQuery.data ?? [];
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busNumber, setBusNumber] = useState('');
  const [type, setType] = useState<BusType>('AC_SEATER');
  const [totalSeats, setTotalSeats] = useState('40');
  const [description, setDescription] = useState('');
  const [upiId, setUpiId] = useState('');
  const [paymentQrUrl, setPaymentQrUrl] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [routeId, setRouteId] = useState('');

  async function addBus() {
    setError('');
    setSuccess('');
    const seatCount = Number(totalSeats);
    if (!Number.isInteger(seatCount) || seatCount < 1) {
      setError('Enter a valid seat count.');
      return;
    }
    setSaving(true);
    try {
      const created = await api<Bus>('/api/admin/buses', {
        method: 'POST',
        body: {
          busNumber: busNumber.trim(), type, totalSeats: seatCount,
          description, upiId, paymentQrUrl, ownerPhone, routeId: routeId || null,
        },
      });
      queryClient.setQueryData<Bus[]>(['admin-buses'], (current = []) => [created, ...current.filter((bus) => bus.id !== created.id)]);
      setBusNumber('');
      setTotalSeats('40');
      setDescription('');
      setUpiId('');
      setPaymentQrUrl('');
      setOwnerPhone('');
      setRouteId('');
      setSuccess(`${created.busNumber} was added to the shared fleet.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not add bus.');
    } finally {
      setSaving(false);
    }
  }

  function removeBus(bus: Bus) {
    Alert.alert(
      'Remove bus?',
      `${bus.busNumber} will be removed from the active fleet. Trips with confirmed bookings must be handled first.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => void (async () => {
            setError('');
            try {
              await api(`/api/buses/${encodeURIComponent(bus.id)}`, { method: 'DELETE' });
              queryClient.setQueryData<Bus[]>(['admin-buses'], (current = []) => current.filter((item) => item.id !== bus.id));
              setSuccess(`${bus.busNumber} was removed from the active fleet.`);
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : 'Could not remove bus.');
            }
          })(),
        },
      ],
    );
  }

  if (!ready || busesQuery.isLoading) return <Screen><Spinner /></Screen>;
  if (user?.role !== 'ADMIN') {
    return <Screen><Heading>Admin access required</Heading><Notice tone="error">This page is available to administrator accounts only.</Notice><Button title="Back to Settings" variant="outline" onPress={() => router.replace('/(tabs)/settings')} /></Screen>;
  }

  return (
    <Screen onRefresh={() => void busesQuery.refetch()} refreshing={busesQuery.isRefetching}>
      <Text style={{ color: colors.brand700, fontSize: 12, fontWeight: '700', letterSpacing: 1.5 }}>FLEET OPERATIONS</Text>
      <Heading>Manage buses</Heading>
      <Text style={{ color: colors.gray600, lineHeight: 21 }}>Changes are shared with the website. Add a bus, then configure its seat layout and schedule a trip before it becomes bookable.</Text>

      <Card>
        <Heading style={{ fontSize: 19 }}>Admin tools</Heading>
        <Button title="Manage routes" variant="outline" onPress={() => router.push('/admin/routes')} />
        <Button title="Build seat layouts" variant="outline" onPress={() => router.push('/admin/layouts')} />
        <Button title="Schedule trips" variant="outline" onPress={() => router.push('/admin/trips')} />
        <Button title="Scan / board tickets" variant="outline" onPress={() => router.push('/admin/scan')} />
      </Card>

      <Card>
        <Heading style={{ fontSize: 19 }}>Add a bus</Heading>
        <Field label="Bus number" value={busNumber} onChangeText={setBusNumber} placeholder="e.g. RJ-101" autoCapitalize="characters" />
        <Text style={{ color: colors.gray700, fontWeight: '600' }}>Bus type</Text>
        <Text style={{ color: colors.gray500, fontSize: 12 }}>Choose the closest type; seat configuration is set in Layout Builder.</Text>
        <ScreenChips selected={type} onSelect={setType} />
        <Text style={{ color: colors.gray700, fontWeight: '600' }}>Default route (optional)</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Chip label="No default route" selected={!routeId} onPress={() => setRouteId('')} />
          {routes.map((route) => (
            <Chip
              key={route.id}
              label={`${route.source} → ${route.destination}`}
              selected={routeId === route.id}
              onPress={() => setRouteId(route.id)}
            />
          ))}
        </View>
        <Field label="Total seats" value={totalSeats} onChangeText={setTotalSeats} keyboardType="number-pad" />
        <Field label="Description (optional)" value={description} onChangeText={setDescription} multiline maxLength={1000} placeholder="Amenities and onboard services" />
        <Field label="UPI ID (optional)" value={upiId} onChangeText={setUpiId} autoCapitalize="none" placeholder="name@upi" />
        <Field label="Payment QR image URL (optional)" value={paymentQrUrl} onChangeText={setPaymentQrUrl} autoCapitalize="none" keyboardType="url" />
        <Field label="Owner phone (optional)" value={ownerPhone} onChangeText={setOwnerPhone} keyboardType="phone-pad" />
        {error || busesQuery.error || routesQuery.error ? <Notice tone="error">{error || (busesQuery.error instanceof Error ? busesQuery.error.message : routesQuery.error instanceof Error ? routesQuery.error.message : 'Could not load buses or routes.')}</Notice> : null}
        {success ? <Notice tone="success">{success}</Notice> : null}
        <Button title="Add bus" onPress={() => void addBus()} loading={saving} disabled={!busNumber.trim()} />
      </Card>

      <Heading style={{ fontSize: 20 }}>Shared fleet ({buses.length})</Heading>
      {buses.map((bus) => (
        <Card key={bus.id}>
          <Text style={{ color: colors.gray950, fontSize: 17, fontWeight: '700' }}>{bus.busNumber}</Text>
          <Badge label={`${busTypes.find((item) => item.value === bus.type)?.label ?? bus.type} · ${bus.totalSeats} seats`} tone="brand" />
          {bus.operator ? <Text style={{ color: colors.gray600 }}>{bus.operator}</Text> : null}
          {bus.description ? <Text style={{ color: colors.gray600 }}>{bus.description}</Text> : null}
          {bus.upiId ? <Text style={{ color: colors.brand700 }}>UPI: {bus.upiId}</Text> : null}
          {bus.paymentQrUrl ? <Text style={{ color: colors.gray600 }} numberOfLines={2}>Payment QR: {bus.paymentQrUrl}</Text> : null}
          {bus.ownerPhone ? <Text style={{ color: colors.gray600 }}>Owner: {bus.ownerPhone}</Text> : null}
          {bus.route ? <Text style={{ color: colors.gray600 }}>Default route: {bus.route.source} → {bus.route.destination}</Text> : null}
          <Button title="Remove bus" variant="danger" small onPress={() => removeBus(bus)} />
        </Card>
      ))}
      {buses.length === 0 ? <Notice tone="info">No buses in the shared fleet yet.</Notice> : null}
    </Screen>
  );
}

function ScreenChips({ selected, onSelect }: { selected: BusType; onSelect: (value: BusType) => void }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {busTypes.map((item) => <Chip key={item.value} label={item.label} selected={selected === item.value} onPress={() => onSelect(item.value)} />)}
    </View>
  );
}

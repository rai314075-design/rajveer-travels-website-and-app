import { useMemo, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Card, Field, Heading, Notice, Screen, Spinner } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { formatDateTime, formatINR } from '@/lib/format';
import { colors } from '@/lib/theme';

type Bus = { id: string; busNumber: string; operator?: string | null };
type RouteRow = { id: string; source: string; destination: string; pickupPoint?: string | null; dropPoint?: string | null };
type Vehicle = { id: string; name: string; totalDecks: number; seatTemplates: { id: string; seatNumber: string }[] };
type Trip = {
  id: string;
  travelDate: string;
  departureTime: string;
  arrivalTime: string;
  fare: string | number;
  bus: Bus;
  route: RouteRow;
};

function localDateString(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function localDateTimeToIso(date: string, time: string) {
  const value = new Date(`${date}T${time}:00`);
  return Number.isNaN(value.getTime()) ? null : value.toISOString();
}

export default function AdminTripsScreen() {
  const { user, ready } = useAuth();
  const queryClient = useQueryClient();
  const optionsQuery = useQuery({
    queryKey: ['admin-trip-options'],
    queryFn: async () => {
      const [buses, routes, vehicles] = await Promise.all([
        api<Bus[]>('/api/admin/buses'),
        api<RouteRow[]>('/api/admin/routes'),
        api<Vehicle[]>('/api/vehicles'),
      ]);
      return { buses, routes, vehicles };
    },
    enabled: ready && user?.role === 'ADMIN',
    staleTime: 30_000,
  });
  const tripsQuery = useQuery({
    queryKey: ['admin-trips'],
    queryFn: () => api<Trip[]>('/api/admin/trips'),
    enabled: ready && user?.role === 'ADMIN',
    staleTime: 30_000,
  });
  const buses = optionsQuery.data?.buses ?? [];
  const routes = optionsQuery.data?.routes ?? [];
  const vehicles = optionsQuery.data?.vehicles;
  const trips = tripsQuery.data ?? [];
  const [busId, setBusId] = useState('');
  const [routeId, setRouteId] = useState('');
  const [vehicleId, setVehicleId] = useState('');
  const [travelDate, setTravelDate] = useState(localDateString(new Date()));
  const [departureTime, setDepartureTime] = useState('09:00');
  const [arrivalTime, setArrivalTime] = useState('15:00');
  const [fare, setFare] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const selectedBus = buses.find((bus) => bus.id === busId);
  const matchingLayouts = useMemo(
    () => selectedBus && vehicles
      ? vehicles.filter((vehicle) => vehicle.name.trim().toLowerCase() === selectedBus.busNumber.trim().toLowerCase())
      : [],
    [selectedBus, vehicles],
  );

  async function scheduleTrip() {
    const fareAmount = Number(fare);
    const departure = localDateTimeToIso(travelDate, departureTime);
    const arrival = localDateTimeToIso(travelDate, arrivalTime);
    if (!busId || !routeId || !vehicleId) {
      setError('Choose a bus, route, and matching seat layout.');
      return;
    }
    if (!Number.isFinite(fareAmount) || fareAmount <= 0) {
      setError('Enter a fare greater than zero.');
      return;
    }
    if (!departure || !arrival || new Date(arrival).getTime() <= new Date(departure).getTime()) {
      setError('Enter valid same-day departure and arrival times, with arrival after departure.');
      return;
    }

    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const created = await api<Trip>('/api/admin/trips', {
        method: 'POST',
        body: {
          busId,
          routeId,
          vehicleId,
          travelDate,
          departureTime: departure,
          arrivalTime: arrival,
          baseFare: fareAmount,
        },
      });
      queryClient.setQueryData<Trip[]>(['admin-trips'], (current = []) => [...current, created].sort((a, b) => a.departureTime.localeCompare(b.departureTime)));
      setBusId('');
      setRouteId('');
      setVehicleId('');
      setFare('');
      setSuccess('Trip scheduled and shared with the website.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not schedule trip.');
    } finally {
      setSaving(false);
    }
  }

  function removeTrip(trip: Trip) {
    Alert.alert(
      'Delete trip?',
      `${trip.bus.busNumber} · ${trip.route.source} → ${trip.route.destination}\n\nTrips with confirmed bookings cannot be deleted.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => void (async () => {
            setDeletingId(trip.id);
            setError('');
            try {
              await api(`/api/trips/${encodeURIComponent(trip.id)}`, { method: 'DELETE' });
              queryClient.setQueryData<Trip[]>(['admin-trips'], (current = []) => current.filter((item) => item.id !== trip.id));
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : 'Could not delete trip.');
            } finally {
              setDeletingId(null);
            }
          })(),
        },
      ],
    );
  }

  if (!ready || optionsQuery.isLoading || tripsQuery.isLoading) return <Screen><Spinner /></Screen>;
  if (user?.role !== 'ADMIN') {
    return <Screen><Heading>Admin access required</Heading><Notice tone="error">Trips can only be scheduled by administrator accounts.</Notice></Screen>;
  }

  return (
    <Screen onRefresh={() => void Promise.all([optionsQuery.refetch(), tripsQuery.refetch()])} refreshing={optionsQuery.isRefetching || tripsQuery.isRefetching}>
      <Text style={{ color: colors.brand700, fontSize: 12, fontWeight: '700', letterSpacing: 1.5 }}>FLEET OPERATIONS</Text>
      <Heading>Schedule trips</Heading>
      <Notice tone="info">A trip connects a bus, its saved seat layout, and an active route. Scheduled trips appear on both the website and app.</Notice>

      <Card>
        <Heading style={{ fontSize: 19 }}>Trip details</Heading>
        <Text style={{ color: colors.gray700, fontWeight: '600' }}>Bus</Text>
        {buses.map((bus) => (
          <SelectRow key={bus.id} label={bus.busNumber} selected={busId === bus.id} onPress={() => { setBusId(bus.id); setVehicleId(''); }} />
        ))}
        {buses.length === 0 ? <Notice tone="warn">Add a bus before scheduling a trip.</Notice> : null}

        <Text style={{ color: colors.gray700, fontWeight: '600' }}>Matching seat layout</Text>
        {matchingLayouts.map((vehicle) => (
          <SelectRow
            key={vehicle.id}
            label={`${vehicle.name} · ${vehicle.seatTemplates.length} seats · ${vehicle.totalDecks} deck${vehicle.totalDecks === 1 ? '' : 's'}`}
            selected={vehicleId === vehicle.id}
            onPress={() => setVehicleId(vehicle.id)}
          />
        ))}
        {selectedBus && matchingLayouts.length === 0 ? (
          <View style={{ gap: 8 }}>
            <Notice tone="warn">No saved layout for {selectedBus.busNumber}. Create its layout first.</Notice>
            <Button title="Build seat layout" variant="outline" onPress={() => router.push('/admin/layouts')} />
          </View>
        ) : null}

        <Text style={{ color: colors.gray700, fontWeight: '600' }}>Route</Text>
        {routes.map((route) => (
          <SelectRow
            key={route.id}
            label={`${route.source} → ${route.destination}`}
            selected={routeId === route.id}
            onPress={() => setRouteId(route.id)}
          />
        ))}
        {routes.length === 0 ? <Notice tone="warn">Add an active route before scheduling a trip.</Notice> : null}

        <Field label="Travel date (YYYY-MM-DD)" value={travelDate} onChangeText={setTravelDate} placeholder="2026-12-10" autoCapitalize="none" />
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <Field label="Departure (HH:MM)" value={departureTime} onChangeText={setDepartureTime} placeholder="09:00" autoCapitalize="none" style={{ flex: 1 }} />
          <Field label="Arrival (HH:MM)" value={arrivalTime} onChangeText={setArrivalTime} placeholder="15:00" autoCapitalize="none" style={{ flex: 1 }} />
        </View>
        <Field label="Base fare per seat (₹)" value={fare} onChangeText={setFare} keyboardType="decimal-pad" />
        {error || optionsQuery.error || tripsQuery.error ? <Notice tone="error">{error || (optionsQuery.error instanceof Error ? optionsQuery.error.message : tripsQuery.error instanceof Error ? tripsQuery.error.message : 'Could not load trip setup.')}</Notice> : null}
        {success ? <Notice tone="success">{success}</Notice> : null}
        <Button title="Schedule trip" onPress={() => void scheduleTrip()} loading={saving} disabled={buses.length === 0 || routes.length === 0} />
      </Card>

      <Heading style={{ fontSize: 20 }}>Upcoming trips ({trips.length})</Heading>
      {trips.map((trip) => (
        <Card key={trip.id}>
          <Text style={{ color: colors.gray950, fontSize: 16, fontWeight: '700' }}>{trip.bus.busNumber} · {trip.route.source} → {trip.route.destination}</Text>
          <Text style={{ color: colors.gray600 }}>{formatDateTime(trip.departureTime)} – {formatDateTime(trip.arrivalTime)}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <Badge label={`Base ${formatINR(Number(trip.fare))}`} tone="brand" />
            <Pressable disabled={deletingId === trip.id} onPress={() => removeTrip(trip)} style={{ padding: 8, opacity: deletingId === trip.id ? 0.5 : 1 }}>
              <Text style={{ color: colors.red700, fontWeight: '700' }}>{deletingId === trip.id ? 'Deleting…' : 'Delete'}</Text>
            </Pressable>
          </View>
        </Card>
      ))}
      {trips.length === 0 ? <Notice tone="info">No active upcoming trips scheduled.</Notice> : null}
    </Screen>
  );
}

function SelectRow({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={{ borderWidth: 1, borderColor: selected ? colors.brand600 : colors.gray200, backgroundColor: selected ? colors.brand50 : colors.white, borderRadius: 10, padding: 12 }}
    >
      <Text style={{ color: selected ? colors.brand700 : colors.gray700, fontWeight: selected ? '700' : '500' }}>{label}</Text>
    </Pressable>
  );
}

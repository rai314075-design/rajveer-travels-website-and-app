import { useState } from 'react';
import { Alert, Text } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Card, Field, Heading, Notice, Screen, Spinner } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { colors } from '@/lib/theme';

type RouteRow = {
  id: string;
  source: string;
  destination: string;
  pickupPoint: string | null;
  dropPoint: string | null;
  distanceKm: number;
  durationMins: number;
  scheduledTripCount: number;
};

const emptyForm = {
  source: '',
  destination: '',
  pickupPoint: '',
  dropPoint: '',
  distanceKm: '',
  durationMins: '',
};

export default function AdminRoutesScreen() {
  const { user, ready } = useAuth();
  const queryClient = useQueryClient();
  const routesQuery = useQuery({
    queryKey: ['admin-routes'],
    queryFn: () => api<RouteRow[]>('/api/admin/routes'),
    enabled: ready && user?.role === 'ADMIN',
    staleTime: 30_000,
  });
  const routes = routesQuery.data ?? [];
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  async function addRoute() {
    const distanceKm = Number(form.distanceKm);
    const durationMins = Number(form.durationMins);
    if (!Number.isInteger(distanceKm) || distanceKm <= 0 || !Number.isInteger(durationMins) || durationMins <= 0) {
      setError('Distance and duration must be positive whole numbers.');
      return;
    }
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const created = await api<RouteRow>('/api/admin/routes', {
        method: 'POST',
        body: { ...form, distanceKm, durationMins },
      });
      queryClient.setQueryData<RouteRow[]>(['admin-routes'], (current = []) => [created, ...current]);
      setForm(emptyForm);
      setSuccess(`${created.source} → ${created.destination} was added to the shared routes.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not add route.');
    } finally {
      setSaving(false);
    }
  }

  function removeRoute(route: RouteRow) {
    Alert.alert(
      'Remove route?',
      `Remove ${route.source} → ${route.destination} from active routes? Existing scheduled trips are kept.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => void (async () => {
            setRemovingId(route.id);
            setError('');
            try {
              await api(`/api/admin/routes?id=${encodeURIComponent(route.id)}`, { method: 'DELETE' });
              queryClient.setQueryData<RouteRow[]>(['admin-routes'], (current = []) => current.filter((item) => item.id !== route.id));
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : 'Could not remove route.');
            } finally {
              setRemovingId(null);
            }
          })(),
        },
      ],
    );
  }

  if (!ready || routesQuery.isLoading) return <Screen><Spinner /></Screen>;
  if (user?.role !== 'ADMIN') {
    return <Screen><Heading>Admin access required</Heading><Notice tone="error">Routes can only be managed by administrator accounts.</Notice></Screen>;
  }

  return (
    <Screen onRefresh={() => void routesQuery.refetch()} refreshing={routesQuery.isRefetching}>
      <Text style={{ color: colors.brand700, fontSize: 12, fontWeight: '700', letterSpacing: 1.5 }}>FLEET OPERATIONS</Text>
      <Heading>Manage routes</Heading>
      <Notice tone="info">Route changes are shared with the website. Assign a route to a bus when scheduling a trip.</Notice>
      <Card>
        <Heading style={{ fontSize: 19 }}>Add a route</Heading>
        <Field label="Source city" value={form.source} onChangeText={(source) => setForm((current) => ({ ...current, source }))} placeholder="e.g. Delhi" />
        <Field label="Destination city" value={form.destination} onChangeText={(destination) => setForm((current) => ({ ...current, destination }))} placeholder="e.g. Jaipur" />
        <Field label="Pickup point (optional)" value={form.pickupPoint} onChangeText={(pickupPoint) => setForm((current) => ({ ...current, pickupPoint }))} />
        <Field label="Drop point (optional)" value={form.dropPoint} onChangeText={(dropPoint) => setForm((current) => ({ ...current, dropPoint }))} />
        <Field label="Distance (km)" value={form.distanceKm} onChangeText={(distanceKm) => setForm((current) => ({ ...current, distanceKm }))} keyboardType="number-pad" />
        <Field label="Duration (minutes)" value={form.durationMins} onChangeText={(durationMins) => setForm((current) => ({ ...current, durationMins }))} keyboardType="number-pad" />
        {error || routesQuery.error ? <Notice tone="error">{error || (routesQuery.error instanceof Error ? routesQuery.error.message : 'Could not load routes.')}</Notice> : null}
        {success ? <Notice tone="success">{success}</Notice> : null}
        <Button title="Add route" onPress={() => void addRoute()} loading={saving} disabled={!form.source.trim() || !form.destination.trim()} />
      </Card>

      <Heading style={{ fontSize: 20 }}>Active routes ({routes.length})</Heading>
      {routes.map((route) => (
        <Card key={route.id}>
          <Text style={{ color: colors.gray950, fontSize: 17, fontWeight: '700' }}>{route.source} → {route.destination}</Text>
          <Text style={{ color: colors.gray600 }}>
            {route.pickupPoint ? `Pickup: ${route.pickupPoint}` : 'Pickup: route start'}
            {' · '}
            {route.dropPoint ? `Drop: ${route.dropPoint}` : 'Drop: route end'}
          </Text>
          <Text style={{ color: colors.gray600 }}>{route.distanceKm} km · {route.durationMins} mins · {route.scheduledTripCount} scheduled trips</Text>
          <Button
            title={removingId === route.id ? 'Removing…' : 'Remove route'}
            variant="danger"
            small
            loading={removingId === route.id}
            onPress={() => removeRoute(route)}
          />
        </Card>
      ))}
      {routes.length === 0 ? <Notice tone="info">No active routes yet.</Notice> : null}
    </Screen>
  );
}

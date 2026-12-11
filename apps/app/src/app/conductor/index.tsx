import { useEffect, useState } from "react";
import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { Badge, Button, Card, Field, Heading, Notice, Screen, Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { colors } from "@/lib/theme";

type Trip = {
  id: string;
  departureTime: string;
  arrivalTime: string;
  bus: { busNumber: string };
  route: { source: string; destination: string; pickupPoint: string | null; dropPoint: string | null };
  bookedSeats: number;
  totalSeats: number;
};
type Dashboard = { date: string; tripCount: number; expectedPassengers: number; trips: Trip[] };

function localDate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export default function ConductorDashboardScreen() {
  const { user, ready, signOut } = useAuth();
  const [date, setDate] = useState(localDate());
  const query = useQuery({
    queryKey: ["conductor-dashboard", date],
    queryFn: () => api<Dashboard>(`/api/conductor/dashboard?date=${encodeURIComponent(date)}`),
    enabled: ready && user?.role === "CONDUCTOR",
    refetchInterval: 30_000,
  });
  useEffect(() => {
    if (ready && !user) router.replace("/conductor/login");
    else if (ready && user?.role !== "CONDUCTOR") router.replace("/(tabs)");
  }, [ready, user]);

  function shiftDate(days: number) {
    const value = new Date(`${date}T00:00:00`);
    value.setDate(value.getDate() + days);
    setDate(localDate(value));
  }

  if (!ready || query.isLoading) return <Spinner />;
  if (user?.role !== "CONDUCTOR") {
    return <Screen><Notice tone="warn">Conductor access required.</Notice><Button title="Sign in as conductor" onPress={() => router.replace("/conductor/login")} /></Screen>;
  }

  return (
    <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      <Text style={{ color: colors.brand700, fontSize: 12, fontWeight: "700", letterSpacing: 1.5 }}>BOARDING CONTROL</Text>
      <Heading>Welcome, {user.name}</Heading>
      <Button title="Sign out" variant="outline" onPress={() => void signOut()} />
      <Field label="Trip date (YYYY-MM-DD)" value={date} onChangeText={setDate} autoCapitalize="none" />
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button title="Previous day" variant="outline" small onPress={() => shiftDate(-1)} />
        <Button title="Today" variant="outline" small onPress={() => setDate(localDate())} />
        <Button title="Next day" variant="outline" small onPress={() => shiftDate(1)} />
      </View>
      {query.isError ? <Notice tone="error">{query.error instanceof Error ? query.error.message : "Could not load trips."}</Notice> : null}
      {query.data ? <>
        <View style={{ flexDirection: "row", gap: 10 }}>
          <Card style={{ flex: 1, backgroundColor: colors.gray950 }}><Text style={{ color: colors.gray300 }}>Trips</Text><Text style={{ color: colors.white, fontSize: 28, fontWeight: "800" }}>{query.data.tripCount}</Text></Card>
          <Card style={{ flex: 1, backgroundColor: colors.brand700 }}><Text style={{ color: colors.brand100 }}>Passengers expected</Text><Text style={{ color: colors.white, fontSize: 28, fontWeight: "800" }}>{query.data.expectedPassengers}</Text></Card>
        </View>
        <Button title="Scan ticket" onPress={() => router.push("/conductor/scan")} />
        <Heading style={{ fontSize: 20 }}>Trips</Heading>
        {query.data.trips.map((trip) => (
          <Pressable key={trip.id} onPress={() => router.push(`/conductor/trips/${encodeURIComponent(trip.id)}?date=${encodeURIComponent(date)}`)}>
            <Card style={{ gap: 6 }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                <Text style={{ flex: 1, color: colors.gray950, fontWeight: "700" }}>{trip.bus.busNumber} · {trip.route.source} → {trip.route.destination}</Text>
                <Badge label={`${trip.bookedSeats}/${trip.totalSeats} seats`} tone="brand" />
              </View>
              <Text style={{ color: colors.gray600 }}>{formatDateTime(trip.departureTime)} – {formatDateTime(trip.arrivalTime)}</Text>
              <Text style={{ color: colors.gray500, fontSize: 12 }}>Pickup: {trip.route.pickupPoint || trip.route.source} · Drop: {trip.route.dropPoint || trip.route.destination}</Text>
            </Card>
          </Pressable>
        ))}
        {query.data.trips.length === 0 ? <Notice tone="info">No trips for this date.</Notice> : null}
      </> : null}
    </Screen>
  );
}

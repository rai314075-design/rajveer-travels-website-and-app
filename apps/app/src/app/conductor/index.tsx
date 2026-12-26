import { useEffect, useState } from "react";
import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { Badge, Button, Card, Heading, Notice, Screen, Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { hasConductorAccess, useAuth } from "@/lib/auth";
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
type AssignedTrips = { totalCount: number };

function localDate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export default function ConductorDashboardScreen() {
  const { user, ready, signOut } = useAuth();
  const [date, setDate] = useState(localDate());
  const query = useQuery({
    queryKey: ["conductor-dashboard", date],
    queryFn: () => api<Dashboard>(`/api/conductor/dashboard?date=${encodeURIComponent(date)}`),
    enabled: ready && hasConductorAccess(user?.role),
    refetchInterval: 30_000,
  });
  const assignedTrips = useQuery({
    queryKey: ["conductor-my-trips-count"],
    queryFn: () => api<AssignedTrips>("/api/conductor/my-trips"),
    enabled: ready && user?.role === "CONDUCTOR",
  });
  useEffect(() => {
    if (ready && !hasConductorAccess(user?.role)) router.replace(user ? "/(tabs)" : "/login");
  }, [ready, user]);

  function shiftDate(days: number) {
    const value = new Date(`${date}T00:00:00`);
    value.setDate(value.getDate() + days);
    setDate(localDate(value));
  }

  if (!ready || query.isLoading) return <Spinner />;
  if (!hasConductorAccess(user?.role)) {
    return <Screen><Notice tone="warn">Conductor access required.</Notice><Button title={user ? "Back to home" : "Sign in"} onPress={() => router.replace(user ? "/(tabs)" : "/login")} /></Screen>;
  }

  return (
    <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      <Text style={{ color: colors.brand700, fontSize: 12, fontWeight: "700", letterSpacing: 1.5 }}>BOARDING CONTROL</Text>
      <Heading>Welcome, {user?.name}</Heading>
      <Button title="Back to my account" variant="outline" onPress={() => router.replace("/(tabs)")} />
      {user?.role === "CONDUCTOR" ? <Button title="My Trips" variant="outline" onPress={() => router.push("/conductor/my-trips")} /> : null}
      <Button title="Sign out" variant="outline" onPress={() => void signOut()} />
      <Text style={{ color: colors.gray600 }}>Trips from 3 hours before to 2 hours after departure.</Text>
      {query.isError ? <Notice tone="error">{query.error instanceof Error ? query.error.message : "Could not load trips."}</Notice> : null}
      {query.data ? <>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          <Card style={{ flexGrow: 1, flexBasis: 130, backgroundColor: colors.gray950 }}><Text style={{ color: colors.gray300 }}>Trips in conductor window</Text><Text style={{ color: colors.white, fontSize: 28, fontWeight: "800" }}>{query.data.tripCount}</Text></Card>
          <Card style={{ flexGrow: 1, flexBasis: 130, backgroundColor: colors.brand700 }}><Text style={{ color: colors.brand100 }}>Passengers expected</Text><Text style={{ color: colors.white, fontSize: 28, fontWeight: "800" }}>{query.data.expectedPassengers}</Text></Card>
          {user?.role === "CONDUCTOR" ? <Pressable style={{ flexGrow: 1, flexBasis: 130 }} onPress={() => router.push("/conductor/my-trips")}><Card style={{ height: "100%", backgroundColor: colors.amber500 }}><Text style={{ color: colors.white, fontWeight: "700" }}>My Trips</Text><Text style={{ color: colors.white, fontSize: 28, fontWeight: "800" }}>{assignedTrips.data?.totalCount ?? 0}</Text><Text style={{ color: colors.white, fontSize: 13 }}>View assigned trips</Text></Card></Pressable> : null}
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

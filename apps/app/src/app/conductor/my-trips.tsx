import { useEffect, useState } from "react";
import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { formatCheckingTime } from "@rajveer/shared";
import { Badge, Button, Card, Heading, Notice, Screen, Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { colors } from "@/lib/theme";
import { hasConductorAccess, useAuth } from "@/lib/auth";

type Trip = { id: string; departureTime: string; arrivalTime: string; status: string; bus: { busNumber: string }; route: { source: string; destination: string }; bookingCount: number; checking: { state: string; opensAt: string | null; closesAt: string | null } };
type Data = { totalCount: number; today: string; trips: Trip[] };

function indiaDate(value: string) { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value)); }
function CheckingLabel({ trip }: { trip: Trip }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(timer); }, []);
  const open = trip.checking.opensAt ? new Date(trip.checking.opensAt) : null;
  const close = trip.checking.closesAt ? new Date(trip.checking.closesAt) : null;
  return <Text style={{ color: colors.gray600 }}>{!open || !close ? "Ticket checking is closed" : now < open ? `Ticket checking opens at ${formatCheckingTime(open)}` : now <= close ? `Ticket checking is open - closes at ${formatCheckingTime(close)}` : "Ticket checking is closed"}</Text>;
}

export default function MyTripsScreen() {
  const { user, ready } = useAuth();
  const [now, setNow] = useState(() => new Date());
  const query = useQuery({ queryKey: ["conductor-my-trips"], queryFn: () => api<Data>("/api/conductor/my-trips"), enabled: ready && user?.role === "CONDUCTOR" });
  useEffect(() => { if (ready && !hasConductorAccess(user?.role)) router.replace(user ? "/(tabs)" : "/login"); }, [ready, user]);
  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(timer); }, []);
  if (!ready || query.isLoading) return <Spinner />;
  if (user?.role !== "CONDUCTOR") return <Screen><Notice tone="warn">Conductor access required.</Notice></Screen>;
  const groups = query.data ? {
    Upcoming: query.data.trips.filter((trip) => trip.status !== "COMPLETED" && indiaDate(trip.departureTime) > query.data!.today),
    Today: query.data.trips.filter((trip) => trip.status !== "COMPLETED" && indiaDate(trip.departureTime) === query.data!.today),
    Completed: query.data.trips.filter((trip) => trip.status === "COMPLETED" || new Date(trip.arrivalTime).getTime() < now.getTime()),
  } : null;
  return <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
    <Heading>My Trips</Heading>
    <Button title="My History" variant="amber" onPress={() => router.push("/conductor/my-history?range=month")} />
    {query.isError ? <Notice tone="error">{query.error instanceof Error ? query.error.message : "Could not load trips."}</Notice> : null}
    {query.data ? <Card style={{ backgroundColor: colors.green700 }}><Text style={{ color: colors.white, fontSize: 14, fontWeight: "600" }}>Assigned trips</Text><Text style={{ color: colors.white, fontSize: 28, fontWeight: "800" }}>{query.data.totalCount}</Text></Card> : null}
    {groups ? Object.entries(groups).map(([title, trips]) => <View key={title} style={{ gap: 8 }}><Heading style={{ fontSize: 20 }}>{title} ({trips.length})</Heading>{trips.map((trip) => <Pressable key={trip.id} onPress={() => router.push(`/conductor/my-trips/${encodeURIComponent(trip.id)}`)}><Card style={{ gap: 7 }}><View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}><Text style={{ flex: 1, color: colors.gray950, fontWeight: "700" }}>{trip.route.source} → {trip.route.destination}</Text><Badge label={`Bus ${trip.bus.busNumber}`} tone="brand" /></View><Text style={{ color: colors.gray600 }}>{formatDateTime(trip.departureTime)} · {trip.bookingCount} bookings</Text><CheckingLabel trip={trip} /></Card></Pressable>)}</View>) : null}
    {query.data?.totalCount === 0 ? <Notice tone="info">No trips have been assigned to you.</Notice> : null}
  </Screen>;
}

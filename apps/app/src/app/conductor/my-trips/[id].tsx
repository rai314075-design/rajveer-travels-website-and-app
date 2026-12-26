import { useEffect, useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { Image, Text } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { formatCheckingTime, getCheckingWindow, getCheckingWindowState } from "@rajveer/shared";
import { Button, Card, Heading, Notice, Screen, Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { colors } from "@/lib/theme";
import { hasConductorAccess, useAuth } from "@/lib/auth";

type Trip = { id: string; departureTime: string; arrivalTime: string; bus: { busNumber: string; registrationNumber: string | null; type: string; operator: string; images: string[] }; route: { source: string; destination: string; pickupPoint: string | null; dropPoint: string | null; durationMins: number; distanceKm: number; stops: unknown }; bookedSeatCount: number; totalSeatCount: number; bookingCount: number };
function stopsFrom(value: unknown): { city: string; name: string; time?: string }[] { return Array.isArray(value) ? value.filter((item) => item && typeof item === "object").map((item) => { const stop = item as Record<string, unknown>; return { city: typeof stop.city === "string" ? stop.city : "Stop", name: typeof stop.name === "string" ? stop.name : "", ...(typeof stop.time === "string" ? { time: stop.time } : {}) }; }) : []; }

export default function AssignedTripDetailsScreen() {
  const { id, history } = useLocalSearchParams<{ id: string; history?: string }>();
  const historyMode = history === "1";
  const { user, ready } = useAuth();
  const [now, setNow] = useState(() => new Date());
  const query = useQuery({ queryKey: ["conductor-assigned-trip", id, historyMode], queryFn: () => api<{ trip: Trip }>(historyMode ? `/api/conductor/history/trips/${encodeURIComponent(id ?? "")}` : `/api/conductor/my-trips/${encodeURIComponent(id ?? "")}`), enabled: ready && user?.role === "CONDUCTOR" && Boolean(id) });
  useEffect(() => { if (ready && !hasConductorAccess(user?.role)) router.replace(user ? "/(tabs)" : "/login"); }, [ready, user]);
  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(timer); }, []);
  if (!ready || query.isLoading) return <Spinner />;
  if (user?.role !== "CONDUCTOR") return <Screen><Notice tone="warn">Conductor access required.</Notice></Screen>;
  if (query.isError || !query.data) return <Screen><Notice tone="error">{query.error instanceof Error ? query.error.message : "Could not load this trip."}</Notice><Button title="Back to My Trips" variant="outline" onPress={() => router.back()} /></Screen>;
  const trip = query.data.trip;
  const window = getCheckingWindow(trip.departureTime);
  const checking = getCheckingWindowState(window, now);
  const stops = stopsFrom(trip.route.stops);
  return <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
    <Heading>{trip.route.source} → {trip.route.destination}</Heading>
    {trip.bus.images[0] ? <Image source={{ uri: trip.bus.images[0] }} resizeMode="cover" style={{ width: "100%", height: 190, borderRadius: 14 }} /> : null}
    <Card style={{ gap: 6 }}><Text style={{ color: colors.gray950, fontSize: 17, fontWeight: "800" }}>Bus {trip.bus.busNumber}</Text><Text style={{ color: colors.gray700 }}>{trip.bus.type} · {trip.bus.operator}</Text>{trip.bus.registrationNumber ? <Text style={{ color: colors.gray600 }}>{trip.bus.registrationNumber}</Text> : null}</Card>
    <Card style={{ gap: 6 }}><Text style={{ color: colors.gray950, fontWeight: "800" }}>Departure and arrival</Text><Text style={{ color: colors.gray700 }}>Departure · {formatDateTime(trip.departureTime)}</Text><Text style={{ color: colors.gray700 }}>Arrival · {formatDateTime(trip.arrivalTime)}</Text><Text style={{ color: colors.gray600 }}>{trip.route.durationMins} minutes · {trip.route.distanceKm} km</Text></Card>
    <Card style={{ gap: 6 }}><Text style={{ color: colors.gray950, fontWeight: "800" }}>Route and stops</Text><Text style={{ color: colors.gray700 }}>{trip.route.source} · {trip.route.pickupPoint || "Origin"}</Text>{stops.map((stop, index) => <Text key={`${index}-${stop.name}`} style={{ color: colors.gray700 }}>• {stop.city}{stop.name ? ` · ${stop.name}` : ""}{stop.time ? ` · ${stop.time}` : ""}</Text>)}<Text style={{ color: colors.gray700 }}>{trip.route.destination} · {trip.route.dropPoint || "Destination"}</Text></Card>
    <Card style={{ gap: 6 }}><Text style={{ color: colors.gray950, fontWeight: "800" }}>Bookings and seats</Text><Text style={{ color: colors.gray700 }}>Bookings: {trip.bookingCount}</Text><Text style={{ color: colors.gray700 }}>Booked seats: {trip.bookedSeatCount} / {trip.totalSeatCount}</Text></Card>
    {!historyMode ? <Card style={{ gap: 8 }}><Text style={{ color: colors.gray950, fontWeight: "800" }}>Ticket checking</Text><Text style={{ color: colors.gray700 }}>{checking === "before" && window ? `Ticket checking opens at ${formatCheckingTime(window.opensAt)}` : checking === "open" && window ? `Ticket checking is open - closes at ${formatCheckingTime(window.closesAt)}` : "Ticket checking is closed"}</Text>{checking === "open" ? <Button title="Open ticket scanner" onPress={() => router.push("/conductor/scan")} /> : null}</Card> : null}
  </Screen>;
}

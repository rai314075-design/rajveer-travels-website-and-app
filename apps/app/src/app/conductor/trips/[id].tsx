import { useEffect, useMemo, useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { Text } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { Card, Field, Heading, Notice, Screen, Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { colors } from "@/lib/theme";

type Trip = {
  id: string;
  departureTime: string;
  bus: { busNumber: string };
  route: { source: string; destination: string; pickupPoint: string | null; dropPoint: string | null };
};
type Booking = {
  bookingId: string;
  ticketCode: string;
  passengerName: string;
  phone: string | null;
  seats: { seatNumber: string; seatType?: string; amount?: number }[];
  amountPaid: number;
  status: string;
  boardingStatus: string;
};
type Response = { trip: Trip; bookings: Booking[] };

export default function ConductorTripBookingsScreen() {
  const { id, date } = useLocalSearchParams<{ id: string; date?: string }>();
  const { ready, user } = useAuth();
  useEffect(() => {
    if (ready && (!user || user.role !== "CONDUCTOR")) {
      router.replace(user ? "/(tabs)" : "/login");
    }
  }, [ready, user]);
  const [search, setSearch] = useState("");
  const query = useQuery({
    queryKey: ["conductor-trip-bookings", id, date],
    queryFn: () => api<Response>(`/api/conductor/trips/${encodeURIComponent(id)}/bookings?date=${encodeURIComponent(date || new Date().toISOString().slice(0, 10))}`),
    enabled: ready && user?.role === "CONDUCTOR" && Boolean(id),
  });
  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (query.data?.bookings ?? []).filter((booking) =>
      !term ||
      booking.passengerName.toLowerCase().includes(term) ||
      (booking.phone || "").toLowerCase().includes(term) ||
      booking.bookingId.toLowerCase().includes(term) ||
      booking.ticketCode.toLowerCase().includes(term)
    );
  }, [query.data?.bookings, search]);

  if (!ready || query.isLoading) return <Spinner />;
  if (user?.role !== "CONDUCTOR") return <Screen><Notice tone="warn">Conductor access required.</Notice></Screen>;
  if (query.isError || !query.data) return <Screen><Notice tone="error">{query.error instanceof Error ? query.error.message : "Could not load passengers."}</Notice></Screen>;
  return (
    <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      <Heading>{query.data.trip.bus.busNumber} · {query.data.trip.route.source} → {query.data.trip.route.destination}</Heading>
      <Text style={{ color: colors.gray600 }}>{formatDateTime(query.data.trip.departureTime)} · Pickup {query.data.trip.route.pickupPoint || query.data.trip.route.source} · Drop {query.data.trip.route.dropPoint || query.data.trip.route.destination}</Text>
      <Field label="Search by name, phone, booking ID" value={search} onChangeText={setSearch} autoCapitalize="none" />
      {filtered.map((booking) => (
        <Card key={booking.bookingId} style={{ gap: 6 }}>
          <Text style={{ color: colors.gray950, fontWeight: "700" }}>{booking.passengerName}</Text>
          <Text style={{ color: colors.gray600 }}>{booking.phone || "No phone"} · {booking.seats.map((seat) => `${seat.seatNumber}${seat.seatType ? ` (${seat.seatType})` : ""}`).join(", ")}</Text>
          <Text style={{ color: colors.gray500, fontSize: 12 }}>Booking {booking.bookingId} · {booking.ticketCode}</Text>
          <Text style={{ color: booking.boardingStatus === "Boarded" ? colors.green700 : colors.yellow800, fontWeight: "600" }}>{booking.boardingStatus}</Text>
        </Card>
      ))}
      {filtered.length === 0 ? <Notice tone="info">No passengers match this search.</Notice> : null}
    </Screen>
  );
}

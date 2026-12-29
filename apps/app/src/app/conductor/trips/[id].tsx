import { useEffect, useState } from "react";
import { Alert, Text } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Button, Card, Field, Heading, Notice, Screen, Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { hasConductorAccess, useAuth } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { colors } from "@/lib/theme";
type Passenger = { bookingId: string; ticketCode: string; passengerName: string; phone: string | null; email: string | null; seatNumber: string; pickupPoint: string; pickupDistanceKm: number; dropPoint: string; farePaid: number; boarded: boolean; boardedAt: string | null; trip: { id: string; departureTime: string; bus: { busNumber: string }; route: { source: string; destination: string } } };
type Response = { rows: Passenger[]; page: number; pageSize: number; totalRows: number; totalPages: number };
export default function ConductorTripBookingsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { ready, user } = useAuth();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [boarded, setBoarded] = useState<"all" | "boarded" | "not_boarded">("all");
  const [busyKey, setBusyKey] = useState("");
  const [actionError, setActionError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => { if (ready && !hasConductorAccess(user?.role)) router.replace(user ? "/(tabs)" : "/login"); }, [ready, user]);
  const query = useQuery({
    queryKey: ["todays-passengers", "conductor", id, search, page, boarded],
    queryFn: () => api<Response>("/api/conductor/todays-passengers?tripId=" + encodeURIComponent(id) + "&search=" + encodeURIComponent(search) + "&page=" + page + "&pageSize=50&boarded=" + boarded),
    enabled: ready && hasConductorAccess(user?.role) && Boolean(id),
    refetchInterval: 30_000,
  });
  async function submitBoarding(row: Passenger, undo: boolean) {
    const key = row.bookingId + ":" + row.seatNumber;
    setBusyKey(key); setActionError("");
    try {
      await api(undo ? "/api/conductor/board/undo" : "/api/conductor/board", { method: "POST", body: undo ? { bookingId: row.bookingId, seatNumber: row.seatNumber } : { bookingId: row.bookingId, seatNumber: row.seatNumber, stopDistanceKm: row.pickupDistanceKm } });
      await query.refetch();
    } catch (cause) { setActionError(cause instanceof Error ? cause.message : "Could not update boarding."); }
    finally { setBusyKey(""); }
  }
  if (!ready || query.isLoading) return <Spinner />;
  if (!hasConductorAccess(user?.role)) return <Screen><Notice tone="warn">Conductor access required.</Notice></Screen>;
  if (query.isError || !query.data) return <Screen><Notice tone="error">{query.error instanceof Error ? query.error.message : "Could not load passengers."}</Notice></Screen>;
  const first = query.data.rows[0];
  return <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
    <Heading>{first ? first.trip.bus.busNumber + " · " + first.trip.route.source + " → " + first.trip.route.destination : "Trip passengers"}</Heading>
    {first ? <Text style={{ color: colors.gray600 }}>{formatDateTime(first.trip.departureTime)}</Text> : null}
    <Field label="Search passenger, seat or ticket" value={search} onChangeText={(value) => { setSearch(value); setPage(1); }} autoCapitalize="none" />
    <Text style={{ color: colors.gray700 }} onPress={() => { setBoarded((value) => value === "all" ? "not_boarded" : value === "not_boarded" ? "boarded" : "all"); setPage(1); }}>Boarding filter: {boarded.replace("_", " ")} (tap to change)</Text>
    {actionError ? <Notice tone="error">{actionError}</Notice> : null}
    {query.data.rows.map((row) => {
      const key = row.bookingId + ":" + row.seatNumber;
      const withinUndoWindow = row.boardedAt && now - new Date(row.boardedAt).getTime() <= 5 * 60_000;
      return <Card key={key} style={{ gap: 7 }}>
        <Text style={{ color: colors.gray950, fontWeight: "700" }}>{row.passengerName} · Seat {row.seatNumber}</Text>
        <Text style={{ color: colors.gray600 }}>{row.phone || "No phone"} · {row.pickupPoint} → {row.dropPoint}</Text>
        <Text style={{ color: colors.gray500, fontSize: 12 }}>Ticket {row.ticketCode} · ₹{row.farePaid}</Text>
        <Text style={{ color: row.boarded ? colors.green700 : colors.yellow800, fontWeight: "600" }}>{row.boarded ? "Boarded" + (row.boardedAt ? " · " + formatDateTime(row.boardedAt) : "") : "Not boarded"}</Text>
        {row.boarded && withinUndoWindow ? <Button title="Undo boarding (5 min)" variant="outline" loading={busyKey === key} onPress={() => Alert.alert("Undo boarding?", "Undo boarding for seat " + row.seatNumber + "?", [{ text: "Keep boarded", style: "cancel" }, { text: "Undo", style: "destructive", onPress: () => void submitBoarding(row, true) }])} /> : null}
        {!row.boarded ? <Button title="Mark seat boarded" loading={busyKey === key} onPress={() => Alert.alert("Mark seat boarded?", "Mark seat " + row.seatNumber + " as boarded?", [{ text: "Cancel", style: "cancel" }, { text: "Board", onPress: () => void submitBoarding(row, false) }])} /> : null}
      </Card>;
    })}
    {query.data.totalRows === 0 ? <Notice tone="info">No passengers match this search.</Notice> : null}
    <Text style={{ color: colors.gray600, textAlign: "center" }}>{query.data.totalRows} passenger rows · page {page} of {Math.max(1, query.data.totalPages)}</Text>
    <Button title="Previous page" variant="outline" disabled={page <= 1} onPress={() => setPage((value) => Math.max(1, value - 1))} />
    <Button title="Next page" variant="outline" disabled={page >= query.data.totalPages} onPress={() => setPage((value) => value + 1)} />
  </Screen>;
}

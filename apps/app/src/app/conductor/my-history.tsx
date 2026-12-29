import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Badge, Button, Card, Heading, Notice, Screen, Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { colors } from "@/lib/theme";
import { hasConductorAccess, useAuth } from "@/lib/auth";

type Range = "today" | "week" | "month" | "year" | "lifetime";
type Summary = { range: Range; tripsHandled: number; busesHandled: number; ticketsChecked: number; seatsBoarded: number; breakdown: { bucket: string; count: number }[] };
type Trip = { id: string; departureTime: string; busNumber: string; source: string; destination: string; ticketsChecked: number };
type Page = { trips: Trip[]; nextCursor: string | null };
const ranges: { key: Range; label: string }[] = [{ key: "today", label: "Today" }, { key: "week", label: "This week" }, { key: "month", label: "This month" }, { key: "year", label: "This year" }, { key: "lifetime", label: "Lifetime" }];

function validRange(value?: string): value is Range { return ranges.some((range) => range.key === value); }
function dateLabel(value: string, range: Range) { return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", ...(range === "year" || range === "lifetime" ? { month: "short", year: "numeric" } : { day: "numeric", month: "short" }) }).format(new Date(value)); }
function departureLabel(value: string) { return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", hour: "2-digit", minute: "2-digit" }).format(new Date(value)); }

export default function MyHistoryScreen() {
  const params = useLocalSearchParams<{ range?: string }>();
  const { user, ready } = useAuth();
  const range: Range = validRange(params.range) ? params.range : "month";
  const [extra, setExtra] = useState<{ range: Range; baseCursor: string | null; trips: Trip[]; cursor: string | null; error: string }>({
    range,
    baseCursor: null,
    trips: [],
    cursor: null,
    error: "",
  });
  const [loadingMore, setLoadingMore] = useState(false);
  const summary = useQuery({ queryKey: ["conductor-history-summary", range], queryFn: () => api<Summary>(`/api/conductor/history/summary?range=${range}`), enabled: ready && user?.role === "CONDUCTOR" });
  const page = useQuery({ queryKey: ["conductor-history-trips", range], queryFn: () => api<Page>(`/api/conductor/history/trips?range=${range}`), enabled: ready && user?.role === "CONDUCTOR" });
  useEffect(() => { if (ready && !validRange(params.range)) router.replace("/conductor/my-history?range=month"); }, [ready, params.range]);
  useEffect(() => { if (ready && !hasConductorAccess(user?.role)) router.replace(user ? "/(tabs)" : "/login"); }, [ready, user]);

  const baseCursor = page.data?.nextCursor ?? null;
  const usingExtra = extra.range === range && extra.baseCursor === baseCursor;
  const trips = usingExtra ? [...(page.data?.trips ?? []), ...extra.trips] : (page.data?.trips ?? []);
  const cursor = usingExtra ? extra.cursor : baseCursor;
  const moreError = usingExtra ? extra.error : "";

  async function loadMore() {
    if (!cursor) return;
    setLoadingMore(true);
    setExtra((current) => ({
      range,
      baseCursor,
      trips: current.range === range && current.baseCursor === baseCursor ? current.trips : [],
      cursor,
      error: "",
    }));
    try {
      const result = await api<Page>(`/api/conductor/history/trips?range=${range}&cursor=${encodeURIComponent(cursor)}`);
      setExtra((current) => ({
        range,
        baseCursor,
        trips: [...(current.range === range && current.baseCursor === baseCursor ? current.trips : []), ...result.trips],
        cursor: result.nextCursor,
        error: "",
      }));
    } catch (error) {
      setExtra((current) => ({
        range,
        baseCursor,
        trips: current.range === range && current.baseCursor === baseCursor ? current.trips : [],
        cursor,
        error: error instanceof Error ? error.message : "Could not load more trips.",
      }));
    } finally {
      setLoadingMore(false);
    }
  }

  if (!ready || summary.isLoading || page.isLoading) return <Spinner />;
  if (user?.role !== "CONDUCTOR") return <Screen><Notice tone="warn">Conductor access required.</Notice></Screen>;
  return <Screen refreshing={summary.isRefetching || page.isRefetching} onRefresh={() => { void summary.refetch(); void page.refetch(); }}>
    <Heading>My History</Heading>
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{ranges.map((item) => <Pressable key={item.key} onPress={() => router.push(`/conductor/my-history?range=${item.key}`)} accessibilityRole="button" accessibilityState={{ selected: range === item.key }} style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 12, borderRadius: 22, borderWidth: 1, borderColor: range === item.key ? colors.brand700 : colors.gray300, backgroundColor: range === item.key ? colors.brand700 : colors.white }}><Text style={{ color: range === item.key ? colors.white : colors.gray700, fontWeight: "600" }}>{item.label}</Text></Pressable>)}</View>
    {summary.isError ? <Notice tone="error">{summary.error instanceof Error ? summary.error.message : "Could not load history."}</Notice> : null}
    {page.isError ? <Notice tone="error">{page.error instanceof Error ? page.error.message : "Could not load history."}</Notice> : null}
    {summary.data ? <>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
        {[ ["Trips handled", summary.data.tripsHandled], ["Different buses", summary.data.busesHandled], ["Tickets checked", summary.data.ticketsChecked], ["Seats boarded", summary.data.seatsBoarded] ].map(([label, count]) => <Card key={label} style={{ flexGrow: 1, flexBasis: 130 }}><Text style={{ color: colors.gray600, fontSize: 13 }}>{label}</Text><Text style={{ color: colors.gray950, fontSize: 24, fontWeight: "800" }}>{count}</Text></Card>)}
      </View>
      {range !== "today" && summary.data.breakdown.length > 0 ? <Card><Text style={{ color: colors.gray950, fontWeight: "800" }}>Trips by {range === "year" || range === "lifetime" ? "month" : "day"}</Text>{summary.data.breakdown.map((item) => <View key={item.bucket} style={{ flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 5 }}><Text style={{ color: colors.gray700 }}>{dateLabel(item.bucket, range)}</Text><Badge label={String(item.count)} tone="brand" /></View>)}</Card> : null}
    </> : null}
    <Heading style={{ fontSize: 20 }}>Trips</Heading>
    {trips.map((trip) => <Pressable key={trip.id} onPress={() => router.push(`/conductor/my-trips/${encodeURIComponent(trip.id)}?history=1&range=${range}`)}><Card style={{ gap: 7 }}><View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 8 }}><Text style={{ flex: 1, color: colors.gray950, fontWeight: "700" }}>{trip.source} → {trip.destination}</Text><Badge label={`Bus ${trip.busNumber}`} tone="brand" /></View><Text style={{ color: colors.gray600 }}>{departureLabel(trip.departureTime)}</Text><Text style={{ color: colors.gray600 }}>Tickets checked: {trip.ticketsChecked}</Text></Card></Pressable>)}
    {summary.data?.tripsHandled === 0 && trips.length === 0 ? <Notice tone="info">No trips handled in this period</Notice> : null}
    {moreError ? <Notice tone="error">{moreError}</Notice> : null}
    {cursor ? <Button title="Load more" loading={loadingMore} onPress={() => void loadMore()} variant="outline" /> : null}
  </Screen>;
}

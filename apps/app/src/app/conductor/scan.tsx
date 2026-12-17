import { useRef, useState } from "react";
import { router } from "expo-router";
import { CameraView, useCameraPermissions } from "expo-camera";
import { Text, View } from "react-native";
import { Button, Card, Field, Heading, Notice, Screen } from "@/components/ui";
import { api } from "@/lib/api";
import { formatINR, formatDateTime } from "@/lib/format";
import { colors } from "@/lib/theme";
import { hasConductorAccess, useAuth } from "@/lib/auth";

type ScanResult = {
  valid: boolean;
  reason?: string;
  bookingId?: string;
  customerName?: string;
  phone?: string | null;
  busNumber?: string;
  route?: { source: string; destination: string };
  travelDate?: string;
  departureTime?: string;
  seats?: string[];
  boardedSeatNumbers?: string[];
  remainingSeatNumbers?: string[];
  seatTypes?: { seatNumber: string; type: string }[];
  amountPaid?: number;
  paymentStatus?: string;
  boardedAt?: string;
  pickup?: { name?: string; city?: string; distanceFromStartKm?: number };
  drop?: { name?: string; city?: string; distanceFromStartKm?: number };
};

export default function ConductorScanScreen() {
  const { ready, user } = useAuth();
  const [permission, requestPermission] = useCameraPermissions();
  const [manualToken, setManualToken] = useState("");
  const [stopDistanceKm, setStopDistanceKm] = useState("");
  const [result, setResult] = useState<ScanResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const scanLock = useRef(false);

  if (ready && !hasConductorAccess(user?.role)) {
    return (
      <Screen>
        <Heading>Conductor access required</Heading>
        <Button title={user ? "Back to home" : "Sign in"} onPress={() => router.replace(user ? "/(tabs)" : "/login")} />
      </Screen>
    );
  }

  async function checkTicket(token: string) {
    if (scanLock.current || !token.trim()) return;
    const stopKm = Number(stopDistanceKm);
    if (!stopDistanceKm.trim() || !Number.isFinite(stopKm) || stopKm < 0) { setError("Enter this stop's distance from the route start before scanning."); return; }
    scanLock.current = true;
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const data = await api<ScanResult>("/api/conductor/scan", { method: "POST", body: { token: token.trim(), stopDistanceKm: stopKm } });
      setResult(data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not check the ticket.");
    } finally {
      setBusy(false);
      scanLock.current = false;
    }
  }

  async function markBoarded() {
    if (!result?.bookingId) return;
    setBusy(true);
    setError("");
    try {
      const data = await api<{ boardedAt: string; boardedSeatNumbers: string[]; remainingSeatNumbers: string[] }>("/api/conductor/board", { method: "POST", body: { bookingId: result.bookingId, stopDistanceKm: Number(stopDistanceKm) } });
      setResult({ ...result, boardedAt: data.remainingSeatNumbers.length ? undefined : data.boardedAt, boardedSeatNumbers: data.boardedSeatNumbers, remainingSeatNumbers: data.remainingSeatNumbers });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not mark as boarded.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Heading>Scan ticket</Heading>
      <Notice tone="info">Scan the signed QR from the passenger ticket. The server verifies payment, date, and boarding status.</Notice>
      <Field label="Current stop distance from route start (km)" value={stopDistanceKm} onChangeText={setStopDistanceKm} keyboardType="decimal-pad" />
      <Card style={{ padding: 0, overflow: "hidden" }}>
        {permission?.granted ? (
          <View style={{ height: 300, backgroundColor: colors.gray950 }}>
            <CameraView
              style={{ flex: 1 }}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
              onBarcodeScanned={result || busy ? undefined : ({ data }) => void checkTicket(data)}
              onMountError={(event) => setError(`Camera could not start: ${event.message}`)}
            />
          </View>
        ) : (
          <View style={{ padding: 18, gap: 12 }}>
            <Text style={{ color: colors.gray700 }}>Allow camera access to scan tickets.</Text>
            <Button title="Allow camera" onPress={() => void requestPermission()} />
          </View>
        )}
      </Card>
      <Card style={{ gap: 12 }}>
        <Heading style={{ fontSize: 18 }}>Manual fallback</Heading>
        <Field label="Booking ID or ticket code" value={manualToken} onChangeText={setManualToken} autoCapitalize="characters" />
        <Button title={busy ? "Checking..." : "Check ticket"} loading={busy} disabled={!manualToken.trim()} onPress={() => void checkTicket(manualToken)} />
      </Card>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {result ? (
        <Card style={{ gap: 10, borderColor: result.valid ? colors.green200 : colors.red200 }}>
          <Text style={{ textAlign: "center", fontSize: 28, fontWeight: "900", color: result.valid ? colors.green700 : colors.red700 }}>{result.valid ? "VALID" : "INVALID"}</Text>
          {result.valid ? <>
            <Text style={{ textAlign: "center", color: colors.green700 }}>{result.remainingSeatNumbers?.length === 0 ? "All seats already used" : result.boardedSeatNumbers?.length ? "Partially boarded" : "Ready for boarding"}</Text>
            <Text style={{ color: colors.gray700 }}>Passenger: {result.customerName}</Text>
            <Text style={{ color: colors.gray700 }}>Phone: {result.phone || "—"}</Text>
            <Text style={{ color: colors.gray700 }}>Bus: {result.busNumber} · {result.route?.source} → {result.route?.destination}</Text>
            <Text style={{ color: colors.gray700 }}>Date/time: {result.travelDate ? new Date(result.travelDate).toLocaleDateString() : "—"} · {result.departureTime ? formatDateTime(result.departureTime) : "—"}</Text>
            <Text style={{ color: colors.gray700 }}>Seats: {result.seats?.map((seat) => `${seat} (${result.seatTypes?.find((item) => item.seatNumber === seat)?.type ?? "Seat"})`).join(", ")}</Text>
            <Text style={{ color: colors.gray700 }}>Boarding: {result.pickup?.name || "Route start"} · Drop: {result.drop?.name || "Route end"}</Text>
            <Text style={{ color: colors.gray700 }}>Already used seats: {result.boardedSeatNumbers?.join(", ") || "None"} · Remaining: {result.remainingSeatNumbers?.join(", ") || "None"}</Text>
            <Text style={{ color: colors.gray700 }}>Paid: {formatINR(result.amountPaid ?? 0)} · {result.paymentStatus}</Text>
            {!!result.remainingSeatNumbers?.length ? <Button title="Mark remaining seats boarded" loading={busy} onPress={() => void markBoarded()} /> : null}
          </> : <Text style={{ textAlign: "center", color: colors.red700 }}>{result.reason}</Text>}
          <Button title="Scan next ticket" variant="outline" onPress={() => { setResult(null); setManualToken(""); scanLock.current = false; }} />
        </Card>
      ) : null}
    </Screen>
  );
}

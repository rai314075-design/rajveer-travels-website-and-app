import { Stack } from "expo-router";
import { colors } from "@/lib/theme";

export default function ConductorLayout() {
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.gray950 },
        headerTintColor: colors.white,
        headerTitleStyle: { fontWeight: "700" },
        contentStyle: { backgroundColor: colors.gray50 },
      }}
    >
      <Stack.Screen name="index" options={{ title: "Conductor dashboard" }} />
      <Stack.Screen name="login" options={{ title: "Conductor sign in" }} />
      <Stack.Screen name="trips/[id]" options={{ title: "Passenger list" }} />
      <Stack.Screen name="scan" options={{ title: "Scan ticket" }} />
    </Stack>
  );
}

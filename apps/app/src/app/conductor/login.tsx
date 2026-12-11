import { useState } from "react";
import { router } from "expo-router";
import { Button, Card, Field, Heading, Notice, Screen } from "@/components/ui";
import { useAuth } from "@/lib/auth";

export default function ConductorLoginScreen() {
  const { signInAsConductor } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    setBusy(true);
    setError("");
    try {
      await signInAsConductor(email, password);
      router.replace("/conductor");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not sign in.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Heading>Conductor sign in</Heading>
      <Card style={{ gap: 14 }}>
        <Notice tone="info">Use the credentials provided by your administrator.</Notice>
        {error ? <Notice tone="error">{error}</Notice> : null}
        <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" editable={!busy} />
        <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" editable={!busy} />
        <Button title="Sign in" loading={busy} disabled={!email.trim() || !password} onPress={() => void submit()} />
      </Card>
    </Screen>
  );
}

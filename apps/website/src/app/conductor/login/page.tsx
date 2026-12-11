"use client";

import { useState } from "react";

export default function ConductorLoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/conductor/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not sign in.");
      window.location.assign("/conductor/dashboard");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not sign in.");
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-[70vh] items-center justify-center px-3 py-8 sm:px-6">
      <form onSubmit={submit} className="w-full max-w-md space-y-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-8">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-600">Rajveer Travels</p>
          <h1 className="mt-2 text-2xl font-bold text-gray-950">Conductor sign in</h1>
          <p className="mt-1 text-sm text-gray-600">Use the credentials provided by your administrator.</p>
        </div>
        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <label className="block text-sm font-medium text-gray-700">Email<input required type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
        <label className="block text-sm font-medium text-gray-700">Password<input required type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
        <button disabled={busy} className="w-full rounded-lg bg-brand-600 px-4 py-3 font-semibold text-white disabled:opacity-50">{busy ? "Signing in..." : "Sign in"}</button>
      </form>
    </main>
  );
}

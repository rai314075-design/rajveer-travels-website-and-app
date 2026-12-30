import * as Sentry from "@sentry/nextjs";
import { validateProductionSecrets } from "@/lib/secrets";
import { logRedactedError } from "@rajveer/shared";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("../sentry.server.config");
    validateProductionSecrets();
    const { ensureConfiguredMainAdmin } = await import("@/lib/ensureMainAdmin");
    try {
      await ensureConfiguredMainAdmin();
    } catch (error) {
      // Admin bootstrapping is a convenience, not a prerequisite for serving
      // the app. A slow database must not prevent Next.js from starting.
      logRedactedError("Main admin bootstrap failed during startup", error);
    }
  }
  if (process.env.NEXT_RUNTIME === "edge") {
    await import("../sentry.edge.config");
  }
}

export const onRequestError = Sentry.captureRequestError;

import * as Sentry from "@sentry/nextjs";
import { ensureConfiguredMainAdmin } from "@/lib/ensureMainAdmin";
import { validateProductionSecrets } from "@/lib/secrets";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("../sentry.server.config");
    validateProductionSecrets();
    await ensureConfiguredMainAdmin();
  }
  if (process.env.NEXT_RUNTIME === "edge") {
    await import("../sentry.edge.config");
  }
}

export const onRequestError = Sentry.captureRequestError;

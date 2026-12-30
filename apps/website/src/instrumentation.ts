import * as Sentry from "@sentry/nextjs";
import { validateProductionSecrets } from "@/lib/secrets";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("../sentry.server.config");
    validateProductionSecrets();
    const { ensureConfiguredMainAdmin } = await import("@/lib/ensureMainAdmin");
    await ensureConfiguredMainAdmin();
  }
  if (process.env.NEXT_RUNTIME === "edge") {
    await import("../sentry.edge.config");
  }
}

export const onRequestError = Sentry.captureRequestError;

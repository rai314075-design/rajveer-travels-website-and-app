import * as Sentry from "@sentry/nextjs";
import { validateProductionSecrets } from "@/lib/secrets";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("../sentry.server.config");
    validateProductionSecrets();
    try {
      const { ensureConfiguredMainAdmin } = await import("@/lib/ensureMainAdmin");
      await ensureConfiguredMainAdmin();
    } catch (error) {
      const errorName = error instanceof Error ? error.name : "UnknownError";
      const errorCode =
        typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
          ? ` (${error.code})`
          : "";
      console.error(`Main admin bootstrap failed during startup; continuing server startup: ${errorName}${errorCode}.`);
    }
  }
  if (process.env.NEXT_RUNTIME === "edge") {
    await import("../sentry.edge.config");
  }
}

export const onRequestError = Sentry.captureRequestError;

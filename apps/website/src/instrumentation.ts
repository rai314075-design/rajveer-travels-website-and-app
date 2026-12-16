import { ensureConfiguredMainAdmin } from "@/lib/ensureMainAdmin";
import { validateProductionSecrets } from "@/lib/secrets";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    validateProductionSecrets();
    await ensureConfiguredMainAdmin();
  }
}

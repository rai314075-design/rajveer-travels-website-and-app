import { ensureConfiguredMainAdmin } from "@/lib/ensureMainAdmin";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") await ensureConfiguredMainAdmin();
}

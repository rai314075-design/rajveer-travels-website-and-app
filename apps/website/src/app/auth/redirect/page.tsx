import { redirect } from "next/navigation";
import { getCustomSession } from "@/lib/session";
import { getHomeRouteForRole } from "@/lib/homeRoute";

export default async function AuthRedirectPage() {
  const user = await getCustomSession();
  if (!user) redirect("/login");
  redirect(getHomeRouteForRole(user.role ?? "USER"));
}

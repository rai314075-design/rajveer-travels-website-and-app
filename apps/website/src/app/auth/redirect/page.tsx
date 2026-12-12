import { redirect } from "next/navigation";
import { getCustomSession } from "@/lib/session";

export default async function AuthRedirectPage() {
  const user = await getCustomSession();
  if (!user) redirect("/login");
  if (user.role === "ADMIN" || user.role === "SUPER_ADMIN") redirect("/admin");
  if (user.role === "CONDUCTOR") redirect("/conductor/dashboard");
  redirect("/");
}

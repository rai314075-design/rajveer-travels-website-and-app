import { redirect } from "next/navigation";

export default function SettingsPage() {
  redirect("/trips?tab=bookings");
}

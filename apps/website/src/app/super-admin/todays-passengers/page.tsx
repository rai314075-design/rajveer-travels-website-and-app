import PassengerList from "@/components/admin/PassengerList";

export const dynamic = "force-dynamic";

export default function TodaysPassengersPage() {
  return <PassengerList endpoint="/api/super-admin/todays-passengers" canExport />;
}

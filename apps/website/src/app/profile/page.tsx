import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCustomSession } from "@/lib/session";
import { safeReturnTo } from "@/lib/safeReturnTo";
import ProfileView from "./ProfileView";

export default async function ProfilePage({ searchParams }: { searchParams?: { verification?: string; returnTo?: string } }) {
  const requestedReturnTo = searchParams?.verification === "phone" ? safeReturnTo(searchParams.returnTo) : "/";
  const bookingReturnTo = requestedReturnTo.startsWith("/trip/") ? requestedReturnTo : undefined;
  const sessionUser = await getCustomSession();
  if (!sessionUser) {
    const profileReturn = bookingReturnTo ? `/profile?verification=phone&returnTo=${encodeURIComponent(bookingReturnTo)}` : "/profile";
    redirect(`/login?message=login_required&returnTo=${encodeURIComponent(profileReturn)}`);
  }

  const user = await prisma.user.findUnique({
    where: { id: sessionUser.id },
    select: {
      name: true,
      email: true,
      phone: true,
      phoneVerified: true,
      emailVerified: true,
      address: true,
      language: true,
      role: true,
      createdAt: true,
      _count: { select: { bookings: true } },
    },
  });

  if (!user) redirect("/");
  if (bookingReturnTo && user.phoneVerified) redirect(bookingReturnTo);

  return (
    <ProfileView
      user={{
        name: user.name,
        email: user.email,
        phone: user.phone,
        address: user.address,
        language: user.language,
        phoneVerified: user.phoneVerified,
        emailVerified: user.emailVerified,
        createdAt: user.createdAt.toISOString(),
        bookingCount: user._count.bookings,
      }}
      bookingVerification={Boolean(bookingReturnTo)}
      bookingReturnTo={bookingReturnTo}
    />
  );
}

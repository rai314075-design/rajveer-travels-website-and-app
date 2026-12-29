import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { logRedactedError } from "@rajveer/shared";
import { prisma } from "@/lib/prisma";
import { profileUpdateLimiter, RateLimiter } from "@/lib/rate-limiter";
import { getCustomSession } from "@/lib/session";

export const dynamic = "force-dynamic";

const profileSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(120),
  phone: z.string().trim().max(30).default(""),
  address: z.string().trim().max(500),
  language: z.enum(["ENGLISH", "HINDI"]).default("ENGLISH"),
});

export async function PATCH(req: NextRequest) {
  const sessionUser = await getCustomSession();
  if (!sessionUser) return NextResponse.json({ error: "Not logged in" }, { status: 401 });
  const rate = await profileUpdateLimiter.limit(sessionUser.id);
  if (!rate.success) return RateLimiter.createRateLimitResponse(rate);

  const parsed = profileSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid profile details" }, { status: 400 });

  try {
    const currentUser = await prisma.user.findUnique({ where: { id: sessionUser.id }, select: { phone: true, phoneVerified: true } });
    if (!currentUser) return NextResponse.json({ error: "Profile not found" }, { status: 404 });
    const phone = parsed.data.phone.trim().replace(/[^\d+]/g, "");

    // Phone changes must go through /api/profile/phone/send + /verify so the
    // new number itself is proven with OTP before it is saved.
    const phoneChanged = phone !== (currentUser.phone ?? "");
    if (phoneChanged) {
      return NextResponse.json({ error: "Verify the new phone number with OTP before saving" }, { status: 400 });
    }

    const user = await prisma.user.update({
      where: { id: sessionUser.id },
      data: {
        name: parsed.data.name.trim(),
        address: parsed.data.address || null,
        language: parsed.data.language,
      },
      select: { phone: true, address: true, language: true, name: true },
    });

    return NextResponse.json(user);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "This phone number already exists. Try another phone number." }, { status: 409 });
    }
    logRedactedError("Unable to update profile", error);
    return NextResponse.json({ error: "Could not update profile." }, { status: 500 });
  }
}

export async function GET() {
  const sessionUser = await getCustomSession();
  if (!sessionUser) return NextResponse.json({ error: "Not logged in" }, { status: 401 });
  const user = await prisma.user.findUnique({ where: { id: sessionUser.id }, select: { language: true } });
  return NextResponse.json({ language: user?.language || "ENGLISH" });
}

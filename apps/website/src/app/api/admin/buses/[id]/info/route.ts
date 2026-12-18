import { NextRequest, NextResponse } from "next/server";
import {
  OperatorInformationUpdateSchema,
} from "@rajveer/shared";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";
import { adminLimiter, RateLimiter } from "@/lib/rate-limiter";
import { ownedBusWhere } from "@/lib/ownership";
import { isValidRecordId } from "@/lib/recordId";
import { BusImageSchema, normalizeBusImageGallery } from "@rajveer/shared";
import { z } from "zod";

export const dynamic = "force-dynamic";

const phonePattern = /^\+?[0-9][0-9\s()-]{6,28}[0-9]$/;
const imageGallerySchema = z.array(BusImageSchema).max(10).superRefine((images, context) => {
  const coverCount = images.filter((image) => image.isCover).length;
  if (images.length && coverCount !== 1) context.addIssue({ code: "custom", message: "Choose exactly one cover photo." });
});
const busInfoSchema = OperatorInformationUpdateSchema.extend({
  registrationNumber: z.string().trim().max(40).nullable().optional(),
  images: z.array(z.string().url().max(2048)).max(10).optional(),
  imageGallery: imageGallerySchema.optional(),
  cancellationPolicy: z.string().trim().max(2000).nullable().optional(),
  luggagePolicy: z.string().trim().max(2000).nullable().optional(),
  boardingInstructions: z.string().trim().max(2000).nullable().optional(),
});

export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requireAdmin(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid bus ID" }, { status: 400 });
  const bus = await prisma.bus.findFirst({
    where: { id: params.id, ...ownedBusWhere(guard.user) },
    select: {
      id: true,
      busNumber: true,
      operator: true,
      ownerPhone: true,
      registrationNumber: true,
      images: true,
      imageMetadata: true,
      cancellationPolicy: true,
      luggagePolicy: true,
      boardingInstructions: true,
      type: true,
      amenities: true,
      hasWifi: true,
      hasChargingPoints: true,
      operatorInformation: { select: { supportPhone: true, emergencyPhone: true } },
    },
  });
  if (!bus) return NextResponse.json({ error: "Bus not found" }, { status: 404 });

  return NextResponse.json({
    busId: bus.id,
    busNumber: bus.busNumber,
    operator: bus.operator,
    ownerPhone: bus.ownerPhone,
    registrationNumber: bus.registrationNumber,
    images: bus.images,
    imageGallery: normalizeBusImageGallery(bus.images, bus.imageMetadata),
    cancellationPolicy: bus.cancellationPolicy,
    luggagePolicy: bus.luggagePolicy,
    boardingInstructions: bus.boardingInstructions,
    type: bus.type,
    amenities: bus.amenities,
    hasWifi: bus.hasWifi,
    hasChargingPoints: bus.hasChargingPoints,
    supportPhone: bus.operatorInformation?.supportPhone ?? null,
    emergencyPhone: bus.operatorInformation?.emergencyPhone ?? null,
  }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requireAdmin(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid bus ID" }, { status: 400 });
  const rateResult = await adminLimiter.limit(guard.user.id);
  if (!rateResult.success) return RateLimiter.createRateLimitResponse(rateResult);

  const parsed = busInfoSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  if (parsed.data.imageGallery?.some((image) => image.publicId !== null && (!image.publicId.startsWith("rajveer-travels/buses/") || !image.url.startsWith("https://res.cloudinary.com/")))) {
    return NextResponse.json({ error: "Uploaded photos must use secure Cloudinary URLs from the bus photo folder." }, { status: 400 });
  }

  const operatorName = parsed.data.operatorName.trim();
  const ownerPhone = parsed.data.ownerPhone?.trim() || null;
  const supportPhone = parsed.data.supportPhone?.trim() || null;
  const emergencyPhone = parsed.data.emergencyPhone?.trim() || null;
  const registrationNumber = parsed.data.registrationNumber?.trim() || null;
  const nextGallery = parsed.data.imageGallery ?? (parsed.data.images
    ? normalizeBusImageGallery(parsed.data.images, null)
    : undefined);
  if ([ownerPhone, supportPhone, emergencyPhone].some((phone) => phone !== null && !phonePattern.test(phone))) {
    return NextResponse.json({ error: "Enter a valid contact number, including the country code when applicable." }, { status: 400 });
  }

  const bus = await prisma.bus.findFirst({ where: { id: params.id, ...ownedBusWhere(guard.user) }, select: { id: true } });
  if (!bus) return NextResponse.json({ error: "Bus not found" }, { status: 404 });
  if (registrationNumber) {
    const duplicate = await prisma.bus.findFirst({ where: { registrationNumber, id: { not: bus.id } }, select: { id: true } });
    if (duplicate) return NextResponse.json({ error: "That registration number is already assigned to another bus." }, { status: 409 });
  }

  const result = await prisma.$transaction(async (tx) => {
    const operatorInformation = await tx.operatorInformation.upsert({
      where: { busId: bus.id },
      create: { busId: bus.id, supportPhone, emergencyPhone },
      update: { supportPhone, emergencyPhone },
      select: { supportPhone: true, emergencyPhone: true },
    });
    const updatedBus = await tx.bus.update({
      where: { id: bus.id },
      data: {
        operator: operatorName,
        ownerPhone,
        registrationNumber,
        ...(nextGallery ? { images: nextGallery.map((image) => image.url), imageMetadata: nextGallery } : {}),
        cancellationPolicy: parsed.data.cancellationPolicy?.trim() || null,
        luggagePolicy: parsed.data.luggagePolicy?.trim() || null,
        boardingInstructions: parsed.data.boardingInstructions?.trim() || null,
        hasWifi: parsed.data.hasWifi,
        hasChargingPoints: parsed.data.hasChargingPoints,
      },
      select: { id: true, busNumber: true, operator: true, ownerPhone: true, registrationNumber: true, images: true, imageMetadata: true, cancellationPolicy: true, luggagePolicy: true, boardingInstructions: true, hasWifi: true, hasChargingPoints: true },
    });
    return { ...updatedBus, ...operatorInformation };
  });

  const { imageMetadata, ...busFields } = result;
  const response = NextResponse.json({ ...busFields, imageGallery: normalizeBusImageGallery(result.images, imageMetadata) }, { headers: { "Cache-Control": "private, no-store" } });
  Object.entries(rateResult.headers).forEach(([key, value]) => response.headers.set(key, value));
  return response;
}

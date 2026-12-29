import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { v2 as cloudinary, type UploadApiResponse } from "cloudinary";
import { requireAdmin } from "@/lib/requireAdmin";
import { ownedBusWhere } from "@/lib/ownership";
import { isValidRecordId } from "@/lib/recordId";
import { adminLimiter, RateLimiter } from "@/lib/rate-limiter";
import { prisma } from "@/lib/prisma";
import { logRedactedError } from "@rajveer/shared";

export const dynamic = "force-dynamic";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_IMAGES = 10;
const mimeExtensions = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);

function hasExpectedSignature(bytes: Buffer, extension: string) {
  if (extension === "jpg") return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (extension === "png") return bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  return extension === "webp" && bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
}

export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requireAdmin(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid bus ID" }, { status: 400 });

  const rateResult = await adminLimiter.limit(guard.user.id);
  if (!rateResult.success) return RateLimiter.createRateLimitResponse(rateResult);

  const bus = await prisma.bus.findFirst({ where: { id: params.id, ...ownedBusWhere(guard.user) }, select: { id: true, images: true } });
  if (!bus) return NextResponse.json({ error: "Bus not found" }, { status: 404 });
  if (bus.images.length >= MAX_IMAGES) return NextResponse.json({ error: `A bus can have up to ${MAX_IMAGES} photos.` }, { status: 400 });

  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret) {
    return NextResponse.json({ error: "Photo uploads are not configured yet." }, { status: 503 });
  }

  const formData = await request.formData().catch(() => null);
  const file = formData?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose an image to upload." }, { status: 400 });
  if (file.size < 1 || file.size > MAX_IMAGE_BYTES) {
    return NextResponse.json({ error: "Each image must be smaller than 5 MB." }, { status: 400 });
  }
  const extension = mimeExtensions.get(file.type.toLowerCase());
  if (!extension) return NextResponse.json({ error: "Only JPG, PNG, and WebP photos are supported." }, { status: 400 });

  const bytes = Buffer.from(await file.arrayBuffer());
  if (!hasExpectedSignature(bytes, extension)) {
    return NextResponse.json({ error: "The selected file is not a valid JPG, PNG, or WebP image." }, { status: 400 });
  }

  cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true });
  try {
    const uploaded = await new Promise<UploadApiResponse>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream({
        resource_type: "image",
        folder: "rajveer-travels/buses",
        public_id: `bus-${bus.id}-${randomUUID()}`,
        allowed_formats: ["jpg", "png", "webp"],
        transformation: [{ width: 1600, height: 1600, crop: "limit", quality: "auto" }],
        overwrite: false,
      }, (error, result) => {
        if (error || !result) reject(error ?? new Error("Upload failed"));
        else resolve(result);
      });
      stream.end(bytes);
    });

    const response = NextResponse.json({ url: uploaded.secure_url, publicId: uploaded.public_id }, { status: 201 });
    Object.entries(rateResult.headers).forEach(([key, value]) => response.headers.set(key, value));
    return response;
  } catch (error) {
    logRedactedError("Cloudinary bus photo upload failed", error);
    return NextResponse.json({ error: "Photo upload failed. Please try again." }, { status: 502 });
  }
}

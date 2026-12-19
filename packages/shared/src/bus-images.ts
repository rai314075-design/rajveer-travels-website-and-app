import { BusImageSchema, type BusImage } from "./api-types";

export function normalizeBusImageGallery(images: string[], metadata: unknown): BusImage[] {
  const parsed = BusImageSchema.array().safeParse(metadata);
  const valid = parsed.success ? parsed.data : [];
  const byUrl = new Map(valid.map((image) => [image.url, image]));
  const gallery = images
    .filter((url) => typeof url === "string" && url.length > 0)
    .slice(0, 10)
    .map((url, index) => byUrl.get(url) ?? {
      url,
      label: "Other" as const,
      isCover: index === 0,
      publicId: null,
    });
  const firstCover = gallery.findIndex((image) => image.isCover);
  if (firstCover > 0) gallery.unshift(...gallery.splice(firstCover, 1));
  if (!gallery.length) return gallery;
  const coverIndex = Math.max(0, gallery.findIndex((image) => image.isCover));
  return gallery.map((image, index) => ({ ...image, isCover: index === coverIndex }));
}

export function cloudinaryImageUrl(url: string, width: number): string {
  if (!url.startsWith("https://res.cloudinary.com/")) return url;
  return url.replace("/image/upload/", `/image/upload/w_${width},q_auto,f_auto/`);
}

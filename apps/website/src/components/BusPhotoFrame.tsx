import { cloudinaryImageUrl } from "@rajveer/shared";

export function BusPhotoFrame({ url, alt, width = 120, aspect = "square", className = "" }: {
  url?: string | null;
  alt: string;
  width?: number;
  aspect?: "video" | "square";
  className?: string;
}) {
  const shape = aspect === "video" ? "aspect-video" : "aspect-square";
  return <div className={`relative ${shape} overflow-hidden rounded-xl bg-gray-100 ${className}`}>
    {url ? <img src={cloudinaryImageUrl(url, width)} alt={alt} loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" /> : <div aria-label="Bus photo unavailable" className="absolute inset-0 flex items-center justify-center text-4xl text-gray-400">🚌</div>}
  </div>;
}

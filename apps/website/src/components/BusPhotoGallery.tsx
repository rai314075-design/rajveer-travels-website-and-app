"use client";

import { useState } from "react";
import { cloudinaryImageUrl, type BusImage } from "@rajveer/shared";
import { BusPhotoFrame } from "@/components/BusPhotoFrame";

export function BusPhotoGallery({ images, busName }: { images: BusImage[]; busName: string }) {
  const gallery = [...images].sort((a, b) => Number(b.isCover) - Number(a.isCover));
  const [selected, setSelected] = useState<number | null>(null);
  if (!gallery.length) return <BusPhotoFrame alt={`${busName} bus`} width={800} aspect="video" className="mb-5 h-[180px] sm:h-64" />;
  const active = selected === null ? null : gallery[selected];

  return <>
    <section aria-label="Bus photo gallery" className="mb-5 max-w-3xl">
      <button type="button" onClick={() => setSelected(0)} className="relative block h-[180px] w-full overflow-hidden rounded-2xl bg-gray-100 text-left sm:h-64" aria-label={`Enlarge ${gallery[0].label} photo`}>
        <img src={cloudinaryImageUrl(gallery[0].url, 800)} alt={`${busName} ${gallery[0].label.toLowerCase()} photo`} className="h-full w-full object-cover" loading="lazy" />
        <span className="absolute bottom-3 left-3 rounded-full bg-black/70 px-3 py-1.5 text-xs font-semibold text-white">{gallery[0].label}{gallery[0].isCover ? " · Cover" : ""}</span>
      </button>
      {gallery.length > 1 && <div className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-6">
        {gallery.slice(1).map((image, index) => <button key={image.publicId ?? image.url} type="button" onClick={() => setSelected(index + 1)} className="relative aspect-video overflow-hidden rounded-lg bg-gray-100" aria-label={`Enlarge ${image.label} photo`}><img src={cloudinaryImageUrl(image.url, 120)} alt={`${busName} ${image.label.toLowerCase()} photo`} className="h-full w-full object-cover" loading="lazy" /></button>)}
      </div>}
    </section>
    {active && <div role="dialog" aria-modal="true" aria-label={`${active.label} bus photo`} className="fixed inset-0 z-[100] flex items-center justify-center bg-black/95 p-4" onClick={() => setSelected(null)}>
      <button type="button" autoFocus aria-label="Close photo" onClick={() => setSelected(null)} className="absolute right-4 top-4 min-h-11 rounded-full bg-white/15 px-4 text-white">Close</button>
      {gallery.length > 1 && <button type="button" aria-label="Previous photo" onClick={(event) => { event.stopPropagation(); setSelected((selected! + gallery.length - 1) % gallery.length); }} className="absolute left-3 z-10 min-h-11 rounded-full bg-white/15 px-4 text-white">‹</button>}
      <figure className="max-h-full max-w-full" onClick={(event) => event.stopPropagation()}>
        <img src={cloudinaryImageUrl(active.url, 800)} alt={`${busName} ${active.label.toLowerCase()} photo`} className="max-h-[82vh] max-w-[90vw] rounded-xl object-contain" loading="lazy" />
        <figcaption className="mt-3 text-center text-sm font-medium text-white">{active.label}{active.isCover ? " · Cover photo" : ""}</figcaption>
      </figure>
      {gallery.length > 1 && <button type="button" aria-label="Next photo" onClick={(event) => { event.stopPropagation(); setSelected((selected! + 1) % gallery.length); }} className="absolute right-3 z-10 min-h-11 rounded-full bg-white/15 px-4 text-white">›</button>}
    </div>}
  </>;
}

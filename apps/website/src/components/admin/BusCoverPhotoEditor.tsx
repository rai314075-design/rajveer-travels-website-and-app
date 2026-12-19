"use client";

import { useEffect, useRef, useState } from "react";
import { cloudinaryImageUrl, type BusImage } from "@rajveer/shared";
import { uploadFile } from "./BusImageUploader";

const allowed = new Set(["image/jpeg", "image/png", "image/webp"]);
const maxBytes = 5 * 1024 * 1024;

export function BusCoverPhotoEditor({ busId, images, onChange, onUploadingChange }: {
  busId: string;
  images: BusImage[];
  onChange: (update: (current: BusImage[]) => BusImage[]) => void;
  onUploadingChange: (uploading: boolean) => void;
}) {
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [cameraAvailable, setCameraAvailable] = useState(false);
  const cameraInput = useRef<HTMLInputElement>(null);
  const cover = images.find((image) => image.isCover) ?? images[0];

  useEffect(() => {
    if (!navigator.mediaDevices?.enumerateDevices || !navigator.mediaDevices.getUserMedia) return;
    let active = true;
    void navigator.mediaDevices.enumerateDevices().then((devices) => { if (active) setCameraAvailable(devices.some((device) => device.kind === "videoinput")); }).catch(() => setCameraAvailable(false));
    return () => { active = false; };
  }, []);

  async function takePhoto() {
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      stream.getTracks().forEach((track) => track.stop());
      cameraInput.current?.click();
    } catch {
      setError("Camera permission was denied or no camera was found. Use Replace to choose a photo.");
    }
  }

  async function replace(file?: File) {
    setError("");
    if (!file) return;
    if (!allowed.has(file.type.toLowerCase())) { setError("Choose a JPG, PNG, or WebP image."); return; }
    if (!file.size || file.size > maxBytes) { setError("The photo must be 5 MB or smaller."); return; }
    onUploadingChange(true);
    setProgress(0);
    try {
      const uploaded = await uploadFile(busId, file, setProgress);
      onChange((current) => [
        ...current.filter((image) => image.url !== cover?.url).map((image) => ({ ...image, isCover: false })),
        { ...uploaded, label: "Other", isCover: true },
      ]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Photo upload failed. Please try again.");
    } finally {
      onUploadingChange(false);
      setProgress(null);
    }
  }

  function remove() {
    onChange((current) => {
      const next = current.filter((image) => image.url !== cover?.url);
      if (next.length) next[0] = { ...next[0], isCover: true };
      return next;
    });
  }

  return <section className="space-y-2 rounded-xl border-2 border-dashed border-orange-300 bg-orange-50/70 p-4 md:col-span-2" aria-label="Bus photo">
    {cover ? <>
      <div className="relative aspect-video overflow-hidden rounded-lg bg-orange-100">
        <img src={cloudinaryImageUrl(cover.url, 800)} alt={`${cover.label} bus photo`} loading="lazy" className="h-full w-full object-cover" />
        <button type="button" aria-label="Remove bus photo" onClick={remove} className="absolute right-2 top-2 flex h-9 w-9 items-center justify-center rounded-full bg-black/70 text-xl font-bold text-white">×</button>
        {progress !== null && <div className="absolute inset-x-0 bottom-0 bg-black/55 p-3"><div className="h-2 overflow-hidden rounded-full bg-white/40"><div className="h-full bg-orange-500" style={{ width: `${progress}%` }} /></div><p className="mt-1 text-xs font-semibold text-white">Uploading {progress}%</p></div>}
      </div>
      <div className="flex items-center justify-between text-sm"><span className="font-semibold text-green-700">✓ Uploaded</span><label className="cursor-pointer font-semibold text-orange-700 underline">Replace<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => { void replace(event.target.files?.[0]); event.target.value = ""; }} /></label></div>
      {cameraAvailable && <button type="button" onClick={() => void takePhoto()} className="min-h-11 rounded-lg bg-orange-500 px-4 py-2 text-sm font-semibold text-white">📷 Take photo</button>}
      <input ref={cameraInput} type="file" accept="image/*" capture="environment" className="sr-only" onChange={(event) => { void replace(event.target.files?.[0]); event.target.value = ""; }} />
    </> : <>
      <div className="flex items-center gap-3"><span aria-hidden="true" className="text-2xl">📷</span><div><h3 className="font-semibold text-gray-900">Bus photo</h3><p className="text-xs text-gray-600">JPG, PNG or WebP, up to 5 MB</p></div></div>
      <div className="flex flex-col gap-2 sm:flex-row">{cameraAvailable && <button type="button" onClick={() => void takePhoto()} className="min-h-11 rounded-lg bg-orange-500 px-4 py-2 text-sm font-semibold text-white">📷 Take photo</button>}<label className="min-h-11 cursor-pointer rounded-lg border border-orange-400 px-4 py-2 text-center text-sm font-semibold text-orange-700">↑ Upload photo<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => { void replace(event.target.files?.[0]); event.target.value = ""; }} /></label></div>
      <input ref={cameraInput} type="file" accept="image/*" capture="environment" className="sr-only" onChange={(event) => { void replace(event.target.files?.[0]); event.target.value = ""; }} />
    </>}
    {error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}
  </section>;
}

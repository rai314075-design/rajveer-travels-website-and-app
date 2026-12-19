"use client";

import { useEffect, useRef, useState } from "react";

const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export function BusPhotoField({ file, onFileChange, progress = null }: {
  file: File | null;
  onFileChange: (file: File | null) => void;
  progress?: number | null;
}) {
  const galleryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");
  const [cameraAvailable, setCameraAvailable] = useState(false);

  useEffect(() => {
    if (!navigator.mediaDevices?.enumerateDevices || !navigator.mediaDevices.getUserMedia) return;
    let active = true;
    void navigator.mediaDevices.enumerateDevices().then((devices) => {
      if (active) setCameraAvailable(devices.some((device) => device.kind === "videoinput"));
    }).catch(() => setCameraAvailable(false));
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!file) { setPreview(""); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function chooseFile(selected: File | undefined) {
    setError("");
    if (!selected) return;
    if (!TYPES.has(selected.type.toLowerCase())) { setError("Choose a JPG, PNG, or WebP image."); return; }
    if (!selected.size || selected.size > MAX_BYTES) { setError("The photo must be 5 MB or smaller."); return; }
    onFileChange(selected);
  }

  async function openCamera() {
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      stream.getTracks().forEach((track) => track.stop());
      cameraRef.current?.click();
    } catch {
      setError("Camera permission was denied or no camera was found. Use Upload photo to choose an image.");
    }
  }

  return <section className="space-y-2 rounded-xl border-2 border-dashed border-orange-300 bg-orange-50/70 p-4 md:col-span-2" aria-label="Bus photo">
    <input ref={galleryRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => { chooseFile(event.target.files?.[0]); event.target.value = ""; }} />
    <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="sr-only" onChange={(event) => { chooseFile(event.target.files?.[0]); event.target.value = ""; }} />
    {file && preview ? <>
      <div className="relative aspect-video overflow-hidden rounded-lg bg-orange-100">
        <img src={preview} alt="Bus photo preview" className="h-full w-full object-cover" />
        <button type="button" aria-label="Remove bus photo" onClick={() => { onFileChange(null); setError(""); }} className="absolute right-2 top-2 flex h-9 w-9 items-center justify-center rounded-full bg-black/70 text-xl font-bold text-white">×</button>
        {progress !== null && <div className="absolute inset-x-0 bottom-0 bg-black/55 p-3"><div className="h-2 overflow-hidden rounded-full bg-white/40"><div className="h-full bg-orange-500 transition-all" style={{ width: `${progress}%` }} /></div><p className="mt-1 text-xs font-semibold text-white">Uploading {progress}%</p></div>}
      </div>
      <div className="flex items-center justify-between text-sm"><span className={`font-semibold ${progress === 100 ? "text-green-700" : "text-orange-700"}`}>{progress === 100 ? "✓ Uploaded" : "Photo selected"}</span><button type="button" onClick={() => galleryRef.current?.click()} className="font-semibold text-orange-700 underline">Replace</button></div>
    </> : <>
      <div className="flex items-center gap-3"><span aria-hidden="true" className="text-2xl">📷</span><div><h3 className="font-semibold text-gray-900">Bus photo</h3><p className="text-xs text-gray-600">JPG, PNG or WebP, up to 5 MB</p></div></div>
      <div className="flex flex-col gap-2 sm:flex-row">
        {cameraAvailable && <button type="button" onClick={() => void openCamera()} className="min-h-11 rounded-lg bg-orange-500 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-600">📷 Take photo</button>}
        <button type="button" onClick={() => galleryRef.current?.click()} className="min-h-11 rounded-lg border border-orange-400 px-4 py-2 text-sm font-semibold text-orange-700 hover:bg-orange-100">↑ Upload photo</button>
      </div>
    </>}
    {error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}
  </section>;
}

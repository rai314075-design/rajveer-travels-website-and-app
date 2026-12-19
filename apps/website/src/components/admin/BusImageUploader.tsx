"use client";

import { useEffect, useRef, useState } from "react";
import type { BusImage } from "@rajveer/shared";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_IMAGES = 10;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const LABELS = ["Exterior", "Interior", "Seats", "Sleeper berth", "Other"] as const;

type UploadingImage = { id: string; preview: string; name: string; progress: number };

function resizePhoto(file: File): Promise<File> {
  return new Promise((resolve, reject) => {
    createImageBitmap(file).then((bitmap) => {
      const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) { bitmap.close(); reject(new Error("Could not prepare this photo.")); return; }
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      canvas.toBlob((blob) => {
        if (!blob) { reject(new Error("Could not resize this photo.")); return; }
        const baseName = file.name.replace(/\.[^.]+$/, "") || "bus-photo";
        const outputType = ALLOWED_TYPES.has(blob.type) ? blob.type : "image/png";
        const outputExtension = outputType === "image/jpeg" ? "jpg" : outputType.split("/")[1];
        resolve(new File([blob], `${baseName}.${outputExtension}`, { type: outputType, lastModified: Date.now() }));
      }, "image/webp", 0.86);
    }).catch(() => reject(new Error("This photo could not be opened. Choose a JPG, PNG, or WebP image.")));
  });
}

export function uploadFile(busId: string, file: File, onProgress: (progress: number) => void): Promise<{ url: string; publicId: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/admin/buses/${encodeURIComponent(busId)}/images`);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
    };
    xhr.onerror = () => reject(new Error("Could not connect to the photo service."));
    xhr.onload = () => {
      let result: { url?: string; publicId?: string; error?: string } = {};
      try { result = JSON.parse(xhr.responseText); } catch { /* handled below */ }
      if (xhr.status < 200 || xhr.status >= 300 || !result.url || !result.publicId) {
        reject(new Error(result.error || "Photo upload failed. Please try again."));
        return;
      }
      resolve({ url: result.url, publicId: result.publicId });
    };
    const body = new FormData();
    body.append("file", file, file.name);
    xhr.send(body);
  });
}

export function BusImageUploader({
  busId,
  images,
  onChange,
  onUploadingChange,
  hideCoverPreview = false,
}: {
  busId: string;
  images: BusImage[];
  onChange: (update: (current: BusImage[]) => BusImage[]) => void;
  onUploadingChange: (uploading: boolean) => void;
  hideCoverPreview?: boolean;
}) {
  const [uploading, setUploading] = useState<UploadingImage[]>([]);
  const [uploadError, setUploadError] = useState("");
  const [liveCamera, setLiveCamera] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const busy = uploading.length > 0;
  const visibleImages = hideCoverPreview ? images.filter((image) => !image.isCover) : images;

  useEffect(() => {
    if (!liveCamera) return;
    let cancelled = false;
    setCameraError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError("Live camera is not available in this browser. Use Take photo instead.");
      return;
    }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false }).then((stream) => {
      if (cancelled) { stream.getTracks().forEach((track) => track.stop()); return; }
      streamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
    }).catch(() => setCameraError("Camera permission was denied or no camera was found. Use Take photo or Choose from gallery."));
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, [liveCamera]);

  async function uploadSelectedFiles(fileList: FileList | File[]) {
    setUploadError("");
    const files = Array.from(fileList);
    if (!files.length) return;
    if (images.length + uploading.length + files.length > MAX_IMAGES) {
      setUploadError(`A bus can have up to ${MAX_IMAGES} photos.`);
      return;
    }
    onUploadingChange(true);
    try {
      for (const file of files) {
      if (!ALLOWED_TYPES.has(file.type.toLowerCase())) { setUploadError(`${file.name}: choose a JPG, PNG, or WebP image.`); continue; }
      if (!file.size || file.size > MAX_IMAGE_BYTES) { setUploadError(`${file.name}: each photo must be 5 MB or smaller.`); continue; }
      const id = `${Date.now()}-${Math.random()}`;
      const preview = URL.createObjectURL(file);
      setUploading((current) => [...current, { id, preview, name: file.name, progress: 0 }]);
      try {
        const resized = await resizePhoto(file);
        if (resized.size > MAX_IMAGE_BYTES) throw new Error("The resized photo is larger than 5 MB.");
        const uploaded = await uploadFile(busId, resized, (progress) => {
          setUploading((current) => current.map((item) => item.id === id ? { ...item, progress } : item));
        });
        onChange((current) => {
          const next = [...current, { ...uploaded, label: "Other" as const, isCover: current.length === 0, publicId: uploaded.publicId }];
          return next.map((image, index) => ({ ...image, isCover: current.length === 0 ? index === 0 : image.isCover }));
        });
      } catch (error) {
        setUploadError(error instanceof Error ? `${file.name}: ${error.message}` : `${file.name}: upload failed.`);
      } finally {
        URL.revokeObjectURL(preview);
        setUploading((current) => current.filter((item) => item.id !== id));
      }
      }
    } finally {
      onUploadingChange(false);
    }
  }

  function captureLivePhoto() {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      if (blob) {
        const outputType = ALLOWED_TYPES.has(blob.type) ? blob.type : "image/png";
        const outputExtension = outputType === "image/jpeg" ? "jpg" : outputType.split("/")[1];
        void uploadSelectedFiles([new File([blob], `bus-camera-${Date.now()}.${outputExtension}`, { type: outputType })]);
      }
    }, "image/webp", 0.86);
  }

  return <section className="space-y-3 md:col-span-2" aria-label="Bus photo gallery editor">
    <div>
      <h3 className="font-semibold text-gray-900">Bus photos</h3>
      <p className="text-sm text-gray-500">JPG, PNG, or WebP · up to 5 MB each · maximum 10 photos. Camera photos are resized to 1600 px before upload.</p>
    </div>
    <div className="flex flex-wrap gap-2">
      <label className="inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-brand-200 px-4 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50">
        Choose from gallery
        <input type="file" accept="image/*" multiple className="sr-only" disabled={busy} onChange={(event) => { if (event.target.files) void uploadSelectedFiles(event.target.files); event.target.value = ""; }} />
      </label>
      <label className="inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-brand-200 px-4 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50">
        Take photo
        <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={busy} onChange={(event) => { if (event.target.files) void uploadSelectedFiles(event.target.files); event.target.value = ""; }} />
      </label>
      <button type="button" disabled={busy} onClick={() => setLiveCamera((open) => !open)} className="min-h-11 rounded-lg border px-4 py-2 text-sm font-semibold text-gray-700 disabled:opacity-50">{liveCamera ? "Close live camera" : "Live camera"}</button>
    </div>
    {liveCamera && <div className="max-w-lg rounded-xl border bg-gray-950 p-3">
      {cameraError ? <p role="alert" className="text-sm text-white">{cameraError}</p> : <video ref={videoRef} autoPlay playsInline className="max-h-72 w-full rounded-lg object-contain" />}
      {!cameraError && <button type="button" onClick={captureLivePhoto} className="mt-3 min-h-11 rounded-lg bg-brand-600 px-4 py-2 font-semibold text-white">Capture photo</button>}
    </div>}
    {uploadError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{uploadError}</p>}
    {visibleImages.length > 0 && <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {visibleImages.map((image, index) => <article key={image.publicId ?? image.url} className="min-w-0 overflow-hidden rounded-xl border bg-white">
        <img src={image.url} alt={`${image.label} bus photo ${index + 1}`} className="h-32 w-full object-cover" />
        <div className="space-y-2 p-2">
          <label className="block text-xs font-medium text-gray-600">Photo label
            <select value={image.label} onChange={(event) => onChange((current) => current.map((item) => item.url === image.url ? { ...item, label: event.target.value as BusImage["label"] } : item))} className="mt-1 min-h-11 w-full rounded-lg border px-2 text-sm">
              {LABELS.map((label) => <option key={label} value={label}>{label}</option>)}
            </select>
          </label>
          <div className="flex items-center justify-between gap-1">
            <button type="button" aria-pressed={image.isCover} onClick={() => onChange((current) => current.map((item) => ({ ...item, isCover: item.url === image.url })))} className="min-h-11 rounded-lg px-2 text-xs font-semibold text-brand-700">{image.isCover ? "Cover photo" : "Set as cover"}</button>
            <button type="button" onClick={() => onChange((current) => { const remaining = current.filter((item) => item.url !== image.url); if (image.isCover && remaining.length) remaining[0] = { ...remaining[0], isCover: true }; return remaining; })} className="min-h-11 rounded-lg px-2 text-xs font-semibold text-red-700">Remove</button>
          </div>
        </div>
      </article>)}
    </div>}
    {uploading.map((item) => <div key={item.id} className="flex items-center gap-3 rounded-lg border p-2" aria-live="polite">
      <img src={item.preview} alt="Photo upload preview" className="h-14 w-14 rounded object-cover" />
      <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{item.name}</p><progress className="mt-1 h-2 w-full" max={100} value={item.progress} /><p className="text-xs text-gray-500">Uploading {item.progress}%</p></div>
    </div>)}
  </section>;
}

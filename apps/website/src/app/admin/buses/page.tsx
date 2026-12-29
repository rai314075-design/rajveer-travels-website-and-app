"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import ConfirmDialog from "@/components/ConfirmDialog";
import { BusImageUploader } from "@/components/admin/BusImageUploader";
import { BusPhotoField } from "@/components/admin/BusPhotoField";
import { BusCoverPhotoEditor } from "@/components/admin/BusCoverPhotoEditor";
import { uploadFile } from "@/components/admin/BusImageUploader";
import type { BusImage } from "@rajveer/shared";

type Bus = {
  id: string;
  busNumber: string;
  type: string;
  totalSeats: number;
  operator: string;
  description?: string | null;
  ownerPhone?: string | null;
  routeId: string | null;
  route: RouteOption | null;
  deleteAvailableAt?: string | null;
};

type RouteOption = {
  id: string;
  source: string;
  destination: string;
  pickupPoint: string | null;
  dropPoint: string | null;
};

type EditableBusInfo = {
  busId: string;
  busNumber: string;
  operatorName: string;
  ownerPhone: string;
  supportPhone: string;
  emergencyPhone: string;
  registrationNumber: string;
  images: BusImage[];
  cancellationPolicy: string;
  luggagePolicy: string;
  boardingInstructions: string;
  hasWifi: boolean;
  hasChargingPoints: boolean;
};

export default function AdminBusesPage() {
  const queryClient = useQueryClient();
  const busInputClass = "w-full min-w-0 min-h-11 border rounded-lg px-3 py-2 text-sm";
  const [form, setForm] = useState({
    busNumber: "",
    type: "AC_SEATER",
    totalSeats: 40,
    description: "",
    amenities: "",
    ownerPhone: "",
    routeId: "",
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [busNumberError, setBusNumberError] = useState("");
  const [editingInfo, setEditingInfo] = useState<EditableBusInfo | null>(null);
  const [infoSaving, setInfoSaving] = useState(false);
  const [uploadsInProgress, setUploadsInProgress] = useState(false);
  const [busPhoto, setBusPhoto] = useState<File | null>(null);
  const [photoProgress, setPhotoProgress] = useState<number | null>(null);

  const { data: busesList = [] } = useQuery<Bus[]>({
    queryKey: ["admin-buses"],
    queryFn: async () => {
      const res = await fetch("/api/admin/buses");
      if (!res.ok) throw new Error("Failed to load buses");
      return res.json();
    },
    staleTime: 60 * 1000,
  });

  const { data: routes = [], error: routesError } = useQuery<RouteOption[]>({
    queryKey: ["admin-routes"],
    queryFn: async () => {
      const res = await fetch("/api/admin/routes");
      if (!res.ok) throw new Error("Failed to load routes");
      return res.json();
    },
    staleTime: 60 * 1000,
  });

  const buses = busesList;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    setBusNumberError("");
    try {
      const res = await fetch("/api/admin/buses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          totalSeats: Number(form.totalSeats),
          routeId: form.routeId || null,
          amenities: form.amenities.split(",").map((amenity) => amenity.trim()).filter(Boolean),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        if (res.status === 409) {
          setBusNumberError("Bus number already exists");
          return;
        }
        setError(data?.error?.formErrors?.join(", ") || "Failed to add bus");
        return;
      }
      const selectedPhoto = busPhoto;
      setForm({ busNumber: "", type: "AC_SEATER", totalSeats: 40, description: "", amenities: "", ownerPhone: "", routeId: "" });
      queryClient.invalidateQueries({ queryKey: ["admin-buses"] });
      if (typeof data?.id === "string") {
        if (selectedPhoto) {
          setPhotoProgress(0);
          let photoSaved = false;
          try {
            const uploaded = await uploadFile(data.id, selectedPhoto, setPhotoProgress);
            const infoResponse = await fetch(`/api/admin/buses/${encodeURIComponent(data.id)}/info`);
            const info = await infoResponse.json().catch(() => null);
            if (!infoResponse.ok) throw new Error(info?.error || "Could not load the bus to save its photo.");
            const imageGallery = Array.isArray(info.imageGallery) ? info.imageGallery : [];
            const saveResponse = await fetch(`/api/admin/buses/${encodeURIComponent(data.id)}/info`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                operatorName: info.operator,
                ownerPhone: info.ownerPhone ?? null,
                supportPhone: info.supportPhone ?? null,
                emergencyPhone: info.emergencyPhone ?? null,
                registrationNumber: info.registrationNumber ?? null,
                hasWifi: Boolean(info.hasWifi),
                hasChargingPoints: Boolean(info.hasChargingPoints),
                cancellationPolicy: info.cancellationPolicy ?? null,
                luggagePolicy: info.luggagePolicy ?? null,
                boardingInstructions: info.boardingInstructions ?? null,
                imageGallery: [...imageGallery, { url: uploaded.url, publicId: uploaded.publicId, label: "Other", isCover: imageGallery.length === 0 }],
              }),
            });
            const saved = await saveResponse.json().catch(() => null);
            if (!saveResponse.ok) throw new Error(typeof saved?.error === "string" ? saved.error : "Photo upload succeeded but could not be saved to the bus.");
            photoSaved = true;
          } catch (photoError) {
            setError(`Bus added, but its photo could not be saved. ${photoError instanceof Error ? photoError.message : "Please try again from Edit Bus."}`);
          } finally {
            setPhotoProgress(photoSaved ? 100 : null);
          }
        }
        await editBusInfo({ id: data.id });
        setBusPhoto(null);
        setPhotoProgress(null);
      }
    } catch {
      setError("Could not connect to the server. Try again.");
    } finally {
      setLoading(false);
    }
  }

  async function editBusInfo(bus: Pick<Bus, "id">) {
    setError("");
    const response = await fetch(`/api/admin/buses/${encodeURIComponent(bus.id)}/info`);
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      setError(data?.error || "Could not load operator information.");
      return;
    }
    setEditingInfo({
      busId: data.busId,
      busNumber: data.busNumber,
      operatorName: data.operator,
      ownerPhone: data.ownerPhone ?? "",
      supportPhone: data.supportPhone ?? "",
      emergencyPhone: data.emergencyPhone ?? "",
      registrationNumber: data.registrationNumber ?? "",
      images: Array.isArray(data.imageGallery) ? data.imageGallery : [],
      cancellationPolicy: data.cancellationPolicy ?? "",
      luggagePolicy: data.luggagePolicy ?? "",
      boardingInstructions: data.boardingInstructions ?? "",
      hasWifi: data.hasWifi,
      hasChargingPoints: data.hasChargingPoints,
    });
  }

  async function saveBusInfo(event: React.FormEvent) {
    event.preventDefault();
    if (!editingInfo) return;
    setInfoSaving(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/buses/${encodeURIComponent(editingInfo.busId)}/info`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          operatorName: editingInfo.operatorName.trim(),
          ownerPhone: editingInfo.ownerPhone.trim() || null,
          supportPhone: editingInfo.supportPhone.trim() || null,
          emergencyPhone: editingInfo.emergencyPhone.trim() || null,
          registrationNumber: editingInfo.registrationNumber.trim() || null,
          imageGallery: editingInfo.images,
          cancellationPolicy: editingInfo.cancellationPolicy.trim() || null,
          luggagePolicy: editingInfo.luggagePolicy.trim() || null,
          boardingInstructions: editingInfo.boardingInstructions.trim() || null,
          hasWifi: editingInfo.hasWifi,
          hasChargingPoints: editingInfo.hasChargingPoints,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        const problem = data?.error;
        const validationMessage = problem && typeof problem === "object"
          ? [...(Array.isArray(problem.formErrors) ? problem.formErrors : []), ...Object.values(problem.fieldErrors ?? {}).flat()].find((message) => typeof message === "string")
          : null;
        setError(typeof problem === "string" ? problem : validationMessage || "Could not save operator information.");
        return;
      }
      setEditingInfo(null);
    } catch {
      setError("Could not connect to the server. Try again.");
    } finally {
      setInfoSaving(false);
    }
  }

  const deleteMutation = useMutation({
    mutationFn: async (busId: string) => {
      const res = await fetch(`/api/buses/${busId}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to delete bus");
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-buses"] });
    },
    onError: (error) => {
      setError(error instanceof Error ? error.message : "Failed to delete bus");
    },
  });

  const [deleteConfirm, setDeleteConfirm] = useState<{ open: boolean; bus: Bus | null }>({
    open: false,
    bus: null,
  });

  return (
    <div className="min-w-0">
      <div className="mb-6 flex min-w-0 flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-600">Fleet operations</p>
          <h1 className="text-3xl font-bold text-gray-950">Manage buses</h1>
        </div>
        <p className="max-w-2xl text-sm text-gray-500">Add buses here, configure their seats in Layout Builder, then <Link href="/admin/trips" className="font-semibold text-brand-700 underline">schedule a trip</Link> with an active route to make them available on the website and mobile app.</p>
      </div>

      <form onSubmit={handleSubmit} className="bg-white rounded-xl shadow p-4 grid grid-cols-1 md:grid-cols-2 gap-3 mb-8">
        <BusPhotoField file={busPhoto} onFileChange={setBusPhoto} progress={photoProgress} />
        <div className="space-y-1">
          <label htmlFor="bus-number" className="text-sm font-medium text-gray-700">Bus number</label>
          <input
            id="bus-number"
            placeholder="e.g. RJ-101"
            value={form.busNumber}
            onChange={(e) => {
              setForm({ ...form, busNumber: e.target.value });
              setBusNumberError("");
            }}
            required
            aria-invalid={Boolean(busNumberError)}
            aria-describedby={busNumberError ? "bus-number-error" : undefined}
            className={busInputClass}
          />
          {busNumberError && <p id="bus-number-error" className="text-sm text-red-600">{busNumberError}</p>}
        </div>
        <select
          value={form.type}
          onChange={(e) => setForm({ ...form, type: e.target.value })}
          className={busInputClass}
        >
          <option value="AC_SEATER">AC Seater</option>
          <option value="AC_SLEEPER">AC Sleeper</option>
          <option value="NON_AC_SEATER">Non-AC Seater</option>
          <option value="NON_AC_SLEEPER">Non-AC Sleeper</option>
        </select>
        <select
          aria-label="Default route (optional)"
          value={form.routeId}
          onChange={(e) => setForm({ ...form, routeId: e.target.value })}
          className="w-full min-w-0 min-h-11 border rounded-lg px-3 py-2 text-sm"
        >
          <option value="">No default route</option>
          {routes.map((route) => (
            <option key={route.id} value={route.id}>{route.source} → {route.destination}</option>
          ))}
        </select>
        {routesError instanceof Error && <p className="text-sm text-red-600 md:col-span-2">Could not load routes: {routesError.message}</p>}
        <input
          type="number"
          min={1}
          placeholder="Total seats"
          value={form.totalSeats}
          onChange={(e) => setForm({ ...form, totalSeats: Number(e.target.value) })}
          required
          className={busInputClass}
        />
        <textarea
          placeholder="Bus description (amenities, comfort, onboard services)"
          value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
          maxLength={1000}
          rows={2}
          className="w-full min-w-0 border rounded-lg px-3 py-2 text-sm md:col-span-2"
        />
        <input
          placeholder="Amenities (comma separated, e.g. water, blanket)"
          value={form.amenities}
          onChange={(e) => setForm({ ...form, amenities: e.target.value })}
          className="w-full min-w-0 border rounded-lg px-3 py-2 text-sm md:col-span-2"
        />
        <input
          placeholder="Owner phone number"
          value={form.ownerPhone}
          onChange={(e) => setForm({ ...form, ownerPhone: e.target.value })}
          className="w-full min-w-0 border rounded-lg px-3 py-2 text-sm"
        />
        <button type="submit" disabled={loading} className="sticky bottom-0 z-10 min-h-11 w-full bg-brand-600 hover:bg-brand-700 text-white rounded-lg px-4 py-2 disabled:cursor-wait disabled:opacity-50 md:static md:col-span-2">
          {loading ? "Adding..." : "Add Bus"}
        </button>
      </form>

      {error && <p className="text-red-600 mb-4">{error}</p>}

      <div className="min-w-0 overflow-hidden rounded-xl bg-white shadow divide-y">
        {buses.map((b) => (
          <div key={b.id} className="grid min-w-0 items-start gap-4 p-4 md:grid-cols-[minmax(0,1fr)_auto]">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-gray-950">{b.busNumber}</span>
                <span className="rounded-full bg-brand-50 px-2 py-1 text-xs font-medium text-brand-700">{b.type.replace(/_/g, " ")}</span>
                <span className="text-sm text-gray-500">{b.totalSeats} seats</span>
              </div>
              <div className="mt-2 text-sm text-gray-600 space-y-1">
                {b.description && <p className="max-w-2xl break-words text-gray-700">{b.description}</p>}
                {b.ownerPhone && <div>Owner: {b.ownerPhone}</div>}
                {b.route && <div>Default route: {b.route.source} → {b.route.destination}</div>}
              </div>
              <button
                type="button"
                onClick={() => void editBusInfo(b)}
                className="mt-3 rounded-lg border border-brand-200 px-3 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50"
              >
                Operator contacts and amenities
              </button>
            </div>
            <div className="flex min-w-0 items-start justify-end gap-4">
              <button
                type="button"
                onClick={() => setDeleteConfirm({ open: true, bus: b })}
                disabled={deleteMutation.isPending || Boolean(b.deleteAvailableAt)}
                title={b.deleteAvailableAt ? `Available after arrival at ${new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(b.deleteAvailableAt))}` : undefined}
                className="min-h-11 rounded-full border border-red-200 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {deleteMutation.isPending ? "Removing..." : "Delete"}
              </button>
              {b.deleteAvailableAt && <p className="max-w-48 text-right text-xs text-[#68645E]">Available after arrival at {new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(b.deleteAvailableAt))}</p>}
            </div>
          </div>
        ))}
        {buses.length === 0 && <p className="p-4 text-gray-400">No buses added yet.</p>}
      </div>

      {editingInfo && (
        <form onSubmit={saveBusInfo} className="mt-6 grid min-w-0 gap-4 rounded-xl border border-brand-200 bg-white p-5 pb-24 shadow-sm md:grid-cols-2">
          <div className="sm:col-span-2">
            <h2 className="text-lg font-semibold text-gray-950">Operator details · {editingInfo.busNumber}</h2>
            <p className="mt-1 text-sm text-gray-500">Existing bookings and tickets can display these contacts after payment is confirmed.</p>
          </div>
          <label className="text-sm font-medium text-gray-700">
            Operator name
            <input type="text" value={editingInfo.operatorName} onChange={(event) => setEditingInfo({ ...editingInfo, operatorName: event.target.value })} maxLength={120} required minLength={2} className="mt-1 min-h-11 w-full rounded-lg border px-3 py-2" />
          </label>
          <label className="text-sm font-medium text-gray-700">
            Owner/operator phone
            <input type="tel" value={editingInfo.ownerPhone} onChange={(event) => setEditingInfo({ ...editingInfo, ownerPhone: event.target.value })} maxLength={30} className="mt-1 min-h-11 w-full rounded-lg border px-3 py-2" />
          </label>
          <label className="text-sm font-medium text-gray-700">
            Support contact number
            <input type="tel" value={editingInfo.supportPhone} onChange={(event) => setEditingInfo({ ...editingInfo, supportPhone: event.target.value })} maxLength={30} className="mt-1 min-h-11 w-full rounded-lg border px-3 py-2" />
          </label>
          <label className="text-sm font-medium text-gray-700">
            Emergency contact number (optional)
            <input type="tel" value={editingInfo.emergencyPhone} onChange={(event) => setEditingInfo({ ...editingInfo, emergencyPhone: event.target.value })} maxLength={30} className="mt-1 min-h-11 w-full rounded-lg border px-3 py-2" />
          </label>
          <label className="text-sm font-medium text-gray-700">Registration number<input type="text" value={editingInfo.registrationNumber} onChange={(event) => setEditingInfo({ ...editingInfo, registrationNumber: event.target.value.toUpperCase() })} maxLength={40} className="mt-1 min-h-11 w-full rounded-lg border px-3 py-2" placeholder="RJ-01-AB-1234" /></label>
          <BusCoverPhotoEditor busId={editingInfo.busId} images={editingInfo.images} onChange={(update) => setEditingInfo((current) => current ? { ...current, images: update(current.images) } : current)} onUploadingChange={setUploadsInProgress} />
          <BusImageUploader hideCoverPreview busId={editingInfo.busId} images={editingInfo.images} onChange={(update) => setEditingInfo((current) => current ? { ...current, images: update(current.images) } : current)} onUploadingChange={setUploadsInProgress} />
          <label className="text-sm font-medium text-gray-700">Cancellation and refund policy<textarea value={editingInfo.cancellationPolicy} onChange={(event) => setEditingInfo({ ...editingInfo, cancellationPolicy: event.target.value })} maxLength={2000} rows={3} className="mt-1 min-h-11 w-full rounded-lg border px-3 py-2" /></label>
          <label className="text-sm font-medium text-gray-700">Luggage policy<textarea value={editingInfo.luggagePolicy} onChange={(event) => setEditingInfo({ ...editingInfo, luggagePolicy: event.target.value })} maxLength={2000} rows={3} className="mt-1 min-h-11 w-full rounded-lg border px-3 py-2" /></label>
          <label className="text-sm font-medium text-gray-700 md:col-span-2">Boarding instructions<textarea value={editingInfo.boardingInstructions} onChange={(event) => setEditingInfo({ ...editingInfo, boardingInstructions: event.target.value })} maxLength={2000} rows={3} className="mt-1 min-h-11 w-full rounded-lg border px-3 py-2" /></label>
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={editingInfo.hasWifi} onChange={(event) => setEditingInfo({ ...editingInfo, hasWifi: event.target.checked })} />
            Wi-Fi available
          </label>
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={editingInfo.hasChargingPoints} onChange={(event) => setEditingInfo({ ...editingInfo, hasChargingPoints: event.target.checked })} />
            Charging points available
          </label>
          <div className="sticky bottom-0 z-20 -mx-5 flex gap-3 border-t bg-white/95 px-5 py-3 backdrop-blur md:static md:col-span-2 md:mx-0 md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none">
            <button type="submit" disabled={infoSaving || uploadsInProgress} className="min-h-11 rounded-lg bg-brand-600 px-4 py-2 font-semibold text-white disabled:opacity-50">
              {uploadsInProgress ? "Wait for photos to finish" : infoSaving ? "Saving..." : "Save operator information"}
            </button>
            <button type="button" onClick={() => setEditingInfo(null)} disabled={uploadsInProgress} className="min-h-11 rounded-lg border px-4 py-2 text-gray-700 disabled:opacity-50">
              Cancel
            </button>
          </div>
        </form>
      )}

      <ConfirmDialog
        open={deleteConfirm.open}
        onOpenChange={(open) => setDeleteConfirm((prev) => ({ ...prev, open }))}
        title="Delete this bus?"
        description={`Delete bus ${deleteConfirm.bus?.busNumber}? The bus will be hidden from schedules and public listings while existing trip, booking, ticket, payment, and conductor history is retained.`}
        onConfirm={async () => {
          if (deleteConfirm.bus) {
            await deleteMutation.mutateAsync(deleteConfirm.bus.id);
          }
          setDeleteConfirm({ open: false, bus: null });
        }}
        loading={deleteMutation.isPending}
        toastSuccess="Bus deleted"
        toastError="Failed to delete bus"
      />
    </div>
  );
}

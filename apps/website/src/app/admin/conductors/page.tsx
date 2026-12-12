"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

type Bus = { id: string; busNumber: string; conductors: { conductor: { id: string; name: string; email: string; phone: string | null; isActive: boolean } }[] };
type Conductor = { id: string; name: string; email: string; phone: string | null; isActive: boolean };
type Data = { buses: Bus[]; conductors: Conductor[]; page: number; totalPages: number; total: number };

export default function AdminConductorsPage() {
  const client = useQueryClient();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [busId, setBusId] = useState("");
  const query = useQuery({
    queryKey: ["operator-conductors", search, page],
    queryFn: async (): Promise<Data> => {
      const response = await fetch(`/api/admin/conductors?search=${encodeURIComponent(search)}&page=${page}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load conductors.");
      return data;
    },
  });
  const assignment = useMutation({
    mutationFn: async ({ conductorId, assigned }: { conductorId: string; assigned: boolean }) => {
      const response = await fetch("/api/admin/conductors", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ busId, conductorId, assigned }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not update conductor assignment.");
    },
    onSuccess: () => { void client.invalidateQueries({ queryKey: ["operator-conductors"] }); toast.success("Conductor assignment updated."); },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not update assignment."),
  });

  return <main className="space-y-5"><header><h1 className="text-2xl font-bold">My Conductors</h1><p className="text-sm text-gray-600">Assign existing conductor accounts to buses you own.</p></header>
    <div className="grid gap-3 sm:grid-cols-2"><select aria-label="Choose bus" value={busId} onChange={(event) => setBusId(event.target.value)} className="rounded-lg border bg-white px-3 py-2"><option value="">Choose an owned bus</option>{query.data?.buses.map((bus) => <option key={bus.id} value={bus.id}>{bus.busNumber}</option>)}</select><input aria-label="Search conductors" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search name, email or phone" className="rounded-lg border bg-white px-3 py-2" /></div>
    {query.error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{query.error.message}</p>}
    <div className="overflow-x-auto rounded-xl border bg-white"><table className="w-full min-w-[700px] text-left text-sm"><thead className="border-b bg-gray-50 text-xs uppercase text-gray-500"><tr><th className="p-3">Conductor</th><th className="p-3">Phone</th><th className="p-3">Assigned buses</th><th className="p-3">Action</th></tr></thead><tbody className="divide-y">{query.data?.conductors.map((conductor) => { const currentBus = query.data?.buses.find((bus) => bus.id === busId); const assigned = currentBus?.conductors.some((item) => item.conductor.id === conductor.id) ?? false; const assignedBuses = query.data?.buses.filter((bus) => bus.conductors.some((item) => item.conductor.id === conductor.id)).map((bus) => bus.busNumber) ?? []; return <tr key={conductor.id}><td className="p-3 font-medium">{conductor.name}<br /><span className="text-xs font-normal text-gray-500">{conductor.email}</span></td><td className="p-3">{conductor.phone || "—"}</td><td className="p-3">{assignedBuses.join(", ") || "None"}</td><td className="p-3"><button type="button" disabled={!busId || assignment.isPending || !conductor.isActive} onClick={() => { if (window.confirm(`${assigned ? "Remove" : "Assign"} ${conductor.name} ${assigned ? "from" : "to"} this bus?`)) assignment.mutate({ conductorId: conductor.id, assigned: !assigned }); }} className="rounded-lg border px-3 py-2 text-xs font-semibold disabled:opacity-40">{assigned ? "Remove" : "Assign"}</button></td></tr>; })}{query.data?.conductors.length === 0 && <tr><td className="p-5 text-center text-gray-500" colSpan={4}>No conductor accounts match.</td></tr>}</tbody></table></div>
    {query.data && query.data.totalPages > 1 && <div className="flex items-center justify-end gap-3 text-sm"><span>Page {page} of {query.data.totalPages} · {query.data.total} conductors</span><button disabled={page <= 1} onClick={() => setPage((value) => value - 1)} className="rounded border px-3 py-1.5 disabled:opacity-40">Previous</button><button disabled={page >= query.data.totalPages} onClick={() => setPage((value) => value + 1)} className="rounded border px-3 py-1.5 disabled:opacity-40">Next</button></div>}
  </main>;
}

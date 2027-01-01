"use client";

import { formatDate, formatDateTime, formatTime } from "@/lib/formatDate";

import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

type Role = "USER" | "CONDUCTOR" | "ADMIN" | "SUPER_ADMIN";
type User = { id: string; name: string; email: string; phone: string | null; role: Role; isActive: boolean; createdAt: string };
type UserList = {
  users: User[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  currentUserId: string;
  counts: { totalUsers: number; passengers: number; conductors: number; secondaryAdmins: number; mainAdmins: number };
};
type PendingRoleChange = { user: User; role: Role; assetDisposition?: "TRANSFER_TO_MAIN_ADMIN" | "DEACTIVATE" };

const roleNames: Record<Role, string> = { USER: "User", CONDUCTOR: "Conductor", ADMIN: "Secondary Admin", SUPER_ADMIN: "Main Admin" };
function isRole(value: string): value is Role {
  return value === "USER" || value === "CONDUCTOR" || value === "ADMIN" || value === "SUPER_ADMIN";
}
const roleBadge: Record<Role, string> = {
  USER: "bg-gray-100 text-gray-700",
  CONDUCTOR: "bg-blue-100 text-blue-800",
  ADMIN: "bg-purple-100 text-purple-800",
  SUPER_ADMIN: "bg-amber-100 text-amber-800",
};

async function loadUsers(search: string, role: string, page: number): Promise<UserList> {
  const params = new URLSearchParams({ search, page: String(page) });
  if (role) params.set("role", role);
  const response = await fetch(`/api/super-admin/users?${params}`);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Could not load users.");
  return data as UserList;
}

export default function AdminUsersPage({ initialSearch = "", initialRole = "", initialPage = 1, initialPromoteRole }: { initialSearch?: string; initialRole?: string; initialPage?: number; initialPromoteRole?: "ADMIN" | "CONDUCTOR" }) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState(initialSearch);
  const [roleFilter, setRoleFilter] = useState(initialRole);
  const [page, setPage] = useState(initialPage);
  const [pendingChange, setPendingChange] = useState<PendingRoleChange | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkRole, setBulkRole] = useState<Exclude<Role, "SUPER_ADMIN">>("CONDUCTOR");
  const [assetDisposition, setAssetDisposition] = useState<"TRANSFER_TO_MAIN_ADMIN" | "DEACTIVATE">("DEACTIVATE");
  const [confirmBulk, setConfirmBulk] = useState(false);
  const [promoteRole, setPromoteRole] = useState<"ADMIN" | "CONDUCTOR" | null>(initialPromoteRole ?? null);
  const [promoteSearch, setPromoteSearch] = useState("");
  const [promotePage, setPromotePage] = useState(1);
  const [promoteIds, setPromoteIds] = useState<string[]>([]);

  const usersQuery = useQuery({
    queryKey: ["admin-users", search, roleFilter, page],
    queryFn: () => loadUsers(search, roleFilter, page),
  });
  const promotionCandidatesQuery = useQuery({
    queryKey: ["admin-promotion-candidates", promoteSearch, promotePage],
    queryFn: () => loadUsers(promoteSearch, "USER", promotePage),
    enabled: Boolean(promoteRole),
  });
  const roleMutation = useMutation({
    mutationFn: async ({ user, role, assetDisposition }: PendingRoleChange) => {
      const response = await fetch(`/api/super-admin/users/${encodeURIComponent(user.id)}/role`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role, assetDisposition: user.role === "ADMIN" && role !== "ADMIN" ? assetDisposition : undefined }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not update the role.");
      return data as { user: User };
    },
    onSuccess: ({ user }) => {
      void queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      toast.success(`${user.name} is now ${roleNames[user.role]}.`);
      setPendingChange(null);
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : "Could not update the role.");
    },
  });
  const bulkMutation = useMutation({
    mutationFn: async () => {
      const response = await fetch("/api/super-admin/users/roles", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userIds: selectedIds, role: bulkRole, assetDisposition }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not update roles.");
      return data as { users: User[] };
    },
    onSuccess: ({ users: changed }) => {
      void queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      toast.success(`${changed.length} user${changed.length === 1 ? "" : "s"} updated to ${roleNames[bulkRole]}.`);
      setSelectedIds([]);
      setConfirmBulk(false);
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not update roles."),
  });
  const promoteMutation = useMutation({
    mutationFn: async () => {
      if (!promoteRole || promoteIds.length === 0) throw new Error("Select at least one existing user.");
      const response = await fetch("/api/super-admin/users/roles", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userIds: promoteIds, role: promoteRole }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not promote the selected users.");
      return data as { users: User[] };
    },
    onSuccess: ({ users: changed }) => {
      void queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      toast.success(`${changed.length} user${changed.length === 1 ? "" : "s"} promoted to ${roleNames[promoteRole ?? "USER"]}.`);
      setPromoteRole(null);
      setPromoteIds([]);
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not promote the selected users."),
  });
  const statusMutation = useMutation({
    mutationFn: async ({ user, isActive }: { user: User; isActive: boolean }) => {
      const response = await fetch(`/api/super-admin/users/${encodeURIComponent(user.id)}/status`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isActive }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not update account status.");
      return data as { user: User };
    },
    onSuccess: ({ user }) => {
      void queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      toast.success(`${user.name} ${user.isActive ? "unblocked" : "blocked"}.`);
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not update account status."),
  });

  const users = usersQuery.data;

  return (
    <div className="min-w-0 p-3 sm:p-6">
      <h1 className="mb-2 text-2xl font-bold">Users / Roles</h1>
      <p className="mb-6 text-sm text-gray-600">Promote existing accounts to conductor or admin, or return them to user access.</p>

      {users?.counts && <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-5">
        {([["Total Users", users.counts.totalUsers], ["Passengers", users.counts.passengers], ["Conductors", users.counts.conductors], ["Secondary Admins", users.counts.secondaryAdmins], ["Main Admins", users.counts.mainAdmins]] as const).map(([label, count]) => <div key={label} className="rounded-xl border bg-white p-4"><p className="text-2xl font-bold">{count}</p><p className="text-xs text-gray-500">{label}</p></div>)}
      </div>}

      <div className="mb-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
        <input
          aria-label="Search users"
          value={search}
          onChange={(event) => { setSearch(event.target.value); setPage(1); }}
          placeholder="Search name, email, or phone"
          className="min-w-0 rounded-lg border border-gray-300 bg-white px-3 py-2"
        />
        <select
          aria-label="Filter by role"
          value={roleFilter}
          onChange={(event) => { setRoleFilter(event.target.value); setPage(1); }}
          className="rounded-lg border border-gray-300 bg-white px-3 py-2"
        >
          <option value="">All roles</option>
          <option value="USER">User</option>
          <option value="CONDUCTOR">Conductor</option>
          <option value="ADMIN">Secondary Admin</option>
          <option value="SUPER_ADMIN">Main Admin</option>
        </select>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg bg-white p-3">
        <span className="text-sm text-gray-600">{selectedIds.length} selected</span>
        <select aria-label="Bulk role" value={bulkRole} onChange={(event) => { const value = event.target.value; if (value === "USER" || value === "CONDUCTOR" || value === "ADMIN") setBulkRole(value); }} className="rounded-lg border px-3 py-2">
          <option value="CONDUCTOR">Make Conductor</option><option value="ADMIN">Make Secondary Admin</option><option value="USER">Make User</option>
        </select>
        <button type="button" disabled={selectedIds.length === 0 || bulkMutation.isPending} onClick={() => setConfirmBulk(true)} className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">Change role</button>
      </div>

      {usersQuery.isError && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{usersQuery.error.message}</p>}
      {usersQuery.isLoading ? <p className="py-8 text-center text-sm text-gray-500">Loading users...</p> : (
        <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm">
          <table className="w-full min-w-[700px] text-left text-sm">
            <thead className="border-b bg-gray-50 text-xs uppercase text-gray-500">
              <tr>
                <th className="px-4 py-3"><input aria-label="Select all eligible users on this page" type="checkbox" checked={Boolean(users?.users.some((u) => u.id !== users.currentUserId && u.role !== "SUPER_ADMIN") && users.users.filter((u) => u.id !== users.currentUserId && u.role !== "SUPER_ADMIN").every((u) => selectedIds.includes(u.id)))} onChange={(event) => setSelectedIds(event.target.checked ? (users?.users.filter((u) => u.id !== users.currentUserId && u.role !== "SUPER_ADMIN").map((u) => u.id) ?? []) : [])} /></th>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Phone</th>
                <th className="px-4 py-3">Current role</th>
                <th className="px-4 py-3">Status</th><th className="px-4 py-3">Joined</th><th className="px-4 py-3">Change role</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {users?.users.map((user) => {
                const isCurrentUser = user.id === users.currentUserId;
                return (
                  <tr key={user.id}>
                    <td className="px-4 py-3"><input type="checkbox" aria-label={`Select ${user.name}`} disabled={isCurrentUser || user.role === "SUPER_ADMIN"} checked={selectedIds.includes(user.id)} onChange={(event) => setSelectedIds((ids) => event.target.checked ? [...new Set([...ids, user.id])] : ids.filter((id) => id !== user.id))} /></td>
                    <td className="px-4 py-3 font-medium text-gray-900">
                      {user.role === "ADMIN" ? (
                        <a
                          href={`/super-admin/admins/${encodeURIComponent(user.id)}/dashboard?tab=overview&search=${encodeURIComponent(search)}&role=${encodeURIComponent(roleFilter)}&page=${page}`}
                          className="text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-900"
                        >
                          View {user.name}&apos;s dashboard
                        </a>
                      ) : user.name}
                    </td>
                    <td className="px-4 py-3 text-gray-600">{user.email}</td>
                    <td className="px-4 py-3 text-gray-600">{user.phone || "—"}</td>
                    <td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${roleBadge[user.role]}`}>{roleNames[user.role]}</span></td>
                    <td className="px-4 py-3"><button type="button" disabled={isCurrentUser || statusMutation.isPending} onClick={() => { if (window.confirm(`${user.isActive ? "Block" : "Unblock"} ${user.name}?`)) statusMutation.mutate({ user, isActive: !user.isActive }); }} className={`rounded-full px-2.5 py-1 text-xs font-semibold ${user.isActive ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>{user.isActive ? "Active · Block" : "Blocked · Unblock"}</button></td>
                    <td className="px-4 py-3 text-gray-600">{formatDate(user.createdAt)}</td>
                    <td className="px-4 py-3">
                      {user.role === "SUPER_ADMIN" ? <span className="text-xs text-gray-400">Protected main admin</span> : <>
                      <select
                        aria-label={`Change role for ${user.name}`}
                        value={user.role}
                        disabled={isCurrentUser || roleMutation.isPending}
                        onChange={(event) => {
          if (isRole(event.target.value)) setPendingChange({ user, role: event.target.value, assetDisposition });
                        }}
                        className="rounded-lg border border-gray-300 bg-white px-2 py-1.5 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <option value="USER">Make User</option>
                        <option value="CONDUCTOR">Make Conductor</option>
                        <option value="ADMIN">Make Admin</option>
                      </select>
                      {isCurrentUser && <span className="ml-2 text-xs text-gray-500">You</span>}
                      </>}
                    </td>
                  </tr>
                );
              })}
              {users?.users.length === 0 && <tr><td colSpan={8} className="px-4 py-8 text-center text-gray-500">No users match these filters.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {users && users.totalPages > 1 && (
        <div className="mt-4 flex items-center justify-between text-sm">
          <span className="text-gray-500">{users.total} users</span>
          <div className="flex items-center gap-3">
            <button disabled={page <= 1} onClick={() => setPage((value) => value - 1)} className="rounded-lg border px-3 py-1.5 disabled:opacity-40">Previous</button>
            <span>Page {users.page} of {users.totalPages}</span>
            <button disabled={page >= users.totalPages} onClick={() => setPage((value) => value + 1)} className="rounded-lg border px-3 py-1.5 disabled:opacity-40">Next</button>
          </div>
        </div>
      )}

      <AlertDialog.Root open={Boolean(pendingChange)} onOpenChange={(open) => { if (!open && !roleMutation.isPending) setPendingChange(null); }}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
          <AlertDialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 space-y-4 rounded-xl bg-white p-6 shadow-xl">
            <AlertDialog.Title className="text-lg font-semibold">Confirm role change</AlertDialog.Title>
            <AlertDialog.Description className="text-sm leading-6 text-gray-600">
              {pendingChange && `Change ${pendingChange.user.name}'s role from ${roleNames[pendingChange.user.role]} to ${roleNames[pendingChange.role]}?`}
            </AlertDialog.Description>
            {pendingChange?.user.role === "ADMIN" && pendingChange.role !== "ADMIN" && <label className="block text-sm font-medium">Operator assets
              <select value={assetDisposition} onChange={(event) => { const value = event.target.value as "TRANSFER_TO_MAIN_ADMIN" | "DEACTIVATE"; setAssetDisposition(value); setPendingChange({ ...pendingChange, assetDisposition: value }); }} className="mt-1 w-full rounded-lg border px-3 py-2">
                <option value="TRANSFER_TO_MAIN_ADMIN">Transfer buses, trips and routes to main admin</option><option value="DEACTIVATE">Deactivate the operator&apos;s resources</option>
              </select>
            </label>}
            <div className="flex justify-end gap-3">
              <AlertDialog.Cancel disabled={roleMutation.isPending} className="rounded-lg border px-4 py-2 text-sm font-medium disabled:opacity-50">Cancel</AlertDialog.Cancel>
              <button
                type="button"
                disabled={!pendingChange || roleMutation.isPending}
                onClick={() => { if (pendingChange) roleMutation.mutate(pendingChange); }}
                className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {roleMutation.isPending ? "Saving..." : "Confirm"}
              </button>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
      <AlertDialog.Root open={confirmBulk} onOpenChange={(open) => { if (!bulkMutation.isPending) setConfirmBulk(open); }}>
        <AlertDialog.Portal><AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/50" /><AlertDialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 space-y-4 rounded-xl bg-white p-6 shadow-xl">
          <AlertDialog.Title className="text-lg font-semibold">Confirm bulk role change</AlertDialog.Title>
          <AlertDialog.Description className="text-sm text-gray-600">Change {selectedIds.length} selected accounts to {roleNames[bulkRole]}?</AlertDialog.Description>
          {bulkRole !== "ADMIN" && <label className="block text-sm font-medium">Operator assets
            <select value={assetDisposition} onChange={(event) => setAssetDisposition(event.target.value as "TRANSFER_TO_MAIN_ADMIN" | "DEACTIVATE")} className="mt-1 w-full rounded-lg border px-3 py-2"><option value="TRANSFER_TO_MAIN_ADMIN">Transfer buses, trips and routes to main admin</option><option value="DEACTIVATE">Deactivate operator resources</option></select>
          </label>}
          <div className="flex justify-end gap-3"><AlertDialog.Cancel disabled={bulkMutation.isPending} className="rounded-lg border px-4 py-2">Cancel</AlertDialog.Cancel><button type="button" disabled={bulkMutation.isPending} onClick={() => bulkMutation.mutate()} className="rounded-lg bg-brand-600 px-4 py-2 font-semibold text-white">{bulkMutation.isPending ? "Saving..." : "Confirm"}</button></div>
        </AlertDialog.Content></AlertDialog.Portal>
      </AlertDialog.Root>
      <AlertDialog.Root open={Boolean(promoteRole)} onOpenChange={(open) => {
        if (promoteMutation.isPending) return;
        if (!open) { setPromoteRole(null); setPromoteIds([]); }
      }}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
          <AlertDialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[90vh] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col gap-4 rounded-xl bg-white p-5 shadow-xl sm:p-6">
            <div>
              <AlertDialog.Title className="text-lg font-semibold">Add {promoteRole === "ADMIN" ? "Secondary Admin" : "Conductor"}</AlertDialog.Title>
              <AlertDialog.Description className="mt-1 text-sm text-gray-600">Search existing user accounts and select one or more to promote. No new account will be created.</AlertDialog.Description>
            </div>
            <input
              aria-label="Search existing users to promote"
              value={promoteSearch}
              onChange={(event) => { setPromoteSearch(event.target.value); setPromotePage(1); }}
              placeholder="Search name, email, or phone"
              className="w-full rounded-lg border border-gray-300 px-3 py-2"
            />
            <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border">
              {promotionCandidatesQuery.isLoading ? <p className="p-4 text-sm text-gray-500">Loading users...</p> : null}
              {promotionCandidatesQuery.isError ? <p role="alert" className="p-4 text-sm text-red-700">{promotionCandidatesQuery.error.message}</p> : null}
              {promotionCandidatesQuery.data?.users.map((candidate) => (
                <label key={candidate.id} className="flex cursor-pointer items-center gap-3 border-b px-4 py-3 last:border-b-0 hover:bg-gray-50">
                  <input type="checkbox" checked={promoteIds.includes(candidate.id)} onChange={(event) => setPromoteIds((ids) => event.target.checked ? [...new Set([...ids, candidate.id])] : ids.filter((id) => id !== candidate.id))} />
                  <span className="min-w-0"><span className="block font-medium">{candidate.name}</span><span className="block break-all text-xs text-gray-500">{candidate.email}{candidate.phone ? ` · ${candidate.phone}` : ""}</span></span>
                </label>
              ))}
              {promotionCandidatesQuery.data?.users.length === 0 && <p className="p-4 text-sm text-gray-500">No user accounts match this search.</p>}
            </div>
            {promotionCandidatesQuery.data && promotionCandidatesQuery.data.totalPages > 1 && <div className="flex items-center justify-between text-sm">
              <button type="button" disabled={promotePage <= 1} onClick={() => setPromotePage((value) => value - 1)} className="rounded-lg border px-3 py-1.5 disabled:opacity-40">Previous</button>
              <span>Page {promotionCandidatesQuery.data.page} of {promotionCandidatesQuery.data.totalPages}</span>
              <button type="button" disabled={promotePage >= promotionCandidatesQuery.data.totalPages} onClick={() => setPromotePage((value) => value + 1)} className="rounded-lg border px-3 py-1.5 disabled:opacity-40">Next</button>
            </div>}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
              <span className="text-sm text-gray-600">{promoteIds.length} selected</span>
              <div className="flex gap-2"><AlertDialog.Cancel disabled={promoteMutation.isPending} className="rounded-lg border px-4 py-2 text-sm font-medium">Cancel</AlertDialog.Cancel><button type="button" disabled={!promoteIds.length || promoteMutation.isPending} onClick={() => promoteMutation.mutate()} className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{promoteMutation.isPending ? "Promoting..." : "Promote selected"}</button></div>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </div>
  );
}

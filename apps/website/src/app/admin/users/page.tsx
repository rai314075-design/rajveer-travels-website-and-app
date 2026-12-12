"use client";

import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

type Role = "USER" | "CONDUCTOR" | "ADMIN";
type User = { id: string; name: string; email: string; phone: string | null; role: Role };
type UserList = {
  users: User[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  currentUserId: string;
};
type PendingRoleChange = { user: User; role: Role };

const roleNames: Record<Role, string> = { USER: "User", CONDUCTOR: "Conductor", ADMIN: "Admin" };
function isRole(value: string): value is Role {
  return value === "USER" || value === "CONDUCTOR" || value === "ADMIN";
}
const roleBadge: Record<Role, string> = {
  USER: "bg-gray-100 text-gray-700",
  CONDUCTOR: "bg-blue-100 text-blue-800",
  ADMIN: "bg-purple-100 text-purple-800",
};

async function loadUsers(search: string, role: string, page: number): Promise<UserList> {
  const params = new URLSearchParams({ search, page: String(page) });
  if (role) params.set("role", role);
  const response = await fetch(`/api/admin/users?${params}`);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Could not load users.");
  return data as UserList;
}

export default function AdminUsersPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [page, setPage] = useState(1);
  const [pendingChange, setPendingChange] = useState<PendingRoleChange | null>(null);

  const usersQuery = useQuery({
    queryKey: ["admin-users", search, roleFilter, page],
    queryFn: () => loadUsers(search, roleFilter, page),
  });
  const roleMutation = useMutation({
    mutationFn: async ({ user, role }: PendingRoleChange) => {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(user.id)}/role`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role }),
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

  const users = usersQuery.data;

  return (
    <div className="min-w-0 p-3 sm:p-6">
      <h1 className="mb-2 text-2xl font-bold">Users / Roles</h1>
      <p className="mb-6 text-sm text-gray-600">Promote existing accounts to conductor or admin, or return them to user access.</p>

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
          <option value="ADMIN">Admin</option>
        </select>
      </div>

      {usersQuery.isError && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{usersQuery.error.message}</p>}
      {usersQuery.isLoading ? <p className="py-8 text-center text-sm text-gray-500">Loading users...</p> : (
        <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm">
          <table className="w-full min-w-[700px] text-left text-sm">
            <thead className="border-b bg-gray-50 text-xs uppercase text-gray-500">
              <tr>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Phone</th>
                <th className="px-4 py-3">Current role</th>
                <th className="px-4 py-3">Change role</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {users?.users.map((user) => {
                const isCurrentUser = user.id === users.currentUserId;
                return (
                  <tr key={user.id}>
                    <td className="px-4 py-3 font-medium text-gray-900">{user.name}</td>
                    <td className="px-4 py-3 text-gray-600">{user.email}</td>
                    <td className="px-4 py-3 text-gray-600">{user.phone || "—"}</td>
                    <td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${roleBadge[user.role]}`}>{roleNames[user.role]}</span></td>
                    <td className="px-4 py-3">
                      <select
                        aria-label={`Change role for ${user.name}`}
                        value={user.role}
                        disabled={isCurrentUser || roleMutation.isPending}
                        onChange={(event) => {
                          if (isRole(event.target.value)) setPendingChange({ user, role: event.target.value });
                        }}
                        className="rounded-lg border border-gray-300 bg-white px-2 py-1.5 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <option value="USER">Make User</option>
                        <option value="CONDUCTOR">Make Conductor</option>
                        <option value="ADMIN">Make Admin</option>
                      </select>
                      {isCurrentUser && <span className="ml-2 text-xs text-gray-500">You</span>}
                    </td>
                  </tr>
                );
              })}
              {users?.users.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-gray-500">No users match these filters.</td></tr>}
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
    </div>
  );
}

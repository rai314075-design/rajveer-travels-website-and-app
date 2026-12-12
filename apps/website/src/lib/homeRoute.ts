import type { Role } from "@prisma/client";

export function getHomeRouteForRole(role: Role | string): string {
  switch (role) {
    case "SUPER_ADMIN": return "/super-admin/dashboard";
    case "ADMIN": return "/admin/dashboard";
    case "CONDUCTOR": return "/conductor/dashboard";
    default: return "/";
  }
}

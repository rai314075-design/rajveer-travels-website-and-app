const path = require("node:path");
const { loadEnvConfig } = require("@next/env");
const { PrismaClient } = require("@prisma/client");
const { PrismaPg } = require("@prisma/adapter-pg");

const appRoot = path.resolve(__dirname, "..");
loadEnvConfig(appRoot);

async function main() {
  const email = process.env.MAIN_ADMIN_EMAIL?.trim().toLowerCase();
  if (!email) throw new Error("MAIN_ADMIN_EMAIL is required. Set it to the intended main administrator's email.");
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required to inspect the role migration.");
  const dryRun = process.argv.includes("--dry-run");
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

  try {
    await prisma.$transaction(async (tx) => {
      const main = await tx.user.findUnique({ where: { email }, select: { id: true, name: true, email: true, role: true } });
      if (!main) throw new Error(`MAIN_ADMIN_EMAIL (${email}) does not match an existing user. No changes were made.`);

      const adminUsers = await tx.user.findMany({ where: { role: "ADMIN", id: { not: main.id } }, select: { id: true, name: true, email: true, role: true } });
      const promotionLogs = await tx.auditLog.findMany({ where: { action: "USER_ROLE_CHANGED", targetId: { in: adminUsers.map((user) => user.id) } }, select: { targetId: true, after: true } });
      const promotedThroughFlow = new Set(promotionLogs.filter((log) => log.after && typeof log.after === "object" && log.after.role === "ADMIN").map((log) => log.targetId));
      const resetUsers = adminUsers.filter((user) => !promotedThroughFlow.has(user.id));
      const mainNeedsPromotion = main.role !== "SUPER_ADMIN";
      const transferOwnerIds = [...resetUsers.map((user) => user.id), "system-owner-bootstrap"];

      console.log(`${dryRun ? "DRY RUN: " : ""}Main admin: ${main.name} <${main.email}> (${main.role} -> SUPER_ADMIN${mainNeedsPromotion ? "" : ", unchanged"})`);
      if (resetUsers.length === 0) console.log("No unverified legacy admin accounts need resetting.");
      for (const user of resetUsers) console.log(`${dryRun ? "Would change" : "Changing"}: ${user.name} <${user.email}> ${user.role} -> USER`);
      for (const user of adminUsers.filter((item) => promotedThroughFlow.has(item.id))) console.log(`Preserving promotion: ${user.name} <${user.email}> ADMIN (promotion audit found)`);
      const [buses, routes, vehicles] = await Promise.all([
        tx.bus.count({ where: { ownerId: { in: transferOwnerIds } } }),
        tx.route.count({ where: { ownerId: { in: transferOwnerIds } } }),
        tx.vehicle.count({ where: { ownerId: { in: transferOwnerIds } } }),
      ]);
      console.log(`Operator resources to assign to the main admin: ${buses} buses, ${routes} routes, ${vehicles} vehicles.`);

      if (dryRun) return;
      await tx.user.update({ where: { id: main.id }, data: { role: "SUPER_ADMIN", isActive: true } });
      if (resetUsers.length) {
        const ids = resetUsers.map((user) => user.id);
        await Promise.all([
          tx.bus.updateMany({ where: { ownerId: { in: transferOwnerIds } }, data: { ownerId: main.id } }),
          tx.route.updateMany({ where: { ownerId: { in: transferOwnerIds } }, data: { ownerId: main.id } }),
          tx.vehicle.updateMany({ where: { ownerId: { in: transferOwnerIds } }, data: { ownerId: main.id } }),
          tx.user.updateMany({ where: { id: { in: ids } }, data: { role: "USER" } }),
        ]);
      } else {
        await Promise.all([
          tx.bus.updateMany({ where: { ownerId: "system-owner-bootstrap" }, data: { ownerId: main.id } }),
          tx.route.updateMany({ where: { ownerId: "system-owner-bootstrap" }, data: { ownerId: main.id } }),
          tx.vehicle.updateMany({ where: { ownerId: "system-owner-bootstrap" }, data: { ownerId: main.id } }),
        ]);
      }
      const mainAdminCount = await tx.user.count({ where: { role: "SUPER_ADMIN" } });
      if (mainAdminCount < 1) throw new Error("Migration failed to leave at least one SUPER_ADMIN.");
      console.log("Role migration completed.");
    }, { isolationLevel: "Serializable", maxWait: 15000, timeout: 60000 });
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

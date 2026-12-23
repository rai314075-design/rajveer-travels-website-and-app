import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export async function ensureConfiguredMainAdmin() {
  const email = (process.env.MAIN_ADMIN_EMAIL || process.env.SUPER_ADMIN_EMAIL)?.trim().toLowerCase();
  if (!email) return;

  await prisma.$transaction(async (tx) => {
    if (await tx.user.count({ where: { role: "SUPER_ADMIN" } })) return;
    const main = await tx.user.findUnique({ where: { email }, select: { id: true, role: true } });
    if (!main) throw new Error(`No user found for MAIN_ADMIN_EMAIL (${email}); cannot bootstrap the main admin.`);
    await tx.user.update({ where: { id: main.id }, data: { role: "SUPER_ADMIN", isActive: true } });
    // A transaction has one PostgreSQL client; keep its statements sequential.
    await tx.bus.updateMany({ where: { ownerId: "system-owner-bootstrap" }, data: { ownerId: main.id } });
    await tx.route.updateMany({ where: { ownerId: "system-owner-bootstrap" }, data: { ownerId: main.id } });
    await tx.vehicle.updateMany({ where: { ownerId: "system-owner-bootstrap" }, data: { ownerId: main.id } });
    console.info(`Bootstrapped ${email} as SUPER_ADMIN (previous role: ${main.role}).`);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

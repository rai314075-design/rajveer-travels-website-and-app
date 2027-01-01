const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
const OLD = "muzarfarpur";
const CORRECT = "Muzaffarpur";
const corrected = (value) => typeof value === "string" && value.trim().toLocaleLowerCase() === OLD ? CORRECT : value;

async function main() {
  const result = await prisma.$transaction(async (tx) => {
    const routes = await tx.route.findMany({
      where: { OR: [
        { source: { equals: OLD, mode: "insensitive" } },
        { destination: { equals: OLD, mode: "insensitive" } },
        { pickupPoint: { equals: OLD, mode: "insensitive" } },
        { dropPoint: { equals: OLD, mode: "insensitive" } },
      ] },
      select: { id: true, source: true, destination: true, pickupPoint: true, dropPoint: true },
    });
    const stops = await tx.route.findMany({ select: { id: true, stops: true } });
    let routeFields = 0;
    for (const route of routes) {
      const data = {};
      for (const field of ["source", "destination", "pickupPoint", "dropPoint"]) {
        const value = corrected(route[field]);
        if (value !== route[field]) data[field] = value;
      }
      if (Object.keys(data).length) { await tx.route.update({ where: { id: route.id }, data }); routeFields += Object.keys(data).length; }
    }
    let stopDocuments = 0;
    for (const route of stops) {
      if (!Array.isArray(route.stops)) continue;
      let changed = false;
      const next = route.stops.map((stop) => {
        if (!stop || typeof stop !== "object" || Array.isArray(stop)) return stop;
        const name = corrected(stop.name); const point = corrected(stop.point);
        if (name === stop.name && point === stop.point) return stop;
        changed = true;
        return { ...stop, ...(name !== stop.name ? { name } : {}), ...(point !== stop.point ? { point } : {}) };
      });
      if (changed) { await tx.route.update({ where: { id: route.id }, data: { stops: next } }); stopDocuments += 1; }
    }
    const cityPoints = await tx.routePoint.updateMany({ where: { city: { equals: OLD, mode: "insensitive" } }, data: { city: CORRECT } });
    const namedPoints = await tx.routePoint.updateMany({ where: { name: { equals: OLD, mode: "insensitive" } }, data: { name: CORRECT } });
    return { routeFields, stopDocuments, routePointCities: cityPoints.count, routePointNames: namedPoints.count };
  });
  console.log(`Corrected stored place-name values: ${JSON.stringify(result)}`);
}

main().catch((error) => { console.error("Place-name correction failed; transaction was rolled back.", error); process.exitCode = 1; }).finally(() => prisma.$disconnect());

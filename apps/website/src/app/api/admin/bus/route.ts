import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";
import { ownedBusWhere } from "@/lib/ownership";
import { writeAuditLog } from "@/lib/auditLog";
import { connectMongo } from "@/lib/mongodb";
import Bus from "@/models/Bus";
import BusLayout from "@/models/BusLayout";

export const dynamic = "force-dynamic";

const seatSchema = z.object({
  seatNo: z.string().trim().min(1).max(12),
  row: z.number().int().min(0).max(19),
  col: z.number().int().min(0).max(11),
  deck: z.enum(["LOWER", "UPPER"]),
  type: z.enum(["SEATER", "SLEEPER"]),
  orientation: z.enum(["VERTICAL", "HORIZONTAL"]),
  addOn: z.number().min(0).optional().default(0),
  price: z.number().min(0).optional(),
  genderRestriction: z.enum(["ANY", "FEMALE", "MALE"]),
  status: z.enum(["AVAILABLE", "LOCKED", "BOOKED"]),
});

const layoutSchema = z.object({
  busNumber: z.string().trim().min(2).max(40),
  operator: z.string().trim().min(2).max(100),
  description: z.string().trim().max(1000).optional().default(""),
  rows: z.number().int().min(1).max(20),
  cols: z.number().int().min(1).max(12),
  decks: z.array(z.enum(["LOWER", "UPPER"])).min(1),
  seats: z.array(seatSchema).max(240),
});

export async function GET(req: NextRequest) {
  const guard = await requireAdmin(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });

  const ownedBuses = await prisma.bus.findMany({ where: ownedBusWhere(guard.user), select: { busNumber: true } });

  await connectMongo();
  const buses = await Bus.find(guard.user.role === "SUPER_ADMIN" ? {} : { busNumber: { $in: ownedBuses.map((bus) => bus.busNumber) } }).sort({ createdAt: -1 }).lean();
  const layouts = await BusLayout.find({ busId: { $in: buses.map((bus) => bus._id) } }).lean();
  const layoutByBus = new Map(layouts.map((layout) => [layout.busId.toString(), layout]));

  return NextResponse.json(buses.map((bus) => {
    const busId = String(bus._id);
    const layout = layoutByBus.get(busId);
    const seats = layout?.seats as unknown as Array<{ addOn?: number; price?: number }> | undefined;
    return {
      id: busId,
      busNumber: bus.busNumber,
      operator: bus.operator,
      description: bus.description || "",
      layoutId: layout ? String(layout._id) : null,
      rows: layout?.rows || 0,
      cols: layout?.cols || 0,
      seatCount: layout?.seats.length || 0,
      decks: layout?.decks || [],
      seats: seats?.map((seat) => ({ ...seat, addOn: seat.addOn ?? 0, price: seat.price ?? 0 })) || [],
    };
  }));
}

export async function POST(req: NextRequest) {
  const guard = await requireAdmin(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });

  const parsed = layoutSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  // Seat numbers become the trip's public seat identifiers. They must be
  // unique across the whole vehicle because Trip.Seat has no deck column.
  const seenSeatNumbers = new Set<string>();
  const duplicateSeat = parsed.data.seats.find((seat) => {
    const normalizedSeatNumber = seat.seatNo.trim().toUpperCase();
    if (seenSeatNumbers.has(normalizedSeatNumber)) return true;
    seenSeatNumbers.add(normalizedSeatNumber);
    return false;
  });
  if (duplicateSeat) {
    return NextResponse.json({ error: `Seat number “${duplicateSeat.seatNo}” is used more than once. Give every seat a unique number across all decks.` }, { status: 400 });
  }

  try {
    const ownerBus = await prisma.bus.findFirst({ where: { busNumber: parsed.data.busNumber, ...ownedBusWhere(guard.user) }, select: { id: true, ownerId: true } });
    if (!ownerBus) return NextResponse.json({ error: "Create the bus under your operator account before saving its layout." }, { status: 404 });
    // Retired vehicles may still back historical trips, so only edit an active vehicle.
    let prismaVehicle = await prisma.vehicle.findFirst({
      where: { name: parsed.data.busNumber, isActive: true },
    });
    if (prismaVehicle) {
      const [tripCount, reservationCount] = await Promise.all([
        prisma.trip.count({ where: { vehicleId: prismaVehicle.id } }),
        prisma.seatReservation.count({ where: { seatTemplate: { vehicleId: prismaVehicle.id } } }),
      ]);
      if (tripCount > 0 || reservationCount > 0) {
        return NextResponse.json({ error: "This bus layout is assigned to trips or seat reservations and cannot be changed. Remove those references first." }, { status: 409 });
      }
    }

    await connectMongo();
    const bus = await Bus.findOneAndUpdate(
      { busNumber: parsed.data.busNumber },
      {
        busNumber: parsed.data.busNumber,
        ownerId: ownerBus.ownerId,
        operator: parsed.data.operator,
        description: parsed.data.description,
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );

    const layout = await BusLayout.findOneAndUpdate(
      { busId: bus._id },
      {
        busId: bus._id,
        rows: parsed.data.rows,
        cols: parsed.data.cols,
        decks: parsed.data.decks,
        seats: parsed.data.seats,
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );

    if (!prismaVehicle) {
      prismaVehicle = await prisma.vehicle.create({
        data: {
          name: parsed.data.busNumber,
          ownerId: ownerBus.ownerId,
          totalDecks: parsed.data.decks.length,
          seatTemplates: {
            create: parsed.data.seats.map((seat) => ({
              seatNumber: seat.seatNo,
              deck: seat.deck,
              type: seat.type === "SEATER" ? "SEAT" : "SLEEPER",
              rowSpan: 1,
              colSpan: 1,
              addOn: seat.addOn,
              xPosition: seat.col,
              yPosition: seat.row,
            })),
          },
        },
      });
    } else {
      // Keep the relational seat templates in sync with the edited Mongo layout.
      // A trip created from stale templates could otherwise reintroduce old or
      // duplicate seat numbers even after the admin fixes the layout.
      prismaVehicle = await prisma.$transaction(async (tx) => {
        await tx.seatTemplate.deleteMany({ where: { vehicleId: prismaVehicle!.id } });
        return tx.vehicle.update({
          where: { id: prismaVehicle!.id },
          data: {
            totalDecks: parsed.data.decks.length,
            seatTemplates: {
              create: parsed.data.seats.map((seat) => ({
                seatNumber: seat.seatNo,
                deck: seat.deck,
                type: seat.type === "SEATER" ? "SEAT" : "SLEEPER",
                rowSpan: 1,
                colSpan: 1,
                addOn: seat.addOn,
                xPosition: seat.col,
                yPosition: seat.row,
              })),
            },
          },
        });
      });
    }

    await prisma.auditLog.create({ data: { actorId: guard.user.id, action: "BUS_LAYOUT_SAVED", targetId: ownerBus.id, after: { busNumber: bus.busNumber, seats: parsed.data.seats.length } } });
    return NextResponse.json({
      bus: { id: bus._id.toString(), busNumber: bus.busNumber, operator: bus.operator, description: bus.description || "" },
      layout: { id: layout._id.toString(), rows: layout.rows, cols: layout.cols, decks: layout.decks, seats: layout.seats },
      vehicle: { id: prismaVehicle.id, name: prismaVehicle.name, totalDecks: prismaVehicle.totalDecks },
    }, { status: 201 });
  } catch (error) {
    console.error("Failed to save bus layout", error);
    return NextResponse.json({ error: "Could not save layout. Check the MongoDB connection." }, { status: 503 });
  }
}

export async function DELETE(req: NextRequest) {
  const guard = await requireAdmin(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });

  const busNumber = new URL(req.url).searchParams.get("busNumber")?.trim();
  if (!busNumber) {
    return NextResponse.json({ error: "Bus number is required" }, { status: 400 });
  }

  let deactivatedVehicleId: string | null = null;
  let mongoLayoutDeleted = false;
  try {
    const ownerBus = await prisma.bus.findFirst({ where: { busNumber, ...ownedBusWhere(guard.user) }, select: { id: true, ownerId: true } });
    if (!ownerBus) return NextResponse.json({ error: "Bus not found" }, { status: 404 });
    await connectMongo();
    const [bus] = await Bus.find({ busNumber }).limit(1).lean();
    if (!bus) return NextResponse.json({ error: "Bus not found" }, { status: 404 });

    const layout = await BusLayout.findOne({ busId: bus._id });
    if (!layout) return NextResponse.json({ error: "This bus has no saved layout" }, { status: 404 });

    const vehicle = await prisma.vehicle.findFirst({ where: { name: busNumber, isActive: true } });
    let historyPreserved = false;
    if (vehicle) {
      if (vehicle.isActive) {
        await prisma.vehicle.update({ where: { id: vehicle.id }, data: { isActive: false } });
        deactivatedVehicleId = vehicle.id;
      }

      const [activeTripCount, tripCount, reservationCount] = await Promise.all([
        prisma.trip.count({
          where: { vehicleId: vehicle.id, isActive: true, arrivalTime: { gte: new Date() } },
        }),
        prisma.trip.count({ where: { vehicleId: vehicle.id } }),
        prisma.seatReservation.count({ where: { seatTemplate: { vehicleId: vehicle.id } } }),
      ]);
      if (activeTripCount > 0) {
        if (deactivatedVehicleId) {
          await prisma.vehicle.update({ where: { id: deactivatedVehicleId }, data: { isActive: true } });
          deactivatedVehicleId = null;
        }
        return NextResponse.json({
          error: `Cannot delete this layout because ${activeTripCount} upcoming or in-progress trip${activeTripCount === 1 ? " still uses" : "s still use"} this bus. Remove or reassign those trips first.`,
        }, { status: 409 });
      }
      historyPreserved = tripCount > 0 || reservationCount > 0;
    }

    try {
      const deleteResult = await BusLayout.deleteOne({ busId: bus._id });
      if (deleteResult.deletedCount !== 1) throw new Error("The saved layout was not found during deletion.");
      mongoLayoutDeleted = true;
      // Keep archived vehicles and seat templates when trip or reservation history references them.
      if (vehicle && !historyPreserved) {
        await prisma.$transaction(async (tx) => {
          await tx.seatTemplate.deleteMany({ where: { vehicleId: vehicle.id } });
          await tx.vehicle.delete({ where: { id: vehicle.id } });
        });
      }
    } catch (error) {
      // Restore the Mongo layout if the relational records could not be removed.
      if (mongoLayoutDeleted) await BusLayout.create(layout.toObject()).catch(() => undefined);
      throw error;
    }

    deactivatedVehicleId = null;
    await prisma.auditLog.create({ data: { actorId: guard.user.id, action: "BUS_LAYOUT_DELETED", targetId: ownerBus.id, before: { busNumber, ownerId: ownerBus.ownerId } } });
    return NextResponse.json({ success: true, historyPreserved });
  } catch (error) {
    if (deactivatedVehicleId) {
      await prisma.vehicle.update({ where: { id: deactivatedVehicleId }, data: { isActive: true } }).catch(() => undefined);
    }
    console.error("Failed to delete bus layout", error);
    return NextResponse.json({ error: "Could not delete layout. Check the database connection and try again." }, { status: 503 });
  }
}

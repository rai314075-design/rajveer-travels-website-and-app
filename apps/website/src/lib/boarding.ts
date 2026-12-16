import type { Prisma } from "@prisma/client";

type BoardingRecord = { seatNumber: string; boardedAt: Date; boardedBy: string };

export class BoardingConflictError extends Error {
  constructor() {
    super("One or more requested seats were already boarded.");
    this.name = "BoardingConflictError";
  }
}

export function getBoardingState(input: {
  seatNumbers: string[];
  records: BoardingRecord[];
  legacyStatus?: string;
  legacyBoardedAt?: Date | null;
  legacyBoardedBy?: string | null;
}) {
  const records = new Map(input.records.map((record) => [record.seatNumber, record]));
  const legacyFullyBoarded = input.records.length === 0 && (input.legacyStatus === "BOARDED" || Boolean(input.legacyBoardedAt));
  const boardedSeatNumbers = input.seatNumbers.filter((seatNumber) => legacyFullyBoarded || records.has(seatNumber));
  const remainingSeatNumbers = input.seatNumbers.filter((seatNumber) => !boardedSeatNumbers.includes(seatNumber));
  const bySeat = Object.fromEntries(input.seatNumbers.map((seatNumber) => {
    const record = records.get(seatNumber);
    return [seatNumber, record
      ? { boarded: true, boardedAt: record.boardedAt.toISOString(), boardedBy: record.boardedBy }
      : legacyFullyBoarded
        ? { boarded: true, boardedAt: input.legacyBoardedAt?.toISOString() ?? null, boardedBy: input.legacyBoardedBy ?? null }
        : { boarded: false, boardedAt: null, boardedBy: null }];
  }));
  return { boardedSeatNumbers, remainingSeatNumbers, bySeat, allBoarded: input.seatNumbers.length > 0 && remainingSeatNumbers.length === 0 };
}

export async function boardSeatsAtomically(tx: Prisma.TransactionClient, input: {
  bookingId: string;
  seatNumbers: string[];
  allSeatNumbers: string[];
  actorId: string;
  manualReason?: string | null;
  now: Date;
}) {
  const inserted = await tx.boardingRecord.createMany({
    data: input.seatNumbers.map((seatNumber) => ({
      bookingId: input.bookingId,
      seatNumber,
      boardedAt: input.now,
      boardedBy: input.actorId,
      manualReason: input.manualReason ?? null,
    })),
    skipDuplicates: true,
  });
  if (inserted.count !== input.seatNumbers.length) throw new BoardingConflictError();

  const records = await tx.boardingRecord.findMany({
    where: { bookingId: input.bookingId },
    orderBy: { boardedAt: "desc" },
    select: { seatNumber: true, boardedAt: true, boardedBy: true },
  });
  const boardedSeats = new Set(records.map((record) => record.seatNumber));
  const allBoarded = input.allSeatNumbers.length > 0 && input.allSeatNumbers.every((seatNumber) => boardedSeats.has(seatNumber));

  const updated = await tx.booking.updateMany({
    where: {
      id: input.bookingId,
      status: { in: ["CONFIRMED", "BOARDED"] },
      paymentStatus: "PAID",
      payment: { is: { status: "PAID" } },
    },
    data: {
      status: allBoarded ? "BOARDED" : "CONFIRMED",
      boardedAt: records[0]?.boardedAt ?? null,
      boardedBy: records[0]?.boardedBy ?? null,
      scannedById: allBoarded ? input.actorId : null,
    },
  });
  if (updated.count !== 1) throw new Error("Booking status changed while recording boarding");
  return { insertedCount: inserted.count, allBoarded };
}

export async function undoBoardedSeat(tx: Prisma.TransactionClient, input: {
  bookingId: string;
  seatNumber: string;
  actorId: string;
  actorRole: string;
  reason?: string;
  ip: string | null;
  now: Date;
}) {
  const record = await tx.boardingRecord.findUnique({ where: { bookingId_seatNumber: { bookingId: input.bookingId, seatNumber: input.seatNumber } } });
  if (!record) return { removed: false as const, reason: "NOT_BOARDED" as const };
  const removed = await tx.boardingRecord.deleteMany({ where: { id: record.id, bookingId: input.bookingId, seatNumber: input.seatNumber } });
  if (removed.count !== 1) return { removed: false as const, reason: "CHANGED" as const };
  const remaining = await tx.boardingRecord.findMany({ where: { bookingId: input.bookingId }, orderBy: { boardedAt: "desc" }, select: { boardedAt: true, boardedBy: true } });
  await tx.booking.updateMany({
    where: { id: input.bookingId, status: "BOARDED" },
    data: remaining.length
      ? { status: "CONFIRMED", boardedAt: remaining[0].boardedAt, boardedBy: remaining[0].boardedBy, scannedById: null }
      : { status: "CONFIRMED", boardedAt: null, boardedBy: null, scannedById: null },
  });
  await tx.auditLog.create({
    data: {
      actorId: input.actorId,
      action: "PASSENGER_BOARDING_UNDONE",
      targetId: input.bookingId,
      before: { seatNumber: input.seatNumber, boardedAt: record.boardedAt.toISOString(), boardedBy: record.boardedBy },
      after: { actorRole: input.actorRole, undoneAt: input.now.toISOString(), ip: input.ip, ...(input.reason ? { reason: input.reason } : {}) },
    },
  });
  return { removed: true as const, record };
}

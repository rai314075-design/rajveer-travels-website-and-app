import test from "node:test";
import assert from "node:assert/strict";
import {
  getCheckingWindow,
  getCheckingWindowState,
  getCheckingWindowMessage,
} from "../src/checkingWindow.ts";
import { ROLES } from "../src/roles.ts";
import { CreateBookingSchema } from "../src/api-types.ts";

test("getCheckingWindow opens 3h before and closes 2h after departure", () => {
  const departure = new Date("2026-12-30T10:00:00.000Z");
  const window = getCheckingWindow(departure);
  assert.ok(window);
  assert.equal(window.opensAt.toISOString(), "2026-12-30T07:00:00.000Z");
  assert.equal(window.closesAt.toISOString(), "2026-12-30T12:00:00.000Z");
});

test("getCheckingWindowState reports before, open, closed, and invalid", () => {
  const window = getCheckingWindow("2026-12-30T10:00:00.000Z");
  assert.equal(getCheckingWindowState(window, new Date("2026-12-30T06:59:59.000Z")), "before");
  assert.equal(getCheckingWindowState(window, new Date("2026-12-30T07:00:00.000Z")), "open");
  assert.equal(getCheckingWindowState(window, new Date("2026-12-30T12:00:00.000Z")), "open");
  assert.equal(getCheckingWindowState(window, new Date("2026-12-30T12:00:01.000Z")), "closed");
  assert.equal(getCheckingWindowState(null), "invalid");
  assert.match(getCheckingWindowMessage(null, "invalid"), /unavailable/i);
});

test("ROLES defines the four expected role constants", () => {
  assert.deepEqual(ROLES, {
    USER: "USER",
    CONDUCTOR: "CONDUCTOR",
    ADMIN: "ADMIN",
    SUPER_ADMIN: "SUPER_ADMIN",
  });
});

test("CreateBookingSchema enforces 1 to 6 seats and disability checkbox rule", () => {
  const valid = CreateBookingSchema.safeParse({
    tripId: "trip_1",
    seatTemplateIds: ["seat_1"],
    passengers: [
      {
        seatNumber: "A1",
        name: "Asha Devi",
        phone: "9876543210",
        gender: "FEMALE",
        hasDisability: false,
      },
    ],
  });
  assert.equal(valid.success, true);

  const tooMany = CreateBookingSchema.safeParse({
    tripId: "trip_1",
    seatTemplateIds: ["1", "2", "3", "4", "5", "6", "7"],
  });
  assert.equal(tooMany.success, false);

  const invalidDisability = CreateBookingSchema.safeParse({
    tripId: "trip_1",
    seatTemplateIds: ["seat_1"],
    passengers: [
      {
        seatNumber: "A1",
        name: "Ravi Kumar",
        phone: "9876543210",
        gender: "MALE",
        hasDisability: false,
        disabilityType: "MOBILITY",
      },
    ],
  });
  assert.equal(invalidDisability.success, false);
});

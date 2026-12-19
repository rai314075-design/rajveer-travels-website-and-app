/**
 * Shared API types and response schemas for both web and mobile apps
 * All types are exported from @rajveer/shared package
 */

import { z } from "zod";

// ============================================
// Base Response Types
// ============================================

export const ApiResponseSchema = z.object({
  success: z.boolean(),
  data: z.unknown().optional(),
  error: z.string().optional(),
  message: z.string().optional(),
  status: z.number().int().optional(),
  code: z.string().optional(),
});

export type ApiResponse<T = unknown> = z.infer<typeof ApiResponseSchema> & { data?: T };

export const PaginatedResponseSchema = <T extends z.ZodTypeAny>(itemSchema: T) =>
  z.object({
    items: z.array(itemSchema),
    total: z.number().int().nonnegative(),
    page: z.number().int().positive(),
    pageSize: z.number().int().positive(),
    totalPages: z.number().int().nonnegative(),
  });

// ============================================
// Route Response Types
// ============================================

export const RouteListResponseSchema = z.object({
  routes: z.array(
    z.object({
      id: z.string(),
      source: z.string(),
      destination: z.string(),
      pickupPoint: z.string().nullable(),
      dropPoint: z.string().nullable(),
    })
  ),
});

export type RouteListResponse = z.infer<typeof RouteListResponseSchema>;

// ============================================
// Auth & Session Types
// ============================================

export const AuthTokensSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  expiresIn: z.number().int().positive(),
  tokenType: z.literal("Bearer"),
});

export type AuthTokens = z.infer<typeof AuthTokensSchema>;

export const UserProfileSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  phone: z.string().nullable(),
  address: z.string().nullable(),
  language: z.enum(["ENGLISH", "HINDI"]),
  phoneVerified: z.boolean(),
  emailVerified: z.boolean(),
  role: z.enum(["USER", "ADMIN", "CONDUCTOR", "SUPER_ADMIN"]),
  bannedUntil: z.string().nullable().optional(),
  createdAt: z.string(),
});

export type UserProfile = z.infer<typeof UserProfileSchema>;

export const UserResponseSchema = z.object({
  token: z.string().optional(),
  user: UserProfileSchema.pick({
    id: true,
    name: true,
    email: true,
    phone: true,
    address: true,
    language: true,
    phoneVerified: true,
    emailVerified: true,
    role: true,
  }),
});
export type UserResponse = z.infer<typeof UserResponseSchema>;

export const LoginRequestSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
});

export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const RegisterRequestSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email(),
  password: z.string().min(8).max(100),
  phone: z.string().min(10).max(15).optional(),
});

export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

// ============================================
// Booking Types
// ============================================

export const SeatInfoSchema = z.object({
  id: z.string(),
  seatTemplateId: z.string().optional(),
  seatNumber: z.string(),
  status: z.enum(["AVAILABLE", "LOCKED", "PAYMENT_PENDING", "BOOKED"]),
  deck: z.enum(["LOWER", "UPPER"]).optional(),
  type: z.enum(["SEAT", "SLEEPER"]).optional(),
  rowSpan: z.number().int().positive().optional(),
  colSpan: z.number().int().positive().optional(),
  xPosition: z.number().int().optional(),
  yPosition: z.number().int().optional(),
  lockedUntil: z.string().nullable().optional(),
  bookingId: z.string().nullable().optional(),
});

export type SeatInfo = z.infer<typeof SeatInfoSchema>;

export const TripSeatMapSchema = z.object({
  tripId: z.string(),
  seats: z.array(SeatInfoSchema),
  totalSeats: z.number().int().positive(),
  availableSeats: z.number().int().nonnegative(),
  remainingSeats: z.number().int().nonnegative(),
});

export type TripSeatMap = z.infer<typeof TripSeatMapSchema>;
export const SeatMapResponseSchema = TripSeatMapSchema;
export type SeatMapResponse = TripSeatMap;

export const BookingPassengerInfoSchema = z.object({
  seatNumbers: z.array(z.string()),
  passengerDetails: z.array(
    z.object({
      name: z.string(),
      phone: z.string().optional(),
      age: z.number().int().positive().optional(),
      gender: z.enum(["MALE", "FEMALE", "OTHER"]).optional(),
      seatNumber: z.string(),
      hasDisability: z.boolean().optional(),
      disabilityType: z.enum(["MOBILITY", "VISUAL", "HEARING", "OTHER"]).optional(),
      disabilityNotes: z.string().optional(),
    })
  ).optional(),
});

export type BookingPassengerInfo = z.infer<typeof BookingPassengerInfoSchema>;

export const BookingPassengerSchema = z.object({
  seatNumber: z.string().min(1).max(20),
  name: z.string().trim().min(2).max(120),
  phone: z.string().regex(/^\d{10}$/, "Enter a valid 10-digit phone number"),
  gender: z.enum(["MALE", "FEMALE", "OTHER"]),
  hasDisability: z.boolean().default(false),
  disabilityType: z.enum(["MOBILITY", "VISUAL", "HEARING", "OTHER"]).optional(),
  disabilityNotes: z.string().trim().max(500).optional(),
}).refine((passenger) => passenger.hasDisability || (!passenger.disabilityType && !passenger.disabilityNotes), {
  message: "Disability details require the disability checkbox.",
});

export const CreateBookingRequestSchema = z.object({
  tripId: z.string().min(1),
  seatTemplateIds: z.array(z.string().min(1)).min(1).max(6),
  pickupId: z.string().min(1).optional(),
  dropId: z.string().min(1).optional(),
  passengers: z.array(BookingPassengerSchema).min(1).max(6).optional(),
  contactEmail: z.string().trim().email().max(254).optional(),
});

export type CreateBookingRequest = z.infer<typeof CreateBookingRequestSchema>;
export const CreateBookingSchema = CreateBookingRequestSchema;

export const CreateBookingResponseSchema = z.object({
  bookingId: z.string(),
  status: z.literal("PENDING"),
  holdExpiresAt: z.string().datetime(),
  total: z.number().nonnegative(),
  paymentOrder: z.object({
    orderId: z.string().min(1),
    amount: z.number().int().positive(),
    currency: z.string(),
    keyId: z.string().min(1),
  }),
});

export type CreateBookingResponse = z.infer<typeof CreateBookingResponseSchema>;

export const BookingPaymentStateSchema = z.object({
  status: z.enum(["PENDING", "CONFIRMED", "CANCELLATION_REQUESTED", "REFUND_PROCESSING", "FAILED", "BOARDED", "COMPLETED", "CANCELLED", "REFUNDED", "EXPIRED"]),
  paymentStatus: z.enum(["UNPAID", "PAID", "FAILED", "REFUNDED"]),
  bookingCode: z.string().optional(),
  holdExpiresAt: z.string().nullable(),
});
export type BookingPaymentState = z.infer<typeof BookingPaymentStateSchema>;

export const BusImageLabelSchema = z.enum(["Exterior", "Interior", "Seats", "Sleeper berth", "Other"]);
export const BusImageSchema = z.object({
  url: z.string().url().max(2048),
  label: BusImageLabelSchema,
  isCover: z.boolean(),
  publicId: z.string().max(512).nullable(),
});
export type BusImage = z.infer<typeof BusImageSchema>;

export const BookingDetailSchema = z.object({
  id: z.string(),
  ticketCode: z.string().optional(),
  bookingCode: z.string().optional(),
  status: z.enum(["PENDING", "CONFIRMED", "CANCELLATION_REQUESTED", "REFUND_PROCESSING", "FAILED", "BOARDED", "COMPLETED", "CANCELLED", "REFUNDED", "EXPIRED"]),
  paymentStatus: z.enum(["UNPAID", "PAID", "FAILED", "REFUNDED"]).optional(),
  refundStatus: z.string().optional(),
  holdExpiresAt: z.string().nullable().optional(),
  totalAmount: z.union([z.string(), z.number()]),
  createdAt: z.string(),
  passengerInfo: BookingPassengerInfoSchema,
  payment: z.object({ status: z.string() }).nullable().optional(),
  refundRequest: z.object({ status: z.string() }).nullable().optional(),
  trip: z.object({
    departureTime: z.string(),
    arrivalTime: z.string(),
    bus: z.object({
      busNumber: z.string(),
      operator: z.string(),
      type: z.string(),
      ownerPhone: z.string().nullable(),
      imageGallery: z.array(BusImageSchema).optional(),
    }),
    route: z.object({
      source: z.string(),
      destination: z.string(),
      pickupPoint: z.string().nullable(),
      dropPoint: z.string().nullable(),
    }),
  }),
});

export type BookingDetail = z.infer<typeof BookingDetailSchema>;
export type Booking = BookingDetail;

export const BookingListResponseSchema = z.array(BookingDetailSchema);
export type BookingListResponse = z.infer<typeof BookingListResponseSchema>;

// Alias used by the mobile booking screen so history can filter cancelled bookings.
export const BookingListSchema = BookingListResponseSchema;

// ============================================
// Operator information and trip journey
// ============================================

export const TripJourneyStatusSchema = z.enum([
  "UPCOMING",
  "BOARDING",
  "STARTED",
  "ON_TIME",
  "DELAYED",
  "ARRIVING",
  "COMPLETED",
]);
export type TripJourneyStatus = z.infer<typeof TripJourneyStatusSchema>;

export const TRIP_JOURNEY_TRANSITIONS = {
  UPCOMING: ["BOARDING", "STARTED"],
  BOARDING: ["STARTED", "DELAYED"],
  STARTED: ["ON_TIME", "DELAYED", "ARRIVING", "COMPLETED"],
  ON_TIME: ["DELAYED", "ARRIVING", "COMPLETED"],
  DELAYED: ["ON_TIME", "ARRIVING", "COMPLETED"],
  ARRIVING: ["DELAYED", "COMPLETED"],
  COMPLETED: [],
} as const satisfies Record<TripJourneyStatus, readonly TripJourneyStatus[]>;

export const TripStatusSourceSchema = z.enum(["ADMIN", "QR_SCAN", "MIGRATION"]);
export type TripStatusSource = z.infer<typeof TripStatusSourceSchema>;

export const TripStatusHistoryItemSchema = z.object({
  id: z.string(),
  previousStatus: TripJourneyStatusSchema.nullable(),
  status: TripJourneyStatusSchema,
  source: TripStatusSourceSchema,
  createdAt: z.string().datetime(),
});
export type TripStatusHistoryItem = z.infer<typeof TripStatusHistoryItemSchema>;

export const PassengerJourneyStatusSchema = z.enum([
  "PENDING",
  "BOOKED",
  "BOARDED",
  "IN_JOURNEY",
  "COMPLETED",
  "CANCELLED",
]);

export const BookingJourneyDetailsSchema = z.object({
  bookingId: z.string(),
  bookingStatus: z.enum(["PENDING", "CONFIRMED", "BOARDED", "COMPLETED", "CANCELLED", "REFUNDED", "EXPIRED"]),
  passengerStatus: PassengerJourneyStatusSchema,
  paymentStatus: z.string().nullable(),
  seatNumbers: z.array(z.string()),
  operator: z.object({
    name: z.string(),
    ownerPhone: z.string().nullable(),
    supportPhone: z.string().nullable(),
    emergencyPhone: z.string().nullable(),
  }),
  bus: z.object({
    busNumber: z.string(),
    type: z.string(),
    description: z.string().nullable(),
    amenities: z.array(z.string()),
    imageGallery: z.array(BusImageSchema).default([]),
    hasWifi: z.boolean(),
    hasChargingPoints: z.boolean(),
  }),
  route: z.object({
    source: z.string(),
    destination: z.string(),
    pickupPoint: z.string().nullable(),
    dropPoint: z.string().nullable(),
    pickupAddress: z.string().nullable(),
    pickupMapsUrl: z.string().nullable(),
    dropAddress: z.string().nullable(),
    dropMapsUrl: z.string().nullable(),
  }),
  trip: z.object({
    id: z.string(),
    departureTime: z.string().datetime(),
    arrivalTime: z.string().datetime(),
    journeyStatus: TripJourneyStatusSchema,
    statusHistory: z.array(TripStatusHistoryItemSchema),
  }),
});
export type BookingJourneyDetails = z.infer<typeof BookingJourneyDetailsSchema>;

export const BookingJourneyDetailsResponseSchema = z.object({
  items: z.array(BookingJourneyDetailsSchema),
});

export const TripPublicInfoSchema = z.object({
  id: z.string(),
  bus: z.object({
    operator: z.string(),
    busNumber: z.string(),
    type: z.string(),
    description: z.string().nullable(),
    amenities: z.array(z.string()),
    hasWifi: z.boolean(),
    hasChargingPoints: z.boolean(),
    imageGallery: z.array(BusImageSchema).default([]),
  }),
  route: z.object({
    source: z.string(),
    destination: z.string(),
    pickupPoint: z.string().nullable(),
    dropPoint: z.string().nullable(),
    pickupAddress: z.string().nullable(),
    pickupMapsUrl: z.string().nullable(),
    dropAddress: z.string().nullable(),
    dropMapsUrl: z.string().nullable(),
  }),
});
export type TripPublicInfo = z.infer<typeof TripPublicInfoSchema>;

export const OperatorInformationUpdateSchema = z.object({
  operatorName: z.string().trim().min(2).max(120),
  ownerPhone: z.string().trim().max(30).nullable(),
  supportPhone: z.string().trim().max(30).nullable(),
  emergencyPhone: z.string().trim().max(30).nullable(),
  hasWifi: z.boolean(),
  hasChargingPoints: z.boolean(),
});
export type OperatorInformationUpdate = z.infer<typeof OperatorInformationUpdateSchema>;

export const RouteInformationUpdateSchema = z.object({
  pickupAddress: z.string().trim().max(300).nullable(),
  pickupMapsUrl: z.string().trim().url().max(2048).nullable(),
  dropAddress: z.string().trim().max(300).nullable(),
  dropMapsUrl: z.string().trim().url().max(2048).nullable(),
});
export type RouteInformationUpdate = z.infer<typeof RouteInformationUpdateSchema>;

export const TripJourneyStatusUpdateSchema = z.object({
  status: TripJourneyStatusSchema,
  note: z.string().trim().max(500).optional(),
});
export type TripJourneyStatusUpdate = z.infer<typeof TripJourneyStatusUpdateSchema>;

export const TripJourneyStatusEntrySchema = z.object({
  tripId: z.string(),
  status: TripJourneyStatusSchema,
  updatedAt: z.string().datetime(),
  startedAt: z.string().datetime().nullable(),
  completedAt: z.string().datetime().nullable(),
});

export const TripJourneyStatusesResponseSchema = z.object({
  items: z.array(TripJourneyStatusEntrySchema),
});

// ============================================
// Trip & Search Types
// ============================================

export const BusSummarySchema = z.object({
  operator: z.string(),
  busNumber: z.string(),
  type: z.enum(["AC_SEATER", "AC_SLEEPER", "NON_AC_SEATER", "NON_AC_SLEEPER"]),
  description: z.string().nullable().optional(),
  upiId: z.string().nullable().optional(),
  paymentQrUrl: z.string().nullable().optional(),
});

export type BusSummary = z.infer<typeof BusSummarySchema>;

export const RouteSummarySchema = z.object({
  id: z.string().optional(),
  source: z.string(),
  destination: z.string(),
  pickupPoint: z.string().nullable(),
  dropPoint: z.string().nullable(),
});

export type RouteSummary = z.infer<typeof RouteSummarySchema>;

export const TripSearchResultSchema = z.object({
  id: z.string(),
  departureTime: z.string(),
  arrivalTime: z.string(),
  travelDate: z.string(),
  fare: z.number().nonnegative(),
  baseFare: z.number().nonnegative().optional(),
  totalSeats: z.number().int().positive(),
  availableSeats: z.number().int().nonnegative(),
  remainingSeats: z.number().int().nonnegative(),
  soldOut: z.boolean(),
  bus: BusSummarySchema,
  route: RouteSummarySchema,
});

export type TripSearchResult = z.infer<typeof TripSearchResultSchema>;

export const TripSearchResponseSchema = z.object({
  trips: z.array(TripSearchResultSchema),
});

export type TripSearchResponse = z.infer<typeof TripSearchResponseSchema>;

export const TripDetailSchema = TripSearchResultSchema.extend({
  vehicle: z.object({
    seatTemplates: z.array(
      z.object({
        id: z.string(),
        seatNumber: z.string(),
        deck: z.enum(["LOWER", "UPPER"]),
        type: z.enum(["SEAT", "SLEEPER"]),
        rowSpan: z.number().int().positive().default(1),
        colSpan: z.number().int().positive().default(1),
        xPosition: z.number().int(),
        yPosition: z.number().int(),
      })
    ),
  }).optional(),
});

export type TripDetail = z.infer<typeof TripDetailSchema>;

// ============================================
// Payment Types
// ============================================

export const PaymentStatusSchema = z.enum(["PENDING", "PAID", "FAILED", "REFUNDED"]);
export type PaymentStatus = z.infer<typeof PaymentStatusSchema>;

export const CreateOrderRequestSchema = z.object({
  amount: z.number().finite().positive(),
  currency: z.string().default("INR"),
  receipt: z.string().max(40).optional(),
  notes: z.record(z.string()).optional(),
});
export type CreateOrderRequest = z.infer<typeof CreateOrderRequestSchema>;

export const CreateBookingOrderRequestSchema = z.object({
  bookingId: z.string().min(1),
  returnUri: z.string().optional(),
});
export type CreateBookingOrderRequest = z.infer<typeof CreateBookingOrderRequestSchema>;

export const CreateOrderResponseSchema = z.object({
  orderId: z.string().min(1),
  amount: z.number().int().positive(),
  currency: z.string(),
  keyId: z.string().min(1),
  bookingId: z.string().optional(),
  checkoutUrl: z.string().url().optional(),
});
export type CreateOrderResponse = z.infer<typeof CreateOrderResponseSchema>;

export const VerifyPaymentRequestSchema = z.object({
  razorpay_order_id: z.string().min(1),
  razorpay_payment_id: z.string().min(1),
  razorpay_signature: z.string().min(1),
  bookingId: z.string().min(1),
});
export type VerifyPaymentRequest = z.infer<typeof VerifyPaymentRequestSchema>;

export const VerifyPaymentResponseSchema = z.object({
  verified: z.boolean(),
  status: PaymentStatusSchema,
});
export type VerifyPaymentResponse = z.infer<typeof VerifyPaymentResponseSchema>;

export const PaymentOrderSchema = z.object({
  orderId: z.string(),
  amount: z.number().positive(),
  currency: z.string().default("INR"),
  key: z.string(), // Razorpay key
});

export type PaymentOrder = z.infer<typeof PaymentOrderSchema>;

export const PaymentVerifyRequestSchema = z.object({
  razorpayOrderId: z.string(),
  razorpayPaymentId: z.string(),
  razorpaySignature: z.string(),
});

export type PaymentVerifyRequest = z.infer<typeof PaymentVerifyRequestSchema>;

export const PaymentVerifyResponseSchema = z.object({
  success: z.boolean(),
  paymentId: z.string().optional(),
  message: z.string(),
});

export type PaymentVerifyResponse = z.infer<typeof PaymentVerifyResponseSchema>;

export const PaymentCheckoutOptionsSchema = z.object({
  orderId: z.string(),
  instrument_type: z.enum(["bank_card", "voucher", "upi"]),
});

export type PaymentCheckoutOptions = z.infer<typeof PaymentCheckoutOptionsSchema>;

export const PaymentCheckoutResponseSchema = z.object({
  key: z.string(),
  orderId: z.string(),
  sessionId: z.string(),
});

export type PaymentCheckoutResponse = z.infer<typeof PaymentCheckoutResponseSchema>;

// ============================================
// Notification Types
// ============================================

export const NotificationSchema = z.object({
  id: z.string(),
  type: z.string(),
  message: z.string(),
  read: z.boolean().default(false),
  createdAt: z.string(),
});

export type Notification = z.infer<typeof NotificationSchema>;

// ============================================
// Admin Types
// ============================================

export const SoldOutBusSchema = z.object({
  id: z.string(),
  busNumber: z.string(),
  operator: z.string(),
  type: z.string(),
  totalSeats: z.number().int().positive(),
  isSoldOut: z.boolean(),
  soldOutAt: z.string().nullable(),
  tripId: z.string(),
  departureTime: z.string(),
  revenueCreated: z.number().nonnegative(),
});

export type SoldOutBus = z.infer<typeof SoldOutBusSchema>;

export const AdminBookingSchema = BookingDetailSchema.extend({
  user: z.object({
    id: z.string(),
    name: z.string(),
    email: z.string(),
    phone: z.string().nullable(),
  }),
});

export type AdminBooking = z.infer<typeof AdminBookingSchema>;

// ============================================
// Error Types
// ============================================

export const ApiErrorSchema = z.object({
  error: z.string(),
  code: z.string().optional(),
  details: z.record(z.unknown()).optional(),
});

export type ApiError = z.infer<typeof ApiErrorSchema>;

export const ValidationErrorSchema = z.object({
  error: z.literal("Validation failed"),
  issues: z.array(
    z.object({
      path: z.array(z.union([z.string(), z.number()])),
      message: z.string(),
      code: z.string(),
    })
  ),
});

export type ValidationError = z.infer<typeof ValidationErrorSchema>;

// ============================================
// Rate Limit Types
// ============================================

export const RateLimitInfoSchema = z.object({
  limit: z.number().int().positive(),
  remaining: z.number().int().nonnegative(),
  resetAt: z.number().int().positive(), // Unix timestamp in seconds
  retryAfter: z.number().int().nonnegative().optional(),
});

export type RateLimitInfo = z.infer<typeof RateLimitInfoSchema>;

// ============================================
// Utility Functions
// ============================================

/**
 * Builds a type-safe API URL from base URL and path
 */
export function buildApiUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}

/**
 * Parses API response data with Zod schema validation
 */
export function parseApiResponse<T>(data: unknown, schema: z.ZodType<T>): T {
  return schema.parse(data);
}

/**
 * Creates a typed error response
 */
export function createErrorResponse(message: string, status: number = 500, code?: string): ApiResponse<never> {
  return {
    success: false,
    error: message,
    status,
    code,
  };
}

/**
 * Creates a typed success response
 */
export function createSuccessResponse<T>(data: T, message?: string): ApiResponse<T> {
  return {
    success: true,
    data,
    message,
  };
}

/**
 * Extracts rate limit info from response headers
 */
export function extractRateLimitInfo(headers: Headers): RateLimitInfo | null {
  const limit = headers.get("X-RateLimit-Limit");
  const remaining = headers.get("X-RateLimit-Remaining");
  const reset = headers.get("X-RateLimit-Reset");
  const retryAfter = headers.get("Retry-After");

  if (!limit || !remaining || !reset) return null;

  return {
    limit: parseInt(limit, 10),
    remaining: parseInt(remaining, 10),
    resetAt: parseInt(reset, 10),
    retryAfter: retryAfter ? parseInt(retryAfter, 10) : undefined,
  };
}

export function inrToPaise(amount: number): number {
  if (!Number.isFinite(amount)) throw new TypeError("INR amount must be a finite number.");
  const paise = Math.round(amount * 100);
  if (!Number.isSafeInteger(paise)) throw new RangeError("INR amount is outside the supported range.");
  return paise;
}

export function formatINR(amount: number | string): string {
  const value = Number(amount);
  if (!Number.isFinite(value)) throw new TypeError("INR amount must be a finite number.");
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(value);
}

// (intentionally standalone — index.ts re-exports this file to avoid circular imports)

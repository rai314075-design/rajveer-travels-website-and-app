export type { Booking, CreateBookingResponse, Language, UserProfile as User } from '@rajveer/shared';


export interface TripSummary {
  id: string;
  departureTime: string;
  arrivalTime: string;
  travelDate: string;
  fare: number;
  baseFare?: number;
  totalSeats: number;
  availableSeats?: number;
  takenSeats: number;
  soldOut: boolean;
  availableFromSuggestion?: string | null;
  bus: {
    operator: string;
    busNumber: string;
    type: string;
    description: string | null;
    imageGallery?: import('@rajveer/shared').BusImage[];
  };
  route: {
    source: string;
    destination: string;
    pickupPoint: string | null;
    dropPoint: string | null;
  };
}

// GET /api/trips/[id]
export interface TripDetail {
  id: string;
  departureTime: string;
  arrivalTime: string;
  travelDate: string;
  fare: string | number;
  baseFare?: string | number;
  bus: {
    operator: string;
    busNumber: string;
    description: string | null;
    ownerPhone: string | null;
    images?: string[];
    imageGallery?: import('@rajveer/shared').BusImage[];
    amenities?: string[];
    type?: string;
    hasWifi?: boolean;
    hasChargingPoints?: boolean;
    routePoints?: { id: string; type: string; name: string; city: string; address: string | null; distanceFromStartKm: number; time: string | null }[];
  };
  route: {
    source: string;
    destination: string;
    pickupPoint?: string | null;
    dropPoint?: string | null;
    pickupAddress?: string | null;
    pickupMapsUrl?: string | null;
    dropAddress?: string | null;
    dropMapsUrl?: string | null;
  };
}

export type Deck = 'LOWER' | 'UPPER';
export type SeatType = 'SEAT' | 'SLEEPER';
export type SeatStatus = 'AVAILABLE' | 'LOCKED' | 'PAYMENT_PENDING' | 'BOOKED';

// GET /api/seats/status
export interface SeatState {
  seatTemplateId: string;
  seatNumber: string;
  type: SeatType;
  deck: Deck;
  status: SeatStatus;
  availabilityState?: 'AVAILABLE' | 'BOOKED' | 'SELECTED' | 'HELD' | 'PARTIAL';
  blockedSegments?: { fromKm: number; toKm: number; fromName: string; toName: string; kind: 'BOOKED' | 'HELD'; expiresAt: string | null }[];
  lockedUntil: string | null;
  rowSpan: number;
  colSpan: number;
  xPosition: number;
  yPosition: number;
}

// GET /api/bookings
export interface Notice {
  _id: string;
  type: string;
  message: string;
  link?: string;
  bookingId?: string;
  read: boolean;
  createdAt: string;
}




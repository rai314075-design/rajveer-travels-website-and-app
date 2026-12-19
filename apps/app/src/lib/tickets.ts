import AsyncStorage from '@react-native-async-storage/async-storage';
import { api } from './api';

const CACHE_KEY = 'rajveer_travels_tickets_v1';

async function readCachedTickets(): Promise<PassengerTicket[] | null> {
  try {
    const cached = await AsyncStorage.getItem(CACHE_KEY);
    return cached ? JSON.parse(cached) as PassengerTicket[] : null;
  } catch {
    return null;
  }
}

async function writeCachedTickets(tickets: PassengerTicket[]) {
  try {
    await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(tickets));
  } catch {
    // The server remains the source of truth if native storage is unavailable.
  }
}

export type TicketStatus = 'PENDING' | 'CONFIRMED' | 'CANCELLATION_REQUESTED' | 'REFUND_PROCESSING' | 'BOARDED' | 'COMPLETED' | 'CANCELLED' | 'REFUNDED' | 'EXPIRED';

export interface PassengerTicket {
  id: string;
  ticketCode: string;
  status: TicketStatus;
  totalAmount: number;
  createdAt: string;
  passengerInfo: unknown;
  seatNumbers: string[];
  boardedSeatNumbers?: string[];
  remainingSeatNumbers?: string[];
  qrToken?: string;
  boardedAt: string | null;
  boardedBy: string | null;
  cancellation: { status: string; amount: number; message: string | null } | null;
  trip: {
    id: string;
    departureTime: string;
    arrivalTime: string;
    bus: { busNumber: string; operator: string; type: string; imageGallery?: import('@rajveer/shared').BusImage[] };
    route: { source: string; destination: string; pickupPoint: string | null; dropPoint: string | null };
  };
}

export async function fetchTickets(): Promise<PassengerTicket[]> {
  try {
    const response = await api<{ tickets: PassengerTicket[] }>('/api/tickets/mine');
    await writeCachedTickets(response.tickets);
    return response.tickets;
  } catch (error) {
    const cached = await readCachedTickets();
    if (cached) return cached;
    throw error;
  }
}

export function fetchTicket(id: string) {
  return api<{ ticket: PassengerTicket }>(`/api/tickets/${encodeURIComponent(id)}`).then(async (response) => {
    const tickets = await readCachedTickets() ?? [];
    await writeCachedTickets([response.ticket, ...tickets.filter((item) => item.id !== id)]);
    return response;
  }).catch(async (error) => {
    const cached = await readCachedTickets();
    const ticket = cached?.find((item) => item.id === id);
    if (ticket) return { ticket };
    throw error;
  });
}

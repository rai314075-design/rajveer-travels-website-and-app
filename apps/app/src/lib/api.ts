import * as SecureStore from 'expo-secure-store';
import { buildApiUrl, parseApiData } from '@rajveer/shared';
import { API_URL } from './config';

const TOKEN_KEY = 'rajveer_travels_token';
let memoryToken: string | null = null;
let onUnauthorized: (() => void) | null = null;

export async function loadToken(): Promise<string | null> {
  memoryToken = await SecureStore.getItemAsync(TOKEN_KEY);
  return memoryToken;
}

export async function setToken(token: string | null): Promise<void> {
  memoryToken = token;
  if (token) await SecureStore.setItemAsync(TOKEN_KEY, token);
  else await SecureStore.deleteItemAsync(TOKEN_KEY);
}

export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

// The API returns { error: string } or, for zod failures, { error: { formErrors, fieldErrors } }.
function errorMessage(data: unknown): string | null {
  if (!data || typeof data !== 'object' || !('error' in data)) return null;
  const err = (data as { error: unknown }).error;
  if (typeof err === 'string') return err;
  if (err && typeof err === 'object') {
    const e = err as { formErrors?: string[]; fieldErrors?: Record<string, string[]> };
    const parts = [...(e.formErrors ?? []), ...Object.values(e.fieldErrors ?? {}).flat()];
    if (parts.length) return parts.join('. ');
  }
  return null;
}

const DEFAULT_TIMEOUT_MS = 15_000;
const RETRYABLE_GET_STATUSES = new Set([502, 503, 504]);

interface Options<T> {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  schema?: { parse(data: unknown): T };
  headers?: Record<string, string>;
  timeoutMs?: number;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

export async function api<T>(path: string, { method = 'GET', body, schema, headers: extraHeaders, timeoutMs = DEFAULT_TIMEOUT_MS }: Options<T> = {}): Promise<T> {
  const send = async (): Promise<Response> => {
    const headers: Record<string, string> = { Accept: 'application/json', ...(extraHeaders ?? {}) };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (memoryToken) headers.Authorization = `Bearer ${memoryToken}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(buildApiUrl(API_URL, path), {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        // The app uses bearer tokens only; never send the website cookie jar.
        credentials: 'omit',
        signal: controller.signal,
      });
    } catch (error) {
      if (isAbortError(error)) {
        throw new ApiError('The request timed out. Check your internet connection and try again.', 0);
      }
      const message = __DEV__
        ? `Can't connect to ${API_URL}. Start the website with "pnpm dev" from the workspace root. On a phone, use your computer's Wi-Fi IP in EXPO_PUBLIC_API_URL, not localhost.`
        : "Can't reach the server right now. Check your internet connection and try again.";
      throw new ApiError(message, 0);
    } finally {
      clearTimeout(timer);
    }
  };

  let res: Response;
  try {
    res = await send();
  } catch (error) {
    if (method !== 'GET') throw error;
    await new Promise((resolve) => setTimeout(resolve, 400));
    res = await send();
  }

  if (method === 'GET' && RETRYABLE_GET_STATUSES.has(res.status)) {
    await new Promise((resolve) => setTimeout(resolve, 400));
    res = await send();
  }

  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    if (__DEV__ && (path === "/api/me" || path === "/api/tickets/mine")) {
      console.info("[Auth] API auth response:", { path, status: res.status, message: errorMessage(data) });
    }
    if (res.status === 401 && memoryToken) onUnauthorized?.();
    throw new ApiError(errorMessage(data) ?? `Something went wrong (${res.status}).`, res.status);
  }
  return schema ? parseApiData(data, schema) : (data as T);
}

/** Socket.IO connection (same origin) plus small typed helpers. */
import { io } from 'socket.io-client';
import type { Ack } from '@mafia/shared';

export const socket = io({ autoConnect: true, transports: ['websocket', 'polling'] });

/** Emit with an acknowledgement, resolved as a promise. Times out after 8 s. */
export function request<T = object>(event: string, payload: unknown = {}): Promise<Ack<T>> {
  return new Promise((resolve) => {
    socket.timeout(8000).emit(event, payload, (err: unknown, res: Ack<T>) => {
      resolve(err ? { ok: false, error: 'The server did not respond.' } : res);
    });
  });
}

/** localStorage helpers that never throw (private browsing, etc.). */
export const store = {
  get<T>(key: string): T | null {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  },
  set(key: string, value: unknown) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* ignore */
    }
  },
  remove(key: string) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  },
};

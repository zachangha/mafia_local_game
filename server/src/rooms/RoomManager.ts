/** Creates, finds and garbage-collects rooms (in memory only). */
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@mafia/shared';
import type { Narrator } from '../narrator/types';
import type { TtsService } from '../tts/ttsService';
import { Room, type EmitTo } from './Room';

export const ROOM_IDLE_MS = 2 * 60 * 60 * 1000; // 2 hours

export interface RoomManagerOptions {
  narrator: Narrator;
  emitTo: EmitTo;
  /** e.g. "http://192.168.1.23:3000" — used for the join link / QR code. */
  publicBaseUrl: string;
  devBots: boolean;
  tts: TtsService | null;
  defaultVoice: string;
}

export class RoomManager {
  readonly rooms = new Map<string, Room>();
  private sweeper: NodeJS.Timeout;

  constructor(private readonly opts: RoomManagerOptions) {
    this.sweeper = setInterval(() => this.sweep(), 5 * 60 * 1000);
    this.sweeper.unref();
  }

  create(): Room {
    let code: string;
    do {
      code = Array.from(
        { length: ROOM_CODE_LENGTH },
        () => ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)],
      ).join('');
    } while (this.rooms.has(code));
    const room = new Room({
      code,
      joinUrl: `${this.opts.publicBaseUrl}/join/${code}`,
      narrator: this.opts.narrator,
      emitTo: this.opts.emitTo,
      devBots: this.opts.devBots,
      tts: this.opts.tts,
      defaultVoice: this.opts.defaultVoice,
    });
    this.rooms.set(code, room);
    return room;
  }

  get(code: unknown): Room | undefined {
    return typeof code === 'string' ? this.rooms.get(code.trim().toUpperCase()) : undefined;
  }

  /** Remove rooms with no activity for 2 hours. */
  sweep(now = Date.now()) {
    for (const [code, room] of this.rooms) {
      if (now - room.lastActivity > ROOM_IDLE_MS) {
        room.dispose();
        this.rooms.delete(code);
        console.log(`[rooms] closed idle room ${code}`);
      }
    }
  }

  dispose() {
    clearInterval(this.sweeper);
    for (const room of this.rooms.values()) room.dispose();
    this.rooms.clear();
  }
}

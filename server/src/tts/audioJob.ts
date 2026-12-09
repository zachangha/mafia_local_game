/**
 * AudioJob: a "replayable stream" of PCM audio for one narration line.
 * The first listener can start playing while audio is still being generated; later
 * listeners (e.g. "Repeat last line") get the cached bytes instantly.
 */
export class AudioJob {
  readonly chunks: Buffer[] = [];
  bytes = 0;
  done = false;
  error: Error | null = null;
  /** What the voice model says it spoke (used to detect paraphrasing). */
  transcript = '';
  readonly createdAt = Date.now();
  private listeners = new Set<() => void>();

  constructor(readonly text: string) {}

  push(chunk: Buffer) {
    if (this.done || chunk.length === 0) return;
    this.chunks.push(chunk);
    this.bytes += chunk.length;
    this.emit();
  }

  finish() {
    if (this.done) return;
    this.done = true;
    this.emit();
  }

  fail(err: Error) {
    if (this.done) return;
    this.error = err;
    this.done = true;
    this.emit();
  }

  /** Called on every new chunk and on completion. Returns an unsubscribe function. */
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Resolves once audio has started arriving (or the job has ended). */
  ready(): Promise<void> {
    if (this.bytes > 0 || this.done) return Promise.resolve();
    return new Promise((resolve) => {
      const off = this.subscribe(() => {
        off();
        resolve();
      });
    });
  }

  private emit() {
    for (const fn of [...this.listeners]) fn();
  }
}

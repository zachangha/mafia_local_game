/** Minimal WAV (RIFF) header for 16-bit mono PCM. */
export function wavHeader(dataBytes: number, sampleRate: number): Buffer {
  // For a live stream the final size is unknown: use the maximum, which browsers accept.
  const size = Math.min(dataBytes, 0xffffffff - 36);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(size + 36, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); // fmt chunk size
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE(sampleRate * 2, 28); // byte rate
  h.writeUInt16LE(2, 32); // block align
  h.writeUInt16LE(16, 34); // bits per sample
  h.write('data', 36);
  h.writeUInt32LE(size, 40);
  return h;
}

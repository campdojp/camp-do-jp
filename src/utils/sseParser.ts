/**
 * Pure, runtime-agnostic SSE buffer splitter.
 * Safely handles LF (\n\n), CRLF (\r\n\r\n), CR (\r\r), and chunks split mid-CRLF.
 */
export function splitSseFrames(rawBuffer: string): { frames: string[]; rest: string } {
  // Normalize CRLF first, while preserving a trailing lone '\r' so a chunk ending
  // between '\r' and '\n' does not prematurely split an event boundary.
  const hasTrailingCr = rawBuffer.endsWith('\r');
  const work = (hasTrailingCr ? rawBuffer.slice(0, -1) : rawBuffer).replace(/\r\n/g, '\n');

  const frames: string[] = [];
  let cursor = 0;
  let sepIdx = work.indexOf('\n\n', cursor);
  while (sepIdx !== -1) {
    const frame = work.slice(cursor, sepIdx);
    if (frame.trim()) {
      frames.push(frame);
    }
    cursor = sepIdx + 2;
    sepIdx = work.indexOf('\n\n', cursor);
  }

  const rest = work.slice(cursor) + (hasTrailingCr ? '\r' : '');
  return { frames, rest };
}

export interface ParsedSseFrame {
  event: string;
  data: string;
}

export function parseSseFrame(rawFrame: string): ParsedSseFrame | null {
  const normalized = rawFrame.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n');
  let eventName = 'message';
  const dataLines: string[] = [];

  for (const line of lines) {
    if (!line || line.startsWith(':')) continue;
    if (line.startsWith('event:')) {
      eventName = line.slice(6).trim() || 'message';
    } else if (line.startsWith('data:')) {
      const value = line.slice(5);
      dataLines.push(value.startsWith(' ') ? value.slice(1) : value);
    }
  }

  if (dataLines.length === 0) return null;
  return { event: eventName, data: dataLines.join('\n') };
}

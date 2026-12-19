import type { StudyCheckpoint } from '../shared/types.ts';
// Only public delivery events can be replayed. In-memory challenges expire with the task.
export function replay172(controller: AbortController, point: StudyCheckpoint, persist: () => void) {
  let seq = 0,
    last = 0,
    bytes = 0;
  const frames: { seq: number; line: string }[] = [];
  function append(type: string, payload: object, requestId: string) {
    const delta = (payload as { delta?: { role: string; channel: string; text: string } }).delta;
    if (delta && (delta.role !== 'lead' || !['answer', 'discard'].includes(delta.channel))) return;
    const line = JSON.stringify({ type, ...payload, requestId, seq: ++seq });
    if (type !== 'result' && type !== 'error') {
      frames.push({ seq, line });
      bytes += line.length;
      while (bytes > 1500000 && frames.length > 1) bytes -= frames.shift()!.line.length;
      if (delta && !point.restricted) point.answer = delta.channel === 'discard' ? '' : (point.answer + delta.text).slice(0, 24000);
      point.seq = seq;
      if ((type === 'status' || delta) && Date.now() - last > 4000) {
        last = Date.now();
        persist();
      }
    }
    return line;
  }
  return {
    append,
    abort: () => controller.abort(),
    read: (after: number) => ({
      events: frames
        .filter((x) => x.seq > after)
        .slice(0, 512)
        .map((x) => JSON.parse(x.line)),
      oldest: frames[0]?.seq,
    }),
  };
}

import { z } from 'zod';
import { readFileSync } from './platform-storage.ts';

// Keep the v1 counters and a short tail in model-usage.json. Sealed, immutable
// batches are linked by the UUID of their immediate successor. A page written
// before a failed head rename cannot be mistaken for the previous head's tail.
const slots = 64, batch = 8;
export function receiptHistory<R extends {id: string}>(path: string, receipt: z.ZodType<R>) {
  const schema = z.object({anchor:z.string().uuid(), rows:z.array(receipt).length(batch)}).strict();
  const file = (n: number) => path.replace(/\.json$/, '') + '-history-' + String(n).padStart(2,'0') + '.json';
  let head: {anchor: string; slot: number} | undefined;
  function restore(rows: R[], limit: number) {
    head = undefined;
    if (!rows.length || rows.length >= limit) return;
    const pages = new Map<string,{rows:R[];slot:number}>();
    for(let slot=0; slot<slots; slot++) {
      let raw: string;
      try { raw = readFileSync(file(slot),'utf8'); }
      catch (e) { if ((e as NodeJS.ErrnoException).code==='ENOENT') continue; throw e; }
      if (raw.length>128*1024) throw Error('Oversized receipt page');
      const page = schema.parse(JSON.parse(raw));
      pages.set(page.anchor,{rows:page.rows,slot});
    }
    const seen = new Set(rows.map(r=>r.id));
    while (rows.length<limit) {
      const anchor=rows.at(-1)!.id, page=pages.get(anchor);
      if (!page) break;
      head ??= {anchor,slot:page.slot};
      for (const row of page.rows) {
        if (seen.has(row.id)) throw Error('Invalid receipt chain');
        seen.add(row.id); rows.push(row);
        if(rows.length===limit) break;
      }
    }
  }
  function seal(rows:R[], active:Set<string>, write:(target:string, raw:string)=>void) {
    let hot=head ? rows.findIndex(r=>r.id===head!.anchor)+1 : 0;
    if (!hot) { hot=rows.length; head=undefined; }
    while (hot>batch) {
      const tail=rows.slice(hot-batch,hot);
      if(tail.some(r=>active.has(r.id))) break;
      const anchor=rows[hot-batch-1].id, slot=((head?.slot??-1)+1)%slots;
      write(file(slot),JSON.stringify({anchor,rows:tail}));
      head={anchor,slot}; hot-=batch;
    }
    return rows.slice(0,hot);
  }
  return {restore,seal,schema};
}

import {z} from 'zod';
import type {SyncDatabase} from '../../server/platform-storage.ts';

const stamp = z.coerce.number().int().nonnegative().safe();
export const historyQuery = z.object({
  orderId: z.string().uuid().optional(), from: stamp.default(0), to: stamp.default(Number.MAX_SAFE_INTEGER),
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  state: z.enum(['pending','paid_no_data','confirmed','expired','received','refund_reported','failed']).optional(),
}).refine(v => v.from < v.to);

export function history(d: SyncDatabase, owner: string, query: z.infer<typeof historyQuery>) {
  const read = () => readHistory(d, owner, query);
  if (d.transactionSync) return d.transactionSync(read);
  // A deferred read snapshot also works when an embedded caller has a transaction.
  d.exec('SAVEPOINT order_history');
  try { return read(); }
  finally { d.exec('RELEASE order_history'); }
}

function readHistory(d: SyncDatabase, owner: string, query: z.infer<typeof historyQuery>) {
  const {orderId, page, from, to, state} = query;
  const limit = 100, offset = (page-1)*limit;
  const queries = orderId || state ? [] : d.prepare(
    'SELECT route,at,status,params FROM coink_query_log LEFT JOIN coink_query_params USING(owner,route,at) WHERE owner=? AND at>=? AND at<? ORDER BY at DESC,route,coink_query_log.rowid DESC LIMIT ? OFFSET ?'
  ).all(owner,from,to,limit+1,offset);
  const open = "state IN ('pending','paid_no_data')";
  const summary = d.prepare(`SELECT count(state) AS unresolved, count(*) - count(state) AS legacy,
    count(state) FILTER (WHERE created>=? AND created<?) AS inRange
    FROM coink_orders INDEXED BY coink_order_open WHERE owner=? AND (${open} OR state IS NULL)`).get(from,to,owner)!;
  const unresolved = Number(summary.unresolved);
  const inRange = Number(summary.inRange);
  const select = (filter: string, values: string[], take: number, skip: number, priority = false) =>
    d.prepare(`SELECT o.id,o.state,o.amount,o.created,o.tx,c.route,c.params,c.resultUrl IS NOT NULL AS recoverable,
      c.result IS NOT NULL AS saved,r.reference,r.resolved,w.checked AS waitingSince,p.issue,p.reason,p.checked AS lastCheck,p.retry AS retryAt
      FROM coink_orders o LEFT JOIN coink_order_context c ON c.id=o.id
      LEFT JOIN coink_payment_checks p ON p.id=o.id LEFT JOIN coink_delivery_wait w ON w.id=o.id LEFT JOIN coink_resolution r ON r.id=o.id
      WHERE o.owner=? AND o.created>=? AND o.created<? ${filter}
      ORDER BY ${priority ? `o.${open} DESC,` : ''}o.created DESC,o.id DESC LIMIT ? OFFSET ?`
    ).all(owner,from,to,...values,take,skip);
  const pageOrders = () => {
    if (orderId || state) {
      const filters = [];
      const values = [];
      if (orderId) { filters.push('AND o.id=?'); values.push(orderId); }
      if (state) { filters.push('AND o.state=?'); values.push(state); }
      if (!orderId && (state === 'pending' || state === 'paid_no_data')) filters.push(`AND o.${open}`);
      return select(filters.join(' '),values,limit+1,offset);
    }
    // Preserve SQLite's original NULL-last ordering for legacy orders.
    if (summary.legacy) return select('',[],limit+1,offset,true);
    // The two sorted groups share a snapshot. Only fetch their overlap with this page.
    const first = Math.min(limit+1,Math.max(0,inRange-offset));
    const rows = first ? select(`AND o.${open}`,[],first,offset) : [];
    if (first < limit+1) rows.push(...select(`AND NOT (o.${open})`,[],limit+1-first,Math.max(0,offset-inRange)));
    return rows;
  };
  const orders = pageOrders();
  return {page,unresolved,more:orders.length>limit||queries.length>limit,orders:orders.slice(0,limit),queries:queries.slice(0,limit)};
}

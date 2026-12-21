import {z} from 'zod';
import type {SyncDatabase} from '../../server/platform-storage.ts';

const stamp = z.coerce.number().int().nonnegative().safe();
export const historyQuery = z.object({
  orderId: z.string().uuid().optional(), from: stamp.default(0), to: stamp.default(Number.MAX_SAFE_INTEGER),
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  state: z.enum(['pending','paid_no_data','confirmed','expired','received','refund_reported','failed']).optional(),
}).refine(v => v.from < v.to);

export function history(d: SyncDatabase, owner: string, query: z.infer<typeof historyQuery>) {
  const {orderId, page, from, to, state} = query;
  const limit = 100, offset = (page-1)*limit;
  const queries = orderId || state ? [] : d.prepare(
    'SELECT route,at,status,params FROM coink_query_log LEFT JOIN coink_query_params USING(owner,route,at) WHERE owner=? AND at>=? AND at<? ORDER BY at DESC,route,coink_query_log.rowid DESC LIMIT ? OFFSET ?'
  ).all(owner,from,to,limit+1,offset);
  const orders = d.prepare(`SELECT o.id,o.state,o.amount,o.created,o.tx,c.route,c.params,c.resultUrl IS NOT NULL AS recoverable,
    c.result IS NOT NULL AS saved,r.reference,r.resolved,w.checked AS waitingSince,p.issue,p.reason,p.checked AS lastCheck,p.retry AS retryAt
    FROM coink_orders o LEFT JOIN coink_order_context c ON c.id=o.id
    LEFT JOIN coink_payment_checks p ON p.id=o.id LEFT JOIN coink_delivery_wait w ON w.id=o.id LEFT JOIN coink_resolution r ON r.id=o.id WHERE o.owner=? AND o.created>=? AND o.created<?
    AND (? IS NULL OR o.id=?) AND (? IS NULL OR o.state=?)
    ORDER BY o.state IN ('pending','paid_no_data') DESC,o.created DESC,o.id DESC LIMIT ? OFFSET ?`
  ).all(owner,from,to,orderId??null,orderId??null,state??null,state??null,limit+1,offset);
  const unresolved=Number(d.prepare("SELECT count(*) AS n FROM coink_orders WHERE owner=? AND state IN ('pending','paid_no_data')").get(owner)?.n);
  return {page,unresolved,more:orders.length>limit||queries.length>limit,orders:orders.slice(0,limit),queries:queries.slice(0,limit)};
}

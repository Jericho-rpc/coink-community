import type { MemoryLifecycle } from '../../shared/memory-lifecycle';
import { date } from '../api';
import {useText} from '../language';

export default function MemoryLifetime({ value }: { value: MemoryLifecycle }) {
  const t=useText();
  const expiry=value.expiresAt===null?t('保留至修改或归档','Kept until edited or archived'):
    `${t('有效截止','Expires')} ${date(value.expiresAt)} · ${value.basis==='explicit-deadline'?t('用户设置','Custom'):t('原记录起24小时','24 hours from entry')}`;
  return <p><small>{t('记录于','Recorded')} {date(value.asOf)} · {expiry} · {value.kind==='market-observation'?t('仅为当时的观察，不代表当前行情。','Historical observation, not a live quote.'):t('用户背景资料，不代表当前行情。','Personal context, not live market data.')}</small></p>;
}

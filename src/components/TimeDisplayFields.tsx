import { useText } from '../language';
import type { Item } from '../api';
import { Field } from './UI';
import { effectiveTimeZone } from '../../shared/market-time';
import { Monitor, ShieldCheck } from 'lucide-react';
import { terminalThemes } from '../terminal-theme';
import { isLightTheme } from '../../third-party/order-flow-screener/lib/theme';
import './SettingsForm.css';

export default function TimeDisplayFields({ value, onChange, theme, onTheme }: {
  value: Item; onChange: (key: string, value: string) => void; theme?: string; onTheme: (name:string)=>void;
}) { const tr=useText();
  const zone = value.timeZone || 'UTC';
  const zones = ['UTC', 'auto', 'Asia/Shanghai', 'Asia/Hong_Kong', 'Asia/Tokyo', 'Asia/Seoul', 'Asia/Singapore', 'Europe/London', 'Europe/Paris', 'America/New_York', 'America/Los_Angeles'];
  if (!zones.includes(zone)) zones.push(zone);
  return <section className="preference-section">
    <h3><Monitor size={15}/>{tr('显示与时间','Appearance & time')}</h3>
    <div className="form-grid display-fields">
      <Field label={tr('界面主题','Theme')}><select value={theme??value.theme} onChange={event=>{
        const choice=terminalThemes.find(item=>item.value===event.target.value);
        if(choice){onTheme(choice.value);onChange('theme',isLightTheme(choice.value)?'light':'dark');}
      }}>{terminalThemes.map(item=><option key={item.value} value={item.value}>{tr(item.zh,item.label)}</option>)}</select></Field>
      <Field label={tr('日期显示语言','Date format')}><select value={value.displayLocale || 'zh-CN'} onChange={event => onChange('displayLocale', event.target.value)}>
        <option value="zh-CN">{tr('中文','Chinese')}</option><option value="en-US">English (US)</option><option value="en-GB">English (UK)</option><option value="ja-JP">日本語</option><option value="ko-KR">한국어</option>
      </select></Field>
      <Field label={tr('显示时区','Time zone')}><select value={zone} onChange={event => onChange('timeZone', event.target.value)}>{zones.map(item => <option key={item} value={item}>{item === 'auto' ? tr('跟随日期语言','Locale preset') : item}</option>)}</select></Field>
    </div>
    <small>{zone==='auto'&&`${effectiveTimeZone(value.displayLocale,zone)} · `}{tr('时区仅影响显示，行情时间戳和定时任务不变。','Display only. Market timestamps and scheduled tasks keep their original time zones.')}</small>
  </section>;
}

export function RiskFields({value,change,confirm}:{value:Item;change:(key:'accountBalance'|'riskPercent',v:string)=>void;confirm:(v:boolean)=>void}){
  const tr=useText();
  return <section className="preference-section">
    <h3><ShieldCheck size={15}/>{tr('风险偏好','Risk preferences')}
      <small role="status">{value.budgetConfirmed?tr('已确认','Confirmed'):tr('未确认 · 仅作假设','Unconfirmed · estimate only')}</small>
    </h3>
    <div className="form-grid">
      <Field label={tr('账户参考余额 (USDT)','Reference balance (USDT)')}><input type="number" min="1" max="1000000000000" required value={value.accountBalance} onChange={e=>change('accountBalance',e.target.value)}/></Field>
      <Field label={tr('默认单笔风险比例 (%)','Default risk per trade (%)')}><input type="number" min="0.1" max="20" step="0.1" required value={value.riskPercent} onChange={e=>change('riskPercent',e.target.value)}/></Field>
    </div>
    <small>{tr('手工预算，不代表实际资产。未设置风险规则时采用此比例，估算不含手续费和滑点。','Manual budget, not actual assets. Default risk applies without a custom rule. Estimates exclude fees and slippage.')}</small>
    <label className="note"><input type="checkbox" checked={value.budgetConfirmed===true} onChange={e=>confirm(e.target.checked)}/>{tr('已核对预算和单笔风险比例，确认用于研究测算','I confirm this budget and risk per trade for research estimates.')}</label>
  </section>;
}

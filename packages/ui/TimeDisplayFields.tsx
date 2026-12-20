import { setLanguage,useLanguage,useText } from '../../src/language';
import type { Item } from '../../src/api';
import { Field } from '../../src/components/UI';
import { effectiveTimeZone } from '../../shared/market-time';
import { Monitor, ShieldCheck } from 'lucide-react';
import { terminalThemes } from '../../src/terminal-theme';
import { THEMES,isLightTheme } from '../../third-party/order-flow-screener/lib/theme';
import '../../src/components/SettingsForm.css';

export default function TimeDisplayFields({ value, onChange, theme, onTheme }: {
  value: Item; onChange: (key: string, value: string) => void; theme?: string; onTheme: (name:string)=>void;
}) { const tr=useText();
  const language=useLanguage();
  const zone = value.timeZone || 'UTC';
  const zones = ['UTC', 'auto', 'Asia/Shanghai', 'Asia/Hong_Kong', 'Asia/Tokyo', 'Asia/Seoul', 'Asia/Singapore', 'Europe/London', 'Europe/Paris', 'America/New_York', 'America/Los_Angeles'];
  if (!zones.includes(zone)) zones.push(zone);
  return <section className="preference-section">
    <h3><Monitor size={15}/>{tr('界面主题','Theme')}</h3>
    <div className="desk-themes" role="group" aria-label={tr('界面主题','Theme')}>
      {terminalThemes.map(opt=>{
        const c=THEMES[opt.value];
        return <button type="button" key={opt.value} aria-pressed={opt.value===(theme??value.theme)} onClick={()=>{onTheme(opt.value);onChange('theme',isLightTheme(opt.value)?'light':'dark')}}>
          <svg aria-hidden="true" viewBox="0 0 120 54" style={{background:c['--bg-base']}}>
            <path d="M0 0h120v11H0z M0 12h30v42H0z" fill={c['--bg-panel']}/>
            <path d="M6 5h18M6 21h14M6 28h10" stroke={c['--text-primary']} strokeWidth="2"/>
            <path d="M6 35h18M38 6h22" stroke={c['--accent']} strokeWidth="2"/>
            <path d="M38 45l12-11 10 4 15-15 9 6 14-12" fill="none" stroke={c['--buy']} strokeWidth="2"/>
            <path d="M98 17l7 14 9-4" fill="none" stroke={c['--sell']} strokeWidth="2"/>
          </svg>{tr(opt.zh,opt.label)}
        </button>
      })}
    </div>
    <div className="form-grid display-fields">
      <Field label={tr('界面语言','Language')}><select value={language} onChange={event=>setLanguage(event.target.value==='zh'?'zh':'en')}><option value="zh">简体中文</option><option value="en">English</option></select></Field>
      <Field label={tr('日期显示语言','Date format')}><select value={value.displayLocale || 'zh-CN'} onChange={event => onChange('displayLocale', event.target.value)}>
        <option value="zh-CN">{tr('中文','Chinese')}</option><option value="en-US">English (US)</option><option value="en-GB">English (UK)</option><option value="ja-JP">日本語</option><option value="ko-KR">한국어</option>
      </select></Field>
      <Field label={tr('显示时区','Time zone')}><select value={zone} onChange={event => onChange('timeZone', event.target.value)}>{zones.map(item => <option key={item} value={item}>{item === 'auto' ? tr('跟随日期语言','Locale preset') : item}</option>)}</select></Field>
    </div>
    <output className="clock-example">{new Date().toLocaleString(value.displayLocale||'zh-CN',{timeZone:effectiveTimeZone(value.displayLocale,zone),timeZoneName:'short'})}</output>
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

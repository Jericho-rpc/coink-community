import {useText} from '../language';
import { useEffect, useState } from 'react';
import { defaultExecutionPolicy, type ExecutionPolicy } from '../../shared/preferences';
import { Field } from './UI';
import { disciplineGuidance, executionPolicyGuidance as guidance } from '../preference-guidance';

const disciplineChoices: [ExecutionPolicy['disciplines'][number], string][] = [
  ['no_loss_add', '不允许亏损加仓'], ['no_countertrend', '不做逆势交易'],
  ['no_major_event', '不在重大数据公布前开仓'], ['no_chasing', '不追涨杀跌'],
];

export default function ExecutionPreferences({ value, savedPolicy, draft, savePending, onChange }: {
  value: ExecutionPolicy | null;
  savedPolicy: ExecutionPolicy | null;
  draft: boolean;
  savePending: boolean;
  onChange: (policy: ExecutionPolicy | null) => void;
}) {
  const t=useText();
  const [candidate, setCandidate] = useState<ExecutionPolicy>(() => structuredClone(value ?? defaultExecutionPolicy));
  useEffect(() => { if (value) setCandidate(value); }, [value]);
  const update = (patch: Partial<ExecutionPolicy>) => {
    const next = { ...(value ?? candidate), ...patch };
    setCandidate(next);
    onChange(next);
  };
  const policy = value ?? candidate;
  return <section className="execution-preferences" aria-label={t('结构化交易规则','Trading rules')}>
    <div className="execution-preferences-heading"><h3>{t('结构化交易规则','Trading rules')}</h3><span className="tiny-tag">{savePending ? t('保存结果待核对','Save pending') : draft ? t('表单草稿 · 尚未保存','Unsaved draft') : savedPolicy ? t('已保存规则','Saved rules') : t('尚未设置','Not set')}</span></div>
    <p className="execution-policy-source" role="status">{savedPolicy
      ? `${savePending ? '上次核对的已保存规则' : '新分析当前使用的已保存规则'}：${savedPolicy.allowNewTradePlans === false ? '只作行情研究，禁止新交易计划；' : '未禁止新交易计划；'}${savedPolicy.entryMode === 'left' ? '左侧' : '右侧'}入场，单笔风险 ${savedPolicy.riskPercent}%，目标 2 最低净盈亏比 ${savedPolicy.minNetRiskReward}R（仅一档时采用目标 1）。`
      : savePending ? t('上次核对时尚未设置结构化规则；本次提交是否生效尚未确认。','No rules at last check. Save pending.') : t('已保存规则：尚未设置。当前未启用结构化规则，分析使用账户设置中的风险比例。','No saved rules. Analysis uses the risk percentage in settings.')}</p>
    {savePending ? <p className="warning-text" role="status">本次保存是否生效尚未确认，上方仅为上次核对的状态。请先核对保存结果，再判断新分析使用的规则。</p> : draft && <p className="warning-text" role="status">当前表单是未保存草稿，修改、填入建议值或取消勾选都尚未生效。{savedPolicy ? '新分析继续使用上方已保存规则，确认保存后才会替换或关闭。' : '新分析仍未启用结构化规则，确认保存后才会应用。'}</p>}
    <label className="deep-checkbox execution-policy-enable"><input type="checkbox" checked={value !== null} onChange={event => onChange(event.target.checked ? structuredClone(candidate) : null)} />{t('启用结构化交易规则','Enable trading rules')}</label>
    {!value && <p className="execution-policy-help">{savePending ? t('本次提交未启用结构化规则，服务器是否已接受此状态仍待核对。','Disabling rules is pending confirmation.') : t('启用后可编辑规则；点击下方“确认保存偏好”后才会应用于新分析。已有计划保持原始数值。','Enable to edit. Confirm to apply to future analyses. Existing plans keep their values.')}</p>}
    {value && <div className="execution-policy-fields">
      <p className="execution-policy-help">{savePending ? '下方为本次已提交、结果待核对的表单值，暂不能据此确认服务器最新规则。' : '下方为当前表单值。首次启用或点击“填入 Coink 建议初值”时填入可编辑的建议，仍须审阅并确认保存。'}</p>
      <label className="deep-checkbox"><input type="checkbox" checked={policy.allowNewTradePlans === false} onChange={event => update({ allowNewTradePlans: !event.target.checked })} />{t('只作行情研究，禁止新交易计划','Research only · disable new trade plans')}</label>
      <p className="execution-policy-help">{guidance.allowNewTradePlans.help}</p>
      <fieldset><legend>{t('入场方式','Entry style')}</legend><div className="execution-policy-options">{([['left', t('左侧入场','Anticipation')], ['right', t('右侧入场','Confirmation')]] as const).map(([key, text]) => <label key={key}><input type="radio" name="execution-entry-mode" checked={policy.entryMode === key} onChange={() => update({ entryMode: key })} />{text}</label>)}</div><p className="execution-policy-help">{guidance.entryMode.help}</p></fieldset>
      <NumericRule title={t('单笔最大亏损占参考余额的比例','Risk per trade (% of reference balance)')} name="execution-risk" value={policy.riskPercent} presets={[0.5, 1, 2, 3]} suffix="%" customLabel={t('自定义单笔风险 (%)','Custom risk (%)')} min={0.1} max={10} hint={guidance.riskPercent.help} onChange={riskPercent => update({ riskPercent })} />
      <Field label={t('往返手续费与预估滑点 (bps)','Round-trip fees and slippage (bps)')} hint={guidance.roundTripCostBps.help + ' 10 bps 是 Coink 的可编辑估算初值，请按实际费率和预期滑点核对。'}><input required type="number" min={0} max={200} step="any" value={policy.roundTripCostBps} onChange={event => update({ roundTripCostBps: Number(event.target.value) })} /></Field>
      <p className="execution-policy-help">{t('仓位按止损价差加往返预估成本计算，并受参考余额的名义金额限制；费用和滑点是估算，不是成交保证。','Sizing uses stop distance plus estimated round-trip costs, capped by the reference balance.')}</p>
      <fieldset><legend>{t('净浮盈达到多少 R 时建议保本','Breakeven trigger (net R)')}</legend><div className="execution-policy-options">{[0.5, 1, 1.5, 2].map(value => <label key={value}><input type="radio" name="execution-breakeven" checked={policy.breakEvenTriggerR === value} onChange={() => update({ breakEvenTriggerR: value })} />{value}R</label>)}<label><input type="radio" name="execution-breakeven" checked={policy.breakEvenTriggerR === null} onChange={() => update({ breakEvenTriggerR: null })} />{t('不建议移动','No change')}</label></div>{policy.breakEvenTriggerR !== null && <Field label={t('自定义保本触发 R','Custom trigger (R)')}><input required type="number" min={0.1} max={10} step="any" value={policy.breakEvenTriggerR} onChange={event => update({ breakEvenTriggerR: Number(event.target.value) })} /></Field>}<p className="execution-policy-help">{guidance.breakEvenTriggerR.help}</p></fieldset>
      <NumericRule title={t('目标 2 最低可接受净盈亏比','Minimum net reward/risk at target 2')} name="execution-net-r" value={policy.minNetRiskReward} presets={[0.4, 1, 1.5, 2, 3]} suffix="R" customLabel={t('自定义目标 2 最低净盈亏比','Custom minimum (R)')} min={0.1} max={20} hint={guidance.minNetRiskReward.help} onChange={minNetRiskReward => update({ minNetRiskReward })} />
      <fieldset><legend>{t('分析方式','Analysis style')}</legend><div className="execution-policy-options execution-policy-stacked"><label><input type="radio" name="execution-analysis-style" checked={policy.analysisStyle === 'adaptive'} onChange={() => update({ analysisStyle: 'adaptive' })} />{t('简洁，风险冲突时展开说明','Concise, with risk conflicts explained')}</label><label><input type="radio" name="execution-analysis-style" checked={policy.analysisStyle === 'detailed'} onChange={() => update({ analysisStyle: 'detailed' })} />{t('详细，展开分析依据','Detailed')}</label></div><p className="execution-policy-help">{guidance.analysisStyle.help}</p></fieldset>
      <fieldset><legend>{t('持仓分析与交易计划栏目','Position and plan sections')}</legend><div className="execution-policy-options execution-policy-stacked"><label><input type="radio" name="execution-analysis-sections" checked={policy.analysisSections === 'full'} onChange={() => update({ analysisSections: 'full' })} />{t('包含完整分析栏目','All sections')}</label><label><input type="radio" name="execution-analysis-sections" checked={policy.analysisSections === 'adaptive'} onChange={() => update({ analysisSections: 'adaptive' })} />{t('根据当前问题选择栏目','Adapt to the question')}</label></div><p className="execution-policy-help">{guidance.analysisSections.help}完整栏目涵盖仓位、风险、关键价位、入场、止损止盈、仓位大小与失效条件。</p></fieldset>
      <fieldset><legend>{t('补充交易纪律 · 可多选','Additional rules')}</legend><p className="execution-policy-help">{guidance.disciplines.help}</p><div className="execution-policy-options execution-policy-stacked">{disciplineChoices.map(([key, text]) => <label key={key}><input type="checkbox" aria-label={text} checked={policy.disciplines.includes(key)} onChange={event => update({ disciplines: event.target.checked ? [...policy.disciplines, key] : policy.disciplines.filter(item => item !== key) })} /><span>{text}<br/><small>{disciplineGuidance[key]}</small></span></label>)}</div></fieldset>
      <button type="button" className="button small" onClick={() => { const next = { ...structuredClone(defaultExecutionPolicy), ...(policy.allowNewTradePlans === undefined ? {} : { allowNewTradePlans: policy.allowNewTradePlans }) }; setCandidate(next); onChange(next); }}>{t('填入 Coink 建议初值','Use Coink defaults')}</button>
    </div>}
  </section>;
}

function NumericRule({ title, name, value, presets, suffix, customLabel, min, max, hint, onChange }: {
  title: string; name: string; value: number; presets: number[]; suffix: string; customLabel: string; hint: string;
  min: number; max: number; onChange: (value: number) => void;
}) {
  return <fieldset><legend>{title}</legend><div className="execution-policy-options">{presets.map(preset => <label key={preset}><input type="radio" name={name} checked={value === preset} onChange={() => onChange(preset)} />{preset}{suffix}</label>)}</div><Field label={customLabel}><input required type="number" min={min} max={max} step="any" value={value} onChange={event => onChange(Number(event.target.value))} /></Field><p className="execution-policy-help">{hint}</p></fieldset>;
}

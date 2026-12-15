import type { ResearchDraft, ResearchEvidence, ResearchReportKind } from './research.ts';
import { forecastClaimIssues } from './forecast-claims.ts';
import { certaintyClaimIssues, researchStanceIssues } from './certainty-claims.ts';

export const factualEvidenceInstruction = '本轮没有链上转账查询、主力/机构身份识别或策略历史回测结果。现货成交量、主动买卖成交额差、Delta/CVD不能改称链上资金净流入或主力增减仓；没有这些证据时明确未知，仍可解释实际行情与条件。用户断言不等于已查询证据。不得编造来源、网址或引用。新闻只能按原资料作有归属的未核实转述。手动台账历史胜率若提供，只描述该区间实际已结算记录，不能冒称策略回测、未来胜率或预测概率。';

const onChain = /链上|on[ -]?chain|交易所(?:资金)?净?(?:流入|流出)|exchange\s+(?:net\s+)?(?:inflow|outflow)/i;
const capitalFlow = /(?:主力|机构|聪明钱|庄家).{0,20}(?:流入|流出|买入|卖出|吸筹|派发|增持|减持)|(?:资金|资本)(?:净)?流(?:入|出)|(?:net\s+)?(?:capital|fund|institutional)\s+(?:inflow|outflow|flow|buying|selling)/i;
const backtest = /回测|backtest/i;
const claimed = /\d|已(?:经)?(?:查询|查到|获取|验证|确认|回测)|实际|真实|数据显示|确认|证明|正在|吸筹|派发|净流入|净流出|\b(?:queried|verified|confirmed|actual|real|shows?|proves?)\b/i;
const conditional = /^(?:[\s>#\-*\d.()（）]*)(?:如果|假如|假设|若|待|仅当|if\b|suppos(?:e|ing)\b)/i;
const attribution = /^(?:\s*[“"「『]?)(?:(?:报道|新闻|标题|摘要|资料|材料|原文).{0,10}?(?:声称|提及|表示|称|写)|据.{0,24}?(?:报道|资料)|(?:reports?|article|headline|source)\s+(?:says?|claims?|reports?))\s*[:：]?\s*/i;
const clauses = (content: string) => content.replace(/[*_`]/g, '').split(/。|[！？!?；;\n()（）]|(?<!\d)\.(?!\d)|[，,](?!\d)|但(?:是)?|不过|然而|并且|而且|以及|同时|却|且|\b(?:but|however|and)\b/i);
// Denial must govern the claim/action itself. Unrelated missing material does
// not negate a later assertion merely because it occurs in the same clause.
const denialBefore = /(?:未|没有|尚无|缺少|不具备|不提供|无法|不能|不应|不得|并非|不等于|不代表|待核实|有待核实|需要)(?:\s|曾|能|实际|独立|可|经|已|核验|验证|确认|提供|执行|查询|获取|读取|给出|证明|推出|推断|认定|识别|据此|将|把|代表|等同|声称|作为|保证|通过|的|本轮|当前|相关|任何|更多|额外|足够|可靠|原始|数据|证据|资料|支持|策略|历史){0,14}$|\b(?:unknown|unavailable|unverified|cannot|can't|no evidence|not|without)\b\s*(?:(?:be|been|have|has|a|the|any|to|provide[d]?|quer(?:y|ied)|verif(?:y|ied)|confirm(?:ed)?|actual|real|data|evidence|for|of|is|are)\s*){0,8}$/i;
const affirmative = /已(?:经)?(?:查询|查到|获取|验证|确认|回测)|实际|真实|数据显示|确认|证明|正在|\b(?:queried|verified|confirmed|actual|real|shows?|proves?)\b/gi;
const deniedListBefore = /(?:未提供|没有|尚无)(?:(?:链上(?:转账|净流入|净流出|数据|资料)?|主力(?:身份|资金)?|机构(?:身份|资金)?|策略(?:历史)?回测|历史回测|策略)[、或和与]*)*$/;
function hasAffirmedAction(clause: string) {
  return [...clause.matchAll(affirmative)].some(match => !denialBefore.test(clause.slice(0, match.index)));
}
function deniedTopic(clause: string, topic: RegExp) {
  return [...clause.matchAll(new RegExp(topic.source, 'gi'))].every(match =>
    denialBefore.test(clause.slice(0, match.index)) || deniedListBefore.test(clause.slice(0, match.index))
    || /^(?:[\p{L}\s-]{0,12})(?:未知|未提供|未核实|待核实|尚无证据|\b(?:unknown|unavailable|unverified)\b)/iu.test(clause.slice(match.index! + match[0].length)));
}
const quoteText = (text: string) => text.replace(/[\s“”"「」『』]/g, '').replace(/[。.!！?？]+$/, '');
function groundedQuote(clause: string, sources: string[]) {
  const prefix = attribution.exec(clause);
  if (!prefix || /本系统|本轮|我们|we\b|our\s+(?:system|query)/i.test(clause)) return false;
  // Exact source wording preserves the asset, direction, amount and unit. A
  // translated/paraphrased sensitive claim must remain unknown until supported.
  const quote = quoteText(clause.slice(prefix[0].length));
  return quote.length > 0 && sources.some(source => {
    const text = quoteText(source.replace(/\r?\n/g, '。'));let index = text.indexOf(quote);
    while (index >= 0) {
      const before = text.slice(0, index).split(/[。；;!！?？\n]/).at(-1) ?? '', after = text.slice(index + quote.length);
      const startsClaim = !before || /[:：]$|(?:声称|称|提及|表示|写|says?|claims?|reports?)$/i.test(before);
      const endsClaim = !after || /^[。；;!！?？\n，,]/.test(after);
      if (startsClaim && endsClaim && !/(?:没有|否认|未|不曾|并非|not|no)\s*.{0,16}$/i.test(before)) return true;
      index = text.indexOf(quote, index + 1);
    }
    return false;
  });
}

/** Limited unavailable-data claims. This is not an entailment proof for all prose. */
export function unsupportedDataClaimIssues(content: string, quotedEvidence: string[] = []): string[] {
  const issues = new Set<string>();
  const parts = clauses(content);
  for (const [index, clause] of parts.entries()) {
    const topics = [onChain, capitalFlow].filter(topic => topic.test(clause));
    const affirmed = hasAffirmedAction(clause), hypothetical = conditional.test(clause) && !affirmed;
    const supportedQuote = groundedQuote(clause, quotedEvidence);
    const previous = parts[index - 1] ?? '';
    const detachedQuery = [onChain, capitalFlow, backtest].some(topic => topic.test(previous)) && affirmed
      && /^\s*(?:本系统|我们)?已(?:经)?(?:查询|查到|回测|获取|验证|确认)+(?:完成|过)?\s*$/i.test(clause);
    const measured = topics.some(topic => !deniedTopic(clause, topic) || affirmed) && claimed.test(clause);
    if ((measured && !hypothetical && !supportedQuote) || detachedQuery) issues.add('本轮没有可验证的链上查询或主力资金身份数据；不得把现货成交或用户断言写成已查询的链上/主力资金流事实。缺少资料时明确未知或条件。');
    if (backtest.test(clause) && claimed.test(clause) && !deniedTopic(clause, backtest) && !hypothetical && !supportedQuote) issues.add('本轮未执行或提供可核验的策略回测，不得声称已经回测验证；手动台账统计也不能冒充策略回测或未来胜率。');
  }
  return [...issues];
}

const urls = (content: string) => content.match(/https?:\/\/[^\s<>"'）)\]，。；;]+|www\.[^\s<>"'）)\]，。；;]+/gi) ?? [];
export function unprovidedCitationIssues(content: string, suppliedContent = '', evidenceIds?: ReadonlySet<string>): string[] {
  const supplied = new Set(urls(suppliedContent));
  if (urls(content).some(url => !supplied.has(url))) return ['回答包含本轮资料未提供的来源链接；没有查询证据时不能补造网址。'];
  if (evidenceIds && [...content.matchAll(/\[([SNRT]\d+)\]/g)].some(match => !evidenceIds.has(match[1])))
    return ['回答正文包含不存在的证据编号；只能引用本轮提供的原始依据。'];
  return [];
}

type JournalStats = { from: number; to: number; trades: number; wins: number; winRate: number };
function journalStats(evidence: ResearchEvidence[]): JournalStats[] {
  return evidence.flatMap(row => {
    if (row.label !== '手动台账阶段汇总') return [];
    try {
      const data = JSON.parse(row.detail);
      if (data.source !== 'manual-journal' || !Number.isFinite(data.from) || !Number.isFinite(data.to) || data.from > data.to || !Number.isInteger(data.trades) || data.trades < 1
        || !Number.isInteger(data.wins) || data.wins < 0 || data.wins > data.trades
        || typeof data.winRate !== 'number' || Math.abs(data.winRate - data.wins / data.trades * 100) > 1e-8) return [];
      return [{ from: data.from, to: data.to, trades: data.trades, wins: data.wins, winRate: data.winRate }];
    } catch { return []; }
  });
}

function journalClaimCheck(content: string, stats: JournalStats[]) {
  const issues: string[] = [];
  const checked = content.replace(/[*_`]/g, '').split(/。|[！？!?；;\n]/).map(sentence => {
    if (!/(?:手动|手工|台账)/.test(sentence) || !/(?:(?:胜率|获利占比)\s*(?:为|是|[:：])?\s*\d|\d+\s*笔)/.test(sentence)) return sentence;
    const rate = /(?:胜率|获利占比)\s*(?:为|是|[:：])?\s*(\d+(?:\.\d+)?)\s*[%％]/.exec(sentence);
    const counts = [...sentence.matchAll(/\d+(?:\.\d+)?\s*笔/g)].map(match => Number(match[0].replace(/\s*笔/, '')));
    const matching = stats.some(data => {
      if (rate) { const precision = rate[1].split('.')[1]?.length ?? 0, scale = 10 ** precision; if (Math.abs(Math.round(data.winRate * scale) / scale - Number(rate[1])) > 1e-8) return false; }
      if (counts.some(count => count !== data.trades && count !== data.wins)) return false;
      // Recognize the actual summary grammar, so swapping total and wins cannot
      // borrow a matching scalar. Other dated/statistical prose is not exempt.
      const total = /(?:共|已结算|总计|合计)\s*(\d+)\s*笔/.exec(sentence), wins = /(?:其中\s*)?(\d+)\s*笔\s*(?:盈利|获利)/.exec(sentence);
      if ((total && Number(total[1]) !== data.trades) || (wins && Number(wins[1]) !== data.wins)) return false;
      const rest = sentence
        .replace(/(?:手动|手工)?台账|手动记录|手工记录|(?:本|该|所选|已提供的)?(?:统计)?区间|历史|阶段|汇总|统计|内|的/g, '')
        .replace(/(?:共|已结算|总计|合计)\s*\d+\s*笔(?:交易|记录)?/g, '')
        .replace(/(?:其中\s*)?\d+\s*笔\s*(?:盈利|获利)/g, '')
        .replace(/(?:胜率|获利占比)\s*(?:为|是|[:：])?\s*\d+(?:\.\d+)?\s*[%％]/g, '')
        .replace(/[\s，,:：、]/g, '');
      return rest === '';
    });
    if (!matching) { issues.push('手动台账统计须对应本轮汇总的记录数、盈利数、胜率和所选区间；不能替换时段、分母或将历史率用于未来。'); return sentence; }
    return rate ? sentence.replace(rate[0], '已提供的手动台账区间统计') : sentence;
  }).join('。');
  return { checked, issues };
}

/** Check generated report text before it can enter the report store. */
export function reportFactualClaimIssues(draft: ResearchDraft, evidence: ResearchEvidence[], kind: ResearchReportKind): string[] {
  const byId = new Map(evidence.map(row => [row.id, row])), ids = new Set(byId.keys());
  const fields = [
    ...[draft.title, draft.summary, ...draft.nextSteps, ...draft.limitations].map(content => ({ content, sources: evidence })),
    ...(draft.argument?[
      {content:draft.argument.supportReason,sources:draft.argument.supportingIds.flatMap(id=>byId.get(id)??[])},
      {content:draft.argument.oppositionReason,sources:draft.argument.opposingIds.flatMap(id=>byId.get(id)??[])},
      {content:draft.argument.conflictHandling+'\n'+draft.argument.whyThisInclination,sources:[...new Set([...draft.argument.supportingIds,...draft.argument.opposingIds])].flatMap(id=>byId.get(id)??[])},
    ]:[]),
    ...draft.findings.map(row => ({ content: row.heading + '。' + row.detail, sources: row.evidenceIds.flatMap(id => byId.get(id) ?? []) })),
    ...draft.scenarios.map(row => ({ content: row.condition + '。' + row.implication, sources: row.evidenceIds.flatMap(id => byId.get(id) ?? []) })),
  ];
  const issues = new Set<string>();
  for (const { content, sources } of fields) {
    const journal = kind === 'review' ? journalClaimCheck(content, journalStats(sources)) : { checked: content, issues: [] };
    for (const issue of [
      ...(kind === 'news-signals' ? newsReadingClaimIssues(content, sources.map(row => row.label + '\n' + row.detail)) : []),
      ...unsupportedDataClaimIssues(content, kind === 'news-signals' ? sources.map(row => row.label + '\n' + row.detail) : []),
      ...journal.issues,
      ...forecastClaimIssues(journal.checked),
      ...certaintyClaimIssues(journal.checked),
      ...(draft.argument?researchStanceIssues(content,draft.argument.bias):[]),
      // Report links are rendered by the system from original evidence URLs.
      ...unprovidedCitationIssues(content, '', ids),
    ]) issues.add(issue);
  }
  return [...issues];
}

/** RSS evidence never proves that the linked article or its complete text was read. */
export function newsReadingClaimIssues(content: string, quotedEvidence: string[] = []): string[] {
  const action = /已(?:经)?(?:阅读|读取|读完|查阅|访问|核对|抓取|获取|验证)|正在(?:阅读|读取|核对|抓取)|\b(?:i|we)\s+(?:have\s+|already\s+)?(?:read|fetched|opened|checked|verified)\b/gi;
  for (const clause of clauses(content.normalize('NFKC'))) {
    if (!/(?:全文|完整(?:原文|文章|网页|正文)|链接(?:内容|文章|网页)|网页(?:中|内容|细节)|full[ -]?(?:text|article|page)|linked\s+(?:article|page))/i.test(clause)
      || groundedQuote(clause, quotedEvidence)) continue;
    if ([...clause.matchAll(action)].some(match => !denialBefore.test(clause.slice(0, match.index)))
      || /(?:全文|完整(?:原文|文章|网页|正文))\s*(?:显示|证实|证明)/.test(clause) && !deniedTopic(clause, /全文|完整(?:原文|文章|网页|正文)/))
      return ['本轮仅取得 RSS 标题及已保留文本，没有读取链接全文；不得声称已读、已核对未提供的网页或全文内容。'];
  }
  return [];
}

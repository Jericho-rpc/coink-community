// Tool groups are a view over this turn's registry, never a second permission list.
// A model may select another group on any step; the last group replaces the previous one.
const groups: Record<string, string[]> = {
  trades: ['get_trades','get_large_trades','get_order_flow','get_size_flow','get_whale_vwap'],
  depth: ['get_orderbook','get_liquidity','get_footprint','get_absorption','get_iceberg'],
  derivatives: ['get_open_interest','get_oi_profile','get_funding','get_long_short_ratio'],
  liquidations: ['get_liquidations','get_liquidation_levels'],
  coverage: ['get_coverage','recover_trades','get_venues','resolve_time'],
  news: ['get_news','get_article','resolve_time'],
  chart: ['get_chart','get_drawings','get_drawing_evidence','find_structures','highlight_evidence'],
  drawing: ['find_structures','draw','edit_drawing','hide_drawing','delete_drawing','undo_drawing','redo_drawing'],
  history: ['list_research','recall_research','compare_research','review_observation','record_observation','save_note'],
  indicators: ['indicators','returns_risk','compare','calc'],
  statistics: ['percentile','aggregate','correlation','lead_lag'],
  sources: ['list_data_sources','query_data_source','list_paid_sources','request_paid_data','get_authorized_data'],
  skills: ['use_skill'],
};
const core = ['get_market_context','get_quote','get_candles','get_evidence','recall_research','get_authorized_data'];
const standard = ['resolve_time','get_venues','get_news','find_structures','calc','compare','list_data_sources','list_paid_sources'];

export function researchTools(registered: string[], contextWindow: number) {
  const available = new Set(registered);
  const visible = (names:string[]) => names.filter(n=>available.has(n));
  const offered = Object.keys(groups).filter(group=>visible(groups[group]).length);
  // Any new, ungrouped tool remains reachable until its author assigns a group.
  const grouped = new Set([...core,...Object.values(groups).flat()]);
  const base = [...visible(core),...registered.filter(name=>!grouped.has(name))];
  let current = contextWindow<16000 ? [] : visible(standard);
  return {
    offered,
    select(group:string) {
      if(!offered.includes(group)) throw Error('Group unavailable for this turn');
      current = visible(groups[group]);
      return {group,available:current};
    },
    names:()=>[...new Set([...base,'select_tools',...current])],
  };
}

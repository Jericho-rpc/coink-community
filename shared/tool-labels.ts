const toolTitles: Record<string, string> = {
  select_tools: '选择研究工具',
  list_data_sources: '数据源目录',
  query_data_source: '授权套餐数据',
  request_paid_data: '按次数据报价申请',
  get_authorized_data: '已授权查询结果',
  get_absorption: '成交吸收',
  get_iceberg: '疑似冰山单',
  get_oi_profile: '持仓量分布',
  get_long_short_ratio: '多空比',
  get_footprint: '成交足迹',
  get_liquidity: '挂单流动性',
  get_large_trades: '大额成交',
  recover_trades: '历史成交回补',
  get_chart: '当前图表',
  highlight_evidence: '图表定位',
  draw: '绘制图形',
  edit_drawing: '编辑图形',
  hide_drawing: '隐藏图形',
  delete_drawing: '删除图形',
  undo_drawing: '撤销绘图',
  redo_drawing: '重做绘图',
  list_research: '研究记录',
  compare_research: '研究对比',
  record_observation: '保存观察',
  save_note: '保存备注',
  review_observation: '回看观察',
  resolve_time: '时区换算',
  get_evidence: '查阅依据',
  calc: '数学计算',
  compare: '数据对比',
  aggregate: '汇总',
  percentile: '历史分位数',
  correlation: '相关性',
  returns_risk: '波动与回撤',
  lead_lag: '领先与滞后',
  get_quote: '最新成交',
  get_candles: '历史 K 线',
  get_market_context: '当前市场',
  get_venues: '跨所覆盖',
  get_news: '新闻',
  get_article: '报道详情',
  get_trades: '主动成交',
  get_order_flow: '订单流',
  get_orderbook: '盘口',
  get_liquidations: '实际强平',
  get_liquidation_levels: '潜在强平',
  get_funding: '资金费率',
  get_open_interest: '持仓量',
  get_whale_vwap: '鲸鱼 VWAP',
  get_size_flow: '分级资金流',
  get_drawings: '图形',
  get_drawing_evidence: '画线依据',
  find_structures: '技术结构',
  get_coverage: '覆盖缺口',
  use_skill: '研究方法',
  indicators: '技术指标',
  recall_research: '原研究',
};
export function toolLabel(name: string, zh: boolean, params?: string, zone?: string) {
  const title = zh ? toolTitles[name] || '调查资料' : name.replace(/^get_/, '').replaceAll('_', ' ');
  if (!params) return title;
  try {
    const { from, to } = JSON.parse(params);
    if (Number.isFinite(from) && Number.isFinite(to)) {
      const time = (n: number) =>
        new Date(n).toLocaleString(zh ? 'zh-CN' : 'en-GB', { timeZone: zone, hour12: false });
      return title + ' · ' + time(from) + ' – ' + time(to);
    }
  } catch {}
  return title;
}

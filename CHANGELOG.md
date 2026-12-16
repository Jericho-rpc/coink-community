**Coink 1.5.0 · 单 Agent 预览 / Single-agent preview** — [配置、工具与回滚 / Setup, tools and rollback](docs/v1.5.md)

# Changelog / 更新日志

## 1.5.0 · Single-agent preview / 单模型预览

- Desktop market controls now open as seven dropdowns. Create or duplicate a local module layout from the workspace selector.
- 桌面看盘工具栏收为七组下拉菜单；点击工作区旁的「＋」可新建或复制布局。AI 付费补查逐次请求授权。

- Free text uses native tool calls, on-demand market reads, evidence references and Markdown. Legacy messages remain readable. See [setup and limitations](docs/v1.5.md).
- 站长预览与本机社区版先行，支持快照追问、调查记录、模型用量和 12 种研究方法。真实模型验收尚未完成。

## 1.4.1 · 2026-12-16 · Claw402 quote compatibility

- 兼容 Claw402 在 HTTPS 响应中标为同域 HTTP 的资源说明。网络请求及支付证明仍只发往原 HTTPS 地址，接口路径与查询参数须一致。
- Chrome 已验证 CoinAnk 美国 BTC ETF 列表的 Base USDC 报价与取消操作。未签名、未实付。报价成功不代表接口和收款方已核准。
- Accept same-host HTTP metadata in an HTTPS Claw402 quote. Keep transport HTTPS-only and match the original path and parameters. Quote and cancel verified; no payment or settlement tested.

## 1.4.0 · 2026-12-16 · Research preview

- On-demand browser reads and version 3 research messages; version 2 studies remain readable. 按需补查，保留旧版记录。
- Historical samples, price distributions, venue series and explicit gaps. 分级资金流、鲸鱼均价、价位与交易所历史。
- Claw402 catalog, gated quotes and private support. 数据市场默认仅免费；实际付款需单独核准。
- English and Chinese guides, privacy and risk information. 中英文使用与合规说明。

Known limits: live model and settlement acceptance are separate. No multi-agent mode or trading. See docs/v1.4.md.

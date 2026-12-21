<p align="center"><img src="docs/banner.svg" width="920" alt="CoinK"></p>
<h1 align="center">CoinK 社区版</h1>
<p align="center">在本机运行的毫秒级市场终端与 AI 研究工作区。</p>
<p align="center"><a href="https://coink.si">官网</a> · <a href="http://127.0.0.1:5173/guide.html">使用指南</a> · <a href="#安装">快速开始</a> · <a href="../../issues">问题反馈</a> · <a href="CONTRIBUTING.md#modules">模块与分支</a> · <a href="CONTRIBUTING.md">贡献</a> · <a href="README.md">English</a></p>
<p align="center">v1.10.2 · Apache-2.0 · Node.js 24.14+</p>

[最新正式版](https://github.com/coinksi/coink-community/releases/latest) · [历史录制](docs/history-recorder.md) · [外部 Agent](API.md)

上方为当前源码版本。启动后在本机地址打开 `/guide.html`，按说明处理异常订单、迁移研究与订单、导出和恢复浏览器画线与收藏。

**新闻更新方式：** 社区版打开新闻页面后，每 30 秒轮询 1ms 和方程式新闻，无需注册或配置新闻 API Key。想在快讯发布时实时接收推送？[前往 CoinK 官网体验](https://coink.si/news)，内测审核通过后即可使用。

![专业看盘](public/showcase/chart.jpg)

## 安装

安装 Node.js 24.14 或更高版本、npm 和 Git。在可写目录中运行：

```sh
git clone https://github.com/coinksi/coink-community.git
cd coink-community
npm ci
npm run build
npm start
```

首次构建会按独立锁文件安装图表依赖。打开终端输出的本机地址，保持服务仅在本机访问，无需官网登录。

## 四个工作区

| [专业看盘](public/showcase/chart.jpg) | [数据市场](public/showcase/market.png) | [新闻资讯](public/showcase/news.png) | [AI 研究](public/showcase/research.png) |
|---|---|---|---|
| 热力图、足迹、成交量、画线 | 对比供应商、API 和 x402 报价 | 三栏快讯与行情定位 | 连续追问、证据核对、会话历史 |

## 配置与存储

- 在设置中填写模型接口地址、模型 ID 和自己的 API Key。问题及所选资料将发往模型提供方；费用与前缀缓存由供应商决定。
- 首次启用密钥存储：停机执行 `node scripts/configure-storage.mjs`，单独备份 `.env` 并重启。已有加密数据时请恢复原 `.env`。在数据市场配置供应商密钥，钱包付费需要逐笔签名。
- 本地数据默认位于 `data/`，停服后备份。不要将该目录和 `.env` 加入提交或反馈材料。

## 开发导航

[模块与分支](CONTRIBUTING.md#modules) · [任务看板](https://github.com/users/coinksi/projects/1) · [查看现有分支](https://github.com/coinksi/coink-community/branches) · [提交 PR](https://github.com/coinksi/coink-community/compare)

接手 AI 分析：在分支列表找到 [feature/ai-analysis](https://github.com/coinksi/coink-community/branches?query=feature%2Fai-analysis)，打开 [packages/ai-research](packages/ai-research/)。在仓库根目录运行 `npm ci`、`npm run dev`，访问 http://127.0.0.1:5173/ai 。新任务可以直接提交 PR，无需先开 Issue。

其他入口：[专业看盘](packages/terminal/) · [数据市场](packages/data-market/) · [新闻](packages/news/) · [公共服务](server/)

运行 `npm run dev` 启动开发环境，`npm run build` 构建正式版本。参阅[贡献流程](CONTRIBUTING.md)、[安全报告](SECURITY.md)、[社区行为准则](CODE_OF_CONDUCT.md)和[更新记录](CHANGELOG.md)。

[Architecture](ARCHITECTURE.md) · [Development](DEVELOPMENT.md) · [Contracts](API.md) · [Design](DESIGN.md) · [Releases](RELEASING.md)

## 许可

自 v1.8.0 起，自有社区代码使用 [Apache-2.0](LICENSE)，历史版本保留 [MIT](LICENSE-MIT)。独立组件与数据权利见 [NOTICE](NOTICE) 和[第三方声明](THIRD_PARTY_NOTICES.md)。

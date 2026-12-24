> [!IMPORTANT]
> **赞助咨询** · [联系 CoinK](https://coink.si/contact)
>
> <a href="https://apikey.fun/register?aff=A7KYEKXYYDLH"><img src="docs/sponsors/apikey-fan.png" width="246" alt="CoinK 赞助商 APIKEY.FAN"></a>

---

<p align="center"><img src="docs/brand/coink-lockup.svg" width="246" alt="CoinK"></p>
<h1 align="center">CoinK 社区版</h1>
<p align="center">在本机运行的毫秒级市场终端与 AI 研究工作区。</p>

<p align="center"><a href="https://coink.si">官网</a> · <a href="http://127.0.0.1:5173/guide.html">使用指南</a> · <a href="#快速开始">快速开始</a> · <a href="../../issues">问题反馈</a> · <a href="CONTRIBUTING.md#modules">模块与分支</a> · <a href="CONTRIBUTING.md">贡献</a> · <a href="README.md">English</a></p>
<p align="center">v1.10.3 · Apache-2.0 · Node.js 24.14+</p>
<p align="center"><a href="https://github.com/coinksi/coink-community/releases/latest">最新正式版</a> · <a href="docs/history-recorder.md">历史录制</a> · <a href="API.md">外部 Agent</a></p>

---

<details>
<summary>目录</summary>

- [四个工作区](#四个工作区)
  - [看盘终端](#看盘终端)
  - [实时新闻](#实时新闻)
  - [AI 研究](#ai-研究)
  - [数据市场](#数据市场)
- [快速开始](#快速开始)
- [配置与存储](#配置与存储)
- [开发导航](#开发导航)
- [贡献者](#贡献者)
- [星标历史](#星标历史)
- [联系方式](#联系方式)
- [许可](#许可)

</details>

## 四个工作区

### 看盘终端

用多周期 K 线、热力图和成交足迹观察订单流，对比多交易所的订单簿深度，并在行情图上定位新闻事件。

![看盘终端：K 线、跨交易所订单簿和新闻浮窗](docs/showcase/zh-CN/terminal.png)

### 实时新闻

汇集多源快讯，按币种或关键词筛选，查看原文并跳转到对应行情。下图为网页版界面。

![网页版新闻：多栏快讯、重要新闻和社交动态](docs/showcase/zh-CN/news.png)

**新闻更新方式：** 社区版打开新闻页面后，每 30 秒轮询 1ms 和方程式新闻，无需注册或配置新闻 API Key。想在快讯发布时实时接收推送？[前往 CoinK 官网体验](https://coink.si/news)，内测审核通过后即可使用。

### AI 研究

结合新闻和行情分析市场异动，查看调查过程与引用来源，并在同一会话中继续追问。

![AI 研究：市场异动分析、引用来源和研究记录](docs/showcase/zh-CN/ai-research.png)

### 数据市场

按供应商或数据分类筛选 API，查看端点返回内容，并对比 API 套餐与 x402 按次报价。

![数据市场：供应商筛选、API 端点详情和 x402 按次报价](docs/showcase/zh-CN/data-market.png)

<a name="安装"></a>

## 快速开始

安装 Node.js 24.14 或更高版本、npm 和 Git，然后在可写目录中运行以下命令。

```sh
git clone https://github.com/coinksi/coink-community.git
cd coink-community
npm ci
npm run build
npm start
```

**在浏览器打开** [http://127.0.0.1:5173](http://127.0.0.1:5173)。如果修改过端口，以终端输出的本机地址为准。使用期间保持终端运行，无需登录官网。首页是看盘终端，顶部导航可切换到新闻资讯、数据市场和 AI 研究。

Windows 用户也可以在项目目录双击 `CoinK.cmd` 启动。首次构建会按独立锁文件安装图表依赖。运行后可打开 `/guide.html` 查看异常订单处理、数据迁移和浏览器备份说明。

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

## 贡献者

<table>
  <tr>
    <td align="center"><a href="https://github.com/coinksi"><img src="https://avatars.githubusercontent.com/u/84694804?v=4&amp;s=96" width="48" height="48" alt=""><br>coinksi</a></td>
    <td align="center"><a href="https://github.com/wangzhijun1999-source"><img src="https://avatars.githubusercontent.com/u/295070357?v=4&amp;s=96" width="48" height="48" alt=""><br>wangzhijun1999-source</a></td>
  </tr>
</table>

[查看全部贡献者](https://github.com/coinksi/coink-community/graphs/contributors)

## 星标历史

<a href="https://www.star-history.com/#coinksi/coink-community&amp;Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=coinksi/coink-community&amp;type=date&amp;theme=dark">
    <img src="https://api.star-history.com/svg?repos=coinksi/coink-community&amp;type=date" alt="CoinK 社区版 GitHub 星标历史">
  </picture>
</a>

## 联系方式

CoinK 社区版 · [官方联系邮件](mailto:admin@coink.si)

**项目链接** · [coinksi/coink-community](https://github.com/coinksi/coink-community)

## 许可

自 v1.8.0 起，自有社区代码使用 [Apache-2.0](LICENSE)，历史版本保留 [MIT](LICENSE-MIT)。独立组件与数据权利见 [NOTICE](NOTICE) 和[第三方声明](THIRD_PARTY_NOTICES.md)。

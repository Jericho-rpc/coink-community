# 自有服务器 · LiquidityMapperFast BTC 历史

开源版通过 `Coink-History.cmd` 安装和访问 LiquidityMapperFast 自带的 Node 服务。它持续记录 BTC 的盘口、资金流、实际强平、持仓量等，SQLite 滚动保留 7 天。其他币种由浏览器读取。服务器关闭、网络中断或交易所没有推送的时段，记录可能不完整。

**强平价位**显示的是 Hyperliquid BTC 持仓可能触发强平的价格，由原版前端向上游价位服务读取。自管 BTC 录制器不生产这些持仓快照。Data: [liquiditymapper.com](https://liquiditymapper.com/)，遵循[数据条款](https://liquiditymapper.com/terms/#data-credit)。

## 连接

1. Windows 本机安装 OpenSSH 客户端和 Node.js 24.14+。Linux 服务器需有公开行情网络访问、Node.js 24.14+、systemd 用户服务、`base64`、`flock`、`tar`、`gzip`。按上游估算，7 天数据约 2 GB，另留更新和缓存空间。请确认非交互 SSH 也能找到 `node`。让管理员为该账号运行 `loginctl enable-linger <用户名>`，保证退出后继续录制。
2. 双击 `Coink-History.cmd`，选 **1 安装或更新**，输入服务器数字 IP、SSH 端口和 Linux 用户名。核对首次连接显示的主机指纹，再在系统 OpenSSH 的提示中输入密码。安装和连接是两次 SSH 会话，可能需要输入两次。Coink 页面不接收或保存密码。
3. 保持窗口打开，双击 `Coink-v1.2.cmd`，在本机浏览器进入 **行情 → 专业看盘 → 历史记录 → 打开服务器记录**。状态栏显示「服务器」时查看 BTC。切回「浏览器直连」恢复原版浏览器数据源。`Ctrl+C` 关闭隧道后服务器继续录制，下次选 **2 仅连接**。

工具只把远端 `127.0.0.1:18762` 转到本机相同端口。连接检查只核验服务身份和运行模式，具体市场连接状况看面板状态栏。首次从源码安装会自动打包原版程序和运行依赖；更新源码后先执行 `npm run build:community`、`node tools/history-connect/build.mjs` 再选 1。安装会保留 `~/.local/share/coink-liquidity-history/data/runtime/`。

## 维护

```sh
systemctl --user status coink-liquidity-history.service
journalctl --user -u coink-liquidity-history.service
systemctl --user disable --now coink-liquidity-history.service
systemctl --user enable --now coink-liquidity-history.service
```

依次为查看状态、查看日志、停用、重新启用。停用不删除数据库。网站版没有本机连接入口。

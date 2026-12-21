# BTC 历史录制 · BTC history recorder

可选功能。只看实时行情时，继续使用「浏览器直连」。录制器从启动后开始收集 BTC 盘口、资金流、成交、持仓量和实际强平，滚动保留 7 天。它不会补齐停机或交易所断流期间的全部数据，也不生成 Hyperliquid 潜在清算价位快照。行情和转载权遵守各来源规则。[上游源码、许可与数据说明](../third-party/liquidity-mapper-fast/README.md)。

## 本机安装与连接

1. 安装 Node.js 24.14+、npm、Git。选择本机可写目录，预留数 GB，实际用量随市场变化。需要能访问各交易所公开数据。已安装并构建当前社区版的用户可跳过下面的安装命令。

```sh
git clone https://github.com/coinksi/coink-community.git
cd coink-community
npm ci
npm ci --prefix third-party/liquidity-mapper-fast --include=dev --ignore-scripts
npm run build
```

2. 在项目根目录运行 `node scripts/history-recorder.mjs`，或在 Windows 双击 `Coink-History.cmd`。首次会编译录制器。保持窗口运行；不需要官网账户、模型密钥或钱包。访问 `http://127.0.0.1:18762/api/health` 确认 `ok: true`、`service: liquidity-mapper-fast-local` 和 `mode: live-capable`。这只说明服务已启动，实际覆盖请看主图行情连接和记录时间。
3. 另开终端进入同一项目，运行 `npm start`。在浏览器打开控制台输出的本机地址，进入 **专业看盘 → 历史记录 → 打开服务器记录**。检查状态栏的「服务器」标识和 BTC 数据时间。切回「浏览器直连」即可使用其他市场；切换不会停止录制器。用 Ctrl+C 停止录制。

## 在自己的 Linux 主机持续录制

服务器也要安装 Node、npm、Git。在该机器的独立目录克隆同一发行版本并运行上面的两条 `npm ci`，然后运行 `node scripts/history-recorder.mjs --prepare`，不需要在服务器启动 CoinK 工作区。前台使用 `node scripts/history-recorder.mjs --start`。持续运行可创建 `~/.config/systemd/user/coink-history.service`，按实际安装位置替换以下绝对路径（用 `command -v node` 核实）：

```ini
[Unit]
Description=CoinK BTC recorder

[Service]
WorkingDirectory=/home/USER/coink-community
ExecStart=/usr/bin/node scripts/history-recorder.mjs --start
Restart=on-failure
RestartSec=10
UMask=0077
NoNewPrivileges=true

[Install]
WantedBy=default.target
```

```sh
systemctl --user daemon-reload
systemctl --user enable --now coink-history.service
systemctl --user status coink-history.service
journalctl --user -u coink-history.service -n 30
```

退出 SSH 后仍需持续运行时，请管理员为该服务用户启用 systemd lingering。确认服务正常后，在**看盘的电脑**上运行以下命令，替换用户名和主机名，核对 SSH 主机指纹并保持连接。不要同时启动本机录制器，不对公网开放 18762 端口。

```sh
ssh -NT -o ExitOnForwardFailure=yes -L 127.0.0.1:18762:127.0.0.1:18762 USER@HOST
```

连接后按本机步骤 2、3 检查健康状态并打开服务器记录。Ctrl+C 关闭隧道不影响远端录制。`systemctl --user stop coink-history.service` 可停止远端录制，`systemctl --user start coink-history.service` 恢复。

## 备份、升级与故障

- 先停止录制进程，再完整备份**实际录制主机**的 `data/btc-history/`，包括所有 SQLite 文件、日志和配置。目录优先级：进程的 `DATA_DIR`、项目 `.env` 的 `DATA_DIR`、默认 `data`。录制器只使用该目录配置，不载入其他 `.env` 变量。旧版未读取 `.env`，如默认位置已有录制而新位置没有，先停机复制整个 `btc-history` 到新位置，或为录制进程显式指定原目录。两边都有历史时分别备份，不合并覆盖。
- 同机同目录时，社区备份包含 `history.sqlite`、`long-short.sqlite`、`depth-v2.sqlite` 及已生成的 `provider-quota.json`、`coins.json`、`v2-feed-venues.json`、`v2-venues.json`。远端或单独目录需要单独备份。恢复时保持进程停止，复制备份到空目录后启动。旧 SSH 工具用户可停服后将 `~/.local/share/coink-liquidity-history/data/runtime/` 的内容复制到空的 `data/btc-history/`，保留原目录备用。
- 升级先备份；更新源码后重新安装两组依赖，运行 `npm run build` 及 `node scripts/history-recorder.mjs --prepare`，再重启。请勿同时运行两个写入同一数据库的录制器。
- 出现 `EADDRINUSE` 表示 18762 已被占用，确认是本机录制器还是 SSH 隧道。健康页打不开时检查进程、端口及 SSH。健康页正常但无记录时检查交易所网络、时钟、剩余磁盘与写权限。首次启动没有过去七天的现成录制。

## English quick start

The optional recorder collects BTC order books, trades, flow, open interest and reported liquidations from startup. It keeps a rolling seven days, subject to venue access and interruptions. It does not reconstruct offline gaps or generate estimated liquidation-level snapshots.

Use Node 24.14+, npm and the install block above. Start `node scripts/history-recorder.mjs` (Windows: `Coink-History.cmd`) and keep it open. Verify `http://127.0.0.1:18762/api/health` reports `live-capable`. In a separate terminal run `npm start`, then select **Chart → History → Server history**. Check the timestamps and feed indicators: process health is not proof of live coverage. Switch back to **Browser** for other markets. Ctrl+C stops recording.

For a remote host use the same revision, both `npm ci` commands and `node scripts/history-recorder.mjs --prepare`. Run with `--start` or use the example systemd user unit with your own absolute paths. Run the SSH forwarding command on your workstation instead of a local recorder. Port 18762 is loopback only. Stop the recorder before copying the entire `data/btc-history/` directory on the recording host (or `<DATA_DIR>/btc-history/` if set in the process environment). Restore into an empty directory. After upgrading, reinstall, rebuild, prepare and restart. Do not run concurrent writers.

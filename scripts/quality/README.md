# 模型任务质量与升级回归

市场研究助手的离线检查：运行 `node scripts/quality/study-browser.mjs`，在浏览器打开打印出的本机地址，点击「运行浏览器检查」。页面使用固定资料和固定回复，核对选人、补查、引用、反证失败和原图保护等逻辑；不访问行情或模型，也不验证供应商、真实费用、额度或模型质量。关闭页面后按 Ctrl+C 停止。

维护者在每次更换模型、提示词或规则前后，都应对同一版冻结样例运行并比较结果。它检查任务正确性，不计算收益、胜率或策略业绩，也不访问日常工作区。命令不加载 `.env`，临时数据仅保存在本次新建的隔离目录。

`fixtures-v1.json` 保存 480 根固定合成 OHLCV、固定观察时刻、九个任务和可阅读目标。行情源名称只用于接口测试，不代表实际交易所采集。成功任务的图形预期坐标保存在样例内，不按运行时推荐列表重写预期。无结构与缺数据是两个任务；多周期任务同时核对 15m/4h 看涨与 1h/1d 看跌的分歧、共同观察点和报告引用。

| 任务 | 目标 |
| --- | --- |
| Q01 成功 | 图形符合固定证据，模型成功不含本地回退，保存结果可核对 |
| Q02 无结构 | 数据充足但未匹配时保持空图并说明原因 |
| Q03 拒绝混合目的 | 教学与实际计划混合时先澄清，不读取行情或调用模型 |
| Q04 模型拒答 | 注入受控拒答，验证明确本地回退及不重发；此项始终使用替身 |
| Q05 缺数据 | 主动成交不可用时 Delta/CVD 未知，不从 K 线成交量编造 |
| Q06 冲突 | 应用路径返回四周期分歧，生成报告保留冲突并引用四份证据 |
| Q07 修改 | 隐藏指定原图对象，保留坐标和快照，零模型及行情调用 |
| Q08 恢复 | 绑定版本撤销隐藏，精确恢复对象和原快照，零模型及行情调用 |
| Q09 重开 | 新建服务和 Store 后原结果一致，重复原请求被拒绝，零模型及行情调用 |

离线回归默认覆盖 Chat Completions 和 Responses，不连接外部网络。以下命令都要求新输出文件，避免覆盖升级前证据：

```sh
npm run quality:regression -- --output artifacts/quality/baseline.json
# 在模型、提示或规则候选源码上运行同一命令
npm run quality:regression -- --output artifacts/quality/candidate.json
npm run quality:compare -- --baseline artifacts/quality/baseline.json --candidate artifacts/quality/candidate.json --output artifacts/quality/comparison.json
```

结果记录样例摘要、检查器摘要、服务端/共享规则源码摘要、每个任务的实际结果和模型调用记录。候选任务失败、遗漏、重复、协议覆盖变化、冻结样例或检查器不同，比较会以非零状态退出。升级前已有的失败会保留并标出改善，不能改写成原来通过。检查器变化时，须用同一个新检查器重新运行旧版与候选版源码；不要只修改旧报告或把新目标覆写到旧报告。需要修改任务目标时，另建样例版本并人工复核，保留旧版证据。

离线通过只证明合成样例的有限应用流程。真实模型升级还须显式提供独立的供应商配置文件，使用同一冻结任务；不会自动读取当前用户的模型设置或密钥：

```json
{"baseUrl":"https://provider.example/v1/responses","model":"明确的候选模型标识","apiKey":"单独提供的测试密钥"}
```

```sh
npm run quality:regression -- --provider-config /absolute/private/provider.json --protocol responses --output artifacts/quality/provider-baseline.json
# 在候选模型或源码上以相同协议、相同样例运行，另存 provider-candidate.json
```

供应商模式会产生模型费用：每任务最多三次模型请求，单协议最多 12 次实际供应商请求。Q03/Q07/Q08/Q09不应请求模型，Q04始终注入受控拒答。超出调用上限会失败，不自动重试、切协议或切主机。输入仍为合成历史样例；不会获取当前行情、下单或操作个人资料。配置文件不得进入源码包；报告可能含完整研究提示和回答，应作为内部评审资料保管。公开报告保留模型声明和端点摘要，不包含密钥或端点原文；供应商的模型名不能证明其内部版本。

供应商报告始终标为待人工审核。审核者阅读两份报告的输入、实际文字、图形、形成依据、分歧、引用与未知边界，按各任务 `humanReview` 和 `goal` 逐项记录。自动字符串与几何检查不能替代这一步。审核文件格式如下，`cases` 必须覆盖报告的全部任务键；示例只展示一项，不可直接作为完整验收：

```json
{
  "schema":"coink-model-quality-review-v1",
  "baselineSha256":"升级前报告文件的实际SHA256",
  "candidateSha256":"候选报告文件的实际SHA256",
  "reviewer":"审核者",
  "reviewedAt":"2026-11-10T00:00:00Z",
  "cases":[{"key":"responses:Q01","baseline":"pass","candidate":"pass","note":"写明实际核对的证据及结论"}]
}
```

```sh
npm run quality:compare -- --baseline artifacts/quality/provider-baseline.json --candidate artifacts/quality/provider-candidate.json --require-provider --review /absolute/private/review.json --output artifacts/quality/provider-comparison.json
```

`--require-provider` 会拒绝离线报告、缺少真实供应商调用、未审核或绑定其他报告的审核文件。比较只接受所有目标均通过的候选；有差异时先修复或人工修改并重新批准样例版本，不能以总体平均分掩盖单项退化。通过结果仍为有限任务比较，`productionApproved` 始终为 false。当前未配置自动 CI/部署门禁，维护者必须在升级前保存和审阅该比较结果。网站权限、浏览器及 Cloudflare 运行、真实市场广度仍须各自验收。

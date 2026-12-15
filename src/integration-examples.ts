export type IntegrationShell = 'powershell' | 'bash';

export function integrationExamples(origin: string, requiresKey: boolean, shell: IntegrationShell) {
  const base = new URL(origin).origin;
  if (!/^https?:\/\//.test(base)) throw new Error('接口地址必须是 HTTP 或 HTTPS');
  const body = JSON.stringify({ symbol: 'BTCUSDT', interval: '1h', method: '道氏理论', message: '分析趋势并画出关键位' });
  const mcp = ['[mcp_servers.coink]', `url = "${base}/api/v1/mcp"`,
    ...(requiresKey ? ['bearer_token_env_var = "COINK_API_KEY"'] : []), 'tool_timeout_sec = 190'].join('\n');
  if (shell === 'powershell') {
    const setup = requiresKey ? ['if ([string]::IsNullOrWhiteSpace($env:COINK_API_KEY)) { throw "请先设置 COINK_API_KEY" }',
      '$headers = @{ Authorization = "Bearer $env:COINK_API_KEY" }'] : [];
    const auth = requiresKey ? ' -Headers $headers' : '';
    return { mcp,
      evidence: [...setup, `Invoke-RestMethod -Method Get -Uri '${base}/api/v1/evidence?symbol=BTCUSDT&interval=1h'${auth} -TimeoutSec 190`].join('\n'),
      analysis: [...setup, ...(requiresKey?[
        `# 仅在新任务时运行下面代码；重试请保留原 $request 和 $body`,
        `$request = '${body}' | ConvertFrom-Json`,
        `$request | Add-Member -NotePropertyName requestId -NotePropertyValue ([guid]::NewGuid().ToString())`,
        `$body = [System.Text.Encoding]::UTF8.GetBytes(($request | ConvertTo-Json -Compress))`,
        `$request.requestId # 保存此编号，断线后先查询 /api/v1/analysis-requests/编号`,
      ]:[`$body = [System.Text.Encoding]::UTF8.GetBytes('${body}')`]),
        `Invoke-RestMethod -Method Post -Uri '${base}/api/v1/analysis'${auth} -ContentType 'application/json; charset=utf-8' -Body $body -TimeoutSec 190`].join('\n'),
    };
  }
  const guard = requiresKey ? ': "${COINK_API_KEY:?请先设置 COINK_API_KEY}"\n' : '';
  const auth = requiresKey ? ['  -H "Authorization: Bearer $COINK_API_KEY"'] : [];
  return { mcp,
    evidence: guard + [`curl --fail-with-body --max-time 190 "${base}/api/v1/evidence?symbol=BTCUSDT&interval=1h"`, ...auth].join(' \\\n'),
    analysis: guard + (requiresKey?'# 需要 Node.js。只为新任务生成一次编号；重试保留原编号和正文。\nCOINK_REQUEST_ID="$(node -e \'process.stdout.write(require("node:crypto").randomUUID())\')"\nprintf \'%s\\n\' "$COINK_REQUEST_ID"\n':'') + [`curl --fail-with-body --max-time 190 -X POST "${base}/api/v1/analysis"`, ...auth,
      '  -H "Content-Type: application/json"', '  --data-binary @-'].join(' \\\n') + (requiresKey?` <<COINK_JSON\n${body.slice(0,-1)},"requestId":"$COINK_REQUEST_ID"}\nCOINK_JSON\n`:` <<'COINK_JSON'\n${body}\nCOINK_JSON\n`),
  };
}

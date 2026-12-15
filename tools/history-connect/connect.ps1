$ErrorActionPreference = 'Stop'

function Get-HistoryAddress([string]$Value) {
    $address = $null
    if ($Value -notmatch '^[0-9A-Fa-f:.]+$' -or -not [System.Net.IPAddress]::TryParse($Value, [ref]$address)) {
        throw '请输入有效的数字 IPv4 或 IPv6 地址。'
    }
    if ($address.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork) {
        if ($Value -ne $address.ToString() -or $address.GetAddressBytes()[0] -notin (1..223)) {
            throw '请输入四段标准格式的单播 IPv4 地址。'
        }
    } elseif ($address.Equals([System.Net.IPAddress]::IPv6Any) -or $address.IsIPv6Multicast) {
        throw '请输入可直接连接的单播 IPv6 地址。'
    }
    return $address.ToString()
}

function Get-HistoryPort([string]$Value) {
    if ($Value -eq '') { return 22 }
    if ($Value -notmatch '^[1-9][0-9]{0,4}$' -or [int]$Value -gt 65535) { throw 'SSH 端口必须为 1 到 65535。' }
    return [int]$Value
}

function Get-HistoryUser([string]$Value) {
    if ($Value -cnotmatch '^[A-Za-z_][A-Za-z0-9_.-]{0,31}$') { throw '请输入有效的 Linux SSH 用户名。' }
    return $Value
}

function Get-HistorySshArguments([string]$Address, [int]$Port, [string]$User, [switch]$Install) {
    $common = @('-F', 'none', '-T', '-p', [string]$Port, '-l', $User,
        '-o', 'StrictHostKeyChecking=ask', '-o', 'ConnectionAttempts=1', '-o', 'ConnectTimeout=15',
        '-o', 'PreferredAuthentications=keyboard-interactive,password', '-o', 'PubkeyAuthentication=no',
        '-o', 'ForwardAgent=no', '-o', 'ForwardX11=no')
    if ($Install) {
        return $common + @('--', $Address, 'sh -s')
    }
    return $common + @('-N', '-o', 'ExitOnForwardFailure=yes', '-o', 'ServerAliveInterval=30',
        '-o', 'ServerAliveCountMax=3', '-o', 'EscapeChar=none',
        '-L', '127.0.0.1:18762:127.0.0.1:18762', '--', $Address)
}

function Get-HistorySsh {
    foreach ($folder in @('System32', 'Sysnative')) {
        $path = Join-Path $env:SystemRoot "$folder\OpenSSH\ssh.exe"
        if (Test-Path -LiteralPath $path -PathType Leaf) { return $path }
    }
    throw '找不到 Windows 系统 OpenSSH 客户端。请从 Windows 设置的“可选功能”安装 OpenSSH 客户端。'
}

function New-HistoryInstallerPayload([string]$InstallerPath, [string]$RecorderPath) {
    $installer = [IO.File]::ReadAllText($InstallerPath)
    $artifact = [Convert]::ToBase64String([IO.File]::ReadAllBytes($RecorderPath), [Base64FormattingOptions]::InsertLineBreaks)
    $payload = "write_coink_bundle() {`nbase64 -d <<'COINK_RECORDER_BUNDLE'`n$artifact`nCOINK_RECORDER_BUNDLE`n}`n$installer"
    return $payload.Replace("`r`n", "`n")
}

function Start-HistoryConnect {
    Write-Host 'Coink · LiquidityMapperFast · BTC 录制器'
    Write-Host '1  安装或更新远端录制器，并建立本地连接'
    Write-Host '2  仅连接已安装的录制器'
    $choice = (Read-Host '选择（默认 2）').Trim()
    if ($choice -eq '') { $choice = '2' }
    if ($choice -notin @('1', '2')) { throw '请选择 1 或 2。' }

    $address = Get-HistoryAddress (Read-Host '服务器 IP').Trim()
    $port = Get-HistoryPort (Read-Host 'SSH 端口（默认 22）').Trim()
    $user = Get-HistoryUser (Read-Host 'Linux SSH 用户名').Trim()
    $ssh = Get-HistorySsh
    # Never invoke an askpass helper if this window has no usable console.
    $env:SSH_ASKPASS_REQUIRE = 'never'

    Write-Host '请通过服务器提供商或管理员核对首次连接时 OpenSSH 显示的主机指纹。'
    Write-Host '请直接在 OpenSSH 的提示中输入密码，Coink 不会读取或保存密码。'

    if ($choice -eq '1') {
        $build = Join-Path $PSScriptRoot 'build.mjs'
        $recorder = Join-Path $PSScriptRoot 'dist\coink-liquidity-history.tar.gz'
        if (-not (Test-Path -LiteralPath $recorder -PathType Leaf)) {
            $node = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
            if (-not $node -or -not (Test-Path -LiteralPath $build -PathType Leaf)) {
                throw '缺少录制器。请安装 Node.js 后在项目目录运行 node tools/history-connect/build.mjs。'
            }
            & $node.Source $build
            if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $recorder -PathType Leaf)) { throw '录制器构建失败。' }
        }
        $payload = New-HistoryInstallerPayload (Join-Path $PSScriptRoot 'install.sh') $recorder
        $installArgs = Get-HistorySshArguments $address $port $user -Install
        $savedEncoding = $OutputEncoding
        try {
            $OutputEncoding = [Text.Encoding]::ASCII
            $payload | & $ssh @installArgs
            $installExit = $LASTEXITCODE
        } finally {
            $OutputEncoding = $savedEncoding
        }
        if ($installExit -ne 0) { throw '远端安装失败。请查看 OpenSSH 或服务器返回的错误。' }
        Write-Host '远端安装完成。隧道使用单独的 SSH 连接，OpenSSH 可能再次提示输入密码。'
    }

    $tunnelArgs = Get-HistorySshArguments $address $port $user
    Write-Host '连接建立后，保持此窗口打开即可从本机 Coink 读取。按 Ctrl+C 或关闭窗口可关闭转发。'
    & $ssh @tunnelArgs
    if ($LASTEXITCODE -ne 0) { throw 'SSH 隧道未能建立或已断开，请检查连接错误。' }
}

if ($MyInvocation.InvocationName -ne '.') {
    try {
        Start-HistoryConnect
    } catch {
        Write-Host $_.Exception.Message -ForegroundColor Red
        exit 1
    }
}

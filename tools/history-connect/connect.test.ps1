$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'connect.ps1')

function Assert-Equal($Actual, $Expected) {
    if ($Actual -cne $Expected) { throw "Expected '$Expected', got '$Actual'." }
}

function Assert-Rejected([scriptblock]$Action) {
    try { & $Action | Out-Null } catch { return }
    throw "Invalid input was accepted: $Action"
}

Assert-Equal (Get-HistoryAddress '198.51.100.17') '198.51.100.17'
Assert-Equal (Get-HistoryAddress '2001:0db8::17') '2001:db8::17'
Assert-Rejected { Get-HistoryAddress '198.51.100.17 -oProxyCommand=anything' }
Assert-Rejected { Get-HistoryAddress 'example.test' }
Assert-Rejected { Get-HistoryAddress '0198.51.100.17' }
Assert-Rejected { Get-HistoryAddress '127.1' }
Assert-Rejected { Get-HistoryAddress '0.0.0.0' }
Assert-Rejected { Get-HistoryAddress 'ff02::1' }
Assert-Equal (Get-HistoryPort '') 22
Assert-Equal (Get-HistoryPort '65535') 65535
Assert-Rejected { Get-HistoryPort '65536' }
Assert-Rejected { Get-HistoryPort '22; something' }
Assert-Equal (Get-HistoryUser 'coink_user-1') 'coink_user-1'
Assert-Rejected { Get-HistoryUser '-oLocalCommand=anything' }
Assert-Rejected { Get-HistoryUser 'anything@198.51.100.17' }
$install = Get-HistorySshArguments '198.51.100.17' 2200 'coink' -Install
Assert-Equal $install[-2] '198.51.100.17'
Assert-Equal $install[-1] 'sh -s'
if ($install -ccontains '-N' -or $install -ccontains '-L') { throw 'Installer must use its own SSH connection.' }
$tunnel = Get-HistorySshArguments '2001:db8::17' 22 'coink'
Assert-Equal $tunnel[-1] '2001:db8::17'
foreach ($flag in @('-N', 'ExitOnForwardFailure=yes', 'StrictHostKeyChecking=ask', '127.0.0.1:18762:127.0.0.1:18762')) {
    if ($tunnel -cnotcontains $flag) { throw "Missing tunnel argument '$flag'." }
}

$launcherPath = Join-Path $PSScriptRoot '..\..\Coink-History.cmd'
$payload = New-HistoryInstallerPayload (Join-Path $PSScriptRoot 'install.sh') $launcherPath
if ($payload.Contains("`r")) { throw 'Linux installer must use LF.' }
$encoded = [regex]::Match($payload, "<<'COINK_RECORDER_BUNDLE'`n(.*?)`nCOINK_RECORDER_BUNDLE", 'Singleline').Groups[1].Value
$expected = [IO.File]::ReadAllBytes($launcherPath)
Assert-Equal ([Convert]::ToBase64String([Convert]::FromBase64String($encoded))) ([Convert]::ToBase64String($expected))
Write-Output 'History connect argument validation and installer packaging passed.'

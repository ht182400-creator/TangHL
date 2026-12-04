# Flaky 治理多轮运行器（IMP-005）
# ------------------------------------------------------------------
# 标准：TEST_PROCESS.md 第 6 节 —— 识别（同代码间歇失败 >=2 次）→ 隔离 → 建单 → 修根因 → 10 次全绿解除。
# 字符串字面量统一用 ASCII，避免 Windows PowerShell 5.1 按 ANSI 读取 UTF-8 导致解析错误。
# 用法：
#   .\run-flaky.ps1 -Rounds 3          # 跑 3 轮全量 E2E 并汇总
#   .\run-flaky.ps1 -Rounds 10 -Stable # 连续 10 轮验证是否可解除隔离
#   .\run-flaky.ps1 -Rounds 3 -Tag "@quarantine"  # 只跑隔离用例
# 前置：先在另一终端启动 npm run start（serve-dist，端口 8787）。

param(
  [ValidateRange(1, 20)]
  [int]$Rounds = 3,
  [switch]$Stable,
  [string]$Tag = '',
  [string]$BaseUrl = 'http://127.0.0.1:8787'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

# 时间戳精确到毫秒，避免同秒多轮覆盖
function Get-Stamp {
  $n = Get-Date
  return '{0:yyyyMMdd-HHmmss}-{1:000}' -f $n, $n.Millisecond
}

function Write-Log {
  param([string]$Level, [string]$Message)
  $color = switch ($Level) { 'FAIL' { 'Red' } 'WARN' { 'Yellow' } default { 'Cyan' } }
  Write-Host ("[{0}] {1,-5} {2}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss.fff'), $Level, $Message) -ForegroundColor $color
}

# TEST_PROCESS.md 第 6 节：解除隔离需连续 10 轮全绿，不足则强制拉满
if ($Stable -and $Rounds -lt 10) {
  Write-Log 'WARN' "-Stable requires 10 rounds, overriding Rounds=$Rounds -> 10"
  $Rounds = 10
}

# 前置：服务健康检查
try {
  $resp = Invoke-WebRequest -Uri $BaseUrl -UseBasicParsing -TimeoutSec 5
  Write-Log 'INFO' "Server ready HTTP $($resp.StatusCode) $BaseUrl"
} catch {
  Write-Log 'FAIL' "Server unreachable $BaseUrl - start npm run start first"
  exit 1
}

$runDir = Join-Path $root 'e2e-report\flaky-runs'
New-Item -ItemType Directory -Force -Path $runDir | Out-Null

for ($i = 1; $i -le $Rounds; $i++) {
  $stamp = Get-Stamp
  $jsonOut = Join-Path $runDir "run-$stamp.json"
  $logOut = Join-Path $root "e2e-report\flaky-$stamp.log"
  $grepArgs = @()
  if ($Tag) { $grepArgs = @('--grep', $Tag) }

  Write-Log 'INFO' "Round $i/$Rounds started, JSON -> $jsonOut"
  # 关键：stdout 只接 JSON；stderr 单独落盘。若 2>&1 混合，Playwright 的 ANSI
  # 控制字符会写进 JSON 字符串，导致 ConvertFrom-Json / JSON.parse 失败。
  $errOut = Join-Path $root "e2e-report\flaky-$stamp.err.log"
  # PS 5.1 的 1> 经 Out-File 默认写 UTF-16LE，Node 按 UTF-8 读会 JSON.parse 失败。
  # 用 cmd /c 的字节级重定向，让 Playwright 输出的原始 UTF-8 直接落盘。
  # --grep 的正则里可能含 |、() 等 cmd 元字符，必须整体加引号，否则被当管道符截断
  $grepPart = ''
  if ($Tag) { $grepPart = '--grep "' + ($Tag -replace '"', '\"') + '"' }
  $cmdLine = 'cd /d "' + $root + '" && npx playwright test ' + $grepPart + ' --reporter=json > "' + $jsonOut + '" 2> "' + $errOut + '"'
  & cmd /c $cmdLine
  $jsonText = [System.IO.File]::ReadAllText($jsonOut, [System.Text.Encoding]::UTF8)

  # 从 JSON 提取统计（用 Node 解析，规避 PowerShell 对控制字符的严格校验）
  try {
    $jsonText = $jsonText -replace '^\uFEFF', ''
    $statsScript = @'
const fs = require('fs');
const raw = fs.readFileSync(process.argv[1], 'utf8').replace(/^\uFEFF/, '');
const r = JSON.parse(raw);
const s = r.stats || {};
console.log(`${s.expected || 0}|${s.unexpected || 0}|${s.skipped || 0}|${s.flaky || 0}`);
'@
    $statsOut = node -e $statsScript $jsonOut 2>&1
    if ($LASTEXITCODE -ne 0) { throw $statsOut }
    $parts = "$statsOut".Trim().Split('|')
    $level = if ([int]$parts[1] -gt 0) { 'FAIL' } else { 'INFO' }
    Write-Log $level "Round $i/$Rounds done: PASS=$($parts[0]) FAIL=$($parts[1]) SKIP=$($parts[2]) FLAKY=$($parts[3])"
    [System.IO.File]::WriteAllText($logOut, $jsonText, [System.Text.Encoding]::UTF8)
  } catch {
    Write-Log 'FAIL' "Round $i JSON parse failed: $($_.Exception.Message)"
    exit 1
  }
}

Write-Log 'INFO' 'All rounds done, aggregating across runs'
& node tools/flaky-tracker.mjs
exit $LASTEXITCODE

<#
.SYNOPSIS
    Builds a standalone wheel from this Serena workspace and installs/updates
    the global `serena-agent` uv tool on this machine.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"

try {
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
} catch {
}

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$DistDir = Join-Path $RepoRoot "dist"

Write-Host "==> [1/4] Building standalone wheel from $RepoRoot ..." -ForegroundColor Cyan
Push-Location $RepoRoot
try {
    & uv build --wheel --clear --out-dir $DistDir
    if ($LASTEXITCODE -ne 0) {
        throw "uv build failed with exit code $LASTEXITCODE"
    }
} finally {
    Pop-Location
}

$Wheels = @(Get-ChildItem -Path $DistDir -Filter "serena_agent-*.whl" | Sort-Object LastWriteTime -Descending)
if ($Wheels.Count -eq 0) {
    throw "No built wheel found in $DistDir"
}
$WheelPath = $Wheels[0].FullName
Write-Host "    Built: $WheelPath" -ForegroundColor Green

Write-Host "==> [2/4] Checking for running Serena processes locking tool binaries ..." -ForegroundColor Cyan
$ToolBaseDir = (& uv tool dir).Trim()
if ($LASTEXITCODE -ne 0 -or -not $ToolBaseDir) {
    throw "Failed to determine uv tool dir"
}
$BinDir = (& uv tool dir --bin).Trim()
if ($LASTEXITCODE -ne 0 -or -not $BinDir) {
    throw "Failed to determine uv tool bin dir"
}

$ToolVenvDir = Join-Path $ToolBaseDir "serena-agent"
$BinPrefix = Join-Path $BinDir "serena"

function Get-LockingSerenaProcesses {
    param([string]$VenvDir, [string]$ExePrefix)
    @(
        Get-CimInstance Win32_Process | Where-Object {
            $exe = $_.ExecutablePath
            if (-not $exe) { return $false }
            $exe.StartsWith($VenvDir + "\", [System.StringComparison]::OrdinalIgnoreCase) -or
            $exe.StartsWith($ExePrefix, [System.StringComparison]::OrdinalIgnoreCase)
        }
    )
}

$StoppedCount = 0
$LockingProcs = Get-LockingSerenaProcesses -VenvDir $ToolVenvDir -ExePrefix $BinPrefix
if ($LockingProcs.Count -gt 0) {
    $StoppedCount = $LockingProcs.Count
    Write-Host "    Stopping $StoppedCount running Serena process(es) to release file locks..." -ForegroundColor Yellow
    foreach ($proc in $LockingProcs) {
        Stop-Process -Id $proc.ProcessId -Force -ErrorAction SilentlyContinue
    }
    Start-Sleep -Milliseconds 600
    $Remaining = Get-LockingSerenaProcesses -VenvDir $ToolVenvDir -ExePrefix $BinPrefix
    if ($Remaining.Count -gt 0) {
        foreach ($proc in $Remaining) {
            Stop-Process -Id $proc.ProcessId -Force -ErrorAction SilentlyContinue
        }
        Start-Sleep -Milliseconds 500
    }
} else {
    Write-Host "    No locking Serena processes found." -ForegroundColor DarkGray
}

Write-Host "==> [3/4] Installing/updating global serena-agent service via uv tool ..." -ForegroundColor Cyan
& uv tool install --force --reinstall-package serena-agent --compile-bytecode $WheelPath
if ($LASTEXITCODE -ne 0) {
    throw "uv tool install failed with exit code $LASTEXITCODE"
}

Write-Host "==> [4/4] Verifying installed Serena service ..." -ForegroundColor Cyan
$ToolPython = Join-Path $ToolVenvDir "Scripts\python.exe"
$SerenaExe = Join-Path $BinDir "serena.exe"
$VersionOut = (& $SerenaExe --version)
if ($LASTEXITCODE -ne 0) {
    throw "Verification failed running $SerenaExe --version"
}
$PackageLoc = (& $ToolPython -c "import serena; print(serena.__file__)").Trim()
if ($LASTEXITCODE -ne 0) {
    throw "Verification failed importing serena from $ToolPython"
}

Write-Host ""
Write-Host "Serena service is ready!" -ForegroundColor Green
Write-Host "  Version : $VersionOut"
Write-Host "  Command : $SerenaExe"
Write-Host "  Package : $PackageLoc"
if ($StoppedCount -gt 0) {
    Write-Host ""
    Write-Host "Note: $StoppedCount running Serena MCP process(es) were stopped during update. Reload Serena MCP in any open IDE windows if needed." -ForegroundColor Yellow
}

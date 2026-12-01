<#
.SYNOPSIS
    Builds a standalone wheel from this Serena workspace, installs/updates the
    global `serena-agent` uv tool, and ensures the persistent Dashboard Hub
    background task (`http://127.0.0.1:24224/dashboard/`) is running.
#>
[CmdletBinding()]
param(
    [switch]$NoHubService
)

$ErrorActionPreference = "Stop"

try {
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
} catch {
}

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$DistDir = Join-Path $RepoRoot "dist"
$TaskName = "SerenaDashboardHub"
$HubHealthUrl = "http://127.0.0.1:24224/health"

Write-Host "==> [1/5] Building standalone wheel from $RepoRoot ..." -ForegroundColor Cyan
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

Write-Host "==> [2/5] Stopping existing Serena processes and Hub task ..." -ForegroundColor Cyan
$ExistingTask = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if ($ExistingTask) {
    Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
}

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

Write-Host "==> [3/5] Installing/updating global serena-agent service via uv tool ..." -ForegroundColor Cyan
& uv tool install --force --reinstall-package serena-agent --compile-bytecode $WheelPath
if ($LASTEXITCODE -ne 0) {
    throw "uv tool install failed with exit code $LASTEXITCODE"
}

$ToolPython = Join-Path $ToolVenvDir "Scripts\python.exe"
$SerenaExe = Join-Path $BinDir "serena.exe"
$HubExe = Join-Path $BinDir "serena-dashboard-hub.exe"

$HubStatusText = "skipped (-NoHubService)"
if (-not $NoHubService) {
    Write-Host "==> [4/5] Registering & starting persistent Dashboard Hub service ($TaskName) ..." -ForegroundColor Cyan
    $ActionExe = if (Test-Path $HubExe) { $HubExe } else { Join-Path $ToolVenvDir "Scripts\pythonw.exe" }
    $ActionArgs = if (Test-Path $HubExe) { $null } else { "-c `"from serena.cli import run_dashboard_hub; run_dashboard_hub()`"" }

    try {
        $CurrentUser = [Security.Principal.WindowsIdentity]::GetCurrent().Name
        $Action = if ($ActionArgs) {
            New-ScheduledTaskAction -Execute $ActionExe -Argument $ActionArgs
        } else {
            New-ScheduledTaskAction -Execute $ActionExe
        }
        $Trigger = New-ScheduledTaskTrigger -AtLogOn -User $CurrentUser
        $Principal = New-ScheduledTaskPrincipal -UserId $CurrentUser -LogonType Interactive -RunLevel Limited
        $Settings = New-ScheduledTaskSettingsSet `
            -AllowStartIfOnBatteries `
            -DontStopIfGoingOnBatteries `
            -ExecutionTimeLimit ([TimeSpan]::Zero) `
            -MultipleInstances IgnoreNew `
            -StartWhenAvailable

        Register-ScheduledTask `
            -TaskName $TaskName `
            -Action $Action `
            -Trigger $Trigger `
            -Principal $Principal `
            -Settings $Settings `
            -Description "Persistent Serena unified dashboard hub (http://127.0.0.1:24224/dashboard/)" `
            -Force | Out-Null

        Start-ScheduledTask -TaskName $TaskName
    } catch {
        Write-Warning "Could not register Scheduled Task '$TaskName' ($_); starting Hub directly in background."
        if ($ActionArgs) {
            Start-Process -FilePath $ActionExe -ArgumentList $ActionArgs -WindowStyle Hidden | Out-Null
        } else {
            Start-Process -FilePath $ActionExe -WindowStyle Hidden | Out-Null
        }
    }

    $HubAlive = $false
    for ($i = 0; $i -lt 25; $i++) {
        try {
            $resp = Invoke-RestMethod -Uri $HubHealthUrl -TimeoutSec 1
            if ($resp.status -eq "alive") {
                $HubAlive = $true
                break
            }
        } catch {
        }
        Start-Sleep -Milliseconds 200
    }
    $HubStatusText = if ($HubAlive) { "running at http://127.0.0.1:24224/dashboard/" } else { "started (waiting for health check)" }
}

Write-Host "==> [5/5] Verifying installed Serena service ..." -ForegroundColor Cyan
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
Write-Host "  Hub     : $HubStatusText"
if ($StoppedCount -gt 0) {
    Write-Host ""
    Write-Host "Note: $StoppedCount running Serena MCP process(es) were stopped during update. Reload Serena MCP in any open IDE windows if needed." -ForegroundColor Yellow
}

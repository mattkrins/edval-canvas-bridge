[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$serviceDefinitions = @(
  @{
    Id = "edval-canvas-gui-service"
    Name = "Edval Canvas GUI Service"
    Output = "edval-canvas-gui-service.xml"
  },
  @{
    Id = "edval-canvas-cli-service"
    Name = "Edval Canvas CLI Service"
    Output = "edval-canvas-cli-service.xml"
  }
)

function Write-Step {
  param([string]$Message)

  Write-Host ""
  Write-Host "==> $Message" -ForegroundColor Cyan
}

function Invoke-External {
  param(
    [Parameter(Mandatory = $true)]
    [string]$FilePath,

    [string[]]$Arguments = @()
  )

  Write-Host ("   " + $FilePath + " " + ($Arguments -join " ")) -ForegroundColor DarkGray
  & $FilePath @Arguments
  if ($LASTEXITCODE -ne 0) {
    throw "Command failed with exit code $LASTEXITCODE."
  }
}

function Ensure-Elevated {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = [Security.Principal.WindowsPrincipal]::new($identity)
  $isAdmin = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)

  if ($isAdmin) {
    return
  }

  $shellPath = (Get-Process -Id $PID).Path
  $argumentList = @(
    "-NoProfile",
    "-ExecutionPolicy", "Bypass",
    "-File", "`"$PSCommandPath`""
  )

  Write-Step "Requesting Administrator access"
  $process = Start-Process -FilePath $shellPath -Verb RunAs -ArgumentList $argumentList -Wait -PassThru
  exit $process.ExitCode
}

Ensure-Elevated

$windowsRoot = Split-Path -Parent $PSCommandPath
$winswExePath = Join-Path $windowsRoot "bin\WinSW-x64.exe"
$generatedRoot = Join-Path $windowsRoot "generated"
$winswExe = if (Test-Path -LiteralPath $winswExePath) {
  (Resolve-Path -LiteralPath $winswExePath).Path
} else {
  $null
}

foreach ($service in $serviceDefinitions) {
  $serviceInfo = Get-Service -Name $service.Id -ErrorAction SilentlyContinue
  if (-not $serviceInfo) {
    continue
  }

  Write-Step "Removing $($service.Name)"
  $xmlPath = Join-Path $generatedRoot $service.Output

  try {
    if ($winswExe -and (Test-Path -LiteralPath $xmlPath)) {
      try {
        Invoke-External -FilePath $winswExe -Arguments @("stop", $xmlPath)
      } catch {
        Write-Warning "Unable to stop $($service.Name) cleanly. Continuing with uninstall."
      }

      Invoke-External -FilePath $winswExe -Arguments @("uninstall", $xmlPath)
    } else {
      if ($serviceInfo.Status -ne "Stopped") {
        Stop-Service -Name $service.Id -Force -ErrorAction SilentlyContinue
      }
      & sc.exe delete $service.Id | Out-Null
    }
  } finally {
    Start-Sleep -Seconds 2
  }
}

Write-Step "Done"
Write-Host "The Windows services have been removed." -ForegroundColor Green

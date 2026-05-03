[CmdletBinding()]
param(
  [switch]$SkipNpmInstall,
  [switch]$SkipBuild,
  [switch]$NoStart
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$serviceDefinitions = @(
  @{
    Id = "edval-canvas-cli-service"
    Name = "Edval Canvas CLI Service"
    Template = "edval-canvas-cli-service.xml.template"
    Output = "edval-canvas-cli-service.xml"
  },
  @{
    Id = "edval-canvas-gui-service"
    Name = "Edval Canvas GUI Service"
    Template = "edval-canvas-gui-service.xml.template"
    Output = "edval-canvas-gui-service.xml"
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

    [string[]]$Arguments = @(),

    [string]$WorkingDirectory
  )

  if ($WorkingDirectory) {
    Push-Location -LiteralPath $WorkingDirectory
  }

  try {
    Write-Host ("   " + $FilePath + " " + ($Arguments -join " ")) -ForegroundColor DarkGray
    & $FilePath @Arguments
    if ($LASTEXITCODE -ne 0) {
      throw "Command failed with exit code $LASTEXITCODE."
    }
  } finally {
    if ($WorkingDirectory) {
      Pop-Location
    }
  }
}

function Get-CommandPath {
  param(
    [Parameter(Mandatory = $true)]
    [string[]]$Names
  )

  foreach ($name in $Names) {
    $command = Get-Command -Name $name -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($command) {
      return $command.Source
    }
  }

  throw "Unable to find any of these commands on PATH: $($Names -join ', ')"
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

  if ($SkipNpmInstall) {
    $argumentList += "-SkipNpmInstall"
  }
  if ($SkipBuild) {
    $argumentList += "-SkipBuild"
  }
  if ($NoStart) {
    $argumentList += "-NoStart"
  }

  Write-Step "Requesting Administrator access"
  $process = Start-Process -FilePath $shellPath -Verb RunAs -ArgumentList $argumentList -Wait -PassThru
  exit $process.ExitCode
}

function New-HexSecret {
  param([int]$ByteCount = 32)

  $bytes = [byte[]]::new($ByteCount)
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $rng.GetBytes($bytes)
  } finally {
    $rng.Dispose()
  }
  return ($bytes | ForEach-Object { $_.ToString("x2") }) -join ""
}

function Get-OrCreateJwtSecret {
  param(
    [Parameter(Mandatory = $true)]
    [string]$SecretPath
  )

  if (Test-Path -LiteralPath $SecretPath) {
    $existing = (Get-Content -LiteralPath $SecretPath -Raw).Trim()
    if ($existing) {
      return $existing
    }
  }

  $secret = New-HexSecret
  Set-Content -LiteralPath $SecretPath -Value $secret -Encoding utf8
  return $secret
}

function Write-TemplatedFile {
  param(
    [Parameter(Mandatory = $true)]
    [string]$TemplatePath,

    [Parameter(Mandatory = $true)]
    [string]$OutputPath,

    [Parameter(Mandatory = $true)]
    [hashtable]$Replacements
  )

  $content = Get-Content -LiteralPath $TemplatePath -Raw
  foreach ($entry in $Replacements.GetEnumerator()) {
    $content = $content.Replace($entry.Key, $entry.Value)
  }

  Set-Content -LiteralPath $OutputPath -Value $content -Encoding utf8
}

function Remove-ServiceIfPresent {
  param(
    [Parameter(Mandatory = $true)]
    [string]$WinSwExe,

    [Parameter(Mandatory = $true)]
    [string]$XmlPath,

    [Parameter(Mandatory = $true)]
    [string]$ServiceId,

    [Parameter(Mandatory = $true)]
    [string]$DisplayName
  )

  $service = Get-Service -Name $ServiceId -ErrorAction SilentlyContinue
  if (-not $service) {
    return
  }

  Write-Step "Removing existing $DisplayName"
  try {
    Invoke-External -FilePath $WinSwExe -Arguments @("stop", $XmlPath)
  } catch {
    Write-Warning "Unable to stop $DisplayName cleanly. Continuing with uninstall."
  }

  Invoke-External -FilePath $WinSwExe -Arguments @("uninstall", $XmlPath)
  Start-Sleep -Seconds 2
}

function Resolve-ConfigPathInput {
  param(
    [Parameter(Mandatory = $true)]
    [string]$RepoRoot
  )

  $defaultConfigPath = Join-Path $RepoRoot ".config"

  while ($true) {
    Write-Host ""
    Write-Host "Config file path" -ForegroundColor Yellow
    Write-Host "  Existing file: the installer will load and update missing defaults." -ForegroundColor DarkGray
    Write-Host "  Missing file : the installer will generate a new config there." -ForegroundColor DarkGray
    $inputPath = Read-Host "Enter config file path [`"$defaultConfigPath`" default]"

    $candidate = if ([string]::IsNullOrWhiteSpace($inputPath)) {
      $defaultConfigPath
    } elseif ([System.IO.Path]::IsPathRooted($inputPath)) {
      $inputPath
    } else {
      Join-Path $RepoRoot $inputPath
    }

    try {
      $fullPath = [System.IO.Path]::GetFullPath($candidate)
      return $fullPath
    } catch {
      Write-Warning "That path could not be resolved. Please try again."
    }
  }
}

Ensure-Elevated

$windowsRoot = Split-Path -Parent $PSCommandPath
$repoRoot = (Resolve-Path -LiteralPath (Join-Path $windowsRoot "..\..")).Path
$winswExePath = Join-Path $windowsRoot "bin\WinSW-x64.exe"
$templatesRoot = Join-Path $windowsRoot "templates"
$generatedRoot = Join-Path $windowsRoot "generated"
$logsRoot = Join-Path $windowsRoot "logs"
$stateRoot = Join-Path $windowsRoot "state"

if (-not (Test-Path -LiteralPath $winswExePath)) {
  throw "WinSW executable not found at $winswExePath"
}

$winswExe = (Resolve-Path -LiteralPath $winswExePath).Path
$nodeExe = (Resolve-Path -LiteralPath (Get-CommandPath -Names @("node.exe", "node"))).Path
$npmCmd = (Resolve-Path -LiteralPath (Get-CommandPath -Names @("npm.cmd", "npm"))).Path

Write-Step "Preparing directories"
$directories = @(
  (Join-Path $repoRoot "input"),
  (Join-Path $repoRoot "logs"),
  (Join-Path $repoRoot "backups"),
  (Join-Path $repoRoot "staging"),
  (Join-Path $repoRoot "data"),
  $generatedRoot,
  $logsRoot,
  (Join-Path $logsRoot "cli-service"),
  (Join-Path $logsRoot "gui-service"),
  $stateRoot
)

foreach ($directory in $directories) {
  New-Item -ItemType Directory -Path $directory -Force | Out-Null
}

if (-not $SkipNpmInstall) {
  Write-Step "Installing npm dependencies"
  $installMode = if (Test-Path -LiteralPath (Join-Path $repoRoot "node_modules")) { "install" } else { "ci" }
  Invoke-External -FilePath $npmCmd -Arguments @($installMode) -WorkingDirectory $repoRoot
}

if (-not $SkipBuild) {
  Write-Step "Building TypeScript packages"
  Invoke-External -FilePath $npmCmd -Arguments @("run", "build") -WorkingDirectory $repoRoot

  Write-Step "Building the GUI production bundle"
  Invoke-External -FilePath $npmCmd -Arguments @("run", "build", "-w", "packages/gui") -WorkingDirectory $repoRoot
}

$configPath = Resolve-ConfigPathInput -RepoRoot $repoRoot
$configDirectory = Split-Path -Parent $configPath
if (-not [string]::IsNullOrWhiteSpace($configDirectory)) {
  New-Item -ItemType Directory -Path $configDirectory -Force | Out-Null
}

$cliEntryPoint = Join-Path $repoRoot "packages\cli\dist\index.js"
$guiEntryPoint = Join-Path $repoRoot "packages\gui\dist\server\index.js"
if (-not (Test-Path -LiteralPath $cliEntryPoint)) {
  throw "CLI build output not found at $cliEntryPoint"
}
if (-not (Test-Path -LiteralPath $guiEntryPoint)) {
  throw "GUI build output not found at $guiEntryPoint"
}

Write-Step "Creating or updating the selected config file"
if (Test-Path -LiteralPath $configPath) {
  Invoke-External -FilePath $nodeExe -Arguments @($cliEntryPoint, "output-config", "--config", $configPath, "--update") -WorkingDirectory $repoRoot
} else {
  Invoke-External -FilePath $nodeExe -Arguments @($cliEntryPoint, "output-config", "--config", $configPath) -WorkingDirectory $repoRoot
}

$jwtSecretPath = Join-Path $stateRoot "gui-jwt-secret.txt"
$jwtSecret = Get-OrCreateJwtSecret -SecretPath $jwtSecretPath

Write-Step "Generating WinSW service configs"
$xmlReplacements = @{
  "__NODE_EXE__" = [System.Security.SecurityElement]::Escape($nodeExe)
  "__CONFIG_PATH__" = [System.Security.SecurityElement]::Escape($configPath)
  "__JWT_SECRET__" = [System.Security.SecurityElement]::Escape($jwtSecret)
}

foreach ($service in $serviceDefinitions) {
  $templatePath = Join-Path $templatesRoot $service.Template
  $outputPath = Join-Path $generatedRoot $service.Output
  Write-TemplatedFile -TemplatePath $templatePath -OutputPath $outputPath -Replacements $xmlReplacements
}

foreach ($service in $serviceDefinitions) {
  $xmlPath = Join-Path $generatedRoot $service.Output
  Remove-ServiceIfPresent -WinSwExe $winswExe -XmlPath $xmlPath -ServiceId $service.Id -DisplayName $service.Name
}

Write-Step "Installing WinSW services"
foreach ($service in $serviceDefinitions) {
  $xmlPath = Join-Path $generatedRoot $service.Output
  Invoke-External -FilePath $winswExe -Arguments @("install", $xmlPath)
}

if (-not $NoStart) {
  Write-Step "Starting services"
  Invoke-External -FilePath $winswExe -Arguments @("start", (Join-Path $generatedRoot "edval-canvas-cli-service.xml"))
  Invoke-External -FilePath $winswExe -Arguments @("start", (Join-Path $generatedRoot "edval-canvas-gui-service.xml"))
}

Write-Step "Done"
Write-Host "GUI service URL : http://localhost:3822" -ForegroundColor Green
Write-Host "CLI health URL  : http://localhost:3827/health" -ForegroundColor Green
Write-Host "Config file     : $configPath" -ForegroundColor Green
Write-Host "JWT secret file : $jwtSecretPath" -ForegroundColor Green
Write-Host ""
Write-Host "Next steps:" -ForegroundColor Yellow
Write-Host "  1. Open http://localhost:3822"
Write-Host "  2. Create the first admin account"
Write-Host "  3. Update the selected config file with your Canvas and input-file settings"

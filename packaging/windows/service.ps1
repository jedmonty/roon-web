# Roon Web as a scheduled task that starts with Windows. Used by the installer (as administrator):
#   service.ps1 install | stop | remove
# It runs as Windows' own Local Service account, which can do very little, and keeps its data in
# C:\ProgramData\Roon Web, which removing it leaves there.
param([Parameter(Mandatory)][ValidateSet("install", "stop", "remove")][string]$Do, [string]$App)

$ErrorActionPreference = "Stop"
$name = "Roon Web"
# (Not as the parameter's default: Windows PowerShell 5.1 leaves $PSScriptRoot empty there)
if (-not $App) { $App = $PSScriptRoot }
$node = Join-Path $App "node\node.exe"
$data = Join-Path $env:ProgramData "Roon Web"

function Stop-It {
  if (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue) { Stop-ScheduledTask -TaskName $name }
  # Its files can only be replaced once it, and the Deep Roon it started, are gone
  for ($i = 0; $i -lt 20; $i++) {
    $left = @(Get-Process -Name node -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $node })
    if (-not $left) { return }
    if ($i -ge 6) { $left | Stop-Process -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Milliseconds 500
  }
  throw "Roon Web doesn't stop"
}

try {
  Stop-It
  if ($Do -eq "stop") { exit 0 }
  Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  if ($Do -eq "remove") {
    Unregister-ScheduledTask -TaskName $name -Confirm:$false -ErrorAction SilentlyContinue
    exit 0
  }

  # The data (the Roon pairing, listening history) is for Local Service, the system and administrators only
  New-Item -ItemType Directory -Force -Path $data | Out-Null
  & icacls.exe $data /inheritance:r /grant "*S-1-5-19:(OI)(CI)M" "*S-1-5-18:(OI)(CI)F" "*S-1-5-32-544:(OI)(CI)F" | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Can't set who may use $data" }

  $action = New-ScheduledTaskAction -Execute $node -Argument "`"$(Join-Path $App 'launch.js')`" --service --log --data `"$data`"" -WorkingDirectory $App
  $trigger = New-ScheduledTaskTrigger -AtStartup
  $settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
  $who = New-ScheduledTaskPrincipal -UserId "S-1-5-19" -LogonType ServiceAccount
  Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Principal $who -Description "Web remote for Roon" -Force | Out-Null
  # Phones and tablets on the home network may reach it (not on networks marked public)
  New-NetFirewallRule -DisplayName $name -Direction Inbound -Program $node -Profile Private, Domain -Action Allow | Out-Null
  Start-ScheduledTask -TaskName $name
  exit 0
} catch {
  Write-Host "Roon Web: $_"
  exit 1
}

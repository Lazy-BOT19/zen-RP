$ErrorActionPreference = "Stop"

$HostName = "zen_rp"
$ExtensionId = "zen-rp@local"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$HostScript = Join-Path $ScriptDir "zen-rp-host.js"
$LauncherBat = Join-Path $ScriptDir "zen-rp-launcher.bat"
$ManifestPath = Join-Path $ScriptDir "$HostName.json"

$NodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $NodeCmd) {
    Write-Error "Node.js introuvable. Installez Node.js (>= 18) puis relancez ce script."
    exit 1
}

$NodePath = $NodeCmd.Source
Write-Host "Node.js détecté : $NodePath"

"@echo off`r`n`"$NodePath`" `"$HostScript`" %*" | Set-Content -Encoding ASCII -Path $LauncherBat

$Manifest = @{
    name = $HostName
    description = "Zen-RP Native Messaging Host for Discord Rich Presence"
    path = $LauncherBat
    type = "stdio"
    allowed_extensions = @($ExtensionId)
} | ConvertTo-Json -Depth 3

$Manifest | Set-Content -Encoding UTF8 -Path $ManifestPath

$RegPath = "HKCU:\Software\Mozilla\NativeMessagingHosts\$HostName"
New-Item -Path $RegPath -Force | Out-Null
Set-ItemProperty -Path $RegPath -Name "(Default)" -Value $ManifestPath

Write-Host "Manifest installé : $ManifestPath"
Write-Host "Clé registre configurée : $RegPath"
Write-Host "Installation terminée !"

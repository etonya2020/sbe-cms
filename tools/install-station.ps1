# SBE-CMS cafe computer: ONE-TIME installer. Right-click, "Run with PowerShell" as an administrator, on each cafe computer.
# It makes this computer lock itself whenever the system has no open session for it, and also if the connection is cut.
# The helper runs as the Windows SYSTEM account, so a customer on an ordinary account cannot stop, edit or delete it.
# The key is not in this file: you paste it once and it is stored encrypted for this computer only.
# Developed by: ettylinks.dev@gmail.com | Contact: +254786317916 / +254726960303
param([string]$Site = "https://business.ettylinks-tech.co.ke")
$ErrorActionPreference = "Stop"
if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { Write-Host "Run this as an administrator."; Read-Host "Press Enter"; exit 1 }
$dir = "$env:ProgramData\SBE-Station"; New-Item -ItemType Directory -Force $dir | Out-Null
$key = Read-Host "Paste the computer key from the owner"
if ($key.Split(".").Count -ne 4) { Write-Host "That does not look like a computer key."; Read-Host "Press Enter"; exit 1 }
Add-Type -AssemblyName System.Security
$enc = [Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($key), $null, "LocalMachine")
[IO.File]::WriteAllBytes("$dir\key.bin", $enc)
Set-Content "$dir\site.txt" $Site
$helper = @'
$dir = "$env:ProgramData\SBE-Station"
Add-Type -AssemblyName System.Security
$site = (Get-Content "$dir\site.txt").Trim()
$tk = [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes("$dir\key.bin"), $null, "LocalMachine"))
$fails = 0
function Lock-All { # disconnect every signed-in session: the screen goes to the sign-in page, open programs and files are kept
  $q = (query user 2>$null) | Select-Object -Skip 1
  foreach ($l in $q) { if ($l -match '\s(\d+)\s+(Active|Disc)') { if ($Matches[2] -eq 'Active') { tsdiscon $Matches[1] 2>$null } } }
}
while ($true) {
  try {
    $r = Invoke-RestMethod -Method Post -Uri "$site/api/biz/cy-station" -ContentType "application/json" -Headers @{ "x-tenant" = $tk.Split(".")[0] } -Body (@{ tk = $tk } | ConvertTo-Json) -TimeoutSec 8
    $fails = 0; if ($r.locked) { Lock-All }
  } catch {
    $fails++; if ($fails -ge 3) { Lock-All }   # no connection or key refused: lock, so unplugging the network gives no free time
  }
  Start-Sleep -Seconds 5
}
'@
Set-Content "$dir\helper.ps1" $helper
# only administrators and SYSTEM may change anything in the folder
icacls $dir /inheritance:r /grant:r "SYSTEM:(OI)(CI)F" "Administrators:(OI)(CI)F" "Users:(OI)(CI)RX" | Out-Null
$act = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$dir\helper.ps1`""
$trg = New-ScheduledTaskTrigger -AtStartup
$set = New-ScheduledTaskSettingsSet -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable
Register-ScheduledTask -TaskName "SBE Station Lock" -Action $act -Trigger $trg -Settings $set -User "SYSTEM" -RunLevel Highest -Force | Out-Null
Start-ScheduledTask -TaskName "SBE Station Lock"
Write-Host "Done. This computer now follows the cafe system. To remove: Unregister-ScheduledTask 'SBE Station Lock' and delete $dir"
Read-Host "Press Enter"

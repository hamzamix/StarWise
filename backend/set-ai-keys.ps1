# Writes DeepSeek / Xiaomi MiMo credentials into backend/.env.
# Values come from approved environment variables; nothing is printed.
$ErrorActionPreference = 'Stop'
$envPath = Join-Path $PSScriptRoot '.env'

$updates = @(
  @{ Name = 'DEEPSEEK_API_KEY'; Value = $env:DEEPSEEK_API_KEY },
  @{ Name = 'XIAOMI_API_KEY';   Value = $env:XIAOMI_API_KEY },
  @{ Name = 'XIAOMI_API_URL';   Value = $env:XIAOMI_API_URL }
)

$lines = @(Get-Content $envPath)
foreach ($u in $updates) {
  if (-not $u.Value) { Write-Host "$($u.Name): not provided - left unchanged"; continue }
  $prefix = "$($u.Name)="
  $idx = [Array]::FindIndex($lines, [Predicate[string]]{ param($l) $l.StartsWith($prefix) })
  if ($idx -ge 0) { $lines[$idx] = $prefix + $u.Value } else { $lines += $prefix + $u.Value }
  Write-Host "$($u.Name): updated (value hidden)"
}

[System.IO.File]::WriteAllLines($envPath, $lines, (New-Object System.Text.UTF8Encoding($false)))
Write-Host "backend/.env saved."

param([int]$Seconds = 14, [int]$Messages = 3)
Add-Type -Path (Join-Path $PSScriptRoot "audio-probe.cs") -ErrorAction Stop
$tok = (Get-Content "$env:APPDATA\WhaleChat\api-token" -Raw).Trim()
$sender = Start-Job -ScriptBlock {
  param($tok, $count)
  $headers = @{ "x-whale-token" = $tok; "content-type" = "application/json" }
  for ($i = 1; $i -le $count; $i++) {
    Invoke-RestMethod -Uri "http://127.0.0.1:47802/reply" -Method Post -Headers $headers -Body ('{"chatId":"chat","text":"sound probe ' + $i + '"}') | Out-Null
    Start-Sleep -Seconds 3
  }
} -ArgumentList $tok, $Messages
$hits = New-Object System.Collections.Generic.List[string]
$deadline = (Get-Date).AddSeconds($Seconds)
$maxPeak = 0
while ((Get-Date) -lt $deadline) {
  $snap = [AudioProbe]::Snapshot()
  foreach ($line in ($snap -split "`n")) {
    if ($line -match "peak=([0-9.]+)") {
      $p = [double]$matches[1]
      if ($p -gt $maxPeak) { $maxPeak = $p }
      if ($p -gt 0.002) { if (-not $hits.Contains($line)) { $hits.Add($line) } }
    }
  }
  Start-Sleep -Milliseconds 100
}
Wait-Job $sender | Out-Null
Remove-Job $sender -Force
Write-Output ("max peak seen: " + $maxPeak.ToString("0.0000"))
if ($hits.Count -eq 0) { Write-Output "no app audio detected" } else { $hits | ForEach-Object { "HIT: " + $_ } }


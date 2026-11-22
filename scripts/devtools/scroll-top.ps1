$ErrorActionPreference = "Stop"
function Shot($name) {
  adb shell screencap -p /sdcard/_s.png | Out-Null
  adb pull /sdcard/_s.png ("build\" + $name) | Out-Null
  return (Get-FileHash ("build\" + $name)).Hash
}
$prev = ""
for ($i = 0; $i -lt 14; $i++) {
  adb shell input swipe 540 500 540 2000 180
  Start-Sleep -Milliseconds 350
  $h = Shot "pull_$i.png"
  if ($h -eq $prev) { Write-Output ("stable at " + $i); break }
  $prev = $h
}
Write-Output "at-top-check"

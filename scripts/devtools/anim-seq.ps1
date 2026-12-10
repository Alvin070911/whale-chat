param([string]$Tag = "seq")
$build = Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) "build"
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class SeqCap {
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hwnd, IntPtr hdc, uint flags);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
}
"@
$proc = Get-Process WhaleChat -ErrorAction Stop | Where-Object { $_.MainWindowTitle -ne "" } | Select-Object -First 1
$hwnd = $proc.MainWindowHandle
$rect = New-Object SeqCap+RECT
[void][SeqCap]::GetWindowRect($hwnd, [ref]$rect)
$w = $rect.Right - $rect.Left
$h = $rect.Bottom - $rect.Top
$tok = (Get-Content "$env:APPDATA\WhaleChat\api-token" -Raw).Trim()
$headers = @{ "x-whale-token" = $tok; "content-type" = "application/json" }
Invoke-RestMethod -Uri "http://127.0.0.1:47802/reply" -Method Post -Headers $headers -Body '{"chatId":"ai:default","text":"frame test"}' | Out-Null
$t0 = Get-Date
for ($i = 0; $i -lt 4; $i++) {
  $bmp = New-Object System.Drawing.Bitmap($w, $h)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $hdc = $g.GetHdc()
  [void][SeqCap]::PrintWindow($hwnd, $hdc, 2)
  $g.ReleaseHdc($hdc)
  $g.Dispose()
  $path = $build + "\" + $Tag + "-" + $i + ".png"
  $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  # 取最后 160px 高、中间宽度的平均亮度，判断气泡是否在淡入
  $sum = 0; $count = 0
  for ($y = $h - 170; $y -lt $h - 110; $y += 4) {
    for ($x = 400; $x -lt 700; $x += 4) {
      $c = $bmp.GetPixel($x, $y)
      $sum += ($c.R + $c.G + $c.B); $count++
    }
  }
  $bmp.Dispose()
  $ms = [int]((Get-Date) - $t0).TotalMilliseconds
  Write-Output ("frame " + $i + " at +" + $ms + "ms  mean=" + [Math]::Round($sum / [Math]::Max(1,$count), 1))
}

param([string]$Tag = "anim")
$build = Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) "build"
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class ProbeCap {
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hwnd, IntPtr hdc, uint flags);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
}
"@
$proc = Get-Process WhaleChat -ErrorAction Stop | Where-Object { $_.MainWindowTitle -ne "" } | Select-Object -First 1
$hwnd = $proc.MainWindowHandle
$rect = New-Object ProbeCap+RECT
[void][ProbeCap]::GetWindowRect($hwnd, [ref]$rect)
$w = $rect.Right - $rect.Left
$h = $rect.Bottom - $rect.Top

function Capture([string]$path) {
  $bmp = New-Object System.Drawing.Bitmap($w, $h)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $hdc = $g.GetHdc()
  [void][ProbeCap]::PrintWindow($hwnd, $hdc, 2)
  $g.ReleaseHdc($hdc)
  $g.Dispose()
  $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}

$tok = (Get-Content "$env:APPDATA\WhaleChat\api-token" -Raw).Trim()
$headers = @{ "x-whale-token" = $tok; "content-type" = "application/json" }
$start = Get-Date
Invoke-RestMethod -Uri "http://127.0.0.1:47802/reply" -Method Post -Headers $headers -Body '{"chatId":"ai:default","text":"anim probe"}' | Out-Null
$posted = Get-Date
Start-Sleep -Milliseconds 80
Capture ($build + "\" + $Tag + "-a.png")
$shotA = Get-Date
Start-Sleep -Milliseconds 700
Capture ($build + "\" + $Tag + "-b.png")
$shotB = Get-Date
Write-Output ("post took " + [int]($posted - $start).TotalMilliseconds + "ms; shot A at +" + [int]($shotA - $posted).TotalMilliseconds + "ms; shot B at +" + [int]($shotB - $posted).TotalMilliseconds + "ms")

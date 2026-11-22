param([int]$X, [int]$Y, [switch]$Shift)
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class SClick {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, IntPtr e);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, IntPtr extra);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
}
"@
$p = Get-Process WhaleChat | Where-Object { $_.MainWindowTitle -ne "" } | Select-Object -First 1
[void][SClick]::SetForegroundWindow($p.MainWindowHandle)
$r = New-Object SClick+RECT
[void][SClick]::GetWindowRect($p.MainWindowHandle, [ref]$r)
Start-Sleep -Milliseconds 300
[void][SClick]::SetCursorPos($r.Left + $X, $r.Top + $Y)
Start-Sleep -Milliseconds 150
if ($Shift) {
  [SClick]::keybd_event(0x10, 0, 0, [IntPtr]::Zero)
  Start-Sleep -Milliseconds 80
}
[SClick]::mouse_event(0x0002, 0, 0, 0, [IntPtr]::Zero)
Start-Sleep -Milliseconds 60
[SClick]::mouse_event(0x0004, 0, 0, 0, [IntPtr]::Zero)
Start-Sleep -Milliseconds 60
if ($Shift) {
  [SClick]::keybd_event(0x10, 0, 2, [IntPtr]::Zero)
}
Write-Output "clicked"

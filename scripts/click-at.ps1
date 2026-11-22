param([int]$X, [int]$Y)
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class Mouse {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, IntPtr e);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
}
"@
$p = Get-Process WhaleChat | Where-Object { $_.MainWindowTitle -ne "" } | Select-Object -First 1
[void][Mouse]::SetForegroundWindow($p.MainWindowHandle)
$r = New-Object Mouse+RECT
[void][Mouse]::GetWindowRect($p.MainWindowHandle, [ref]$r)
Start-Sleep -Milliseconds 300
[void][Mouse]::SetCursorPos($r.Left + $X, $r.Top + $Y)
Start-Sleep -Milliseconds 150
[Mouse]::mouse_event(0x0002, 0, 0, 0, [IntPtr]::Zero)
Start-Sleep -Milliseconds 60
[Mouse]::mouse_event(0x0004, 0, 0, 0, [IntPtr]::Zero)
Write-Output ("clicked " + ($r.Left + $X) + "," + ($r.Top + $Y) + " (origin " + $r.Left + "," + $r.Top + ")")

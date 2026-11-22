param([int]$X, [int]$Y, [int]$Ms = 800)
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class LPress {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, IntPtr e);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
}
"@
$p = Get-Process WhaleChat | Where-Object { $_.MainWindowTitle -ne "" } | Select-Object -First 1
[void][LPress]::SetForegroundWindow($p.MainWindowHandle)
$r = New-Object LPress+RECT
[void][LPress]::GetWindowRect($p.MainWindowHandle, [ref]$r)
Start-Sleep -Milliseconds 300
[void][LPress]::SetCursorPos($r.Left + $X, $r.Top + $Y)
Start-Sleep -Milliseconds 150
[LPress]::mouse_event(0x0002, 0, 0, 0, [IntPtr]::Zero)
Start-Sleep -Milliseconds $Ms
[LPress]::mouse_event(0x0004, 0, 0, 0, [IntPtr]::Zero)
Write-Output ("long-pressed " + $Ms + "ms")

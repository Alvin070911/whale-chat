Add-Type @"
using System;
using System.Runtime.InteropServices;
public class Dpi {
  [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int attr, out RECT r, int size);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
}
"@
$p = Get-Process WhaleChat | Where-Object { $_.MainWindowTitle -ne "" } | Select-Object -First 1
$h = $p.MainWindowHandle
Write-Output ("dpi: " + [Dpi]::GetDpiForWindow($h))
$r = New-Object Dpi+RECT
[void][Dpi]::GetWindowRect($h, [ref]$r)
Write-Output ("window rect: " + $r.Left + "," + $r.Top + " " + ($r.Right-$r.Left) + "x" + ($r.Bottom-$r.Top))
$d = New-Object Dpi+RECT
[void][Dpi]::DwmGetWindowAttribute($h, 9, [ref]$d, 16)
Write-Output ("dwm frame: " + $d.Left + "," + $d.Top + " " + ($d.Right-$d.Left) + "x" + ($d.Bottom-$d.Top))
$pt = New-Object Dpi+POINT
[void][Dpi]::GetCursorPos([ref]$pt)
Write-Output ("cursor: " + $pt.X + "," + $pt.Y)
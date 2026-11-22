Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public class WInfo {
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetParent(IntPtr h);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
}
"@
$p = Get-Process WhaleChat | Where-Object { $_.MainWindowTitle -ne "" } | Select-Object -First 1
$h = $p.MainWindowHandle
$r = New-Object WInfo+RECT
[void][WInfo]::GetWindowRect($h, [ref]$r)
Write-Output ("main hwnd=" + $h + " rect=" + $r.Left + "," + $r.Top + " " + ($r.Right-$r.Left) + "x" + ($r.Bottom-$r.Top) + " enabled=" + [WInfo]::IsWindowEnabled($h) + " visible=" + [WInfo]::IsWindowVisible($h))
$fg = [WInfo]::GetForegroundWindow()
$sb = New-Object System.Text.StringBuilder 256
[void][WInfo]::GetWindowText($fg, $sb, 256)
Write-Output ("foreground=" + $fg + " title=" + $sb.ToString() + " enabled=" + [WInfo]::IsWindowEnabled($fg))

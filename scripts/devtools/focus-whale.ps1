# 把鲸聊窗口真正切到前台（SetForegroundWindow 单独用会被系统拒绝）
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class WhaleFocus {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr pid);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool attach);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
}
"@
$p = Get-Process WhaleChat | Where-Object { $_.MainWindowTitle -ne "" } | Select-Object -First 1
if (-not $p) { throw "WhaleChat window not found" }
$hwnd = $p.MainWindowHandle
$fg = [WhaleFocus]::GetForegroundWindow()
$fgThread = [WhaleFocus]::GetWindowThreadProcessId($fg, [IntPtr]::Zero)
$myThread = [WhaleFocus]::GetCurrentThreadId()
[void][WhaleFocus]::AttachThreadInput($myThread, $fgThread, $true)
if ([WhaleFocus]::IsIconic($hwnd)) { [void][WhaleFocus]::ShowWindow($hwnd, 9) }
[void][WhaleFocus]::BringWindowToTop($hwnd)
[void][WhaleFocus]::SetForegroundWindow($hwnd)
[void][WhaleFocus]::AttachThreadInput($myThread, $fgThread, $false)
Start-Sleep -Milliseconds 250
$now = [WhaleFocus]::GetForegroundWindow()
$title = (Get-Process -Id (Get-Process WhaleChat | Where-Object { $_.MainWindowTitle -ne "" } | Select-Object -First 1).Id).MainWindowTitle
Write-Output ("foreground now: " + $now + " (whale hwnd " + $hwnd + ", " + $title + ")")

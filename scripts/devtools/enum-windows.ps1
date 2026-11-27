Add-Type @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public class WinEnum {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  public static List<string> List(uint target) {
    var list = new List<string>();
    EnumWindows((h, l) => {
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (pid != target) return true;
      var t = new StringBuilder(256); GetWindowText(h, t, 256);
      var c = new StringBuilder(256); GetClassName(h, c, 256);
      list.Add(h.ToString() + " | " + c.ToString() + " | visible=" + IsWindowVisible(h) + " | " + t.ToString());
      return true;
    }, IntPtr.Zero);
    return list;
  }
}
"@
$p = Get-Process WhaleChat | Where-Object { $_.MainWindowTitle -ne "" } | Select-Object -First 1
[WinEnum]::List([uint32]$p.Id) | ForEach-Object { $_ }
Write-Output "--- integrity ---"
$me = [System.Security.Principal.WindowsIdentity]::GetCurrent()
Write-Output ("powershell is admin: " + (New-Object System.Security.Principal.WindowsPrincipal($me)).IsInRole([System.Security.Principal.WindowsBuiltInRole]::Administrator))
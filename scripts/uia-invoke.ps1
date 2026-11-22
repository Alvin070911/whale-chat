Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$p = Get-Process WhaleChat | Where-Object { $_.MainWindowTitle -ne "" } | Select-Object -First 1
$root = [System.Windows.Automation.AutomationElement]::FromHandle($p.MainWindowHandle)
$cond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, "多选删除消息")
$btn = $root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $cond)
if ($btn -eq $null) {
  Write-Output "not found"
  $all = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
  Write-Output ("elements: " + $all.Count)
  $i = 0
  foreach ($e in $all) {
    if ($i -ge 40) { break }
    $n = $e.Current.Name
    if ($n) { Write-Output ("  " + $e.Current.ControlType.ProgrammaticName + " :: " + $n); $i++ }
  }
} else {
  $r = $btn.Current.BoundingRectangle
  Write-Output ("found at " + $r.X + "," + $r.Y + " " + $r.Width + "x" + $r.Height)
  $ip = $btn.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
  $ip.Invoke()
  Write-Output "invoked"
}
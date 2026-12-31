$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$buttons = @(ConvertFrom-Json -InputObject $env:LOGIN_BUTTONS)
if ($env:LOGIN_STATE -notmatch '^[\w~-]{8,}$') { return 'unknown' }
function Elements($root, $type) {
  $condition = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty, $type)
  $root.FindAll([Windows.Automation.TreeScope]::Descendants, $condition)
}
function Address($doc) {
  $value = $doc.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value
  $uri = [uri]$value
  if ($uri.Scheme -ceq 'https' -and $uri.Host -eq 'claude.ai' -and $uri.IsDefaultPort -and
      $uri.AbsolutePath -ceq '/oauth/authorize' -and $uri.Query -cmatch ('[?&]state=' + [regex]::Escape($env:LOGIN_STATE) + '(&|$)')) { return $true }
  return $false
}
$until = [DateTime]::UtcNow.AddSeconds(40)
do {
  $windows = [Windows.Automation.AutomationElement]::RootElement.FindAll([Windows.Automation.TreeScope]::Children, [Windows.Automation.Condition]::TrueCondition)
  foreach ($window in $windows) {
    try {
      if ((Get-Process -Id $window.Current.ProcessId).ProcessName -notin @('chrome','msedge')) { continue }
      foreach ($doc in (Elements $window ([Windows.Automation.ControlType]::Document))) {
        if ($doc.Current.IsOffscreen) { continue }
        $url = $doc.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value
        if ($url -match '^https://accounts\.google\.com/') { return 'account' }
        if ($url -match '^https://claude\.ai/login') { return 'input' }
        if (!(Address $doc)) { continue }
        if (@(Elements $doc ([Windows.Automation.ControlType]::Edit)).Count) { return 'input' }
        if (@(Elements $doc ([Windows.Automation.ControlType]::Document)).Count) { return 'unknown' }
        $matchesFound = @(Elements $doc ([Windows.Automation.ControlType]::Button) | Where-Object {
          !$_.Current.IsOffscreen -and $_.Current.IsEnabled -and $buttons -ccontains $_.Current.Name
        })
        if ($matchesFound.Count -ne 1) { return 'no-button' }
        $invoke = $matchesFound[0].GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern)
        if (!(Address $doc) -or @(Elements $doc ([Windows.Automation.ControlType]::Edit)).Count) { return 'unknown' }
        try { $invoke.Invoke() } catch { return 'unknown' }
        return 'approved'
      }
    } catch { continue }
  }
  Start-Sleep -Milliseconds 500
} while ([DateTime]::UtcNow -lt $until)
return 'unknown'

param([int]$MaxEvents=30, [string]$Since="2026-12-08")
try {
  $events = Get-WinEvent -LogName 'Microsoft-Windows-TaskScheduler/Operational' -MaxEvents $MaxEvents -ErrorAction Stop
  $events | Where-Object { $_.TimeCreated -gt [DateTime]$Since } | Select-Object TimeCreated, Id, LevelDisplayName, @{N='MsgShort';E={ $_.Message.Substring(0, [Math]::Min(200, $_.Message.Length)) }} | Format-Table -AutoSize -Wrap
} catch {
  Write-Output "No events found: $_"
}
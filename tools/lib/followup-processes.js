// Windows Script Host JScript. Emit only process identity, never arguments.
var rows = new Enumerator(GetObject("winmgmts:\\\\.\\root\\cimv2").ExecQuery(
  "SELECT ProcessId,ParentProcessId,CreationDate,CommandLine,Name FROM Win32_Process"));
for (; !rows.atEnd(); rows.moveNext()) {
  var row = rows.item();
  if (!row.CreationDate) continue;
  var check = /^node\.exe$/i.test(row.Name) && /^(?:"[^"]+"|\S+)\s+(?:"(?:[^"]*[\\\/])?followup-ledger\.mjs"|(?:\S*[\\\/])?followup-ledger\.mjs)\s+"?(?:check|run)"?(?:\s|$)/i.test(String(row.CommandLine));
  WScript.Echo([row.ProcessId, row.ParentProcessId, row.CreationDate, check ? 1 : 0].join(" "));
}

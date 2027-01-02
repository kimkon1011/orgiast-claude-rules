' run-hidden.vbs -- run a command with NO console window at all.
'
' Why: Windows Scheduled Tasks with LogonType=Interactive show a console window
' every time they fire (kim saw a black window pop up once per hour). Switching
' the task principal to S4U ("run whether user is logged on or not") needs admin
' rights, so instead we launch through wscript.exe, which has no console host.
'
' Usage (as a scheduled task action):
'   Execute   : C:\Windows\System32\wscript.exe
'   Arguments : //nologo "<...>\tools\run-hidden.vbs" "<exe>" "<arg1>" "<arg2>" ...
'
' The child's stdout/stderr are appended to
'   %USERPROFILE%\.claude\logs\<target-script-basename>-wrapper.log
' (rotated at ~1 MB) so the output is still inspectable after the window is gone.
' The child's exit code is returned, so LastTaskResult stays meaningful.
'
' 2026-10-26..29: a hung descendant kept an inherited handle on the log, so
' cmd's ">>" failed and the job never started (task rc=1 nightly). We now
' test-append first and fall back to <name>.locked-<yyyymmdd-hhnnss>.log.
'
' ASCII only on purpose: Windows script hosts on JP locale mis-decode non-BOM
' UTF-8, and this file is executed by wscript, not PowerShell.

Option Explicit

Dim args, i, inner, exePath, baseName, logDir, logPath, shell, fso, rc, full
Dim j, tokens, found
Dim lockedLog, ts, primaryLock, primaryReserved, staleRecovered, t, myPid

' Reserve the primary log before testing it: two simultaneous task names can
' otherwise both pass CanAppendTo and race at cmd's redirection open.
Function ReservePrimary(fs, lockPath, ByRef recovered)
  Dim lockFolder, ownerFile, ownerPid, aliveStatus, tf
  recovered = False
  On Error Resume Next
  Err.Clear
  fs.CreateFolder lockPath
  If Err.Number = 0 Then
    ReservePrimary = True
    On Error Goto 0
    Exit Function
  End If

  Err.Clear
  If fs.FolderExists(lockPath) Then
    Set lockFolder = fs.GetFolder(lockPath)
    If Err.Number = 0 Then
      ' --- PID-based stale detection ---
      Err.Clear
      ownerFile = fs.BuildPath(lockPath, "owner.txt")
      Err.Clear
      If fs.FileExists(ownerFile) Then
        Set tf = fs.OpenTextFile(ownerFile, 1) ' ForReading
        If Err.Number = 0 Then
          ownerPid = Trim(tf.ReadAll())
          tf.Close
          Err.Clear
          ownerPid = CLng(ownerPid)
          If Err.Number = 0 And ownerPid > 0 Then
            aliveStatus = CheckProcessAlive(ownerPid)
            If aliveStatus = 0 Then ' process is dead, reclaim immediately
              Err.Clear
              fs.DeleteFolder lockPath, True
              If Err.Number = 0 Then
                Err.Clear
                fs.CreateFolder lockPath
                If Err.Number = 0 Then recovered = True
              End If
            End If
          End If
        End If
      End If

      ' --- Time-based fallback (when PID recovery did not happen) ---
      If Not recovered Then
        Err.Clear
        If DateDiff("s", lockFolder.DateCreated, Now) > 7200 Then
          Err.Clear
          fs.DeleteFolder lockPath, True
          If Err.Number = 0 Then
            Err.Clear
            fs.CreateFolder lockPath
            If Err.Number = 0 Then recovered = True
          End If
        End If
      End If
    End If
  End If
  ReservePrimary = recovered
  On Error Goto 0
End Function

' -- Return this script's own process ID via WMI, or 0 on failure. --
Function GetMyPid()
  Dim wmi, col, safePath, proc
  GetMyPid = 0
  On Error Resume Next
  Set wmi = GetObject("winmgmts:\\.\root\cimv2")
  If Err.Number <> 0 Then
    On Error Goto 0
    Exit Function
  End If
  safePath = Replace(WScript.ScriptFullName, "\", "\\")
  safePath = Replace(safePath, "_", "[_]")
  safePath = Replace(safePath, "%", "\%")
  Err.Clear
  ' SWbemServices exposes ExecQuery (not Execute), and the result is a
  ' SWbemObjectSet that is walked with For Each (it has no EOF/Fields).
  Set col = wmi.ExecQuery("SELECT ProcessId FROM Win32_Process WHERE Name = 'wscript.exe' AND CommandLine LIKE '%" & safePath & "%'")
  If Err.Number = 0 Then
    For Each proc In col
      Err.Clear
      GetMyPid = proc.ProcessId
      If Err.Number <> 0 Then GetMyPid = 0
      Exit For
    Next
  End If
  On Error Goto 0
End Function

' -- CheckProcessAlive: 1 if the process exists, 0 if dead, -1 on error. --
Function CheckProcessAlive(pid)
  Dim wmi, col, cnt
  CheckProcessAlive = -1
  On Error Resume Next
  Set wmi = GetObject("winmgmts:\\.\root\cimv2")
  If Err.Number <> 0 Then
    On Error Goto 0
    Exit Function
  End If
  Err.Clear
  ' ExecQuery, not Execute. Counting the SWbemObjectSet is the supported way
  ' to ask "does this process exist"; a failed count stays -1 (unknown) so the
  ' time-based fallback keeps its say.
  Set col = wmi.ExecQuery("SELECT ProcessId FROM Win32_Process WHERE ProcessId = " & pid)
  If Err.Number = 0 Then
    Err.Clear
    cnt = col.Count
    If Err.Number = 0 Then
      If cnt = 0 Then CheckProcessAlive = 0 Else CheckProcessAlive = 1
    End If
  End If
  On Error Goto 0
End Function

' True when path can be opened for appending right now (nobody holds a handle
' that denies it). Creates the file when missing, same as cmd's ">>" would.
Function CanAppendTo(fs, path)
  Dim t
  On Error Resume Next
  Set t = fs.OpenTextFile(path, 8, True) ' 8 = ForAppending, True = create
  CanAppendTo = (Err.Number = 0)
  On Error Goto 0
  If CanAppendTo Then t.Close
End Function

' yyyymmdd-hhnnss from Now, built from plain digits so it is locale-proof.
Function Timestamp()
  Dim n
  n = Now
  Timestamp = Right("0000" & Year(n), 4) & Right("00" & Month(n), 2) & _
      Right("00" & Day(n), 2) & "-" & Right("00" & Hour(n), 2) & _
      Right("00" & Minute(n), 2) & Right("00" & Second(n), 2)
End Function

' Returns the base name when the token looks like a runnable script, else "".
Function ScriptBaseName(fsoRef, token)
  Dim ext
  ScriptBaseName = ""
  If Len(token) = 0 Then Exit Function
  ext = LCase(fsoRef.GetExtensionName(token))
  If ext = "ps1" Or ext = "mjs" Or ext = "js" Then
    If LCase(fsoRef.GetFileName(token)) <> "nightly-bootstrap.ps1" Then
      ScriptBaseName = fsoRef.GetBaseName(token)
    End If
  End If
End Function

Set args = WScript.Arguments
If args.Count < 1 Then
  WScript.Quit 2
End If

Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

exePath = args(0)
baseName = fso.GetBaseName(exePath)

' Prefer the target script name over the interpreter or bootstrap wrapper.
' Pass 1: the argument itself is the script path.
For i = 1 To args.Count - 1
  found = ScriptBaseName(fso, args(i))
  If found <> "" Then Exit For
Next

' Pass 2: the script path is embedded inside a folded argument such as
' -Command "& 'node.exe' 'C:\path\bot.mjs' --once". Split on whitespace and
' quotes, then look for a script token.
If found = "" Then
  For i = 1 To args.Count - 1
    tokens = Split(Replace(Replace(Replace(args(i), Chr(34), " "), "'", " "), vbTab, " "), " ")
    For j = 0 To UBound(tokens)
      found = ScriptBaseName(fso, tokens(j))
      If found <> "" Then Exit For
    Next
    If found <> "" Then Exit For
  Next
End If
If found <> "" Then baseName = found

logDir = shell.ExpandEnvironmentStrings("%USERPROFILE%") & "\.claude\logs"
If Not fso.FolderExists(logDir) Then
  On Error Resume Next
  fso.CreateFolder logDir
  On Error Goto 0
End If
' cmd holds the redirect handle until the child exits. Keep it separate
' from the child's own <basename>.log to avoid EBUSY on Windows.
logPath = logDir & "\" & baseName & "-wrapper.log"
primaryLock = logPath & ".runner-lock"
primaryReserved = ReservePrimary(fso, primaryLock, staleRecovered)

' Write our PID into the lock folder so future invocations can detect
' stale locks from killed processes immediately (even before the 2-hour
' time-based fallback).
If primaryReserved Then
  myPid = GetMyPid()
  If myPid > 0 Then
    On Error Resume Next
    Err.Clear
    Set t = fso.CreateTextFile(primaryLock & "\owner.txt", True)
    If Err.Number = 0 Then
      t.Write "" & myPid
      t.Close
    End If
    On Error Goto 0
  End If
End If

' Rotate at ~1 MB so the log cannot grow without bound.
On Error Resume Next
If primaryReserved And fso.FileExists(logPath) Then
  If fso.GetFile(logPath).Size > 1048576 Then
    If fso.FileExists(logPath & ".1") Then fso.DeleteFile logPath & ".1", True
    fso.MoveFile logPath, logPath & ".1"
  End If
End If
On Error Goto 0

If staleRecovered Then
  On Error Resume Next
  Set ts = fso.OpenTextFile(logPath, 8, True)
  If Err.Number = 0 Then
    ts.WriteLine "run-hidden: stale primary lock recovered: " & primaryLock
    ts.Close
  End If
  On Error Goto 0
End If

' If a leftover child still holds a handle on the log, cmd's ">>" would fail
' and the job would never start. Switch to a sibling log and say why in it.
If Not primaryReserved Or Not CanAppendTo(fso, logPath) Then
  ' Include a random suffix: several fallback writers may start in one second.
  lockedLog = logDir & "\" & baseName & ".locked-" & Timestamp() & "-" & fso.GetBaseName(fso.GetTempName) & ".log"
  On Error Resume Next
  Set ts = fso.OpenTextFile(lockedLog, 8, True)
  If Err.Number = 0 Then
    ts.WriteLine "run-hidden: primary log locked: " & logPath
    ts.Close
  End If
  On Error Goto 0
  logPath = lockedLog
End If

inner = ""
For i = 0 To args.Count - 1
  inner = inner & """" & args(i) & """"
  If i < args.Count - 1 Then inner = inner & " "
Next

' cmd /s /c "<...>" always strips exactly the outer quotes, which keeps the
' quoting of the inner command intact regardless of spaces in paths.
full = "cmd.exe /d /s /c " & """" & inner & " >> """ & logPath & """ 2>&1" & """"

' 0 = hidden window, True = wait so the exit code can be propagated.
rc = shell.Run(full, 0, True)
If primaryReserved Then
  On Error Resume Next
  fso.DeleteFolder primaryLock
  On Error Goto 0
End If
WScript.Quit rc

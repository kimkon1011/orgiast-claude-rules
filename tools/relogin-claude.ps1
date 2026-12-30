<#
relogin-claude.ps1 - Claude Code のログイン切れを、そのPCの中のブラウザで自動復旧する（資格情報は含まない）
使い方: powershell -NoProfile -ExecutionPolicy Bypass -File relogin-claude.ps1 [-ChromeProfile "Profile 2"] [-Email "cr@orgiast.jp"] [-TimeoutSec 150]
  ChromeProfile : そのPCのClaudeアカウントでGoogleにログイン済みのChromeプロフィール名
  Email         : Googleのアカウント選択画面で押すアカウント（省略時は ~/.claude.json の前回アカウント）
終了コード: 0=ログイン完了 / 2=パスワード入力が本当に必要（その画面の見出しだけ出して止まる。値は扱わない） / 3=タイムアウト等
パスワード・認可コード・state値は一切ログに出さない。
#>
param([string]$ChromeProfile='Default',[string]$Email='',[int]$TimeoutSec=150)
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$UIA=[System.Windows.Automation.AutomationElement]; $TS=[System.Windows.Automation.TreeScope]
$INV=[System.Windows.Automation.InvokePattern]::Pattern
function Log($m){ "{0:HH:mm:ss} {1}" -f (Get-Date),$m }
function Status { try{ (((claude auth status 2>$null) -join "`n") | ConvertFrom-Json).loggedIn -eq $true }catch{ $false } }
if(Status){ Log 'already loggedIn'; exit 0 }
if(-not $Email){ try{ $Email=(Get-Content "$env:USERPROFILE\.claude.json" -Raw | ConvertFrom-Json).oauthAccount.emailAddress }catch{} }
function ChromeWins { @($UIA::RootElement.FindAll($TS::Children,[System.Windows.Automation.Condition]::TrueCondition) | ? { $_.Current.ClassName -eq 'Chrome_WidgetWin_1' -and $_.Current.Name -match 'Google Chrome' }) }
function Elems($w){ try{ @($w.FindAll($TS::Descendants,[System.Windows.Automation.Condition]::TrueCondition)) }catch{ @() } }
function StopLogin { try{ Get-CimInstance Win32_Process -Filter "ParentProcessId=$($proc.Id)" | % { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; $proc.Kill() }catch{}; Remove-Item $outFile -ErrorAction SilentlyContinue }
$before=@(ChromeWins | % { $_.Current.NativeWindowHandle })

# 1) claude auth login を起動し、出力をファイルへ・stdinを掴む
$outFile=Join-Path $env:TEMP ('relogin-out-'+[guid]::NewGuid().ToString('N')+'.txt')
$psi=New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName='cmd.exe'; $psi.Arguments="/c claude auth login > `"$outFile`" 2>&1"
$psi.RedirectStandardInput=$true; $psi.UseShellExecute=$false; $psi.CreateNoWindow=$true
$proc=[System.Diagnostics.Process]::Start($psi)
$url=$null
for($i=0;$i -lt 30 -and -not $url;$i++){ Start-Sleep 1; $o=''; try{$o=Get-Content $outFile -Raw -ErrorAction Stop}catch{}; if($o -match '(https://claude\.(?:com|ai)/\S*oauth/authorize\S*)'){ $url=$matches[1] } }
if(-not $url){ Log 'FAIL: 認可URLが取れない'; StopLogin; exit 3 }
Log 'authorize URL captured (not logged)'

# 2) 指定プロフィールのChromeで認可URLを開く（そのプロフィールの既存ログインを使う）
Start-Process "$env:ProgramFiles\Google\Chrome\Application\chrome.exe" -ArgumentList "--profile-directory=`"$ChromeProfile`"","`"$url`""
$deadline=(Get-Date).AddSeconds($TimeoutSec); $clicked=@{}; $sentCode=$false
while((Get-Date) -lt $deadline){
  Start-Sleep 3
  if(Status){ Log 'loggedIn:true'; StopLogin; exit 0 }
  foreach($w in (ChromeWins | ? { $before -notcontains $_.Current.NativeWindowHandle })){
    $hn=$w.Current.NativeWindowHandle; $els=Elems $w
    $pw=$els | ? { $_.Current.ControlType.ProgrammaticName -eq 'ControlType.Edit' -and $_.Current.Name -match 'パスワード|Password' }
    if($pw){ Log ("PASSWORD_REQUIRED window=[{0}] (login待機は生かしたまま。そのウィンドウでパスワードを入れれば自動完了)" -f $w.Current.Name); exit 2 }
    $idf=$els | ? { $_.Current.ControlType.ProgrammaticName -eq 'ControlType.Edit' -and $_.Current.Name -match 'メールアドレスまたは電話番号|Email or phone' } | select -First 1
    if($idf -and $Email -and -not $clicked["id$hn"]){ $clicked["id$hn"]=1; Log 'enter account email (not secret) and click Next'; try{ $idf.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).SetValue($Email); Start-Sleep 1; $nx=$els | ? { $_.Current.ControlType.ProgrammaticName -eq 'ControlType.Button' -and $_.Current.Name -match '^(次へ|Next)$' } | select -First 1; if($nx){ $nx.GetCurrentPattern($INV).Invoke() } }catch{ Log 'email entry failed' }; continue }
    $auth=$els | ? { $_.Current.ControlType.ProgrammaticName -eq 'ControlType.Button' -and $_.Current.Name -match '^(Authorize|Allow|承認|許可|認可)' } | select -First 1
    if($auth -and -not $clicked["auth$hn"]){ $clicked["auth$hn"]=1; Log ("click authorize [{0}]" -f $auth.Current.Name); try{$auth.GetCurrentPattern($INV).Invoke()}catch{ Log 'invoke failed' }; continue }
    if($Email){ $acc=$els | ? { $_.Current.ControlType.ProgrammaticName -eq 'ControlType.Hyperlink' -and $_.Current.Name -like "*$Email*" } | select -First 1
      if($acc -and -not $clicked["acc$hn"]){ $clicked["acc$hn"]=1; Log 'click Google account chooser entry'; try{$acc.GetCurrentPattern($INV).Invoke()}catch{}; continue } }
    $g=$els | ? { $_.Current.ControlType.ProgrammaticName -eq 'ControlType.Button' -and $_.Current.Name -match 'Google で続ける|Continue with Google' } | select -First 1
    if($g -and -not $clicked["g$hn"]){ $clicked["g$hn"]=1; Log 'click Continue with Google'; try{$g.GetCurrentPattern($INV).Invoke()}catch{}; continue }
    if(-not $sentCode){
      $code=$els | ? { $_.Current.ControlType.ProgrammaticName -match 'Text|Edit' -and $_.Current.Name -match '^[A-Za-z0-9_\-]{20,}#[A-Za-z0-9_\-]{20,}$' } | select -First 1
      if($code){ $proc.StandardInput.WriteLine($code.Current.Name); $sentCode=$true; Log 'code passed to claude (value not logged)' }
    }
  }
}
Log 'TIMEOUT'; StopLogin; exit 3


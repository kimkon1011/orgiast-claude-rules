import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const scriptPath = join(here, '..', 'tools', 'backup-claude-to-drive.ps1');
const ps1 = readFileSync(scriptPath, 'utf8');

test('Resolve-StagingDir 関数が定義されている', () => {
  assert.match(ps1, /function\s+Resolve-StagingDir\s*\{/);
});

test('CLAUDE_BACKUP_STAGING 環境変数による分岐が存在する', () => {
  assert.match(ps1, /\$env:CLAUDE_BACKUP_STAGING/);
  // env 上書きが優先度1として機能していること（env-override のログ出力）
  assert.match(ps1, /reason=env-override/);
});

test('Priority 2 はローカル保存先ドライブから直接解決し、Drive マウント状況に依存しない', () => {
  // $script:localBackupDrive（ローカルフォールバック分岐でしか設定されない）を参照すると
  // DryRun では永久に Priority 2 が効かない。Resolve-StagingDir 内で localBackupDir から
  // GetPathRoot で直接ドライブを取る形でなければならない。
  const fn = ps1.match(/function\s+Resolve-StagingDir\s*\{[\s\S]*?\n\}/);
  assert.ok(fn, 'Resolve-StagingDir の関数本体が見つからない');
  const body = fn[0];
  assert.match(body, /GetPathRoot\(\$localBackupDir\)|GetPathRoot\(\s*\$localBackupDir\s*\)/);
  assert.doesNotMatch(body, /\$script:localBackupDrive/);
  assert.match(body, /reason=local-fallback-drive/);
});

test('zip の出力先がステージングディレクトリの「中」を指さない（退行ガード）', () => {
  // 旧実装は Join-Path $script:stagingDir 'claude-backup-staging.zip' と zip を
  // 圧縮対象の内側に置き、CreateFromDirectory が作成中の zip 自身を列挙して失敗した。
  assert.doesNotMatch(ps1, /Join-Path\s+\$script:stagingDir\s+'claude-backup-staging\.zip'/);
  assert.match(ps1, /\$stagingRoot = \$script:stagingDir\b/);
  assert.match(ps1, /\$script:stagingDir = Join-Path \$stagingRoot "run-\$runId"/);
  assert.match(ps1, /'\{0\}\.zip'\s+-f\s+\$stagingRoot\.TrimEnd\('\\'\)/);
});

test('空き容量チェックの DriveInfo は解決後のステージング先を見ている', () => {
  // ZIP 出力先や C: だけを検査しても通らないよう、解決から空き容量の取得まで順に追う。
  const lines = ps1.split(/\r?\n/).map(line => line.trim());
  let start = 0;
  for (const statement of [
    '$script:stagingDir = Resolve-StagingDir -LocalBackupDir ($localBackupDir.Trim())',
    '$stagingRoot = $script:stagingDir',
    '$script:stagingDir = Join-Path $stagingRoot "run-$runId"',
    '$stagingDrive = [IO.DriveInfo]::new([IO.Path]::GetPathRoot($script:stagingDir))',
    '$writes[$stagingDrive.Name] = $estimate.StagingBytes',
    '$workingDrives = @($writes.Keys | ForEach-Object { [IO.DriveInfo]::new($_) })',
    'foreach ($drive in $workingDrives) {',
    '$free = $drive.AvailableFreeSpace',
  ]) {
    const index = lines.indexOf(statement, start);
    assert.ok(index >= 0, `空き容量チェックに必要な処理が見つからない: ${statement}`);
    start = index + 1;
  }
});

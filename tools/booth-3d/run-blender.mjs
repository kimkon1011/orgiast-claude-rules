#!/usr/bin/env node
// 3Dレンダリング専用ラッパー: run_in_background から呼ばれることを想定。
// 標準出力に BOOTH_DONE または ERROR: を出力して終了する。
// 使い方: node tools/booth-3d/run-blender.mjs --exe <blender.exe> --script <build-booth.py> --spec <spec.json> --blend <library.blend> --out <dir>
import { existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureBlender } from './ensure-blender.mjs';
import { isEntry } from '../is-entry.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const USAGE = `使い方: node tools/booth-3d/run-blender.mjs --exe <blender> --script <py> --spec <json> --blend <blend> --out <dir>

オプション:
  --exe     Blender 実行ファイルのパス（省略時は ensureBlender で自動検出 + 認証）
  --script  Blender Python スクリプト（build-booth.py など）
  --spec    ブース仕様JSONのパス
  --blend   library.blend のパス
  --out     出力ディレクトリ（絶対パス推奨）

出力: 標準出力に BOOTH_DONE または ERROR: <理由> を出力する。

Monitor での監視例:
  Monitor { description: 'ブース3Dレンダ完了を待つ', command: 'node tools/booth-3d/run-blender.mjs ...' }
`;

export function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--exe') o.exe = argv[++i] ?? '';
    else if (a === '--script') o.script = path.resolve(argv[++i] ?? '');
    else if (a === '--spec') o.spec = path.resolve(argv[++i] ?? '');
    else if (a === '--blend') o.blend = path.resolve(argv[++i] ?? '');
    else if (a === '--out') o.out = path.resolve(argv[++i] ?? '');
    else if (a === '--help' || a === '-h') { console.log(USAGE); process.exit(0); }
    else { console.error(`unknown option: ${a}\n${USAGE}`); process.exit(1); }
  }
  if (!o.script) { console.error('--script は必須です'); process.exit(1); }
  if (!o.spec) { console.error('--spec は必須です'); process.exit(1); }
  if (!o.blend) { console.error('--blend は必須です'); process.exit(1); }
  if (!o.out) { console.error('--out は必須です'); process.exit(1); }
  return o;
}

export async function runBlender({ exe: exeOpt, script, spec, blend, out }) {
  if (!existsSync(spec)) { console.log(`ERROR: spec が見つかりません: ${spec}`); return; }
  if (!existsSync(blend)) { console.log(`ERROR: blend が見つかりません: ${blend}`); return; }
  mkdirSync(out, { recursive: true });

  const exe = exeOpt || await ensureBlender({ log: (m) => console.error(m) });
  if (!exe) { console.log(`ERROR: Blender 実行ファイルの特定に失敗しました`); return; }

  // Blender のバージョンチェック（軽量）
  const versionCheck = spawnSync(exe, ['--version'], { encoding: 'utf8', windowsHide: true, timeout: 10_000 });
  if (versionCheck.status !== 0) {
    console.log(`ERROR: Blender が応答しません (exit ${versionCheck.status}): ${(versionCheck.stderr || '').slice(-200)}`);
    return;
  }

  const scriptPath = path.isAbsolute(script) ? script : path.join(HERE, script);
  if (!existsSync(scriptPath)) { console.log(`ERROR: スクリプトが見つかりません: ${scriptPath}`); return; }

  const r = spawnSync(exe, ['-b', '-P', scriptPath, '--', spec, blend, out], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    windowsHide: true,
    timeout: 600_000, // 10分上限
  });

  const stdout = `${r.stdout ?? ''}`;
  const stderr = `${r.stderr ?? ''}`;

  // 成功/失敗の検出行を出力（Monitor が拾う）
  for (const line of stdout.split(/\r?\n/)) {
    if (/^(BOOTH_DONE|SRC |LIBRARY_DONE|THUMBS_DONE|Error|Traceback)/.test(line)) {
      console.log(line);
    }
  }

  if (r.status !== 0 || /Traceback \(most recent call last\)/.test(stdout)) {
    console.log(`ERROR: Blender が異常終了 (exit ${r.status})`);
    console.error(`stderr: ${stderr.slice(-500)}`);
    return;
  }

  // 生成物確認
  if (/BOOTH_DONE/.test(stdout)) {
    // build-booth.py は出力画像・scene.blend を生成する
    const expectedFiles = ['scene.blend', 'bom.json', 'bom.csv'];
    const outFiles = expectedFiles.filter(f => existsSync(path.join(out, f)));
    console.log(`rendered files: ${outFiles.length}/${expectedFiles.length}`);
  }
}

if (isEntry(import.meta.url)) {
  const opts = parseArgs(process.argv.slice(2));
  runBlender(opts).then(() => process.exit(0)).catch(err => {
    console.log(`ERROR: ${err.message}`);
    process.exit(1);
  });
}
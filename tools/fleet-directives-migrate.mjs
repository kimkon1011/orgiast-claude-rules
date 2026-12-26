#!/usr/bin/env node
/**
 * fleet-directives-migrate.mjs — 公開 GitHub から非公開 Drive へ fleet-directives.json を移行する。
 *
 * 使い方:
 *   node tools/fleet-directives-migrate.mjs
 *     （--repo の fleet-directives.json を Drive へ書き込む。何度流しても同じ結果）
 *   node tools/fleet-directives-migrate.mjs --dry-run
 *     （実際の書き込みはせず、計画だけ表示）
 *   node tools/fleet-directives-migrate.mjs --force
 *     （既存の Drive ファイルがあっても上書きする）
 *
 * 何度実行しても冪等：同名のフォルダ・ファイルがあればそれを使い、中身だけを更新する。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';
import {
  resolveToken, findFolder, createFolder, findFile, createFile,
  writeToDrive, readConfig, writeConfig, userConfigPath,
  DRIVE_FOLDER_NAME, DRIVE_FILE_NAME,
} from './lib/fleet-directives-drive.mjs';

async function main(argv = process.argv.slice(2), { fetch: fetchImpl = globalThis.fetch } = {}) {
  const dryRun = argv.includes('--dry-run');
  const force = argv.includes('--force');
  const home = os.homedir();
  const repoDir = path.resolve(import.meta.dirname, '..');

  // 1. 元データを読む（ローカルの fleet-directives.json から）
  const localFile = path.join(repoDir, 'fleet-directives.json');
  let sourceData;
  try {
    sourceData = JSON.parse(fs.readFileSync(localFile, 'utf8').replace(/^\uFEFF/, ''));
  } catch (err) {
    console.error(`エラー: ${localFile} が読めません: ${err.message}`);
    process.exit(1);
  }

  if (!Array.isArray(sourceData?.directives)) {
    console.error('エラー: fleet-directives.json に directives 配列がありません');
    process.exit(1);
  }

  console.log(`ソース: ${localFile}`);
  console.log(`  指令数: ${sourceData.directives.length}`);
  console.log(`   version: ${sourceData.version ?? 1}`);

  // 2. Drive トークンを取得
  let token;
  try {
    token = await resolveToken({ fetchImpl });
  } catch (err) {
    console.error(`エラー: Drive トークンが取得できません: ${err.message}`);
    console.error('  → サービスアカウント鍵（aujust-sales-automation/.gcp/sheets-sa.json）が必要です');
    process.exit(1);
  }

  // 3. フォルダを検索／作成
  const existingConfig = readConfig({ home, repoDir });
  let folder = existingConfig?.driveFolderId
    ? { id: existingConfig.driveFolderId, name: DRIVE_FOLDER_NAME }
    : await findFolder(token, DRIVE_FOLDER_NAME);

  if (!folder) {
    if (dryRun) {
      console.log(`\n[Dry-Run] フォルダ「${DRIVE_FOLDER_NAME}」を作成します`);
    } else {
      console.log(`\nフォルダ「${DRIVE_FOLDER_NAME}」を作成します...`);
      folder = await createFolder(token, DRIVE_FOLDER_NAME);
      console.log(`  作成完了: id=${folder.id}`);
    }
  } else {
    console.log(`\nフォルダ「${DRIVE_FOLDER_NAME}」: id=${folder.id}（既存）`);
  }

  // 4. ファイルを検索／作成
  let file = existingConfig?.driveFileId && !force
    ? { id: existingConfig.driveFileId }
    : await findFile(token, DRIVE_FILE_NAME, folder.id);

  if (!file) {
    if (dryRun) {
      console.log(`\n[Dry-Run] ファイル「${DRIVE_FILE_NAME}」を作成します`);
      console.log(`  内容: ${JSON.stringify(sourceData).slice(0, 100)}...`);
      console.log(`\n[Dry-Run] 設定ファイル ${userConfigPath(home)} と ${path.join(repoDir, 'config', 'fleet-directives-source.json')} にファイル ID を書き込みます`);
      console.log('  完了（dry-run）');
      return;
    }
    console.log(`\nファイル「${DRIVE_FILE_NAME}」を作成します...`);
    file = await createFile(token, DRIVE_FILE_NAME, folder.id);
    console.log(`  作成完了: id=${file.id}`);
  } else {
    console.log(`\nファイル「${DRIVE_FILE_NAME}」: id=${file.id}（既存${force ? '、強制上書き' : ''}）`);
  }

  // 5. 書き込む
  if (dryRun) {
    console.log(`\n[Dry-Run] 以下の内容を Drive へ書き込みます:`);
    console.log(`  fileId=${file.id}`);
    console.log(`  指令数: ${sourceData.directives.length}`);
    console.log('  完了（dry-run）');
    return;
  }

  console.log(`\nDrive へ書き込み中...`);
  const result = await writeToDrive(sourceData, { home, token, fileId: file.id, fetchImpl });
  console.log(`  書き込み完了: etag=${result.etag?.slice(0, 20) ?? 'なし'}...`);

  // 6. 設定ファイルを保存（ユーザー config とリポジトリ config の両方）
  writeConfig(home, repoDir, { driveFileId: file.id, driveFolderId: folder.id });
  console.log(`\n設定ファイルにファイル ID を保存しました:`);
  console.log(`  - ${userConfigPath(home)}`);
  console.log(`  - ${path.join(repoDir, 'config', 'fleet-directives-source.json')}`);
  console.log('移行完了。各PCが次回の fleet-agent 実行から Drive を読みます。');
  console.log('');
  console.log('【次のステップ】');
  console.log('1. 公開の fleet-directives.json を空の雛形に差し替えるコミットを用意する');
  console.log('2. 各PCの ~/.claude/config/fleet-directives-source.json にファイル ID が');
  console.log('   自動で配布されるか確認する（onboarding-sync 経由で config/ が配布される）');
}

if (isEntry(import.meta.url)) {
  main().catch(err => {
    console.error(err.message);
    process.exit(1);
  });
}
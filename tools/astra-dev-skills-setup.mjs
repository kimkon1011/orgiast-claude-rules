#!/usr/bin/env node
/**
 * astra-dev-skills-setup.mjs — Astra開発スキルのインストール状態を確認するCLIツール
 *
 * 使用方法:
 *   node tools/astra-dev-skills-setup.mjs          # 日本語でレポート出力
 *   node tools/astra-dev-skills-setup.mjs --json   # JSON形式で出力
 *   node tools/astra-dev-skills-setup.mjs --check <tool>  # 特定のツールのみ確認
 *
 * 確認対象:
 *   - Vercel Agent Skills (npx skills)
 *   - Playwright MCP (@playwright/mcp)
 *   - Blender MCP (Blender + MCP addon)
 *   - Superpowers MCP (config/files)
 *   - Autoresearch (git repo)
 *   - Open Astra (CLI)
 */

import { execSync } from 'child_process';
import { existsSync, readFileSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';

const CHECKS = {
  'vercel-agent-skills': {
    label: 'Vercel Agent Skills',
    description: 'Vercel公式AIエージェントスキル集（UI/UX改善・React最適化）',
    check: async () => {
      try {
        const out = execSync('npx skills list 2>&1', { timeout: 30000, encoding: 'utf-8', windowsHide: true });
        if (out.includes('vercel-labs/agent-skills') || out.includes('agent-skills')) {
          const version = out.match(/agent-skills[@\s]v?(\d+\.\d+\.\d+)/)?.[1] || 'unknown';
          return { status: 'installed', version, detail: out.split('\n').slice(0, 5).join('\n') };
        }
        return { status: 'partial', detail: 'npx skills list は実行できるがvercel-labs/agent-skillsが見つかりません' };
      } catch {
        return { status: 'missing', detail: 'npx skills が実行できないかインストールされていません' };
      }
    }
  },
  'playwright-mcp': {
    label: 'Playwright MCP',
    description: 'Microsoft公式ブラウザ自動化MCPサーバー（70+ツール）',
    check: async () => {
      try {
        const out = execSync('npx @playwright/mcp --version 2>&1 || npx playwright --version 2>&1', { timeout: 30000, encoding: 'utf-8', windowsHide: true });
        const version = out.match(/(\d+\.\d+\.\d+)/)?.[1] || 'installed';
        return { status: 'installed', version, detail: out.trim() };
      } catch {
        // Check if playwright is at least installed as a library
        try {
          execSync('npx playwright --version 2>&1', { timeout: 15000, encoding: 'utf-8', windowsHide: true });
          return { status: 'partial', detail: 'Playwright CLIは利用可能ですがMCPサーバーが未確認です' };
        } catch {
          return { status: 'missing', detail: 'Playwright MCPがインストールされていません' };
        }
      }
    }
  },
  'blender-mcp': {
    label: 'Blender MCP',
    description: 'Blender 3DCGツールのMCP連携（ブース3D自動生成）',
    check: async () => {
      // Check if Blender is installed
      const blenderPaths = [
        'C:\\Program Files\\Blender Foundation\\Blender *\\blender.exe',
        'C:\\Program Files\\Blender Foundation\\blender.exe',
        join(homedir(), 'AppData', 'Local', 'Blender Foundation', 'blender.exe'),
        '/usr/local/bin/blender',
        '/usr/bin/blender'
      ];

      try {
        const out = execSync('blender --version 2>&1 || blender.exe --version 2>&1', { timeout: 10000, encoding: 'utf-8', windowsHide: true });
        const version = out.match(/(\d+\.\d+)/)?.[1] || 'installed';

        // Check for Blender MCP addon directory
        const mcpAddonPath = join(homedir(), 'AppData', 'Roaming', 'Blender Foundation', 'Blender', 'scripts', 'addons', 'blender_mcp');
        const hasMCP = existsSync(mcpAddonPath);

        if (hasMCP) {
          return { status: 'installed', version, detail: `Blender ${version} + MCPアドオン確認済み` };
        }
        return { status: 'partial', version, detail: `Blender ${version} はインストール済みですがMCPアドオンが見つかりません` };
      } catch {
        return { status: 'missing', detail: 'Blenderがインストールされていません' };
      }
    }
  },
  'superpowers-mcp': {
    label: 'Superpowers MCP',
    description: 'コードエージェント開発方法論のMCPサーバー',
    check: async () => {
      // Check for superpowers-mcp in node_modules or config
      const checkPaths = [
        join(homedir(), '.claude', 'mcp-servers', 'superpowers-mcp'),
        join(process.cwd(), 'node_modules', 'superpowers-mcp'),
        join(process.cwd(), '.claude', 'mcp-servers', 'superpowers-mcp'),
      ];

      for (const p of checkPaths) {
        if (existsSync(p)) {
          return { status: 'installed', version: 'present', detail: `Found at: ${p}` };
        }
      }

      // Check if superpowers is globally installed
      try {
        const out = execSync('npx superpowers --version 2>&1', { timeout: 15000, encoding: 'utf-8', windowsHide: true });
        return { status: 'installed', version: out.trim() || 'present', detail: 'npx superpowers available' };
      } catch {
        return { status: 'missing', detail: 'Superpowers MCPが設定されていません' };
      }
    }
  },
  'autoresearch': {
    label: 'Autoresearch',
    description: '自律目標駆動ループ（仮説→実装→検証→改善）',
    check: async () => {
      // Check if autoresearch is installed as a Claude Code skill
      const checkPaths = [
        join(homedir(), '.claude', 'skills', 'autoresearch'),
        join(homedir(), '.claude', 'autoresearch'),
        join(process.cwd(), '.claude', 'skills', 'autoresearch'),
      ];

      for (const p of checkPaths) {
        if (existsSync(p)) {
          try {
            const pkg = JSON.parse(readFileSync(join(p, 'package.json'), 'utf-8'));
            return { status: 'installed', version: pkg.version || 'present', detail: `Found at: ${p}` };
          } catch {
            return { status: 'installed', version: 'present', detail: `Found at: ${p}` };
          }
        }
      }

      // Check if the git repo is cloned
      try {
        const out = execSync('git ls-remote https://github.com/uditgoenka/autoresearch.git HEAD 2>&1', { timeout: 10000, encoding: 'utf-8', windowsHide: true });
        return { status: 'available', detail: 'GitHubリポジトリはアクセス可能（未クローン）' };
      } catch {
        return { status: 'missing', detail: 'Autoresearchがインストールされていません' };
      }
    }
  },
  'open-astra': {
    label: 'Open Astra',
    description: 'オープンソースエージェントランタイム（マルチエージェント・永続メモリ）',
    check: async () => {
      try {
        const out = execSync('astra --version 2>&1 || npx astra --version 2>&1', { timeout: 15000, encoding: 'utf-8', windowsHide: true });
        return { status: 'installed', version: out.trim() || 'installed', detail: 'CLI available' };
      } catch {
        // Check Docker images
        try {
          const dockerOut = execSync('docker images openastra 2>&1', { timeout: 10000, encoding: 'utf-8', windowsHide: true });
          if (dockerOut.includes('openastra')) {
            return { status: 'partial', detail: 'Dockerイメージは存在しますがCLIが未インストールです' };
          }
        } catch {}
        return { status: 'missing', detail: 'Open Astraがインストールされていません（https://openastra.net）' };
      }
    }
  }
};

function formatTable(results) {
  const rows = [['ツール', '状態', 'バージョン', '説明']];
  const statusIcon = { 'installed': '✅', 'partial': '⚠️', 'missing': '❌', 'available': '📦' };

  for (const [key, result] of Object.entries(results)) {
    const info = CHECKS[key];
    const icon = statusIcon[result.status] || '❓';
    const version = result.version || '-';
    rows.push([`${icon} ${info.label}`, result.status, version, info.description]);
  }

  // Calculate column widths
  const colWidths = rows[0].map((_, ci) => Math.max(...rows.map(r => r[ci].length)));

  const sep = '+' + colWidths.map(w => '-'.repeat(w + 2)).join('+') + '+';
  const formatRow = r => '| ' + r.map((v, i) => v.padEnd(colWidths[i])).join(' | ') + ' |';

  return [
    '\n=== Astra開発スキル インストール状態 ===\n',
    sep,
    formatRow(rows[0]),
    sep,
    ...rows.slice(1).map(r => formatRow(r)),
    sep,
    ''
  ].join('\n');
}

function getSummary(results) {
  const counts = { installed: 0, partial: 0, missing: 0, available: 0 };
  for (const r of Object.values(results)) {
    counts[r.status] = (counts[r.status] || 0) + 1;
  }

  const lines = ['\n📊 サマリー:'];
  lines.push(`  ✅ インストール済み: ${counts.installed || 0}`);
  lines.push(`  ⚠️ 一部インストール: ${counts.partial || 0}`);
  lines.push(`  📦 利用可能（未インストール）: ${counts.available || 0}`);
  lines.push(`  ❌ 未インストール: ${counts.missing || 0}`);
  lines.push('');

  if (results['vercel-agent-skills']?.status === 'missing') {
    lines.push('📋 インストール手順（未インストールのツール）:');
    lines.push('  Vercel Agent Skills: npx skills add vercel-labs/agent-skills');
  }
  if (results['playwright-mcp']?.status === 'missing') {
    lines.push('  Playwright MCP: npx @playwright/mcp');
  }
  if (results['blender-mcp']?.status === 'missing') {
    lines.push('  Blender: https://www.blender.org/download/');
    lines.push('  Blender MCP: Blenderのアドオンとしてblender-mcpを追加');
  }
  if (results['autoresearch']?.status === 'missing') {
    lines.push('  Autoresearch: git clone https://github.com/uditgoenka/autoresearch');
  }
  if (results['open-astra']?.status === 'missing') {
    lines.push('  Open Astra: https://openastra.net');
  }
  if (results['superpowers-mcp']?.status === 'missing') {
    lines.push('  Superpowers MCP: https://github.com/Poseidoncode/superpowers-mcp');
  }

  return lines.join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  const jsonMode = args.includes('--json');
  const singleCheck = args.find(a => a.startsWith('--check='))?.split('=')[1];

  const results = {};

  if (singleCheck) {
    if (!CHECKS[singleCheck]) {
      console.error(`Unknown tool: ${singleCheck}. Available: ${Object.keys(CHECKS).join(', ')}`);
      process.exit(1);
    }
    const check = CHECKS[singleCheck];
    process.stderr.write(`Checking ${check.label}... `);
    results[singleCheck] = await check.check();
    process.stderr.write(`${results[singleCheck].status}\n`);
  } else {
    for (const [key, check] of Object.entries(CHECKS)) {
      process.stderr.write(`Checking ${check.label}... `);
      try {
        results[key] = await check.check();
        process.stderr.write(`${results[key].status}\n`);
      } catch (err) {
        results[key] = { status: 'error', detail: err.message };
        process.stderr.write(`error: ${err.message}\n`);
      }
    }
  }

  if (jsonMode) {
    console.log(JSON.stringify(results, null, 2));
  } else {
    console.log(formatTable(results));
    console.log(getSummary(results));
  }
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});

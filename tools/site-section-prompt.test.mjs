#!/usr/bin/env node

/**
 * site-section-prompt.test.mjs — Tests for site-section-prompt.mjs tool
 */

import assert from 'node:assert/strict';
import { describe, it, before, after } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TOOL = path.resolve(__dirname, 'site-section-prompt.mjs');
const REPO_ROOT = path.resolve(__dirname, '..');
const SECTIONS_DIR = path.join(REPO_ROOT, 'site-sections');
const SECTIONS_FILE = path.join(SECTIONS_DIR, 'sections.json');
const USER_SECTIONS = path.join(SECTIONS_DIR, 'user-sections.json');

function run(args) {
  const result = spawnSync('node', [TOOL, ...args], {
    encoding: 'utf-8',
    cwd: REPO_ROOT,
  });
  return {
    stdout: result.stdout.trim(),
    stderr: result.stderr.trim(),
    status: result.status,
  };
}

describe('site-section-prompt.mjs', () => {
  // Backup user-sections before tests
  let userBackup = null;
  before(() => {
    if (fs.existsSync(USER_SECTIONS)) {
      userBackup = fs.readFileSync(USER_SECTIONS, 'utf-8');
    }
    // Clean up test user file if exists
    try { fs.unlinkSync(USER_SECTIONS); } catch {}
  });
  after(() => {
    if (userBackup !== null) {
      fs.writeFileSync(USER_SECTIONS, userBackup, 'utf-8');
    } else {
      try { fs.unlinkSync(USER_SECTIONS); } catch {}
    }
  });

  describe('list', () => {
    it('should list all builtin sections', () => {
      const r = run(['list']);
      assert.equal(r.status, 0, r.stderr);
      assert.ok(r.stdout.includes('event-booth-hero'), 'lists event-booth-hero');
      assert.ok(r.stdout.includes('booth-gallery'), 'lists booth-gallery');
      assert.ok(r.stdout.includes('case-study'), 'lists case-study');
      assert.ok(r.stdout.match(/📦 builtin/), 'shows builtin marker');
    });

    it('should filter by category', () => {
      const r = run(['list', '--category', 'gallery']);
      assert.equal(r.status, 0, r.stderr);
      assert.ok(r.stdout.includes('booth-gallery'), 'booth-gallery in gallery results');
      assert.ok(!r.stdout.includes('event-booth-hero'), 'hero excluded from gallery filter');
      // Should not show category legend when filtering
      assert.ok(!r.stdout.includes('--- カテゴリ ---'), 'no legend when filtered');
    });

    it('should filter by site type', () => {
      const r = run(['list', '--site-type', 'event_booth']);
      assert.equal(r.status, 0, r.stderr);
      assert.ok(r.stdout.includes('event-booth-hero'), 'hero is event_booth');
      assert.ok(r.stdout.includes('booth-gallery'), 'gallery is event_booth');
    });
  });

  describe('show', () => {
    it('should show section details', () => {
      const r = run(['show', 'event-booth-hero']);
      assert.equal(r.status, 0, r.stderr);
      assert.ok(r.stdout.includes('# event-booth-hero'));
      assert.ok(r.stdout.includes('hero'), 'shows category');
      assert.ok(r.stdout.includes('Generate a full-screen hero section'), 'shows prompt');
    });

    it('should exit with error for unknown section', () => {
      const r = run(['show', 'nonexistent']);
      assert.notEqual(r.status, 0);
      assert.ok(r.stderr.includes('見つかりません'));
    });
  });

  describe('add', () => {
    it('should add a new user section', () => {
      const r = run([
        'add', 'test-section',
        '--category', 'hero',
        '--prompt', 'Generate a test hero section',
        '--description', 'A test section',
        '--tags', 'test,demo',
        '--site-type', 'corporate',
      ]);
      assert.equal(r.status, 0, r.stderr);
      assert.ok(r.stdout.includes('追加しました'));

      // Verify it's in user-sections.json
      const data = JSON.parse(fs.readFileSync(USER_SECTIONS, 'utf-8'));
      assert.ok(data.sections['test-section']);
      assert.equal(data.sections['test-section'].category, 'hero');
      assert.equal(data.sections['test-section'].prompt, 'Generate a test hero section');
    });

    it('should fail without category', () => {
      const r = run(['add', 'bad-section', '--prompt', 'no category']);
      assert.notEqual(r.status, 0);
      assert.ok(r.stderr.includes('--category'));
    });

    it('should fail without prompt', () => {
      const r = run(['add', 'bad-section', '--category', 'hero']);
      assert.notEqual(r.status, 0);
      assert.ok(r.stderr.includes('--prompt'));
    });
  });

  describe('validate', () => {
    it('should validate clean builtin sections', () => {
      const r = run(['validate']);
      assert.equal(r.status, 0, r.stderr);
      assert.ok(r.stdout.includes('異常なし'));
    });
  });

  describe('generate', () => {
    it('should output prompt for generation', () => {
      const r = run(['generate', 'event-booth-hero']);
      assert.equal(r.status, 0, r.stderr);
      assert.ok(r.stdout.includes('生成指示'));
      assert.ok(r.stdout.includes('React + Tailwind CSS'));
    });

    it('should support framework flag', () => {
      const r = run(['generate', 'event-booth-hero', '--framework', 'html']);
      assert.equal(r.status, 0, r.stderr);
      assert.ok(r.stdout.includes('HTML + CSS'));
    });

    it('should error for unknown section', () => {
      const r = run(['generate', 'nope']);
      assert.notEqual(r.status, 0);
      assert.ok(r.stderr.includes('見つかりません'));
    });
  });

  describe('help', () => {
    it('should print help', () => {
      const r = run(['help']);
      assert.equal(r.status, 0, r.stderr);
      assert.ok(r.stdout.includes('site-section-prompt.mjs'));
      assert.ok(r.stdout.includes('list'));
      assert.ok(r.stdout.includes('show'));
      assert.ok(r.stdout.includes('add'));
    });

    it('should print help with no args', () => {
      const r = run([]);
      assert.equal(r.status, 0, r.stderr);
      assert.ok(r.stdout.includes('Usage:'));
    });
  });
});
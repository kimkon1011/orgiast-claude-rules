import assert from "node:assert/strict";
import { describe, it, before, after } from "node:test";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { execSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TOOL = path.join(__dirname, "ui-test-workflow.mjs");
const TEST_OUTPUT = path.join(__dirname, "..", "ui-test-output-test");

function run(args) {
  try {
    const out = execSync(`node "${TOOL}" ${args}`, {
      encoding: "utf-8",
      timeout: 30_000,
    });
    return { stdout: out.trim(), stderr: "" };
  } catch (e) {
    return { stdout: e.stdout?.toString() || "", stderr: e.stderr?.toString() || "", error: e.message };
  }
}

describe("ui-test-workflow.mjs", () => {
  before(() => {
    if (!existsSync(TEST_OUTPUT)) mkdirSync(TEST_OUTPUT, { recursive: true });
  });

  after(() => {
    try { rmSync(TEST_OUTPUT, { recursive: true, force: true }); } catch {}
  });

  it("list — shows 12 skills", () => {
    const { stdout } = run("list --json");
    const result = JSON.parse(stdout);
    assert.equal(result.total, 12, "Should list exactly 12 skills");
    assert.ok(result.skills.some(s => s.id === "playwright-interactive"), "Should include playwright-interactive");
    assert.ok(result.skills.some(s => s.id === "screenshot"), "Should include screenshot");
  });

  it("list — shows test specs", () => {
    const { stdout } = run("list --json");
    const result = JSON.parse(stdout);
    assert.ok(result.testSpecs.length >= 6, "Should have at least 6 test specs");
  });

  it("help — prints usage", () => {
    const { stdout } = run("help");
    assert.ok(stdout.includes("Usage"), "Should print usage info");
    assert.ok(stdout.includes("test"), "Should mention test command");
    assert.ok(stdout.includes("screenshot"), "Should mention screenshot command");
    assert.ok(stdout.includes("12 Skills"), "Should mention 12 skills");
  });

  it("screenshot — fails gracefully without URL when Playwright not available", () => {
    // If playwright is available, this would actually take a screenshot
    // Otherwise it returns an error status
    const { stdout } = run(`screenshot --output "${TEST_OUTPUT}" --json`);
    const result = JSON.parse(stdout);
    // Either completed or error is valid
    assert.ok(["completed", "error"].includes(result.status));
  });

  it("test — fails gracefully without URL when Playwright not available", () => {
    const { stdout } = run(`test --output "${TEST_OUTPUT}" --json`);
    const result = JSON.parse(stdout);
    assert.ok(["completed", "error"].includes(result.status));
  });

  it("demo — runs demo mode and produces report", () => {
    const { stdout } = run(`demo --output "${TEST_OUTPUT}" --json`);
    const result = JSON.parse(stdout);
    assert.equal(result.mode, "demo");
    assert.ok(result.skills, "Should include skills");
    assert.equal(result.skills.length, 12, "Should include all 12 skills");
  });
});
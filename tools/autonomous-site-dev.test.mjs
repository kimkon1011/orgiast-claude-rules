import { suite, test } from 'node:test';
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

// Import the functions we want to test
import {
  auditHtml,
  scorePage,
  collectHtmlFiles,
  buildSuggestPrompt,
  requestSuggestions,
  renderMarkdown,
  main
} from './autonomous-site-dev.mjs';

// Get the directory name of the current module
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Create temporary directory for tests
const createTempSite = (files) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autonomous-site-test-'));
  
  for (const [relativePath, content] of Object.entries(files)) {
    const fullPath = path.join(tempDir, relativePath);
    const dirName = path.dirname(fullPath);
    
    if (!fs.existsSync(dirName)) {
      fs.mkdirSync(dirName, { recursive: true });
    }
    
    fs.writeFileSync(fullPath, content);
  }
  
  return tempDir;
};

// Clean up temporary directory
const cleanupTempSite = (tempDir) => {
  if (fs.existsSync(tempDir)) {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
};

test('auditHtml - good page has no findings', () => {
  const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Good Title with proper length</title>
  <meta name="description" content="This is a good description with proper length for SEO purposes">
  <meta property="og:title" content="Good OG Title">
  <meta property="og:image" content="https://example.com/image.jpg">
</head>
<body>
  <h1>Main Heading</h1>
  <img src="image.jpg" alt="Descriptive alt text">
  <a href="/contact">お問い合わせ</a>
</body>
</html>
  `;
  
  const findings = auditHtml(html, 'index.html');
  assert.strictEqual(findings.length, 0);
});

test('auditHtml - bad page has all findings', () => {
  const html = `
<!DOCTYPE html>
<html>
<head>
  <title>T</title>
</head>
<body>
  <h1>First Heading</h1>
  <h1>Second Heading</h1>
  <img src="image1.jpg">
  <img src="image2.jpg">
  <a href="/">Home</a>
</body>
</html>
  `;
  
  const findings = auditHtml(html, 'index.html');
  
  // Should have findings for:
  // - html-lang
  // - viewport-meta
  // - title-length (too short)
  // - description-missing
  // - h1-count (2 h1s)
  // - img-alt (2 missing)
  // - og-title
  // - og-image
  // - cta-missing
  
  const rules = findings.map(f => f.rule);
  assert(rules.includes('html-lang'));
  assert(rules.includes('viewport-meta'));
  assert(rules.includes('title-length'));
  assert(rules.includes('description-missing'));
  assert(rules.includes('h1-count'));
  assert(rules.includes('img-alt'));
  assert(rules.includes('og-title'));
  assert(rules.includes('og-image'));
  assert(rules.includes('cta-missing'));
});

test('auditHtml - h1 count issue', () => {
  const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Test Page</title>
  <meta name="description" content="Test description">
</head>
<body>
  <h1>First Heading</h1>
  <h1>Second Heading</h1>
  <h1>Third Heading</h1>
</body>
</html>
  `;
  
  const findings = auditHtml(html, 'test.html');
  const h1Finding = findings.find(f => f.rule === 'h1-count');
  assert(h1Finding);
  assert.strictEqual(h1Finding.message, '<h1> count is 3, should be exactly 1');
});

test('collectHtmlFiles - excludes node_modules and .git', () => {
  const tempDir = createTempSite({
    'index.html': '<html></html>',
    'about.html': '<html></html>',
    'node_modules/package/index.html': '<html></html>',
    '.git/index.html': '<html></html>',
    'sub/page.html': '<html></html>'
  });
  
  const files = collectHtmlFiles(tempDir);
  const relativePaths = files.map(f => path.relative(tempDir, f).split(path.sep).join('/')).sort();
  
  assert.deepStrictEqual(relativePaths, ['about.html', 'index.html', 'sub/page.html'].sort());
  
  cleanupTempSite(tempDir);
});

test('scorePage - calculates correct scores', () => {
  // Perfect page (no findings)
  const score1 = scorePage([]);
  assert.strictEqual(score1, 100);
  
  // Page with one high severity issue
  const findings1 = [{
    rule: 'test',
    severity: 'high',
    message: 'Test message'
  }];
  const score2 = scorePage(findings1);
  assert.strictEqual(score2, 85); // 100 - 15
  
  // Page with mixed severity issues
  const findings2 = [
    { rule: 'test1', severity: 'high', message: 'Test message' },
    { rule: 'test2', severity: 'medium', message: 'Test message' },
    { rule: 'test3', severity: 'low', message: 'Test message' }
  ];
  const score3 = scorePage(findings2);
  assert.strictEqual(score3, 74); // 100 - 15 - 8 - 3
  
  // Page with many issues that goes below 0
  const findings3 = Array(10).fill({ rule: 'test', severity: 'high', message: 'Test message' });
  const score4 = scorePage(findings3);
  assert.strictEqual(score4, 0); // Should not go below 0
});

test('requestSuggestions - fails with claude provider', async () => {
  const findings = [{ page: 'test.html', rule: 'test', severity: 'high', message: 'Test message' }];
  
  await assert.rejects(
    requestSuggestions(findings, { provider: 'claude' }),
    /Claude\/Anthropic providers are forbidden/
  );
  
  await assert.rejects(
    requestSuggestions(findings, { provider: 'anthropic' }),
    /Claude\/Anthropic providers are forbidden/
  );
});

test('requestSuggestions - tries providers in order and handles failures', async () => {
  const findings = [{ page: 'test.html', rule: 'test', severity: 'high', message: 'Test message' }];
  
  const calls = [];
  // Mock runner that fails for gemini but succeeds for groq
  const mockRunner = async (args) => {
    const provider = args[args.indexOf('--provider') + 1]; calls.push(provider);
    if (provider === 'gemini') {
      throw new Error('Failed');
    }
    return { code: 0, stdout: 'Suggestion content' };
  };
  
  const result = await requestSuggestions(findings, { provider: 'gemini', runner: mockRunner });
  assert.deepStrictEqual(result, { provider: 'groq', content: 'Suggestion content' });
  assert.deepStrictEqual(calls, ['gemini', 'groq']);
});

test('requestSuggestions - returns null when all providers fail', async () => {
  const findings = [{ page: 'test.html', rule: 'test', severity: 'high', message: 'Test message' }];
  
  // Mock runner that always fails
  const mockRunner = async (args) => {
    throw new Error('All providers failed');
  };
  
  const result = await requestSuggestions(findings, { provider: 'gemini', runner: mockRunner });
  assert.strictEqual(result, null);
});

test('buildSuggestPrompt - creates prompt from findings', () => {
  const findings = [
    { page: 'index.html', rule: 'test', severity: 'high', message: 'High severity issue' },
    { page: 'about.html', rule: 'test', severity: 'medium', message: 'Medium severity issue' }
  ];
  
  const prompt = buildSuggestPrompt(findings);
  assert(prompt.includes('High severity issue'));
  assert(prompt.includes('Medium severity issue'));
});

test('buildSuggestPrompt - limits to top 10 findings', () => {
  const findings = Array(15).fill().map((_, i) => ({
    page: `page${i}.html`,
    rule: 'test',
    severity: 'medium',
    message: `Issue ${i}`
  }));
  
  const prompt = buildSuggestPrompt(findings);
  const lines = prompt.split('\n');
  // Count lines that start with "- Page:"
  const pageLines = lines.filter(line => line.startsWith('- Page:'));
  assert.strictEqual(pageLines.length, 10); // Limited to top 10
});

test('buildSuggestPrompt - returns empty string for no findings', () => {
  const prompt = buildSuggestPrompt([]);
  assert.strictEqual(prompt, '');
});

test('renderMarkdown - renders results correctly', () => {
  const result = {
    score: 85.5,
    pages: [
      { page: 'index.html', score: 100 },
      { page: 'about.html', score: 71 }
    ],
    findings: [
      { page: 'about.html', rule: 'test', severity: 'high', message: 'Missing viewport meta tag' }
    ],
    suggestions: {
      content: 'This is a suggestion from the LLM'
    }
  };
  
  const markdown = renderMarkdown(result);
  assert(markdown.includes('# Website Audit Report'));
  assert(markdown.includes('Overall Score: 85.5'));
  assert(markdown.includes('| index.html | 100 |'));
  assert(markdown.includes('| about.html | 71 |'));
  assert(markdown.includes('- **about.html**: Missing viewport meta tag (high)'));
  assert(markdown.includes('## LLM Suggestions'));
  assert(markdown.includes('This is a suggestion from the LLM'));
});

test('renderMarkdown - handles no findings and no suggestions', () => {
  const result = {
    score: 100,
    pages: [
      { page: 'index.html', score: 100 }
    ],
    findings: [],
    suggestions: null
  };
  
  const markdown = renderMarkdown(result);
  assert(markdown.includes('No issues found.'));
});

test('main - executes with --json flag', async () => {
  // Create a temporary site for testing
  const tempDir = createTempSite({
    'index.html': `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Test Page</title>
  <meta name="description" content="Test description">
</head>
<body>
  <h1>Main Heading</h1>
</body>
</html>`
  });
  
  // Capture console.log output
  let loggedOutput = '';
  const originalLog = console.log;
  console.log = (output) => {
    loggedOutput += output;
  };
  
  try {
    // Test with --json flag
    const argv = ['node', 'autonomous-site-dev.mjs', '--site', tempDir, '--json'];
    await main(argv);
    
    // Restore console.log
    console.log = originalLog;
    
    // Check that output is valid JSON
    const parsed = JSON.parse(loggedOutput);
    assert(typeof parsed === 'object');
    assert('score' in parsed);
    assert('pages' in parsed);
    assert('findings' in parsed);
  } finally {
    console.log = originalLog;
    cleanupTempSite(tempDir);
  }
});

test('main - fails with missing --site argument', async () => {
  // Store original process.exit
  const originalExit = process.exit;
  let exitCode = null;
  
  // Override process.exit to capture the exit code
  process.exit = (code) => {
    exitCode = code;
  };
  
  // Capture console.error output
  let errorOutput = '';
  const originalError = console.error;
  console.error = (output) => {
    errorOutput += output;
  };
  
  try {
    const argv = ['node', 'autonomous-site-dev.mjs'];
    await main(argv);
  } finally {
    // Restore originals
    process.exit = originalExit;
    console.error = originalError;
  }
  
  // Check that it exited with code 2
  assert.strictEqual(exitCode, 2);
  assert(errorOutput.includes('--site argument is required'));
});

test('main - fails with non-existent site path', async () => {
  // Store original process.exit
  const originalExit = process.exit;
  let exitCode = null;
  
  // Override process.exit to capture the exit code
  process.exit = (code) => {
    exitCode = code;
  };
  
  // Capture console.error output
  let errorOutput = '';
  const originalError = console.error;
  console.error = (output) => {
    errorOutput += output;
  };
  
  try {
    const argv = ['node', 'autonomous-site-dev.mjs', '--site', '/non/existent/path'];
    await main(argv);
  } finally {
    // Restore originals
    process.exit = originalExit;
    console.error = originalError;
  }
  
  // Check that it exited with code 2
  assert.strictEqual(exitCode, 2);
  assert(errorOutput.includes('does not exist'));
});

test('source code does not contain forbidden strings', () => {
  // Read the source file
  const sourcePath = path.join(__dirname, 'autonomous-site-dev.mjs');
  const source = fs.readFileSync(sourcePath, 'utf8');
  
  // Check that it doesn't contain forbidden strings
  assert(!source.includes('@anthropic-ai/sdk'), 'Source contains @anthropic-ai/sdk');
  assert(!source.includes('api.anthropic.com'), 'Source contains api.anthropic.com');
  assert(!source.includes('claude-'), 'Source contains claude-');
  
  // But it should contain allowed provider names
  assert(source.includes('gemini'), 'Source should contain gemini');
  assert(source.includes('groq'), 'Source should contain groq');
  assert(source.includes('deepseek'), 'Source should contain deepseek');
});

test('test file itself contains forbidden strings (for testing the test)', () => {
  // This is just to verify our test for forbidden strings works
  // Our test file can contain these strings since we exclude it from the check
  const testSource = fs.readFileSync(__filename, 'utf8');
  assert(testSource.includes('claude-'), 'Test file should contain claude- for testing purposes');
});
#!/usr/bin/env node

import { isEntry } from './is-entry.mjs';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';

// Utility functions
const collectHtmlFiles = (dir) => {
  const htmlFiles = [];
  const excludeDirs = ['node_modules', '.git'];
  
  const walk = (currentDir) => {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      
      // Skip excluded directories
      if (entry.isDirectory() && excludeDirs.includes(entry.name)) {
        continue;
      }
      
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() && path.extname(entry.name) === '.html') {
        htmlFiles.push(fullPath);
      }
    }
  };
  
  try {
    const stats = fs.statSync(dir);
    if (stats.isDirectory()) {
      walk(dir);
    } else if (stats.isFile() && path.extname(dir) === '.html') {
      htmlFiles.push(dir);
    }
  } catch (err) {
    // If dir doesn't exist or can't be accessed, return empty array
  }
  
  return htmlFiles;
};

const auditHtml = (html, page) => {
  const findings = [];
  
  // Parse HTML with regex (simplified approach)
  const getTagContent = (tag, attr = null) => {
    const regex = attr 
      ? new RegExp(`<${tag}[^>]*?${attr}=["']([^"']*)["'][^>]*>`, 'i')
      : new RegExp(`<${tag}[^>]*>(.*?)</${tag}>`, 'i');
    const match = html.match(regex);
    return match ? (attr ? match[1] : match[1]) : null;
  };
  
  const getMetaContent = (name) => {
    const tags = html.match(/<meta\b[^>]*>/gi) || [];
    for (const tag of tags) {
      const key = tag.match(/\b(?:name|property)\s*=\s*["']([^"']*)["']/i);
      if (!key || key[1].toLowerCase() !== name.toLowerCase()) continue;
      const content = tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i);
      return content ? content[1] : '';
    }
    return null;
  };

  const getAllTags = (tag) => {
    const regex = new RegExp(`<${tag}[^>]*>`, 'gi');
    return html.match(regex) || [];
  };
  
  const hasLangAttr = () => {
    const htmlMatch = html.match(/<html[^>]*\blang\s*=\s*["'][^"']*["'][^>]*>/i);
    return !!htmlMatch;
  };
  
  const hasViewportMeta = () => {
    return !!html.match(/<meta[^>]*name\s*=\s*["']viewport["'][^>]*/i);
  };
  
  // Check rules
  if (!hasLangAttr()) {
    findings.push({
      page,
      rule: 'html-lang',
      severity: 'high',
      message: '<html> tag is missing lang attribute'
    });
  }
  
  if (!hasViewportMeta()) {
    findings.push({
      page,
      rule: 'viewport-meta',
      severity: 'high',
      message: '<meta name="viewport"> is missing'
    });
  }
  
  const title = getTagContent('title');
  if (!title) {
    findings.push({
      page,
      rule: 'title-missing',
      severity: 'high',
      message: '<title> is missing'
    });
  } else if (title.length < 10 || title.length > 60) {
    findings.push({
      page,
      rule: 'title-length',
      severity: 'medium',
      message: `<title> length is ${title.length}, should be between 10-60 characters`
    });
  }
  
  const description = getMetaContent('description');
  if (!description) {
    findings.push({
      page,
      rule: 'description-missing',
      severity: 'high',
      message: '<meta name="description"> is missing'
    });
  } else if (description.length < 50 || description.length > 160) {
    findings.push({
      page,
      rule: 'description-length',
      severity: 'medium',
      message: `<meta name="description"> length is ${description.length}, should be between 50-160 characters`
    });
  }
  
  const h1Tags = getAllTags('h1');
  if (h1Tags.length !== 1) {
    findings.push({
      page,
      rule: 'h1-count',
      severity: 'high',
      message: `<h1> count is ${h1Tags.length}, should be exactly 1`
    });
  }
  
  const imgTags = getAllTags('img');
  const imgWithoutAlt = imgTags.filter(tag => !tag.includes('alt='));
  if (imgWithoutAlt.length > 0) {
    findings.push({
      page,
      rule: 'img-alt',
      severity: 'medium',
      message: `${imgWithoutAlt.length} <img> tag(s) missing alt attribute`
    });
  }
  
  const ogTitle = getMetaContent('og:title');
  if (!ogTitle) {
    findings.push({
      page,
      rule: 'og-title',
      severity: 'medium',
      message: '<meta property="og:title"> is missing'
    });
  }
  
  const ogImage = getMetaContent('og:image');
  if (!ogImage) {
    findings.push({
      page,
      rule: 'og-image',
      severity: 'medium',
      message: '<meta property="og:image"> is missing'
    });
  }
  
  // Check for CTA buttons/links
  const ctaRegex = /(問い合わせ|お問い合わせ|資料|無料|申し込|相談|contact|start)/i;
  const allTextElements = [...html.matchAll(/<(a|button)\b[^>]*>([\s\S]*?)<\/\1>/gi)]
    .map(m => m[2].replace(/<[^>]*>/g, ''))
    .join(' ');
  
  if (!ctaRegex.test(allTextElements)) {
    findings.push({
      page,
      rule: 'cta-missing',
      severity: 'low',
      message: 'No CTA elements found (問い合わせ, 資料, 無料, etc.)'
    });
  }
  
  return findings;
};

const scorePage = (findings) => {
  let score = 100;
  const penaltyMap = {
    high: 15,
    medium: 8,
    low: 3
  };
  
  for (const finding of findings) {
    score -= penaltyMap[finding.severity];
  }
  
  return Math.max(0, score);
};

const buildSuggestPrompt = (findings) => {
  if (findings.length === 0) return '';
  
  // Take top 10 findings
  const topFindings = findings.slice(0, 10);
  
  let prompt = 'Based on the following website audit findings, provide actionable improvement suggestions:\n\n';
  for (const finding of topFindings) {
    prompt += `- Page: ${finding.page}\n`;
    prompt += `  Issue: ${finding.message}\n`;
    prompt += `  Severity: ${finding.severity}\n\n`;
  }
  
  return prompt;
};

const requestSuggestions = async (findings, { provider = 'gemini', runner = null }) => {
  if (provider === 'anthropic' || provider.includes('claude')) {
    throw new Error('Claude/Anthropic providers are forbidden');
  }
  
  const prompt = buildSuggestPrompt(findings);
  if (!prompt) return null;
  
  const llmAskPath = fileURLToPath(new URL('./llm-ask.mjs', import.meta.url));
  
  const providers = ['gemini', 'groq', 'deepseek'];
  const providerIndex = providers.indexOf(provider);
  let orderedProviders;
  
  if (providerIndex >= 0) {
    orderedProviders = [...providers.slice(providerIndex), ...providers.slice(0, providerIndex)];
  } else {
    orderedProviders = providers;
  }
  
  const runProvider = async (prov) => {
    const args = [
      llmAskPath,
      '--provider',
      prov,
      '--category',
      'summarize',
      '--max',
      '1200',
      prompt
    ];
    
    if (runner) {
      return await runner(args);
    }
    
    return new Promise((resolve) => {
      const child = spawn(process.execPath, args, { shell: false });
      let stdout = '';
      
      child.stdout.on('data', data => stdout += data);
      child.on('close', code => resolve({ code, stdout }));
    });
  };
  
  for (const prov of orderedProviders) {
    try {
      const result = await runProvider(prov);
      if (result.code === 0) {
        return {
          provider: prov,
          content: result.stdout.trim()
        };
      }
    } catch (error) {
      // Continue to next provider
    }
  }
  
  return null;
};

const renderMarkdown = (result) => {
  let output = `# Website Audit Report\n\n`;
  output += `## Overall Score: ${result.score.toFixed(1)}\n\n`;
  
  // Pages table
  output += `## Page Scores\n\n`;
  output += `| Page | Score |\n`;
  output += `|------|-------|\n`;
  for (const page of result.pages) {
    output += `| ${page.page} | ${page.score} |\n`;
  }
  output += `\n`;
  
  // Findings
  output += `## Findings\n\n`;
  if (result.findings.length === 0) {
    output += `No issues found.\n\n`;
  } else {
    for (const finding of result.findings) {
      output += `- **${finding.page}**: ${finding.message} (${finding.severity})\n`;
    }
    output += `\n`;
  }
  
  // Suggestions
  if (result.suggestions) {
    output += `## LLM Suggestions\n\n`;
    if (result.suggestions.content) {
      output += `${result.suggestions.content}\n\n`;
    } else {
      output += `LLM提案: 全プロバイダ失敗\n\n`;
    }
  }
  
  return output;
};

// Main function
const main = async (argv) => {
  const args = argv.slice(2);
  let sitePath = null;
  let outputPath = null;
  let jsonOutput = false;
  let suggest = false;
  let provider = 'gemini';
  
  // Parse arguments
  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '--site':
        sitePath = args[++i];
        break;
      case '--out':
        outputPath = args[++i];
        break;
      case '--json':
        jsonOutput = true;
        break;
      case '--suggest':
        suggest = true;
        break;
      case '--provider':
        provider = args[++i];
        if (provider === 'anthropic' || provider.includes('claude')) {
          console.error('Error: Claude/Anthropic providers are forbidden');
          process.exit(2);
        }
        break;
    }
  }
  
  if (!sitePath) {
    console.error('Error: --site argument is required');
    process.exit(2);
  }
  
  try {
    if (!fs.existsSync(sitePath)) {
      console.error(`Error: Site path "${sitePath}" does not exist`);
      process.exit(2);
    }
  } catch (err) {
    console.error(`Error: Site path "${sitePath}" does not exist or cannot be accessed`);
    process.exit(2);
  }
  
  // Collect HTML files
  const htmlFiles = collectHtmlFiles(sitePath);
  
  // Audit each file
  const allFindings = [];
  const pages = [];
  
  for (const filePath of htmlFiles) {
    const html = fs.readFileSync(filePath, 'utf8');
    const relativePath = path.relative(sitePath, filePath);
    const findings = auditHtml(html, relativePath);
    const score = scorePage(findings);
    
    pages.push({
      page: relativePath,
      score,
      findings
    });
    
    allFindings.push(...findings);
  }
  
  // Calculate overall score
  const totalScore = pages.reduce((sum, page) => sum + page.score, 0);
  const averageScore = pages.length > 0 ? totalScore / pages.length : 100;
  
  // Get suggestions if requested
  let suggestions = null;
  if (suggest && allFindings.length > 0) {
    try {
      suggestions = (await requestSuggestions(allFindings, { provider })) ?? { content: 'LLM提案: 全プロバイダ失敗' };
    } catch (error) {
      suggestions = { content: 'LLM提案: 全プロバイダ失敗' };
    }
  }
  
  // Prepare result object
  const result = {
    score: averageScore,
    pages: pages.map(p => ({ page: p.page, score: p.score })),
    findings: allFindings,
    suggestions
  };
  
  // Output results
  let output;
  if (jsonOutput) {
    output = JSON.stringify(result, null, 2);
  } else {
    output = renderMarkdown(result);
  }
  
  if (outputPath) {
    fs.writeFileSync(outputPath, output);
  } else {
    console.log(output);
  }
  
  return result;
};

// Export functions for testing
export {
  auditHtml,
  scorePage,
  collectHtmlFiles,
  buildSuggestPrompt,
  requestSuggestions,
  renderMarkdown,
  main
};

// Run main if this file is executed directly
if (isEntry(import.meta.url)) {
  main(process.argv).catch(err => {
    console.error(err);
    process.exit(1);
  });
}
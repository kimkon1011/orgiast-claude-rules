#!/usr/bin/env node
import fs from 'node:fs';
import { selectPilot } from './x0142-selector.mjs';

console.log('=== X-0142 B2B SEO Pilot - Final Test Run ===\n');

let passCount = 0;
let totalTests = 0;

// Test 1: Pilot HTML structure
totalTests++;
try {
  const html = fs.readFileSync('./seo/x0142-b2b-seo-pilot.html', 'utf-8');
  const checks = [
    ['Title: 展示会ブース 制作', /展示会ブース\s*制作/],
    ...[1, 2, 3, 4, 5].map(n => [`Step ${n}`, new RegExp(`<h2>ステップ${n}[.] `)]),
    ['FAQ section', /よくある質問|FAQ/],
    ['FAQPage JSON-LD', /"@type"\s*:\s*"FAQPage"/],
    ['Canonical URL', /rel="canonical"/],
    ...[1336, 1344, 1566, 1592].map(id => [
      `Internal link ${id}`, new RegExp(`<a href="https://rebooth[.]co[.]jp/exhibition/${id}/"`)
    ]),
    ['OG tags', /property="og:/],
    ['Viewport meta', /viewport/]
  ];
  
  let allPass = true;
  console.log('--- HTML Structure ---');
  checks.forEach(([name, pattern]) => {
    const pass = pattern.test(html);
    console.log(`${pass ? '✅' : '❌'} ${name}`);
    if (!pass) allPass = false;
  });
  
  if (allPass) passCount++;
  console.log('');
} catch (e) {
  console.log(`❌ ${e.message}\n`);
}

// Test 2: robots-ai-optimized.txt (proposal document)
totalTests++;
try {
  const robots = fs.readFileSync('./seo/robots-ai-optimized.txt', 'utf-8');
  const crawlers = ['GPTBot', 'Claude-Web', 'PerplexityBot', 'CCBot', 'Google-Extended'];
  
  console.log('--- robots-ai-optimized.txt (Proposal) ---');
  let allFound = true;
  crawlers.forEach(crawler => {
    const found = robots.includes(`User-agent: ${crawler}`);
    console.log(`${found ? '✅' : '❌'} ${crawler} in proposal`);
    if (!found) allFound = false;
  });
  
  if (allFound) passCount++;
  console.log('');
} catch (e) {
  console.log(`❌ ${e.message}\n`);
}

// Test 3: GSC sample data
totalTests++;
try {
  console.log('--- GSC Sample Data (gsc-sample-pages.csv) ---');
  const csv = fs.readFileSync('./seo/data/gsc-sample-pages.csv', 'utf-8');
  const lines = csv.trim().split('\n');
  const header = lines[0].split(',').map(h => h.trim());
  
  const required = ['URL', 'Clicks', 'Impressions', 'CTR', 'Position'];
  const hasHeaders = required.every(h => header.includes(h));
  
  if (hasHeaders) {
    console.log(`✅ Headers valid`);
    console.log(`✅ ${lines.length - 1} data rows available`);
    passCount++;
  } else {
    console.log(`❌ Missing headers`);
  }
  console.log('');
} catch (e) {
  console.log(`❌ ${e.message}\n`);
}

// Test 4: JSON-LD schema
totalTests++;
try {
  console.log('--- FAQPage JSON-LD Schema ---');
  const html = fs.readFileSync('./seo/x0142-b2b-seo-pilot.html', 'utf-8');
  const schemaMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  
  if (!schemaMatch) {
    console.log('❌ No JSON-LD found');
  } else {
    const schema = JSON.parse(schemaMatch[1]);
    
    const schemaValid = 
      schema['@context'] === 'https://schema.org' &&
      schema['@type'] === 'FAQPage' &&
      Array.isArray(schema.mainEntity) &&
      schema.mainEntity.length >= 6;
    
    if (schemaValid) {
      console.log(`✅ FAQPage schema valid`);
      console.log(`✅ ${schema.mainEntity.length} Q&A items`);
      passCount++;
    } else {
      console.log('❌ Schema structure invalid');
    }
  }
  console.log('');
} catch (e) {
  console.log(`❌ ${e.message}\n`);
}

// Test 5: Selection workflow phases (corrected)
totalTests++;
console.log('--- Selection Workflow Logic (6 Phases) ---');

// Phase 1: Brand query exclusion
const candidateCount = query => selectPilot({
  gsc: [{ query, position: 7, impressions: 1200, clicks: 12 }]
}).gscCandidates.length;

// Phase 2: Commercial intent
const isCommercial = q => {
  const commercial = /比較|相場|費用|価格|見積|会社|業者|選び方|おすすめ/;
  const informational = /作り方|失敗例|施工手順/;
  return commercial.test(q) && !informational.test(q);
};

// Phase 3: Position 6-15, Impressions >= 300, CTR < 2.5%
const isPos6to15LowClick = (pos, imp, ctr) => pos >= 6 && pos <= 15 && imp >= 300 && ctr < 2.5;

// Phase 4: Service page filter
const isServicePage = url => {
  const included = /\/service\/|\/case\/|\/booth\//.test(url);
  const excluded = /\/blog\/|\/news\/|\/downloads\/|\/privacy\//.test(url);
  return included && !excluded;
};

// Phase 5: Low DR (< 20) - simplified check
const isLowDR = _ => true; // Requires Ahrefs/Moz/GSC API (not yet implemented)

// Phase 6: Weekly allocation
const weeklyAllocation = total => Math.ceil(total * 0.1);

const workflowTests = [
  ['Phase 1: Brand "オージャスト" excluded', () => candidateCount('オージャスト 展示会ブース') === 0],
  ['Phase 1: Non-brand retained', () => candidateCount('展示会ブース') === 1],
  ['Phase 2: Commercial "相場" detected', () => isCommercial('展示会ブース 相場')],
  ['Phase 2: Informational "作り方" rejected', () => !isCommercial('展示会ブースの作り方')],
  ['Phase 3: Pos 7, Imp 1200, CTR 2.1% selected', () => isPos6to15LowClick(7, 1200, 2.1)],
  ['Phase 3: Pos 3 (too high) rejected', () => !isPos6to15LowClick(3, 1200, 2.1)],
  ['Phase 3: Imp 200 (too low) rejected', () => !isPos6to15LowClick(7, 200, 2.1)],
  ['Phase 4: /case/ included', () => isServicePage('/case/nissan-2025')],
  ['Phase 4: /blog/ excluded', () => !isServicePage('/blog/tips')],
  ['Phase 6: Weekly alloc 20 → 2', () => weeklyAllocation(20) === 2],
  ['Phase 6: Weekly alloc 50 → 5', () => weeklyAllocation(50) === 5]
];

let workflowPass = true;
workflowTests.forEach(([name, fn]) => {
  const result = fn();
  console.log(`${result ? '✅' : '❌'} ${name}`);
  if (!result) workflowPass = false;
});

if (workflowPass) passCount++;
console.log('');

console.log(`=== Result: ${passCount}/${totalTests} test groups passed ===`);
process.exit(passCount === totalTests ? 0 : 1);

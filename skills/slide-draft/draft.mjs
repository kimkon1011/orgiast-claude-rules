import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const [folder, project, accent = '#00A89D'] = process.argv.slice(2);
if (!folder || !project?.trim() || /[\r\n]/.test(project) || !/^#[\da-f]{6}$/i.test(accent)) {
  throw new Error('node draft.mjs "新規出力先" "案件名" ["#1D4ED8"]');
}
const pages = [];
for (const [, start, end, titles] of read('SKILL.md').matchAll(/^\|(\d+)–(\d+)\|([^|]+)\|/gm)) {
  if (+start !== pages.length + 1) throw new Error('章の開始ページが不連続です');
  pages.push(...titles.split('、'));
  if (pages.length !== +end) throw new Error('ページ数と見出し数が一致しません');
}
if (pages.length !== 50) throw new Error('原本の50ページと一致しません');
const outline = pages.map((title, i) =>
  '## ' + (i + 1) + '　' + title + '\n\n- 要旨：\n- 図版指示：\n- 出典：\n- 未確定事項：\n'
).join('\n');
const safeName = project.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const tables = read('tables.html').replace('--accent: #00A89D', '--accent: ' + accent)
  .replaceAll('出展計画', () => safeName);
const design = read('design-system.md').replace('## 1. カラー', '## 1. カラー\n案件の上罫色は ' + accent + '。');
mkdirSync(folder);
const save = (name, data) => writeFileSync(join(folder, name), data, { flag: 'wx' });
save('proposal.md', '# ' + project + '　提案書下書き\n\n[見積・工程表](tables.html)\n\n' + outline);
save('tables.html', tables);
save('design-system.md', design.replace('SKILL.md の対応表', 'proposal.md の章立て'));

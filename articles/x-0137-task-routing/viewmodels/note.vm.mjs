/**
 * note用viewmodel — パーツ配列を受け取り note 形式の記事HTMLを生成
 * @module note.vm
 */

/**
 * パーツメタデータから見出しレベルを決定
 */
function headingLevel(partName) {
  const match = partName.match(/^(\d+)-/);
  if (!match) return 2;
  const num = parseInt(match[1], 10);
  if (num <= 1) return 2; // introはh2
  return 2; // 通常はh2
}

/**
 * パーツファイル名からセクション番号を抽出
 */
function sectionLabel(partName) {
  const match = partName.match(/^(\d+)/);
  return match ? match[1] : '';
}

/**
 * Markdown本文をnote用のHTMLに簡易変換
 */
function mdToHtml(md) {
  // 改行コードを正規化 (CRLF → LF)
  let html = md.replace(/\r\n/g, '\n');
  const blocks = []; // 保護するブロック（コード、テーブル）
  // コードブロックを保護
  html = html.replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) => {
    const langAttr = lang ? ` class="lang-${lang}"` : '';
    const tag = `<pre><code${langAttr}>${escapeHtml(code.trim())}</code></pre>`;
    blocks.push(tag);
    return `\x00BLOCK${blocks.length - 1}\x00`;
  });
  // インラインコード
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
  // テーブル
  html = html.replace(/\|(.+)\|\n\|[-| ]+\|\n((?:\|.+\|\n?)*)/g, (match) => {
    const rows = match.trim().split('\n');
    const headers = rows[0].split('|').filter(c => c.trim()).map(c => `<th>${c.trim()}</th>`).join('');
    let body = '';
    for (let i = 2; i < rows.length; i++) {
      const cells = rows[i].split('|').filter(c => c.trim()).map(c => `<td>${c.trim()}</td>`).join('');
      body += `<tr>${cells}</tr>`;
    }
    const tag = `<table><thead><tr>${headers}</tr></thead><tbody>${body}</tbody></table>`;
    blocks.push(tag);
    return `\x00BLOCK${blocks.length - 1}\x00`;
  });
  // 太字
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  // リスト
  html = html.replace(/^- (.+)/gm, '<li>$1</li>');
  html = html.replace(/(<li>.*<\/li>\n?)+/g, '<ul>$&</ul>');
  // 見出し（h2, h3, h4）
  html = html.replace(/^## (.+)$/gm, '<h2>$1</h2>');
  html = html.replace(/^### (.+)$/gm, '<h3>$1</h3>');
  html = html.replace(/^#### (.+)$/gm, '<h4>$1</h4>');
  // 引用
  html = html.replace(/^> (.+)$/gm, '<blockquote><p>$1</p></blockquote>');
  // 段落（空行区切り）
  const paragraphs = html.split(/\n\n+/);
  html = paragraphs.map(p => {
    p = p.trim();
    if (!p) return '';
    if (p.startsWith('\x00BLOCK') || p.startsWith('<')) return p;
    return `<p>${p}</p>`;
  }).join('\n');
  // 保護ブロックを復元
  html = html.replace(/\x00BLOCK(\d+)\x00/g, (_, idx) => blocks[parseInt(idx, 10)] || '');
  return html;
}

function escapeHtml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * パーツ配列からnote記事のHTMLを生成する
 * @param {Array<{name: string, content: string}>} parts
 * @param {Object} [opts]
 * @param {string} [opts.title] — 記事タイトル
 * @returns {string} HTML
 */
export function renderNotePost(parts, opts = {}) {
  const title = opts.title || 'AIニュース';
  const sections = parts.map(part => {
    const label = sectionLabel(part.name);
    const content = part.content;
    // 最初の見出し行を抽出
    const lines = content.split('\n');
    const titleLine = lines.find(l => l.startsWith('# '));
    const bodyMd = lines.filter(l => !l.startsWith('# ')).join('\n').trim();
    const sectionTitle = titleLine ? titleLine.replace(/^#+\s+/, '').replace(/\r$/, '') : part.name;
    const bodyHtml = mdToHtml(bodyMd);
    return { label, sectionTitle, bodyHtml };
  });

  const sectionHtml = sections.map(s => {
    return `<section>
<h2>${s.sectionTitle}</h2>
${s.bodyHtml}
</section>`;
  }).join('\n');

  return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(title)}</title>
<style>
body { font-family: 'Helvetica Neue', Arial, 'Hiragino Kaku Gothic ProN', sans-serif; line-height: 1.8; max-width: 720px; margin: 0 auto; padding: 40px 20px; color: #333; }
h1 { font-size: 1.8em; border-bottom: 3px solid #1a73e8; padding-bottom: 8px; }
h2 { font-size: 1.4em; margin-top: 2em; padding: 8px 0 4px 12px; border-left: 4px solid #1a73e8; }
h3 { font-size: 1.15em; margin-top: 1.5em; }
p { margin: 1em 0; }
table { width: 100%; border-collapse: collapse; margin: 1em 0; }
th, td { border: 1px solid #ddd; padding: 8px 12px; text-align: left; }
th { background: #f5f7fa; font-weight: 600; }
code { background: #f4f4f4; padding: 2px 6px; border-radius: 3px; font-size: 0.9em; }
pre { background: #f8f9fa; border: 1px solid #e0e0e0; border-radius: 6px; padding: 16px; overflow-x: auto; }
pre code { background: none; padding: 0; }
ul { padding-left: 20px; }
li { margin: 0.5em 0; }
strong { color: #1a1a1a; }
hr { border: none; border-top: 1px solid #e0e0e0; margin: 2em 0; }
</style>
</head>
<body>
<h1>${escapeHtml(title)}</h1>
${sectionHtml}
</body>
</html>`;
};
/**
 * X-0162 note投稿用 viewmodel
 * パーツを結合し、note用HTMLを生成する
 */

/**
 * @param {Array<{name: string, content: string}>} parts
 * @param {{title: string}} options
 * @returns {string} HTML
 */
export function renderNotePost(parts, { title }) {
  const bodyHtml = parts.map(p => {
    const html = p.content
      .replace(/^# (.+)$/gm, '<h2>$1</h2>')
      .replace(/^## (.+)$/gm, '<h3>$1</h3>')
      .replace(/^### (.+)$/gm, '<h4>$1</h4>')
      .replace(/^#### (.+)$/gm, '<h5>$1</h5>')
      .replace(/^- (.+)$/gm, '<li>$1</li>')
      .replace(/```(\w*)\n([\s\S]*?)```/g, '<pre><code>$2</code></pre>')
      .replace(/\n\n/g, '</p><p>')
      .replace(/^(?!<[hplp])/gm, '<p>')
      .replace(/\|(.+)\|(.+)\|/g, (match, header, value) => {
        if (header.trim() === '---') return '';
        return `<tr><td>${header.trim()}</td><td>${value.trim()}</td></tr>`;
      });
    return `<section>${html}</section>`;
  }).join('\n');

  return `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; line-height: 1.8; max-width: 720px; margin: 0 auto; padding: 2em 1em; color: #333; }
    h2 { font-size: 1.5em; margin-top: 2em; border-bottom: 2px solid #eee; padding-bottom: 0.3em; }
    h3 { font-size: 1.2em; margin-top: 1.5em; }
    h4 { font-size: 1.1em; margin-top: 1.2em; }
    h5 { font-size: 1.0em; margin-top: 1em; color: #555; }
    p { margin: 1em 0; }
    li { margin: 0.5em 0; }
    table { border-collapse: collapse; width: 100%; margin: 1em 0; }
    td, th { border: 1px solid #ddd; padding: 8px; text-align: left; }
    th { background-color: #f5f5f5; }
    section { margin: 2em 0; }
    blockquote { border-left: 4px solid #ddd; margin: 1em 0; padding: 0.5em 1em; color: #666; }
    code { background: #f5f5f5; padding: 0.2em 0.4em; border-radius: 3px; font-size: 0.9em; }
    pre { background: #f5f5f5; padding: 1em; border-radius: 5px; overflow-x: auto; }
  </style>
</head>
<body>
  <article>
    <h1>${title}</h1>
    ${bodyHtml}
  </article>
</body>
</html>`;
}

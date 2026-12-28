#!/usr/bin/env node
import { isEntry } from './is-entry.mjs';

function gr(b) {
  const s = (b || '').slice(0, 200).trim();
  if (s.startsWith('お世話になっております') || s.startsWith('平素より')) return 'F';
  if (s.startsWith('こんにちは') || s.startsWith('はじめまして') || s.startsWith('初めまして')) return 'C';
  if (s.startsWith('展示会') || s.startsWith('ブース') || s.startsWith('見積') || s.startsWith('イベント')) return 'P';
  return 'N';
}

function ct(b) {
  const t = b || '';
  if (/(見積|お見積)/.test(t) && /(依頼|お願い|希望|願い)/.test(t)) return 'Q';
  if (/(資料|カタログ)/.test(t) && /(希望|送付|お願い)/.test(t)) return 'M';
  if (/(相談|質問|問合)/.test(t) && /(したく|させ|お願い)/.test(t)) return 'G';
  return 'O';
}

function le(b) {
  const n = (b || '').length;
  if (n < 200) return 'S';
  if (n < 1000) return 'M';
  return 'L';
}

function to(b) {
  if (/(至急|急ぎ|urgent|asap)/i.test(b || '') && /(対応|回答)/.test(b || '')) return 'U';
  if ((b || '').startsWith('お世話になっております')) return 'F';
  return 'N';
}

function pe(b) {
  const t = b || '';
  const co = /(貴社|御社|株式会社)/.test(t);
  const hi = /(先日|以前|前回)/.test(t);
  if (co && hi) return 'H';
  if (co) return 'M';
  return 'L';
}

function st(b) {
  const t = b || '';
  const ln = t.split('\n').filter(l => l.trim());
  if (ln.filter(l => /^[-•*]\s/.test(l.trim())).length >= 3) return 'B';
  if (t.split('\n\n').filter(p => p.trim()).length >= 3) return 'MP';
  if (ln.length <= 2) return 'S';
  return 'P';
}

const LABELS = {
  gr: { F: 'Formal/Ceremonial', C: 'Casual', P: 'Product-first', N: 'No greeting' },
  ct: { Q: 'Quote request', M: 'Material request', G: 'General inquiry', O: 'Other' },
  le: { S: 'Short (<200 chars)', M: 'Medium (200-1000)', L: 'Long (>1000)' },
  to: { U: 'Urgent', F: 'Formal', N: 'Neutral' },
  pe: { H: 'High', M: 'Medium', L: 'Low' },
  st: { B: 'Bullet list', MP: 'Multi-paragraph', S: 'Single block', P: 'Paragraph' },
};

async function main() {
  const args = process.argv.slice(2);

  if (args.includes('--sample')) {
    const emails = [
      { subject: 'Booth quote request',
        body: 'お世話になっております。株式会社田中産業の田中と申します。3m×3m小間ブースの見積もりを依頼します。予算100〜150万円程度。' },
      { subject: 'First time exhibitor consultation',
        body: 'はじめまして。初めて展示会に出展します。最小サイズのブース費用やスケジュールを教えてください。資料をお送りください。' },
      { subject: 'Urgent booth quote',
        body: '見積もりをお願いします。6m×6m、ハイグレード仕様。至急対応してください。' },
      { subject: 'Re: Booth proposal',
        body: 'ご提案ありがとうございます。検討しました結果、今回は他社で手配することにしました。またの機会がございましたらよろしくお願いいたします。' },
      { subject: 'Design-focused booth inquiry',
        body: 'お世話になっております。デザインラボの山本です。2027年4月のデザイン展にブース出展予定。通常よりデザイン性の高いものを希望。予算200〜250万円、サイズ4m×4m。' },
      { subject: 'Manufacturing exhibition quote',
        body: '製造業向け展示会に出展予定です。3m×6mのブース、簡易什器のみ。最小限のコストでお願いします。' },
      { subject: 'Event planner inquiry',
        body: 'イベント企画会社の高橋です。クライアントの医療機器展示会用ブース設営を検討中。6m×9m、予算500万円程度。過去事例と参考見積もりをお願いします。' },
      { subject: 'Big Corp Osaka booth',
        body: 'お世話になっております。ビッグ株式会社の佐藤です。2027年5月大阪展示会のブース見積をお願いします。6m×6m、予算300〜400万。過去の施工事例もお願いします。' },
      { subject: 'Startup Tokyo first exhibition',
        body: 'はじめまして。スタートアップ東京の木村と申します。来年初めて展示会に出展します。どのようなプランがあるのか教えてください。商談スペースと製品展示エリアが必要です。' },
      { subject: 'Medical booth urgent quote',
        body: '見積もりをお願いします。医療展示会用ブース。8小間。ハイグレード。至急。' },
    ];

    const analyzed = emails.map(e => {
      const b = e.body || '';
      return { ...e, tags: { gr: gr(b), ct: ct(b), le: le(b), to: to(b), pe: pe(b), st: st(b) } };
    });

    const total = analyzed.length;
    console.log('=== Booth Inquiry Email Analysis (X-0134) ===');
    console.log('Total: ' + total + ' emails\n');

    for (const [dim, labelMap] of Object.entries(LABELS)) {
      const counts = {};
      for (const e of analyzed) counts[e.tags[dim]] = (counts[e.tags[dim]] || 0) + 1;
      const label = { gr: 'Greeting', ct: 'CTA', le: 'Length', to: 'Tone', pe: 'Personalization', st: 'Structure' } [dim];
      console.log('--- ' + label + ' ---');
      for (const [k, v] of Object.entries(counts).sort((a, b) => b[1] - a[1])) {
        const pct = (v / total * 100).toFixed(1);
        const bar = '#'.repeat(Math.round(+pct / 10));
        console.log('  ' + (labelMap[k] || k) + ': ' + bar + ' ' + v + ' (' + pct + '%)');
      }
      console.log('');
    }

    console.log('=== Recommendations ===\n');
    const gcounts = {}; for (const e of analyzed) gcounts[e.tags.gr] = (gcounts[e.tags.gr] || 0) + 1;
    const fp = (gcounts['F'] || 0) / total * 100;
    console.log('- Greeting: ' + fp.toFixed(0) + '% use formal greetings.');
    if (fp > 40) console.log('  *Match this style in your own proposal emails.');
    else console.log('  *Prepare 2-3 greeting variants.');

    const ccounts = {}; for (const e of analyzed) ccounts[e.tags.ct] = (ccounts[e.tags.ct] || 0) + 1;
    const qp = (ccounts['Q'] || 0) / total * 100;
    if (qp > 30) console.log('- CTA: ' + qp.toFixed(0) + '% request quotes. Place CTA prominently.');

    const mp = (ccounts['M'] || 0) / total * 100;
    if (mp > 15) console.log('- Materials: ' + mp.toFixed(0) + '% request materials. Include case studies.');
    console.log('- Action: Review and update your email template based on these patterns.');

    console.log('\n=== Per-email Tags ===');
    for (const e of analyzed) {
      console.log('[' + e.tags.gr + '|' + e.tags.ct + '|' + e.tags.le + '|' + e.tags.to + '|' + e.tags.pe + '|' + e.tags.st + '] ' + e.subject);
    }

    return 0;
  }

  console.log('Usage: node tools/booth-inquiry-analyzer.mjs --sample');
  return 0;
}

if (isEntry(import.meta.url)) { main().catch(e => { console.error(e.message); process.exit(1); }); }
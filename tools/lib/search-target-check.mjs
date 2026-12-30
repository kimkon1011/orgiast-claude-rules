// R-1650。原文との照合は語の一致のみで、URL の到達性は検査しない。
const SEARCH = /(?:元の|おおもとの|出品元|出典|根拠).*URL|URL.*(?:探|特定|見つけ)|探して|特定して|探すこと/i;
const REPORT = /見つか|未発見|ありません|記録なし|候補/;
const SUBSTITUTE = /調達候補|代わりの|価格が合う|価格が近い|似た商品|別の業者|逆算/;
const PROHIBITION = /(?:出さ|示さ|挙げ|探さ|使わ|載せ|含め)(?:ない|ず)|しない|(?:出し|し|挙げ)ません|せず|不要|禁止|するな|出すな|してはいけない/;

function normalize(s) {
  return s.normalize('NFKC').toLowerCase().replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
}

function overlaps(target, original) {
  const source = normalize(original);
  const words = normalize(target).match(/\p{Script=Han}{2,}|[ァ-ヺー]{2,}|[a-z0-9]{2,}/gu) ?? [];
  return words.some(word => source.includes(word));
}

function hasUrl(text) {
  return [...text.matchAll(/https?:\/\/[^\s<>"「」【】。、]+/gi)].some(([url]) => URL.canParse(url));
}

export function judge(text, original) {
  const issues = [];
  const add = (code, reason, fix) => issues.push({ code, reason, fix });
  if (!SEARCH.test(text)) return { verdict: 'pass', issues };

  const lines = text.split(/\r?\n/).map(line => line.trim());
  const target = lines.find(line => line.startsWith('【探す物】'))?.slice('【探す物】'.length).replace(/^[\s:：]+/, '');
  if (!target) {
    add('MISSING_TARGET', '探す物が明記されていません。', '【探す物】の行に依頼された物を書いてください。');
  } else if (original !== undefined && !overlaps(target, original)) {
    add('TARGET_CHANGED', '探す物の主な語が原文にありません。', '【探す物】に原文の商品名、価格、URLなどをそのまま書いてください。');
  }

  // 許可の見出しや禁止の指示自体を候補の報告と数えない。
  const allowed = lines.some(line => line.startsWith('【代わりの候補の依頼あり】'));
  const clauses = lines.flatMap(line => line.replace(/^【代わりの候補の依頼あり】/, '').split(/[。！？!?]/))
    .map(sentence => {
      // 「調達候補、似た商品は出さない」の列挙をまとめて除き、禁止の後の提案は残す。
      const start = sentence.search(SUBSTITUTE);
      if (start < 0) return sentence;
      const ban = PROHIBITION.exec(sentence.slice(start));
      if (!ban) return sentence;
      return sentence.slice(0, start) + sentence.slice(start + ban.index + ban[0].length);
    });
  if (!allowed && clauses.some(s => SUBSTITUTE.test(s))) {
    add('SUBSTITUTED', '依頼された物の代わりに別の候補を挙げています。', '元の探す物について答え、代案も依頼された場合だけ【代わりの候補の依頼あり】の行を付けてください。');
  }

  const result = lines.find(line => line.startsWith('【結果】'));
  if (result || clauses.some(s => REPORT.test(s))) {
    const status = result?.match(/^【結果】[ \t:：]*(見つけた|まだ見つからない|無いと確かめた)(?=$|[\s。:：])/u)?.[1];
    if (!status) {
      add('MISSING_RESULT', '報告に有効な結果がありません。', '【結果】の行に「見つけた」「まだ見つからない」「無いと確かめた」のいずれかを書いてください。');
    } else if (status === '見つけた' && !hasUrl(text)) {
      add('MISSING_URL', '見つけたURLがありません。', 'http:// または https:// で始まるURLを添えてください。');
    } else if (status === 'まだ見つからない') {
      if (!text.includes('探した場所')) add('MISSING_SEARCHED', '探した場所が不明です。', '「探した場所」に確認済みの場所を書いてください。');
      if (!text.includes('次に探す場所')) add('MISSING_NEXT', '次の探索先が不明です。', '「次に探す場所」を書いてください。');
    } else if (status === '無いと確かめた' && !text.includes('証拠')) {
      add('MISSING_EVIDENCE', '無いと判断した証拠がありません。', '「証拠」に確認記録を書いてください。');
    }
  }
  return { verdict: issues.length ? 'rejected' : 'pass', issues };
}

export function formatIssue({ code, reason, fix }) {
  return `[${code}] ${reason} ${fix}`;
}

function countKeywords(text, keywords) {
  const lower = text.toLowerCase();
  const kwLen = keywords.length;
  const lowerKw = new Array(kwLen);
  for (let i = 0; i < kwLen; i++) {
    lowerKw[i] = keywords[i].toLowerCase();
  }
  let count = 0;
  for (let i = 0; i < kwLen; i++) {
    if (lower.includes(lowerKw[i])) count++;
  }
  return count;
}
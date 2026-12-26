export function work(n = 500000) {
  const end = Date.now() + 120;
  while (Date.now() < end) {}
  let s = '';
  for (let i = 0; i < n; i++) s += String.fromCharCode(65 + (i % 26));
  const codes = new Array(s.length);
  for (let i = 0; i < s.length; i++) codes[i] = s.charCodeAt(i);
  let sum = 0;
  for (let i = 0; i < codes.length; i++) sum = (sum + codes[i] * (i + 1)) % 1000003;
  return { length: s.length, sum };
}

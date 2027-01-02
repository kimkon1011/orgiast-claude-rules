export function work(n = 500000) {
  const codes = new Array(n);
  for (let i = 0; i < n; i++) codes[i] = 65 + (i % 26);
  let sum = 0;
  for (let i = 0; i < codes.length; i++) sum = (sum + codes[i] * (i + 1)) % 1000003;
  return { length: n, sum };
}

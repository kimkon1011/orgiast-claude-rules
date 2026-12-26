// 別ヘッダーに対象名を記録し、従来のパーセント表記と区別する。
const marker = 'x-beeper-uri-encoded';

export function encodeSendHeaders(headers) {
  const result = {}, encoded = [];
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === marker) continue;
    if (/[^ -~]|^ | $/.test(value)) {
      result[key] = encodeURIComponent(value);
      encoded.push(key.toLowerCase());
    } else result[key] = value;
  }
  if (encoded.length) result[marker] = encoded.join(',');
  return result;
}

export function readSendHeader(headers, name) {
  const value = headers[name];
  if (value == null || !String(headers[marker] ?? '').split(',').includes(name)) return value;
  return decodeURIComponent(value);
}

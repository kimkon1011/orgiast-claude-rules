export const maxImageBytes = 10 * 1024 * 1024;
export const extensions = { 'image/jpeg':'jpg', 'image/png':'png', 'image/webp':'webp', 'image/gif':'gif' };
export const tooLarge = '画像が大きすぎます（10MBまで）';
export const wrongType = '画像の種類が対応外です';
export const expired = '画像の期限切れまたは削除';
export const forbidden = '画像を取得する権限がありません';
export const invalidIndex = '画像の番号が範囲外です';
export const unavailable = '画像を取得できませんでした';

export function imageType(bytes) {
  if (bytes.subarray(0,3).equals(Buffer.from([255,216,255]))) return 'image/jpeg';
  if (bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))) return 'image/png';
  if (/^GIF8[79]a/.test(bytes.toString('latin1',0,6))) return 'image/gif';
  if (bytes.toString('latin1',0,4) === 'RIFF' && bytes.toString('latin1',8,12) === 'WEBP') return 'image/webp';
}

export async function readImage(response, mime) {
  if (!Object.hasOwn(extensions,mime)) return { status:415, error:wrongType };
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (type && type !== 'application/octet-stream' && type !== mime) return { status:415, error:wrongType };
  if (Number(response.headers.get('content-length')) > maxImageBytes) return { status:413, error:tooLarge };
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > maxImageBytes) return { status:413, error:tooLarge };
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  if (imageType(bytes) !== mime) return { status:415, error:wrongType };
  return { bytes, mime };
}

import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { get } from 'node:https';
import { validateContent } from '../src/evidence.js';
import { checkDriveFile as driveCheck, driveId } from './drive.mjs';

const reserved = new BlockList();
for (const [ip, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 3],
]) reserved.addSubnet(ip, bits);
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
for (const [ip, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) {
  reserved.addSubnet(ip, bits, 'ipv6');
}

function isPublic(address) {
  if (isIP(address) === 4) return !reserved.check(address);
  return isIP(address) === 6 && globalV6.check(address, 'ipv6') && !reserved.check(address, 'ipv6');
}

// 検査済みのアドレスに固定し、TLS のホスト名照合は元の URL のまま行う。
function getHeaders(url, address, signal) {
  return new Promise((resolve, reject) => {
    get(url, { signal, agent: false, autoSelectFamily: false,
      lookup: (_name, _opts, callback) => callback(null, address, isIP(address)) }, res => {
      resolve({ status: res.statusCode, location: res.headers.location });
      res.destroy();
    }).on('error', reject);
  });
}

async function checkLink(content, { checkDriveFile = driveCheck, resolve = lookup, request = getHeaders, signal }) {
  let url = new URL(content);
  const id = driveId(url);
  if (id !== undefined) return id && await checkDriveFile(id, { signal }) === true ? 'drive' : false;

  const host = url.host;
  for (let hop = 0; hop <= 5; hop++) {
    signal.throwIfAborted();
    const name = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
    if (url.protocol !== 'https:' || url.host !== host || url.username || url.password
      || /(^|\.)localhost$|^accounts\.google\.com$|^(?:login|signin)\./i.test(name)
      || /(?:^|\/)(?:log[-_]?in|sign[-_]?in|servicelogin|oauth2?|sso)(?:[./?;#]|$)/i.test(decodeURIComponent(url.pathname))) return false;
    const records = isIP(name) ? [{ address: name }] : await resolve(name, { all: true });
    if (!records.length || !records.every(r => isPublic(r.address))) return false;
    const { status, location } = await request(url, records[0].address, signal);
    if (status >= 200 && status < 300) return 'https';
    if (![301, 302, 303, 307, 308].includes(status) || !location) return false;
    url = new URL(location, url);
  }
  return false;
}

export async function verifyResult({ kind, content, note }, options = {}) {
  if (typeof note !== 'string') throw new Error('補足の形式が違います');
  validateContent(kind, content);
  const timeout = AbortSignal.timeout(20_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  const method = kind === 'url' ? await checkLink(content, { ...options, signal }) : kind;
  signal.throwIfAborted();
  if (!method) throw new Error('成果物を照合できません');
  return { verified: true, method, checkedAt: new Date().toISOString() };
}

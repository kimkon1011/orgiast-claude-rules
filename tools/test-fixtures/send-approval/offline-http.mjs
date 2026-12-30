// テスト専用のHTTP形状モック。listen/fetchともソケットを開かない。
import http from 'node:http';
import net from 'node:net';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { syncBuiltinESMExports } from 'node:module';

const servers = new Map();
let sequence = 31000;
export function mockServer(handler) {
  const server = new EventEmitter();
  if (handler) server.on('request', handler);
  server.listen = (_port, _host, callback) => {
    server.port = ++sequence; servers.set(server.port, server);
    queueMicrotask(() => callback?.()); return server;
  };
  server.address = () => ({ port: server.port });
  server.closeAllConnections = () => {}; // ソケットを開かないため切断対象は無い。
  server.close = callback => { servers.delete(server.port); queueMicrotask(() => callback?.()); return server; };
  return server;
}

export function requestServer(server, url, init = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const req = Readable.from(init.body === undefined ? [] : [Buffer.from(init.body)]);
    Object.assign(req, { url: parsed.pathname + parsed.search, method: init.method || 'GET',
      headers: Object.fromEntries(new Headers(init.headers)), socket: { remoteAddress: '127.0.0.1' } });
    const res = { status: 200, headers: {}, headersSent: false,
      writeHead(status, headers = {}) { this.status = status; this.headers = headers; this.headersSent = true; },
      end(body = '') { resolve(new Response([204, 304].includes(this.status) ? null : body, { status: this.status, headers: this.headers })); },
    };
    const handler = server.listeners('request')[0];
    try { Promise.resolve(handler(req, res)).catch(reject); } catch (error) { reject(error); }
  });
}

async function offlineFetch(url, init = {}) {
  const server = servers.get(Number(new URL(url).port));
  if (server) return requestServer(server, url, init);
  if (process.send) {
    const id = ++sequence;
    const reply = await new Promise((resolve, reject) => {
      const listener = data => {
        if (data.mockReply !== id) return;
        process.off('message', listener); data.error ? reject(new Error(data.error, { cause: { code: data.errorCode } })) : resolve(data);
      };
      process.on('message', listener);
      process.send({ mockFetch: id, url: String(url), init: { method: init.method, headers: Object.fromEntries(new Headers(init.headers)), body: init.body } });
    });
    return new Response(reply.body, { status: reply.status, headers: reply.headers });
  }
  throw new Error(`ネットワーク禁止: 未登録のモック ${new URL(url).pathname}`, { cause: { code: 'ECONNREFUSED' } });
}

export function bridgeMockFetch(child) {
  child.on('message', async data => {
    if (!data.mockFetch) return;
    try {
      const response = await offlineFetch(data.url, data.init);
      child.send({ mockReply: data.mockFetch, status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
    } catch (error) { child.send({ mockReply: data.mockFetch, error: error.message, errorCode: error.cause?.code }); }
  });
}

http.createServer = mockServer;
globalThis.fetch = offlineFetch;
// fetch以外の偶発的な実接続もテスト中は即座に落とす。
net.Socket.prototype.connect = function () { throw new Error('テスト中のネットワーク接続は禁止です'); };
syncBuiltinESMExports();

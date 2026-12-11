import { createServer } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkHttp, checkTcp, pingCommand } from './checks.js';

let server;
let port;
// A port that was free a moment ago. fetch refuses low ports like 1 outright ("bad port").
let closedPort;

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/slow') return setTimeout(() => res.end('late'), 3000);
    if (req.url === '/moved') {
      res.writeHead(301, { location: '/ok' });
      return res.end();
    }
    res.writeHead(req.url === '/ok' ? 200 : 503, { 'content-type': 'text/plain' });
    res.end('body');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
  const probe = createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  closedPort = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
});

afterAll(() => {
  server.closeAllConnections();
  server.close();
});

const http = (path, extra = {}) => ({
  type: 'http',
  target: `http://127.0.0.1:${port}${path}`,
  timeoutS: 5,
  acceptedStatus: '200-299',
  ...extra,
});

describe('checkHttp', () => {
  it('passes on an accepted status code, after redirects', async () => {
    const result = await checkHttp(http('/moved'));
    expect(result).toMatchObject({ ok: true, msg: '200 OK' });
    expect(result.pingMs).toBeGreaterThanOrEqual(0);
  });

  it('fails on a status code outside the accepted ones', async () => {
    const result = await checkHttp(http('/broken'));
    expect(result).toMatchObject({ ok: false, msg: 'Status code 503 is not accepted (200-299)' });
    expect((await checkHttp(http('/broken', { acceptedStatus: '200-299, 503' }))).ok).toBe(true);
  });

  it('fails after the timeout', async () => {
    const result = await checkHttp(http('/slow', { timeoutS: 1 }));
    expect(result).toEqual({ ok: false, msg: 'Timeout after 1s', pingMs: null });
  });

  it('names the network error', async () => {
    const result = await checkHttp({ ...http('/'), target: `http://127.0.0.1:${closedPort}/` });
    expect(result.ok).toBe(false);
    expect(result.msg).toContain('ECONNREFUSED');
  });
});

describe('checkTcp', () => {
  it('passes on an open port and fails on a closed one', async () => {
    const open = await checkTcp({ type: 'tcp', target: '127.0.0.1', port, timeoutS: 5 });
    expect(open).toMatchObject({ ok: true, msg: `Port ${port} is open` });
    const closed = await checkTcp({
      type: 'tcp',
      target: '127.0.0.1',
      port: closedPort,
      timeoutS: 5,
    });
    expect(closed.ok).toBe(false);
    expect(closed.msg).toContain('ECONNREFUSED');
  });
});

describe('pingCommand', () => {
  it('builds one echo request with the timeout flag of the platform', () => {
    expect(pingCommand('example.com', 5, 'linux')).toEqual([
      'ping',
      ['-c', '1', '-n', '-W', '5', 'example.com'],
    ]);
    expect(pingCommand('example.com', 5, 'darwin')).toEqual([
      'ping',
      ['-c', '1', '-n', '-t', '5', 'example.com'],
    ]);
    expect(pingCommand('2001:db8::1', 5, 'darwin')[0]).toBe('ping6');
  });
});

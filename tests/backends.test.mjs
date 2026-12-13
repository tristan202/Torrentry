// De fire klienter mod en falsk server: hvad sendes der, og hvordan læses svaret.
// window.__TAURI__.core.invoke('http', ...) erstattes af handler(req) -> { status, headers, text }.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const calls = [];
let handler = () => ({ status: 500, text: '' });
globalThis.I18N = { t: (k, v) => (v ? `${k}:${JSON.stringify(v)}` : k) };
globalThis.window = {
  __TAURI__: {
    core: {
      invoke: async (cmd, a) => {
        assert.equal(cmd, 'http');
        const req = { url: a.url, method: a.method, headers: a.headers, body: a.body == null ? null : Buffer.from(a.body, 'base64').toString('latin1') };
        calls.push(req);
        const r = handler(req);
        const headers = {};
        for (const [k, v] of Object.entries(r.headers || {})) headers[k] = [].concat(v);
        return { status: r.status ?? 200, headers, body: Buffer.from(r.text ?? '', 'utf8').toString('base64') };
      },
    },
  },
};
const { create } = await import('../renderer/backends/index.js');
const reset = (h) => { calls.length = 0; handler = h; };
const server = (type, url) => create({ type, url, user: 'u', pass: 'p' });

// ---------- rTorrent ----------
const xv = (v) => typeof v === 'number' ? `<value><i8>${v}</i8></value>` : Array.isArray(v) ? `<value><array><data>${v.map(xv).join('')}</data></array></value>` : `<value><string>${v}</string></value>`;
const xresp = (v) => ({ text: `<?xml version="1.0"?><methodResponse><params><param>${xv(v)}</param></params></methodResponse>` });
const method = (body) => /<methodName>([^<]+)</.exec(body)[1];

test('rTorrent list reads d.multicall2 rows', async () => {
  const row = ['ABC', 'Ubuntu', 1000, 400, 50, 5, 1500, 1, 0, 1, 3, 7, 'tv%20shows', '', 0, 600, 10, 400, '/dl/Ubuntu', 0, '12#30', '4#2'];
  reset((r) => (method(r.body) === 'd.multicall2' ? xresp([row]) : xresp(100)));
  const [t] = await server('rtorrent', 'https://h/RPC2').list();
  assert.equal(t.hash, 'ABC');
  assert.equal(t.label, 'tv shows');
  assert.equal(t.ratio, 1.5);
  assert.equal(t.status, 'downloading');
  assert.equal(t.progress, 40);
  assert.equal(t.eta, 12);
  assert.equal(t.seedsTotal, 30);
  assert.equal(t.peersTotal, 4);
  assert.equal(calls[0].headers.Authorization, 'Basic ' + Buffer.from('u:p').toString('base64'));
});

test('rTorrent fault becomes an error', async () => {
  reset(() => ({ text: '<methodResponse><fault><value><struct><member><name>faultCode</name><value><i4>-501</i4></value></member><member><name>faultString</name><value><string>Could not find info-hash.</string></value></member></struct></value></fault></methodResponse>' }));
  await assert.rejects(server('rtorrent', 'https://h/RPC2').action('start', ['X']), /Could not find info-hash/);
});

test('rTorrent label, priority and limits', async () => {
  reset((r) => (method(r.body) === 'system.multicall' ? xresp([[0]]) : xresp(2048)));
  const c = server('rtorrent', 'https://h/RPC2');
  await c.setLabel(['A'], 'tv & film');
  assert.match(calls[0].body, /d\.custom1\.set.*<string>A<\/string>.*<string>tv%20%26%20film<\/string>/);
  await c.setPriority('A', [0, 3], 2);
  assert.match(calls[1].body, /f\.priority\.set.*A:f0.*<i8>2<\/i8>.*A:f3.*d\.update_priorities/);
  assert.deepEqual(await c.getLimits(), { down: 2048, up: 2048 });
  await c.setLimits(0, 5000);
  assert.match(calls.at(-1).body, /throttle\.global_up\.max_rate\.set.*<i8>5000<\/i8>/);
});

test('rTorrent move closes, moves, sets the folder and restarts', async () => {
  reset((r) => {
    const m = method(r.body);
    if (m === 'system.multicall' && r.body.includes('d.directory<')) return xresp([['/home/u/dl/Show'], ['Show'], [1], [1]]);
    return m === 'system.multicall' ? xresp([[0], [0]]) : xresp(0);
  });
  const res = await server('rtorrent', 'https://h/RPC2').move(['A'], '/home/u/done/');
  assert.deepEqual(res, {});
  const seq = calls.map((c) => method(c.body) + (c.body.match(/<string>(mv|mkdir|d\.start|d\.close)<\/string>/g) || []).join(''));
  assert.deepEqual(seq, [
    'system.multicall', // d.directory, d.name, d.state, d.is_multi_file
    'execute.throw<string>mkdir</string>',
    'system.multicall<string>d.close</string>',
    'execute.throw<string>mv</string>',
    'd.directory.set',
    'system.multicall<string>d.start</string>',
  ]);
  assert.match(calls[3].body, /<string>--<\/string>.*<string>\/home\/u\/dl\/Show<\/string>.*<string>\/home\/u\/done\/<\/string>/);
});

test('rTorrent move refuses relative and parent paths, and unsafe sources', async () => {
  const c = server('rtorrent', 'https://h/RPC2');
  await assert.rejects(c.move(['A'], 'dl'), /ErrBadDir/);
  await assert.rejects(c.move(['A'], '/home/../etc'), /ErrBadDir/);
  reset((r) => (r.body.includes('d.directory<') ? xresp([['/'], ['x'], [0], [1]]) : xresp(0)));
  const res = await c.move(['A'], '/home/u/done');
  assert.match(res.warn, /WarnMoveSkipped/);
  assert.ok(!calls.some((x) => x.body.includes('<string>mv</string>')));
});

// ---------- qBittorrent ----------
const qb = (routes) => (r) => {
  const path = new URL(r.url).pathname.replace('/qb', '') + new URL(r.url).search;
  if (path === '/api/v2/auth/login') return { text: 'Ok.', headers: { 'set-cookie': 'SID=abc; path=/' } };
  assert.equal(r.headers.Cookie, 'SID=abc');
  for (const [k, v] of Object.entries(routes)) if (path.startsWith(k)) return typeof v === 'function' ? v(r) : v;
  return { status: 404, text: '' };
};

test('qBittorrent logs in and reads torrents/info', async () => {
  reset(qb({ '/api/v2/torrents/info': { text: JSON.stringify([{ hash: 'abc', name: 'X', size: 100, completed: 100, amount_left: 0, progress: 1, state: 'stalledUP', ratio: 2, num_complete: 9, num_incomplete: 1, category: 'tv', seeding_time: 60 }]) } }));
  const [t] = await server('qbittorrent', 'https://h/qb').list();
  assert.equal(t.hash, 'ABC');
  assert.equal(t.status, 'seeding');
  assert.equal(t.label, 'tv');
  assert.equal(t.peersTotal, 10);
  assert.equal(t.seedSecs, 60);
});

test('qBittorrent re-logs in after 403', async () => {
  let n = 0;
  reset(qb({ '/api/v2/torrents/info': () => (n++ === 0 ? { status: 403, text: 'Forbidden' } : { text: '[]' }) }));
  assert.deepEqual(await server('qbittorrent', 'https://h/qb').list(), []);
  assert.equal(calls.filter((c) => c.url.endsWith('/auth/login')).length, 2);
});

test('qBittorrent stopped state, 4.x fallback, label, move and priority', async () => {
  reset(qb({
    '/api/v2/torrents/info': { text: JSON.stringify([{ hash: 'a', state: 'stoppedDL', size: 10, completed: 5 }]) },
    '/api/v2/torrents/start': { status: 404, text: '' },
    '/api/v2/torrents/createCategory': { status: 409, text: '' },
    '/api/v2/': { text: 'Ok.' },
  }));
  const c = server('qbittorrent', 'https://h/qb');
  assert.equal((await c.list())[0].status, 'stopped');
  await c.action('start', ['A']);
  assert.ok(calls.some((x) => x.url.endsWith('/torrents/resume') && x.body === 'hashes=a'));
  await c.setLabel(['A', 'B'], 'tv shows');
  assert.equal(calls.at(-1).body, 'hashes=a%7Cb&category=tv+shows');
  await c.move(['A'], '/data/done');
  assert.equal(calls.at(-1).body, 'hashes=a&location=%2Fdata%2Fdone');
  await c.setPriority('A', [1, 2], 2);
  assert.equal(calls.at(-1).body, 'hash=a&id=1%7C2&priority=7');
});

// ---------- Transmission ----------
const trBody = (r) => JSON.parse(r.body);

test('Transmission fetches a session id on 409 and reads torrent-get', async () => {
  reset((r) => {
    if (r.headers['X-Transmission-Session-Id'] !== 's1') return { status: 409, headers: { 'x-transmission-session-id': 's1' } };
    return { text: JSON.stringify({ result: 'success', arguments: { torrents: [{ hashString: 'ab', name: 'X', sizeWhenDone: 100, leftUntilDone: 0, percentDone: 1, status: 5, uploadRatio: -1, trackerStats: [{ seederCount: 5, leecherCount: 2 }, { seederCount: 8, leecherCount: 1 }], labels: ['a', 'b'], secondsSeeding: 9 }] } }) };
  });
  const [t] = await server('transmission', 'https://h/transmission/rpc').list();
  assert.equal(calls.length, 2);
  assert.equal(t.hash, 'AB');
  assert.equal(t.status, 'queued');
  assert.equal(t.ratio, 0);
  assert.equal(t.seedsTotal, 8);
  assert.equal(t.peersTotal, 10);
  assert.equal(t.label, 'a, b');
});

test('Transmission limits use the server speed unit; label, move and priority', async () => {
  reset((r) => {
    const b = trBody(r);
    if (b.method === 'session-get') return { text: JSON.stringify({ result: 'success', arguments: { 'speed-limit-down': 500, 'speed-limit-down-enabled': true, 'speed-limit-up': 100, 'speed-limit-up-enabled': false, units: { 'speed-bytes': 1024 } } }) };
    return { text: '{"result":"success","arguments":{}}' };
  });
  const c = server('transmission', 'https://h/transmission/rpc');
  assert.deepEqual(await c.getLimits(), { down: 512000, up: 0 });
  await c.setLimits(0, 2048);
  assert.deepEqual(trBody(calls.at(-1)).arguments, { 'speed-limit-down-enabled': false, 'speed-limit-up-enabled': true, 'speed-limit-up': 2 });
  await c.setLabel(['AB'], '');
  assert.deepEqual(trBody(calls.at(-1)).arguments, { ids: ['ab'], labels: [] });
  await c.move(['AB'], '/d');
  assert.deepEqual(trBody(calls.at(-1)), { method: 'torrent-set-location', arguments: { ids: ['ab'], location: '/d', move: true } });
  await c.setPriority('AB', [0], 0);
  assert.deepEqual(trBody(calls.at(-1)).arguments, { ids: ['ab'], 'files-unwanted': [0] });
  await c.setPriority('AB', [1, 2], 2);
  assert.deepEqual(trBody(calls.at(-1)).arguments, { ids: ['ab'], 'files-wanted': [1, 2], 'priority-high': [1, 2] });
});

test('Transmission error result becomes an error', async () => {
  reset(() => ({ text: '{"result":"no such torrent"}' }));
  await assert.rejects(server('transmission', 'https://h/transmission/rpc').action('stop', ['A']), /no such torrent/);
});

// ---------- Deluge ----------
const deluge = (methods) => (r) => {
  const b = JSON.parse(r.body);
  const ok = (result) => ({ text: JSON.stringify({ id: b.id, result, error: null }), headers: { 'set-cookie': '_session_id=s; path=/' } });
  if (b.method === 'auth.login') return ok(b.params[0] === 'p');
  if (b.method === 'web.connected') return ok(true);
  const v = methods[b.method];
  if (v === undefined) return { text: JSON.stringify({ id: b.id, result: null, error: { message: 'Unknown method', code: 2 } }) };
  return ok(typeof v === 'function' ? v(b.params) : v);
};
const sent = (m) => JSON.parse(calls.filter((c) => JSON.parse(c.body).method === m).at(-1).body).params;

test('Deluge logs in with the password and reads core.get_torrents_status', async () => {
  reset(deluge({ 'core.get_torrents_status': { ab: { name: 'X', total_wanted: 100, total_done: 25, progress: 25, state: 'Downloading', download_payload_rate: 15, num_seeds: 2, num_peers: 3, total_seeds: 4, total_peers: 6, label: 'tv' } } }));
  const [t] = await server('deluge', 'https://h/deluge/json').list();
  assert.equal(t.hash, 'AB');
  assert.equal(t.status, 'downloading');
  assert.equal(t.peers, 5);
  assert.equal(t.peersTotal, 10);
  assert.equal(t.eta, 5);
  assert.equal(JSON.parse(calls[1].body).method, 'web.connected');
});

test('Deluge limits in KiB/s, label, move and priority', async () => {
  reset(deluge({
    'core.get_config_values': { max_download_speed: -1, max_upload_speed: 50 },
    'core.set_config': null, 'label.add': null, 'label.set_torrent': null, 'core.move_storage': null, 'core.set_torrent_options': null,
    'core.get_torrent_status': { file_priorities: [4, 4, 4] },
  }));
  const c = server('deluge', 'https://h/deluge/json');
  assert.deepEqual(await c.getLimits(), { down: 0, up: 51200 });
  await c.setLimits(2048, 0);
  assert.deepEqual(sent('core.set_config'), [{ max_download_speed: 2, max_upload_speed: -1 }]);
  await c.setLabel(['AB'], 'TV');
  assert.deepEqual(sent('label.set_torrent'), ['ab', 'tv']);
  await c.move(['AB'], '/d');
  assert.deepEqual(sent('core.move_storage'), [['ab'], '/d']);
  await c.setPriority('AB', [0, 2], 0);
  assert.deepEqual(sent('core.set_torrent_options'), [['ab'], { file_priorities: [0, 4, 0] }]);
});

test('Deluge shows the label plugin error when it is missing', async () => {
  reset(deluge({}));
  await assert.rejects(server('deluge', 'https://h/deluge/json').setLabel(['AB'], 'tv'), /Unknown method/);
});

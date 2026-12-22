import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/duago.mjs', import.meta.url));
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'duago-'));
const env = { ...process.env, DUA_GO_HOME: home };
const run = (...a) => new Promise(r => execFile('node', [script, ...a.map(String)], { env, maxBuffer: 1e8 }, (e, out, err) => r({ ok: !e, out, err })));
const start = async (agents, minutes, ...x) => JSON.parse((await run('start', '--agents', agents, '--minutes', minutes, '--owner', 'Test', ...x)).out);

test('limits are enforced', async () => {
  for (const [a, m] of [[101, 5], [0, 5], [5, 31], [5, 0], ['ten', 5], [1.5, 5]]) assert.equal((await run('start', '--agents', a, '--minutes', m, '--owner', 'T')).ok, false);
  const s = await start(100, 30);
  assert.equal(s.waves, 4);
  assert.equal(s.shiftSeconds, 450);
});

test('100 agents can join and post at once with nothing lost', async () => {
  const s = await start(100, 30, '--at-once', 100);
  const id = i => 'dua-' + String(i + 1).padStart(3, '0');
  const n = [...Array(100).keys()];
  const all = await Promise.all(n.map(i => run('join', '--session', s.id, '--agent', id(i))));
  assert.ok(all.every(r => r.ok), all.find(r => !r.ok)?.err);
  await Promise.all(n.map(i => run('post', '--session', s.id, '--agent', id(i), '--type', 'prayer', '--text', 'O Allah')));
  const st = JSON.parse((await run('stats', '--session', s.id)).out);
  assert.deepEqual([st.agentsJoined, st.prayers, st.events], [100, 100, 201]);
  const ids = (await run('log', '--session', s.id, '--json')).out.trim().split('\n').map(l => JSON.parse(l).id);
  assert.equal(new Set(ids).size, 201);
  assert.equal((await run('join', '--session', s.id, '--agent', 'dua-101')).ok, false);
});

test('agents talk, improve, and are stopped by time and by end', async () => {
  const s = await start(2, 1);
  const as = (c, a, ...x) => run(c, '--session', s.id, '--agent', a, ...x);
  await as('join', 'dua-001'); await as('join', 'dua-002');
  assert.match((await as('post', 'dua-001', '--type', 'prayer', '--theme', 'health', '--text', 'اللهم <script>x</script>')).out, /Posted #4/);
  assert.ok((await as('post', 'dua-002', '--type', 'improvement', '--ref', 4, '--text', 'better')).ok);
  assert.equal((await as('post', 'dua-002', '--type', 'improvement', '--ref', 999, '--text', 'x')).ok, false);
  assert.match((await as('read', 'dua-001')).out, /FOR YOU ---\n#5 \[improvement\] dua-002 -> dua-001/);
  assert.match((await as('leave', 'dua-001')).out, /still have/);
  const html = fs.readFileSync((await run('report', '--session', s.id)).out.trim(), 'utf8');
  assert.ok(!html.includes('<script>x'));
  const f = path.join(home, 'sessions', s.id, 'events.jsonl');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/"until":"[^"]+"/, '"until":"2020-01-01T00:00:00Z"'));
  assert.match((await as('post', 'dua-001', '--type', 'message', '--text', 'late')).out, /TIME IS UP/);
  assert.match((await as('leave', 'dua-001')).out, /has left/);
  await run('end', '--session', s.id);
  assert.match((await as('read', 'dua-002')).out, /TIME IS UP/);
});

test('verses come from the source, and failures are logged', async () => {
  const srv = http.createServer((q, r) => {
    if (!q.url.includes('2:201')) { r.statusCode = 404; return r.end('{}'); }
    const surah = { number: 2, englishName: 'Al-Baqara' };
    r.end(JSON.stringify({ code: 200, data: [{ text: 'ARABIC', surah }, { text: 'ENGLISH', surah }] }));
  }).listen(0);
  env.DUA_GO_QURAN_API = `http://127.0.0.1:${srv.address().port}`;
  const s = await start(1, 1);
  await run('join', '--session', s.id, '--agent', 'dua-001');
  assert.match((await run('quran', '--session', s.id, '--agent', 'dua-001', '--verse', '2:201')).out, /ARABIC\nAl-Baqara 2:201: ENGLISH/);
  assert.match((await run('quran', '--session', s.id, '--agent', 'dua-001', '--verse', '2:999')).err, /from memory/);
  srv.close();
  const st = JSON.parse((await run('stats', '--session', s.id)).out);
  assert.deepEqual([st.quranVerses, st.eventCounts.quran_failed], [1, 1]);
});

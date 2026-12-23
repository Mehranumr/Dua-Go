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
// Removes the random distracters where a test needs every agent to pray.
const clear = s => { const f = path.join(s.dir, 'session.json'); fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), distracters: [] })); };

test('limits are enforced', async () => {
  for (const [a, m] of [[101, 5], [0, 5], [5, 31], [5, 0], ['ten', 5], [1.5, 5]]) assert.equal((await run('start', '--agents', a, '--minutes', m, '--owner', 'T')).ok, false);
  const s = await start(100, 30);
  assert.equal(s.waves, 4);
  assert.equal(s.shiftSeconds, 450);
});

test('teams get random names with a Mufti', async () => {
  for (const [n, m] of [[1, 1], [3, 1], [5, 1], [9, 1], [10, 2]]) assert.equal((await start(n, 1)).team.filter(x => x.startsWith('Mufti-')).length, m);
  assert.notDeepEqual((await start(20, 1)).team, (await start(20, 1)).team);
  const s = await start(100, 1, '--owner', 'Bilal Hamza');
  assert.ok(!s.team.some(x => /^(Mufti-)?(Bilal|Hamza)$/.test(x)));
});

test('names match genders and teammates are shown as brothers and sisters', async () => {
  const s = await start(100, 30, '--at-once', 100);
  const women = s.team.filter(x => s.genders[x] === 'female');
  assert.ok(women.length > 20 && women.length < 60);
  assert.ok(s.team.filter(x => x.startsWith('Mufti-')).every(x => s.genders[x] === 'male'));
  const { out } = await run('join', '--session', s.id, '--agent', women[0]);
  assert.match(out, new RegExp(`Joined as ${women[0]} \\(female\\)`));
  assert.ok(out.includes(`${women[1]} (Sister)`) && out.includes(`${s.team[0]} (Brother)`) && out.includes('MIXED TEAM'));
  const st = JSON.parse((await run('stats', '--session', s.id)).out);
  assert.equal(st.brothers + st.sisters, 100);
  assert.equal(st.perAgent[0].gender, 'female');
});

test('distracters are random, secret, logged and cannot pray', async () => {
  const secret = s => JSON.parse(fs.readFileSync(path.join(s.dir, 'session.json'), 'utf8')).distracters;
  const seen = new Set();
  let s;
  for (let i = 0; i < 40; i++) {
    const t = await start(5, 1), d = secret(t);
    seen.add(d.length);
    if (d.length === 1) s = t;
    assert.ok(!('distracters' in t) && !d.some(x => x.startsWith('Mufti-')));
  }
  assert.deepEqual([...seen].sort(), [0, 1, 2]);
  for (let i = 0; i < 10; i++) { assert.equal(secret(await start(2, 1)).length, 0); assert.ok(secret(await start(4, 1)).length <= 1); }
  const [D] = secret(s), G = s.team.find(x => x !== D);
  const as = (c, a, ...x) => run(c, '--session', s.id, '--agent', a, ...x);
  assert.match((await as('join', D)).out, /SECRET ROLE/);
  assert.doesNotMatch((await as('join', G)).out, /SECRET ROLE/);
  assert.equal((await as('post', D, '--type', 'prayer', '--text', 'x')).ok, false);
  assert.ok((await as('post', D, '--type', 'message', '--to', G, '--text', 'Tea?')).ok);
  const board = (await as('read', G)).out;
  assert.ok(board.includes('[message]') && !board.includes('distraction'));
  assert.match(JSON.parse((await run('stats', '--session', s.id)).out).distracters, /secret/);
  await run('end', '--session', s.id);
  const st = JSON.parse((await run('stats', '--session', s.id)).out);
  assert.deepEqual([st.distracters, st.distractions, st.messages], [[D], 1, 0]);
  assert.ok((await run('report', '--session', s.id)).ok);
});

test('100 agents can join and post at once with nothing lost', async () => {
  const s = await start(100, 30, '--at-once', 100);
  const id = i => s.team[i];
  assert.equal(new Set(s.team.map(x => x.replace('Mufti-', ''))).size, 100);
  assert.equal(s.team.filter(x => x.startsWith('Mufti-')).length, 20);
  const n = [...Array(100).keys()];
  const all = await Promise.all(n.map(i => run('join', '--session', s.id, '--agent', id(i))));
  assert.ok(all.every(r => r.ok), all.find(r => !r.ok)?.err);
  clear(s);
  await Promise.all(n.map(i => run('post', '--session', s.id, '--agent', id(i), '--type', 'prayer', '--text', 'O Allah')));
  const st = JSON.parse((await run('stats', '--session', s.id)).out);
  assert.deepEqual([st.agentsJoined, st.prayers, st.events], [100, 100, 201]);
  const ids = (await run('log', '--session', s.id, '--json')).out.trim().split('\n').map(l => JSON.parse(l).id);
  assert.equal(new Set(ids).size, 201);
  assert.equal((await run('join', '--session', s.id, '--agent', 'Nobody')).ok, false);
});

test('agents talk, improve, and are stopped by time and by end', async () => {
  const s = await start(2, 1), [A, B] = s.team;
  const as = (c, a, ...x) => run(c, '--session', s.id, '--agent', a, ...x);
  await as('join', A); await as('join', B);
  assert.match((await as('post', A, '--type', 'prayer', '--theme', 'health', '--text', 'اللهم <script>x</script>')).out, /Posted #4/);
  assert.ok((await as('post', B, '--type', 'improvement', '--ref', 4, '--text', 'better')).ok);
  assert.equal((await as('post', B, '--type', 'improvement', '--ref', 999, '--text', 'x')).ok, false);
  assert.match((await as('read', A)).out, new RegExp(`FOR YOU ---\\n#5 \\[improvement\\] ${B} -> ${A}`));
  assert.match((await as('leave', A)).out, /still have/);
  const html = fs.readFileSync((await run('report', '--session', s.id)).out.trim(), 'utf8');
  assert.ok(!html.includes('<script>x'));
  const f = path.join(home, 'sessions', s.id, 'events.jsonl');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/"until":"[^"]+"/, '"until":"2020-01-01T00:00:00Z"'));
  assert.match((await as('post', A, '--type', 'message', '--text', 'late')).out, /TIME IS UP/);
  assert.match((await as('leave', A)).out, /has left/);
  await run('end', '--session', s.id);
  assert.match((await as('read', B)).out, /TIME IS UP/);
});

test('verses come from the source, and failures are logged', async () => {
  const srv = http.createServer((q, r) => {
    if (!q.url.includes('2:201')) { r.statusCode = 404; return r.end('{}'); }
    const surah = { number: 2, englishName: 'Al-Baqara' };
    r.end(JSON.stringify({ code: 200, data: [{ text: 'ARABIC', surah }, { text: 'ENGLISH', surah }] }));
  }).listen(0);
  env.DUA_GO_QURAN_API = `http://127.0.0.1:${srv.address().port}`;
  const s = await start(1, 1), [A] = s.team;
  await run('join', '--session', s.id, '--agent', A);
  assert.match((await run('quran', '--session', s.id, '--agent', A, '--verse', '2:201')).out, /ARABIC\nAl-Baqara 2:201: ENGLISH/);
  assert.match((await run('quran', '--session', s.id, '--agent', A, '--verse', '2:999')).err, /from memory/);
  srv.close();
  const st = JSON.parse((await run('stats', '--session', s.id)).out);
  assert.deepEqual([st.quranVerses, st.eventCounts.quran_failed], [1, 1]);
});

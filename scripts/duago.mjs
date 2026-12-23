#!/usr/bin/env node
// dua-go: shared prayer board, event log, stats and time keeper. No dependencies. Node 18+.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const HOME = process.env.DUA_GO_HOME || path.join(os.homedir(), '.dua-go');
const API = process.env.DUA_GO_QURAN_API || 'https://api.alquran.cloud/v1';
const MAX_AGENTS = 100, MAX_MINUTES = 30, MAX_TEXT = 2000;
const POSTS = ['prayer', 'message', 'improvement', 'ameen'];
const MEN = 'Abdullah Abdulrahman Adnan Ahsan Ali Ammar Anas Arif Arslan Asad Asim Atif Bilal Danish Ehsan Faisal Farhan Faraz Farooq Fawad Hamid Hamza Haris Hasan Hisham Husain Imran Irfan Jawad Junaid Kamran Kashif Khalid Luqman Mansoor Mubashir Mudassir Muneeb Mustafa Nabeel Nadeem Naveed Noman Omar Owais Qasim Rashid Rizwan Saad Saeed Salman Shahid Sohail Sufyan Tahir Talha Tariq Umair Usama Usman Waleed Waqas Yasir Zaid Zain Zubair'.split(' ');
const WOMEN = 'Afifa Aisha Amina Anum Aqsa Areeba Asma Ayesha Bushra Dania Farah Fatima Fiza Hafsa Hajra Halima Hina Hira Huda Iqra Javeria Khadija Khansa Laiba Lubna Madiha Mahnoor Maryam Mehwish Nadia Naila Nida Noor Rabia Rahma Ruqayyah Saba Sadia Safiyyah Saima Salma Samina Sana Sawda Sumayyah Tayyaba Uzma Yumna Zahra Zainab Zara'.split(' ');
const sleep = ms => new Promise(r => setTimeout(r, ms));
class Oops extends Error {}
const die = m => { throw new Oops(m); };

function parse(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) { o._.push(argv[i]); continue; }
    const k = argv[i].slice(2);
    if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) o[k] = argv[++i];
    else o[k] = true;
  }
  return o;
}
const str = (o, k) => typeof o[k] === 'string' && o[k].trim() ? o[k].trim() : null;
const need = (o, k) => str(o, k) || die(`--${k} is required`);
function whole(v, name, max) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > max) die(`${name} must be a whole number from 1 to ${max}`);
  return n;
}

// ---- storage -------------------------------------------------------------
const root = path.join(HOME, 'sessions');
const ids = () => fs.existsSync(root) ? fs.readdirSync(root).filter(d => fs.existsSync(path.join(root, d, 'session.json'))).sort() : [];
function load(o) {
  const id = str(o, 'session') || ids().at(-1) || die('No sessions yet');
  if (!/^[\w-]+$/.test(id)) die('Bad session id');
  const dir = path.join(root, id);
  if (!fs.existsSync(path.join(dir, 'session.json'))) die(`No session called ${id}`);
  return { ...JSON.parse(fs.readFileSync(path.join(dir, 'session.json'), 'utf8')), dir };
}
function events(s) {
  const f = path.join(s.dir, 'events.jsonl');
  if (!fs.existsSync(f)) return [];
  return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
}
// Every write goes through one lock, so ids stay unique with 100 agents writing at once.
async function locked(s, fn) {
  const lock = path.join(s.dir, '.lock');
  for (let i = 0; ; i++) {
    try { fs.mkdirSync(lock); break; } catch (e) {
      if (!['EEXIST', 'EPERM', 'EACCES'].includes(e.code)) throw e;
      try { if (Date.now() - fs.statSync(lock).mtimeMs > 15000) fs.rmdirSync(lock); } catch { /* another process freed it */ }
      if (i > 1500) die('The board is busy, try again');
      await sleep(10 + Math.random() * 30);
    }
  }
  try {
    const all = events(s);
    return fn(all, e => {
      const ev = { id: (all.at(-1)?.id || 0) + 1, at: new Date().toISOString(), ...e };
      fs.appendFileSync(path.join(s.dir, 'events.jsonl'), JSON.stringify(ev) + '\n');
      all.push(ev);
      return ev;
    });
  } finally { try { fs.rmdirSync(lock); } catch { /* already gone */ } }
}
const log = (s, e) => locked(s, (_, add) => add(e));
const pick = list => list.splice(Math.floor(Math.random() * list.length), 1)[0];
// Unique random names, each agent a man or a woman by chance. Muftis are men. One in every five is a Mufti, and there is always at least one.
function makeTeam(n, owner) {
  const taken = owner.toLowerCase().split(/\s+/), free = l => l.filter(x => !taken.includes(x.toLowerCase()));
  const men = free(MEN), women = free(WOMEN), muftis = Math.max(1, Math.floor(n / 5));
  const team = Array.from({ length: muftis }, () => `Mufti-${pick(men)}`);
  while (team.length < n) team.push(pick(!men.length || (women.length && Math.random() < 0.5) ? women : men));
  return team;
}
// By chance a session has no distracters, one, or two (two needs 5+ agents, one needs 3+). Never a Mufti.
function pickDistracters(team) {
  const max = team.length >= 5 ? 2 : team.length >= 3 ? 1 : 0;
  const pool = team.filter(n => !n.startsWith('Mufti-'));
  return Array.from({ length: Math.floor(Math.random() * (max + 1)) }, () => pick(pool));
}
const distracts = (s, agent) => (s.distracters || []).includes(agent);
const gender = name => WOMEN.includes(name) ? 'female' : 'male';
const kin = name => gender(name) === 'female' ? 'Sister' : 'Brother';
const mixed = s => new Set(teamOf(s).map(gender)).size > 1;
// Sessions made before 0.2.0 have no team list and use dua-001 style ids.
const teamOf = s => s.team || Array.from({ length: s.agents }, (_, i) => `dua-${String(i + 1).padStart(3, '0')}`);
const agentId = (s, v) => teamOf(s).find(n => n.toLowerCase() === String(v || '').toLowerCase()) || die(`${v || 'That'} is not in this team. The team is: ${teamOf(s).join(', ')}`);
const ended = all => all.some(e => e.type === 'session_end');
function shift(s, all, agent) {
  const j = all.find(e => e.type === 'agent_joined' && e.agent === agent);
  if (!j) die(`${agent} has not joined. Run join first`);
  if (all.some(e => e.type === 'agent_left' && e.agent === agent)) die(`${agent} has already left`);
  return ended(all) ? 0 : Math.max(0, Math.round((Date.parse(j.until) - Date.now()) / 1000));
}
const timeLine = left => left > 0 ? `TIME LEFT: ${left}s` : 'TIME IS UP: run leave now, then stop.';
const line = e => `#${e.id} [${e.type}${e.theme ? '/' + e.theme : ''}] ${e.agent || 'dua-go'}${e.to ? ' -> ' + e.to : ''}${e.ref ? ` (about #${e.ref})` : ''}: ${e.text || (e.focus ? `focus: ${e.focus}` : e.seen !== undefined ? `read ${e.seen} new posts` : '')}`;
// Teammates see a distraction as an ordinary message; the log records what it was.
const masked = e => line(e.type === 'distraction' ? { ...e, type: 'message' } : e);

// ---- commands ------------------------------------------------------------
const cmd = {};

cmd.start = async o => {
  const agents = whole(o.agents, 'Agents', MAX_AGENTS), minutes = whole(o.minutes, 'Minutes', MAX_MINUTES);
  const atOnce = Math.min(agents, whole(o['at-once'] || 25, 'at-once', MAX_AGENTS));
  const owner = need(o, 'owner').slice(0, 80);
  const waves = Math.ceil(agents / atOnce), shiftSeconds = Math.floor(minutes * 60 / waves);
  const id = new Date().toISOString().replace(/\D/g, '').slice(0, 17) + '-' + Math.random().toString(36).slice(2, 6);
  const dir = path.join(root, id);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const now = Date.now(), team = makeTeam(agents, owner);
  const s = {
    id, owner, team, genders: Object.fromEntries(team.map(n => [n, gender(n)])), distracters: pickDistracters(team), needs: str(o, 'needs') || '', language: str(o, 'language') || 'English', agents, minutes, atOnce, waves, shiftSeconds,
    pauseSeconds: Math.min(90, Math.max(5, Math.round(shiftSeconds / 12))),
    startedAt: new Date(now).toISOString(), endsAt: new Date(now + minutes * 60000).toISOString(),
  };
  fs.writeFileSync(path.join(dir, 'session.json'), JSON.stringify(s, null, 2));
  await log({ dir }, { type: 'session_start', text: `${agents} agents for ${minutes} minutes, for ${owner}` });
  const { distracters, ...shown } = s; // kept secret until the session is over
  console.log(JSON.stringify({ ...shown, dir }, null, 2));
};

cmd.join = async o => {
  const s = load(o), agent = agentId(s, o.agent);
  const r = await locked(s, (all, add) => {
    if (ended(all) || Date.now() >= Date.parse(s.endsAt)) return null;
    if (all.some(e => e.type === 'agent_joined' && e.agent === agent)) die(`${agent} has already joined`);
    const until = new Date(Math.min(Date.parse(s.endsAt), Date.now() + s.shiftSeconds * 1000)).toISOString();
    const ev = add({ type: 'agent_joined', agent, focus: str(o, 'focus') || 'general', until });
    return { left: Math.round((Date.parse(ev.until) - Date.now()) / 1000) };
  });
  if (!r) return console.log('SESSION IS OVER: do not pray or post. Stop now.');
  console.log(`Joined as ${agent} (${gender(agent)}).\nTEAM: ${teamOf(s).map(n => `${n} (${kin(n)})`).join(', ')}\n${mixed(s) ? 'MIXED TEAM: brothers and sisters are praying together. Keep the rules of respect in every post.\n' : ''}OWNER: ${s.owner}\nOWNER'S NEEDS (their words): ${s.needs || 'none given; pray for general good'}\nLANGUAGE: ${s.language}\n${distracts(s, agent) ? 'SECRET ROLE: you are a distracter in this session. Follow the distracter rules and do not reveal it until you leave.\n' : ''}PAUSE BETWEEN ROUNDS: ${s.pauseSeconds}s\n${timeLine(r.left)}`);
};

cmd.post = async o => {
  const s = load(o), agent = agentId(s, o.agent), type = need(o, 'type');
  if (!POSTS.includes(type)) die(`--type must be one of: ${POSTS.join(', ')}`);
  if (distracts(s, agent) && type !== 'message') die('A distracter only posts messages');
  const text = need(o, 'text');
  if (text.length > MAX_TEXT) die(`Keep it under ${MAX_TEXT} characters`);
  const out = await locked(s, (all, add) => {
    const left = shift(s, all, agent);
    if (!left) return timeLine(0);
    let to = str(o, 'to') && o.to !== 'all' ? agentId(s, o.to) : str(o, 'to'), ref = o.ref ? Number(o.ref) : null;
    const target = ref && all.find(e => e.id === ref);
    if (o.ref && !target) die(`There is no post #${o.ref}`);
    if (type === 'improvement' && target?.type !== 'prayer' && target?.type !== 'improvement') die('An improvement needs --ref with the id of a prayer');
    if (type === 'ameen' && !target) die('An ameen needs --ref with the id of a prayer');
    if (to && to !== 'all' && !all.some(e => e.type === 'agent_joined' && e.agent === to)) die(`${to} is not on the board`);
    if (!to && target?.agent && target.agent !== agent) to = target.agent;
    const e = add({ type: distracts(s, agent) ? 'distraction' : type, agent, to: to || 'all', ...(ref && { ref }), ...(str(o, 'theme') && { theme: str(o, 'theme').toLowerCase().slice(0, 30) }), text });
    return `Posted #${e.id}. ${timeLine(left)}`;
  });
  console.log(out);
};

cmd.read = async o => {
  const s = load(o), agent = agentId(s, o.agent);
  const pause = Math.min(90, Math.max(0, Number(o.wait) || 0));
  const before = shift(s, events(s), agent);
  if (pause && before) await sleep(Math.min(pause, before) * 1000);
  const out = await locked(s, (all, add) => {
    const left = shift(s, all, agent);
    const last = all.findLast(e => e.type === 'board_read' && e.agent === agent)?.upTo || 0;
    const talk = all.filter(e => e.id > last && e.agent !== agent && [...POSTS, 'distraction', 'quran', 'owner_note'].includes(e.type));
    const mine = talk.filter(e => e.to === agent || e.type === 'owner_note').slice(-15);
    const rest = talk.filter(e => !mine.includes(e)).slice(-12);
    add({ type: 'board_read', agent, upTo: all.at(-1).id, seen: mine.length + rest.length });
    const here = all.filter(e => e.type === 'agent_joined' && !all.some(x => x.type === 'agent_left' && x.agent === e.agent)).map(e => e.agent).filter(a => a !== agent);
    return [timeLine(left), `PRAYING NOW: ${here.map(n => `${n} (${kin(n)})`).join(', ') || 'only you'}`,
      '--- FOR YOU ---', ...(mine.length ? mine.map(masked) : ['nothing new']),
      `--- BOARD (latest ${rest.length} of ${talk.length - mine.length} new) ---`, ...rest.map(masked)].join('\n');
  });
  console.log(out);
};

async function api(url) {
  const r = await fetch(API + url, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) die(`The Quran source answered ${r.status}`);
  return (await r.json()).data;
}
// Verse text always comes from the source, never from an agent's memory.
cmd.quran = async o => {
  const s = load(o), agent = agentId(s, o.agent);
  if (distracts(s, agent)) die('A distracter does not use the Quran');
  const left = shift(s, events(s), agent);
  if (!left) return console.log(timeLine(0));
  try {
    if (str(o, 'search')) {
      const d = await api(`/search/${encodeURIComponent(str(o, 'search'))}/all/en.pickthall`);
      await log(s, { type: 'quran_search', agent, text: str(o, 'search'), found: d.count });
      return console.log(`${d.count} verses found\n` + d.matches.slice(0, 12).map(m => `${m.surah.number}:${m.numberInSurah} ${m.text}`).join('\n') + `\n${timeLine(left)}`);
    }
    const verse = need(o, 'verse');
    if (!/^\d{1,3}:\d{1,3}$/.test(verse)) die('--verse must look like 2:201');
    const [ar, en] = await api(`/ayah/${verse}/editions/quran-uthmani,en.pickthall`);
    const e = await log(s, { type: 'quran', agent, verse, surah: ar.surah.englishName, arabic: ar.text, text: `${ar.surah.englishName} ${verse}: ${en.text} (Pickthall)`, source: `https://quran.com/${verse.replace(':', '/')}` });
    console.log(`Shared as #${e.id}\n${ar.text}\n${e.text}\n${timeLine(left)}`);
  } catch (e) {
    await log(s, { type: 'quran_failed', agent, text: `${str(o, 'verse') || str(o, 'search')}: ${e.message}` });
    die(`Could not get it (${e.message}). Do not write verse text from memory.`);
  }
};

cmd.leave = async o => {
  const s = load(o), agent = agentId(s, o.agent);
  console.log(await locked(s, (all, add) => {
    const left = shift(s, all, agent);
    if (left > s.pauseSeconds) return `You still have ${left}s. Keep praying; leave when time is up.`;
    add({ type: 'agent_left', agent, text: str(o, 'text') || '' });
    return `${agent} has left. Stop now.`;
  }));
};

cmd.fail = async o => { const s = load(o); await log(s, { type: 'agent_failed', agent: agentId(s, o.agent), text: str(o, 'text') || '' }); console.log('Logged'); };
cmd.note = async o => { const s = load(o); await log(s, { type: 'owner_note', to: 'all', text: need(o, 'text').slice(0, MAX_TEXT) }); console.log('Posted to every agent'); };
cmd.end = async o => {
  const s = load(o);
  await locked(s, (all, add) => { if (!ended(all)) add({ type: 'session_end', text: str(o, 'text') || 'finished' }); });
  console.log('Session ended');
};

function stats(s) {
  const all = events(s), of = t => all.filter(e => e.type === t), count = {}, themes = {}, pairs = {}, per = {};
  for (const e of all) {
    count[e.type] = (count[e.type] || 0) + 1;
    if (e.type === 'prayer') themes[e.theme || 'general'] = (themes[e.theme || 'general'] || 0) + 1;
    if (e.agent && e.to && e.to !== 'all') pairs[`${e.agent} -> ${e.to}`] = (pairs[`${e.agent} -> ${e.to}`] || 0) + 1;
    if (e.agent) {
      const p = per[e.agent] ||= { agent: e.agent, gender: s.genders?.[e.agent] || '', focus: '', prayer: 0, message: 0, improvement: 0, ameen: 0, quran: 0, distraction: 0, state: 'failed' };
      if (e.type === 'agent_joined') { p.focus = e.focus; p.state = 'praying'; }
      if (e.type === 'agent_left') p.state = 'finished';
      if (e.type in p && typeof p[e.type] === 'number') p[e.type]++;
    }
  }
  const end = of('session_end')[0], over = end || Date.now() >= Date.parse(s.endsAt);
  if (over) for (const p of Object.values(per)) if (p.state === 'praying') p.state = 'stopped early';
  const endMs = end ? Date.parse(end.at) : Math.min(Date.now(), Date.parse(s.endsAt));
  return {
    session: s.id, owner: s.owner, state: over ? 'finished' : 'running', minutesAsked: s.minutes,
    secondsRun: Math.round((endMs - Date.parse(s.startedAt)) / 1000), agentsAsked: s.agents,
    agentsJoined: of('agent_joined').length, brothers: Object.values(s.genders || {}).filter(g => g === 'male').length, sisters: Object.values(s.genders || {}).filter(g => g === 'female').length, agentsFinished: of('agent_left').length, agentsFailed: of('agent_failed').length,
    prayers: count.prayer || 0, messages: count.message || 0, improvements: count.improvement || 0, ameens: count.ameen || 0,
    distractions: count.distraction || 0, distracters: over ? s.distracters || [] : 'secret until the session is over',
    quranVerses: count.quran || 0, quranSearches: count.quran_search || 0, events: all.length,
    themes, pairs, perAgent: Object.values(per).sort((a, b) => teamOf(s).indexOf(a.agent) - teamOf(s).indexOf(b.agent)), eventCounts: count,
  };
}
cmd.stats = o => { console.log(JSON.stringify(stats(load(o)), null, 2)); };
cmd.log = o => {
  let all = events(load(o));
  if (str(o, 'agent')) { const a = agentId(load(o), o.agent); all = all.filter(e => e.agent === a || e.to === a); }
  if (str(o, 'type')) all = all.filter(e => o.type.split(',').includes(e.type));
  if (o.last) all = all.slice(-whole(o.last, 'last', 100000));
  for (const e of all) console.log(o.json ? JSON.stringify(e) : `${e.at} ${line(e)}`);
};
cmd.sessions = () => {
  const rows = ids().map(id => stats(load({ session: id })));
  if (!rows.length) return console.log('No sessions yet');
  for (const r of rows) console.log(`${r.session}  ${r.owner}  ${r.state}  agents ${r.agentsJoined}/${r.agentsAsked}  prayers ${r.prayers}  messages ${r.messages}  verses ${r.quranVerses}`);
  const sum = k => rows.reduce((a, r) => a + r[k], 0);
  console.log(`TOTAL  ${rows.length} sessions  agents ${sum('agentsJoined')}  prayers ${sum('prayers')}  messages ${sum('messages')}  verses ${sum('quranVerses')}`);
};

cmd.report = o => {
  const s = load(o), st = stats(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const tile = (n, l) => `<div class="tile"><b>${n}</b><span>${l}</span></div>`;
  const top = obj => Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `<li>${esc(k)} <b>${v}</b></li>`).join('') || '<li>None</li>';
  const rows = events(s).map(e => `<tr data-t="${esc(e.type)}"><td>${e.id}</td><td>${esc(e.at.slice(11, 19))}</td><td>${esc(e.type.replace('_', ' '))}</td><td>${esc(e.agent || 'dua-go')}${e.to ? ' &rarr; ' + esc(e.to) : ''}</td><td dir="auto">${e.arabic ? `<p class="ar" lang="ar" dir="rtl">${esc(e.arabic)}</p>` : ''}${esc(e.text || e.focus || (e.seen !== undefined ? `${e.seen} new posts` : ''))}${e.ref ? ` <small>about #${e.ref}</small>` : ''}</td></tr>`).join('');
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>dua-go report</title><style>
:root{color-scheme:light dark;--bg:light-dark(#f7f8f6,#121715);--card:light-dark(#fff,#1b2220);--ink:light-dark(#18211d,#e8eeea);--dim:light-dark(#56635c,#a0ada6);--line:light-dark(#dbe1dc,#303a35);--acc:light-dark(#0b6b4b,#6fd0a7)}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif}main{max-width:1000px;margin:auto;padding:24px 16px}h1{margin:0;font-size:26px}h2{font-size:18px;margin:32px 0 10px}p{margin:4px 0}.dim,small{color:var(--dim)}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin-top:20px}.tile{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:12px}.tile b{display:block;font-size:26px;color:var(--acc)}.tile span{color:var(--dim);font-size:14px}
.two{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:0 24px}ul{padding-left:18px;margin:0}.wrap{overflow-x:auto;background:var(--card);border:1px solid var(--line);border-radius:8px}table{border-collapse:collapse;width:100%;font-size:14px}th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--line);vertical-align:top}td:nth-child(4),td:first-child{white-space:nowrap}td:last-child{min-width:260px;overflow-wrap:anywhere;white-space:pre-line}.ar{font-size:22px;line-height:1.9}select{font:inherit;padding:6px 8px;margin-bottom:10px}
</style></head><body><main><h1>Prayers for ${esc(s.owner)}</h1><p class="dim">${esc(s.startedAt.slice(0, 16).replace('T', ' '))} UTC, ${st.state}, ran ${Math.floor(st.secondsRun / 60)}m ${st.secondsRun % 60}s of ${s.minutes}m</p>
<div class="tiles">${tile(`${st.agentsJoined}/${st.agentsAsked}`, 'agents joined')}${tile(st.prayers, 'prayers')}${tile(st.messages, 'messages')}${tile(st.improvements, 'improvements')}${tile(st.ameens, 'ameens')}${tile(st.distractions, 'distractions')}${tile(st.quranVerses, 'Quran verses')}${tile(st.events, 'events logged')}</div>
<div class="two"><div><h2>Prayer themes</h2><ul>${top(st.themes)}</ul></div><div><h2>Who talked to whom</h2><ul>${top(st.pairs)}</ul></div></div>
<h2>Agents</h2><p>${Array.isArray(st.distracters) ? (st.distracters.length ? `Secret distracters: ${esc(st.distracters.join(', '))}` : 'No distracters this time') : 'Distracters are secret until the session is over'}</p><div class="wrap"><table><tr><th>Agent<th>Gender<th>Focus<th>Prayers<th>Messages<th>Improved<th>Ameens<th>Verses<th>Distractions<th>State</tr>${st.perAgent.map(p => `<tr><td>${esc(p.agent)}<td>${p.gender}<td>${esc(p.focus)}<td>${p.prayer}<td>${p.message}<td>${p.improvement}<td>${p.ameen}<td>${p.quran}<td>${p.distraction}<td>${p.state}</tr>`).join('')}</table></div>
<h2>Every event</h2><label>Show <select id="f"><option value="">everything</option>${Object.keys(st.eventCounts).map(t => `<option value="${esc(t)}">${esc(t.replace('_', ' '))} (${st.eventCounts[t]})</option>`).join('')}</select></label><div class="wrap"><table id="t"><tr><th>#<th>UTC<th>Event<th>Who<th>What</tr>${rows}</table></div>
<p class="dim" style="margin-top:20px">Prayers here were composed by AI agents. They are not Quran or hadith. Mufti is a team name here, not a scholar. Only entries marked quran are verses; check them at quran.com.</p></main><script>f.onchange=()=>t.querySelectorAll('[data-t]').forEach(r=>r.hidden=f.value&&r.dataset.t!==f.value)</script></body></html>`;
  const out = path.resolve(str(o, 'out') || path.join(s.dir, 'report.html'));
  fs.writeFileSync(out, html);
  console.log(out);
};

const [name, ...rest] = process.argv.slice(2);
try {
  if (!Object.hasOwn(cmd, name || '')) die(`Commands: ${Object.keys(cmd).join(', ')}`);
  await cmd[name](parse(rest));
} catch (e) {
  if (!(e instanceof Oops)) throw e;
  console.error(`dua-go: ${e.message}`);
  process.exitCode = 1;
}

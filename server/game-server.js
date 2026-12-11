/* MP 2026 실시간 서버
 *  - 정적 파일: client/ 와 maps/world.json
 *  - WebSocket(/ws): 접속, 위치 동기화(주변 사람만), 나라 채팅, 감정표현, 유랑민 등록
 *  - 상태는 data/state.json 에 주기적으로 저장 (재시작해도 이어짐)
 *
 *  실행:  cd server && npm install && npm start   →  http://localhost:8080
 *  환경변수: PORT(기본 8080), DATA_DIR(기본 ./data), ADMIN_KEY(관리자 화면 /admin 비밀번호. 없으면 관리자 화면 꺼짐)
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { World } = require('../client/rules.js');

const PORT = +process.env.PORT || 8080;
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const TICK_MS = 200;               // 위치 방송 주기 (초당 5번 · 화면은 부드럽게 이어 그림)
const VIEW_CAP = 60;               // 한 사람에게 보내는 주변 사람 최대 수 (가까운 순) — 150명이 하늘에 모여도 전송량 제한
const AOI_X = 44 * 32, AOI_Y = 30 * 32; // 땅에서 '주변'으로 보는 범위 (px)
const MAX_SPEED = 32 / 0.11 * 1.6 * 1.5 * 1.2; // 허용 최대 속도(px/s) = 보통 걸음 × 순풍 1.6 × 우리 바닥 1.5 × 여유 1.2 (빨리 걷기 Shift 는 테스트 모드·관리자만)
const CHAT_MAX = 120, CHAT_KEEP = 60;
const EMOTES = ['안녕!', '거래 구함!', '동맹 할래?', 'ㅋㅋㅋ', '!', '?', '도와줘!', '고마워'];
const BANNED = ['시발', '씨발', 'ㅅㅂ', '병신', 'ㅂㅅ', '좆', '개새', '미친놈', '꺼져'];
const TEAM_MAX = 60;
const ENV_TEST_MODE = process.env.TEST_MODE !== '0'; // 기본값. 관리자 화면에서 바꾸면 그 값이 우선
const ADMIN_KEY = process.env.ADMIN_KEY || '';
const BOOT_AT = Date.now();

// ------------------------------------------------------------ 정적 파일
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
const STATIC = {
  '/': path.join(ROOT, 'client', 'index.html'),
  '/index.html': path.join(ROOT, 'client', 'index.html'),
  '/game.js': path.join(ROOT, 'client', 'game.js'),
  '/rules.js': path.join(ROOT, 'client', 'rules.js'),
  '/texts.js': path.join(ROOT, 'client', 'texts.js'),
  '/magicfx.js': path.join(ROOT, 'client', 'magicfx.js'),
  '/nbld_art.js': path.join(ROOT, 'client', 'nbld_art.js'),
  '/mobart.js': path.join(ROOT, 'client', 'mobart.js'),
  '/admin': path.join(ROOT, 'client', 'admin.html'),
  '/preview': path.join(ROOT, 'client', 'preview.html'),
  '/palette': path.join(ROOT, 'client', 'palette.html'),
  '/fxlab': path.join(ROOT, 'client', 'fxlab.html'),
  '/skilltree': path.join(ROOT, 'client', 'skilltree.html'),
  '/favicon.ico': path.join(ROOT, 'client', 'favicon.ico'),
  '/world.json': path.join(ROOT, 'maps', 'world.json'),
};
const ASSET_DIR = path.join(ROOT, 'client', 'assets');
let worldPublic = null; // 균열 정보(rift)를 뺀 지도: 참가자에게는 이것만 보낸다
const zlib = require('zlib');
const gzCache = new Map(); // 압축해 둔 파일 (ETag별)
function publicWorld() {
  if (worldPublic) return worldPublic;
  const w = JSON.parse(fs.readFileSync(STATIC['/world.json'], 'utf8'));
  for (const t of w.territories) { delete t.rift; delete t.riftEpicenter; }
  delete w.riftSchedule; delete w.riftNote;
  worldPublic = Buffer.from(JSON.stringify(w));
  return worldPublic;
}

// ---- 학교 구글 계정 로그인 (GOOGLE_CLIENT_ID 를 넣으면 켜짐): @kbs.hs.kr 계정 하나 = 게임 계정 하나
const GOOGLE_ID = (process.env.GOOGLE_CLIENT_ID || '').trim(), LOGIN_DOMAIN = (process.env.LOGIN_DOMAIN || 'kbs.hs.kr').trim().toLowerCase();
const loginFails = new Map();
function googleLogin(req, res) {
  const out = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
  if (!GOOGLE_ID) return out(404, { ok: false, err: '구글 로그인이 꺼져 있어요' });
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim(), g = loginFails.get(ip) || { n: 0, t: Date.now() };
  if (Date.now() - g.t > 60e3) { g.n = 0; g.t = Date.now(); } if (++g.n > 30) return out(429, { ok: false, err: '잠시 뒤에 다시 해 주세요' }); loginFails.set(ip, g);
  let body = ''; req.on('data', (c) => { body += c; if (body.length > 8192) req.destroy(); });
  req.on('end', async () => {
    let cred = ''; try { cred = String(JSON.parse(body).credential || ''); } catch (e) { return out(400, { ok: false, err: '잘못된 요청' }); }
    if (!cred || cred.length > 4096) return out(400, { ok: false, err: '잘못된 요청' });
    let info; try { const r = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(cred)); info = await r.json(); if (!r.ok) throw new Error(info.error_description || 'invalid'); }
    catch (e) { return out(401, { ok: false, err: '구글 로그인 확인에 실패했어요. 다시 해 주세요' }); }
    const email = String(info.email || '').toLowerCase();
    if (info.aud !== GOOGLE_ID || !['accounts.google.com', 'https://accounts.google.com'].includes(info.iss) || String(info.email_verified) !== 'true' || +info.exp * 1000 < Date.now()) return out(401, { ok: false, err: '구글 로그인 확인에 실패했어요' });
    if (!email.endsWith('@' + LOGIN_DOMAIN) || (info.hd && String(info.hd).toLowerCase() !== LOGIN_DOMAIN)) return out(403, { ok: false, err: `학교 계정(@${LOGIN_DOMAIN})으로만 들어올 수 있어요` });
    state.emails = state.emails || {};
    let token = state.emails[email]; if (!token || !state.accounts[token]) { token = crypto.randomBytes(16).toString('hex'); state.accounts[token] = { x: null, y: null, scene: 'ground', room: null }; state.emails[email] = token; }
    const acc = state.accounts[token]; acc.email = email; acc.realName = String(info.name || '').slice(0, 40); dirty = true;
    console.log('[로그인] 학교 계정 로그인'); out(200, { ok: true, token });
  });
}
// ---- 학생 명단 로그인: 학번 + 이름 → 학교 메일로 6자리 입장 코드 (Brevo) → 코드 넣으면 그 학생 계정 하나
const BREVO_KEY = (process.env.BREVO_API_KEY || '').trim(), MAIL_FROM = (process.env.MAIL_FROM || '').trim(), MAIL_NAME = (process.env.MAIL_NAME || 'MP 2026').trim();
const mailOn = () => !!(BREVO_KEY && MAIL_FROM);
const rosterOn = () => !!(state.settings && state.settings.rosterLogin);
const codeHash = (sid, code) => crypto.createHash('sha256').update(sid + ':' + code).digest('hex');
const maskMail = (e) => { const [a, d] = String(e || '').split('@'); return a ? (a.length <= 2 ? a[0] + '*' : a.slice(0, 2) + '*'.repeat(Math.min(6, a.length - 2))) + '@' + d : ''; };
async function sendMail(to, subject, html) {
  if (!mailOn()) return { ok: false, err: '메일 설정이 없어요 (BREVO_API_KEY, MAIL_FROM)' };
  try {
    const r = await fetch('https://api.brevo.com/v3/smtp/email', { method: 'POST', headers: { 'api-key': BREVO_KEY, 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ sender: { email: MAIL_FROM, name: MAIL_NAME }, to: [{ email: to }], subject, htmlContent: html }) });
    if (!r.ok) { const t = await r.text(); console.error('[메일] 보내기 실패', r.status, t.slice(0, 200)); return { ok: false, err: '메일을 보내지 못했어요 (' + r.status + ')' }; }
    return { ok: true };
  } catch (e) { console.error('[메일] 오류', e.message); return { ok: false, err: '메일 서버에 연결하지 못했어요' }; }
}
function newCode(r) { const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0'); r.code = { h: codeHash(r.sid, code), exp: Date.now() + 10 * 60e3, tries: 0 }; dirty = true; return code; }
const codeMail = (r, code) => sendMail(r.email, `[MP 2026] 입장 코드 ${code}`, `<div style="font-family:sans-serif;max-width:420px;margin:auto;padding:24px;border:3px solid #2b2340;border-radius:8px"><h2 style="margin:0 0 8px;color:#6b4fb3">MP 2026 입장 코드</h2><p>${r.name} 학생, 아래 코드를 게임 화면에 넣어 주세요.</p><p style="font-size:34px;font-weight:700;letter-spacing:8px;background:#f1ecff;padding:12px;text-align:center">${code}</p><p style="color:#666;font-size:13px">10분 동안만 쓸 수 있어요. 내가 요청하지 않았다면 이 메일은 무시하세요.</p></div>`);
function rosterKick(r, reason) { for (const o of online.values()) if (r.token && o.token === r.token) { send(o.ws, { t: 'needLogin', mode: 'roster', banned: !!r.banned, text: reason }); setTimeout(() => o.ws.close(4002, 'login'), 200); } }
function rosterAuth(kind, req, res) {
  const out = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
  if (!rosterOn()) return out(404, { ok: false, err: '명단 로그인이 꺼져 있어요' });
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim(), g = loginFails.get(ip) || { n: 0, t: Date.now() };
  if (Date.now() - g.t > 60e3) { g.n = 0; g.t = Date.now(); } if (++g.n > 40) return out(429, { ok: false, err: '잠시 뒤에 다시 해 주세요' }); loginFails.set(ip, g);
  let body = ''; req.on('data', (c) => { body += c; if (body.length > 4096) req.destroy(); });
  req.on('end', async () => {
    let m; try { m = JSON.parse(body); } catch (e) { return out(400, { ok: false, err: '잘못된 요청' }); }
    const teacher = m.role === 'teacher', email = String(m.email || '').trim().toLowerCase();
    const sid = teacher ? 't:' + email : String(m.sid || '').trim(), r = (state.roster || {})[sid];
    if (teacher) { // 선생님: 학교 메일 (관리자가 넣은 선생님 명단에 있어야). 학생 메일이면 학생으로 들어오게
      if (!r || r.role !== 'teacher') { const st = Object.values(state.roster || {}).find((q) => q.role !== 'teacher' && q.email === email); return out(404, { ok: false, err: st ? '학생 메일이에요. 위에서 \'학생\'을 골라 학번·이름으로 들어와 주세요' : '선생님 명단에 없는 메일이에요. 관리자 선생님께 말해 주세요' }); }
    } else if (!r || r.role === 'teacher' || normName(r.name) !== normName(m.name)) return out(404, { ok: false, err: '명단에 없는 학번·이름이에요. 다시 확인하거나 선생님께 말해 주세요' });
    if (r.banned) return out(403, { ok: false, err: '이 계정은 쓸 수 없어요. 선생님께 말해 주세요' });
    if (kind === 'start') {
      if (!mailOn()) return out(200, { ok: true, noMail: true });
      if (!r.email) return out(200, { ok: true, noMail: true, err: '명단에 메일이 없어요' });
      r.sends = (r.sends || []).filter((t) => Date.now() - t < 3600e3);
      if (r.sends.length && Date.now() - r.sends[r.sends.length - 1] < 60e3) return out(429, { ok: false, err: '코드는 1분에 한 번만 보낼 수 있어요. 메일함(스팸함도)을 확인해 주세요' });
      if (r.sends.length >= 6) return out(429, { ok: false, err: '코드를 너무 많이 받았어요. 선생님께 말해 주세요' });
      const code = newCode(r), sent = await codeMail(r, code); if (!sent.ok) return out(502, { ok: false, err: sent.err + ' · 선생님께 코드를 받아 주세요' });
      r.sends.push(Date.now()); dirty = true; return out(200, { ok: true, masked: maskMail(r.email) });
    }
    // verify
    const C = r.code; if (!C || Date.now() > C.exp) return out(400, { ok: false, err: '코드가 없거나 시간이 지났어요. 다시 받아 주세요' });
    if (++C.tries > 5) { r.code = null; dirty = true; return out(400, { ok: false, err: '여러 번 틀려서 코드가 막혔어요. 다시 받아 주세요' }); }
    if (codeHash(sid, String(m.code || '').replace(/\D/g, '')) !== C.h) { dirty = true; return out(400, { ok: false, err: `코드가 달라요 (남은 기회 ${5 - C.tries}번)` }); }
    r.code = null; r.lv = r.lv || 1;
    let token = r.token; if (!token || !state.accounts[token]) { token = crypto.randomBytes(16).toString('hex'); state.accounts[token] = { x: null, y: null, scene: 'ground', room: null }; r.token = token; }
    const acc = state.accounts[token]; acc.sid = sid; acc.realName = r.name; acc.teacher = r.role === 'teacher'; if (r.email) acc.email = r.email; r.last = Date.now(); dirty = true;
    console.log('[로그인] 명단 로그인'); out(200, { ok: true, token, lv: r.lv });
  });
}
const BUILD_ID = (process.env.RENDER_GIT_COMMIT || '').slice(0, 10) || Date.now().toString(36); // 배포마다 바뀜 → 그림 주소 ?v= (옛 그림 캐시와 새 코드가 섞이지 않게)
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/config.js') {
    res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-store' });
    return res.end('window.MP_ONLINE = true;' + `window.MP_BUILD = ${JSON.stringify(BUILD_ID)};` + (rosterOn() ? 'window.MP_ROSTER = true;' : '') + (GOOGLE_ID && !rosterOn() ? `window.MP_GOOGLE = ${JSON.stringify({ client: GOOGLE_ID, domain: LOGIN_DOMAIN })};` : ''));
  }
  if (url.pathname === '/auth/google' && req.method === 'POST') return googleLogin(req, res);
  if ((url.pathname === '/auth/start' || url.pathname === '/auth/verify') && req.method === 'POST') return rosterAuth(url.pathname.slice(6), req, res);
  if (url.pathname === '/admin/api') return adminHttp(req, res);
  if (url.pathname.startsWith('/puzzle-img/')) return puzzleImage(url.pathname.slice(12), res);
  if (url.pathname.startsWith('/bgm/')) return bgmFile(url.pathname.slice(5), res);
  if (url.pathname === '/health') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ ok: true, players: online.size })); }
  let file = STATIC[url.pathname];
  if (!file && url.pathname.startsWith('/assets/')) {
    const f = path.normalize(path.join(ASSET_DIR, decodeURIComponent(url.pathname.slice(8))));
    if (f.startsWith(ASSET_DIR + path.sep) && (/\.(png|jpg|json|woff2)$/.test(f) || (/\.js$/.test(f) && f.includes(path.sep + "pixelfx" + path.sep))) && fs.existsSync(f)) file = f;
  }
  if (!file) { res.writeHead(404); return res.end('not found'); }
  try {
    // 브라우저 캐시: 그림·글꼴은 받아 둔 것을 바로 쓰고 뒤에서 몰래 확인, 나머지는 바뀌었는지만 물어본다(304)
    const st = fs.statSync(file);
    const isWorld = url.pathname === '/world.json', isAsset = url.pathname.startsWith('/assets/');
    const etag = `"${isWorld ? 'w' : ''}${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
    const cache = isAsset ? 'public, max-age=600, stale-while-revalidate=604800' : 'no-cache';
    if (String(req.headers['if-none-match'] || '').replace(/^W\//, '') === etag) { res.writeHead(304, { ETag: etag, 'Cache-Control': cache }); return res.end(); }
    let body = isWorld ? publicWorld() : fs.readFileSync(file);
    const type = url.pathname === '/admin' || url.pathname === '/preview' || url.pathname === '/palette' || url.pathname === '/fxlab' || url.pathname === '/skilltree' ? MIME['.html'] : MIME[path.extname(file)] || 'application/octet-stream';
    const head = { 'Content-Type': type, 'Cache-Control': cache, ETag: etag, Vary: 'Accept-Encoding' };
    // 글자 파일(지도·코드·화면)은 gzip으로 줄여 보냄 (그림·글꼴은 이미 압축돼 있음)
    if (/json|javascript|html|css|svg/.test(type) && /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) {
      let z = gzCache.get(etag + file); if (!z) { z = zlib.gzipSync(body, { level: 9 }); gzCache.set(etag + file, z); }
      body = z; head['Content-Encoding'] = 'gzip';
    }
    res.writeHead(200, head);
    res.end(body);
  } catch (e) { res.writeHead(500); res.end('error'); }
});

// ------------------------------------------------------------ 상태
// accounts: 토큰별 영구 기록 / online: 지금 접속한 소켓
const { store } = global.__MP_BOOT || {};
const state = (global.__MP_BOOT && global.__MP_BOOT.initial) || { accounts: {}, chats: {}, wander: [] };
// ------------------------------------------------------------ 게임 세계 (나라·영토·전투)
const MAP = JSON.parse(fs.readFileSync(STATIC['/world.json'], 'utf8'));
const TERR = new Uint16Array(Buffer.from(MAP.territory_u16le_b64, 'base64').buffer.slice(0));
const ZONE = MAP.zone_u8_b64 ? Buffer.from(MAP.zone_u8_b64, 'base64') : null; // 12/8 세 영역: 1 중립 · 2 나라 · 3~5 몬스터
const zoneAt = (tx, ty) => (!ZONE ? 2 : tx < 0 || ty < 0 || tx >= MAP.width || ty >= MAP.height ? 0 : ZONE[ty * MAP.width + tx]);
const zoneAtPx = (x, y) => zoneAt(Math.floor(x / 32), Math.floor(y / 32));
const zoneOf = (s) => (!s || s.scene !== 'ground' || s.x == null ? 1 : zoneAtPx(s.x, s.y)); // 하늘도 중립
const SPAWNS = ((MAP.zoneInfo || {}).spawns || []).map(([x, y]) => ({ x: x * 32 + 16, y: y * 32 + 16, scene: 'ground', room: null }));
const spawnPos = (token) => (SPAWNS.length ? SPAWNS[[...String(token || '')].reduce((a, c) => a + c.charCodeAt(0), 0) % SPAWNS.length] : { x: 20 * 32, y: 20 * 32, scene: 'ground', room: null }); // 유랑민·나라 없는 사람: 중립 출발 자리
const NO_BUILD = '중립 영역 = 설치 ✋ (구덩이·묘목·건물 ➔ 나라·몬스터 땅에서)'; // 중립: 채집 ✅ · 설치 ✋ (12/10 선생님)
const terrAtPx = (x, y) => { const tx = Math.floor(x / 32), ty = Math.floor(y / 32); if (tx < 0 || ty < 0 || tx >= MAP.width || ty >= MAP.height) return -1; const v = TERR[ty * MAP.width + tx]; return v === 65535 ? -1 : v; };
const world = new World(MAP, state.world || null);
if (state.world && state.mapVersion !== MAP.version) { // 지도가 바뀌면 (영토 번호가 달라짐) 나라·땅 기록만 새로 · 계정·가방·돈은 그대로 (바꾸기 전 상태는 백업)
  console.log(`[지도] 버전 ${state.mapVersion || 1} → ${MAP.version}: 나라·땅 기록을 새로 시작해요 (백업: before-map-v${MAP.version})`);
  if (store && store.backup) store.backup(JSON.parse(JSON.stringify(state)), 'before-map-v' + MAP.version + '-' + Date.now()).catch((e) => console.error('[지도] 백업 실패', e.message));
  world.s = require('../client/rules.js').emptyState(); state.world = world.s; state.terrLog = []; state.landDaily = {}; state.natNames = {};
  for (const a of Object.values(state.accounts || {})) if (a) { a.pending = null; a.carry = null; }
}
state.mapVersion = MAP.version;
world.s.battles = []; // 옛 영역전(선전포고) 기록은 더 이상 안 씀
const MPRules = require('../client/rules.js');
const { sameAnswer, NUM, treeKind, storageSpot, mineSpot, T: TT, BUILD_BY, normItems, tileItem, CROPS, FISH, weatherOf, TOOLS } = MPRules;
// ---- 칸 가방 (12/8 대개편): acc.inv = { s: 가방 18칸, h: 도구칸 6칸, hand: 든 칸 0~6 } · 예전 acc.bag(개수)·acc.tools(있음)는 처음 접속 때 옮김
const HOLD_STRICT = true; // true: 도구는 손에 들어야 씀 (R = 손에 든 것 쓰기) · false: 가방 어디에 있어도 씀
const INV_OK = new WeakSet(); // 이번 실행에서 모양을 이미 맞춘 가방
function ensureInv(acc) {
  if (acc.inv && INV_OK.has(acc.inv)) return acc.inv;
  acc.inv = acc.inv ? MPRules.normInv(acc.inv) : MPRules.invFromOld(acc.bag, acc.tools); INV_OK.add(acc.inv);
  delete acc.bag; delete acc.tools; return acc.inv;
}
const toolKinds = (inv) => { const o = {}; for (const q of [...inv.h, ...inv.s]) if (q && MPRules.isTool(q.id)) o[MPRules.TOOL_ITEMS[q.id].tool] = 1; return o; }; // 예전 화면용: 가진 도구 종류
function toolSlot(s, k) { const inv = ensureInv(s.acc); const held = MPRules.heldTool(inv, k); if (held || HOLD_STRICT) return held; return [...inv.h, ...inv.s].find((q) => q && MPRules.isTool(q.id) && MPRules.TOOL_ITEMS[q.id].tool === k) || null; }
const needTool = (s, k) => !!toolSlot(s, k);
function invMsg(acc) { const inv = ensureInv(acc); return { t: 'bag', bag: MPRules.invCounts(inv), inv, tools: toolKinds(inv) }; }
function sendInv(s) { if (!s || !s.ws) return; send(s.ws, invMsg(s.acc)); const hq = MPRules.heldSlot(ensureInv(s.acc)), h = hq ? hq.id : null; if (s.id != null && h !== s.heldSent && online.get(s.id) === s) sendMeta(s); } // 손에 든 게 바뀌면 다른 사람 화면에도
// 도구 쓰기: 성공한 작업 1번 = 내구도 1. 0이 되면 부서져 사라짐 (관리자 계정은 안 닳음)
function wearTool(s, k) {
  if (s.acc.admin) return; const q = toolSlot(s, k); if (!q || MPRules.TOOL_ITEMS[q.id].inf) return; q.dur = (q.dur ?? 1) - 1; dirty = true;
  if (q.dur <= 0) { const inv = s.acc.inv; for (const arr of [inv.h, inv.s]) { const i = arr.indexOf(q); if (i >= 0) arr[i] = null; } send(s.ws, { t: 'ok', text: `💥 ${MPRules.TOOL_ITEMS[q.id].name}이(가) 부서졌어요` }); }
  sendInv(s);
}
// ---- 상자 창 (보자기·상자·쓰레기통 공통): 왼쪽 = 상자 칸, 오른쪽 = 내 가방. 서버가 한 번에 옮김
// id: 'L숫자' = 땅에 떨어진 보자기 (나중에 'C숫자' = 상자)
function boxGet(id) {
  id = String(id || ''); if (id[0] === 'L') { const L = LOOT.get(+id.slice(1)); return L && L.k === 'bundle' ? { id, kind: 'bundle', name: `${L.who || ''} 보자기`, slots: L.slots, x: L.x, y: L.y, scene: 'ground', L } : null; }
  return null;
}
const boxNear = (s, B) => B && s.scene === B.scene && s.x != null && Math.hypot(B.x - s.x, B.y - s.y) < 80 && !((s.deadUntil || 0) > now());
function boxSend(B) { // 이 상자를 열어 둔 모두에게 새 모습
  const empty = !B.slots.some(Boolean);
  for (const o of online.values()) if (o.box === B.id) send(o.ws, empty && B.kind === 'bundle' ? { t: 'boxClose', id: B.id } : { t: 'box', id: B.id, kind: B.kind, name: B.name, slots: B.slots });
  if (B.kind === 'bundle') { if (empty) { LOOT.delete(B.L.id); for (const o of online.values()) { if (o.box === B.id) o.box = null; if (o.scene === 'ground') send(o.ws, { t: 'lootGone', id: B.L.id }); } } else { const msg = JSON.stringify({ t: 'loot', l: B.L }); for (const o of online.values()) if (o.scene === 'ground' && o.ws.readyState === 1) o.ws.send(msg); } }
  dirty = true;
}
// 한 칸을 다른 칸 묶음으로 옮기기 (도구는 내구도째). 못 옮긴 건 원래 칸에 남김
function slotTo(arr, i, dstArrs, n) { const q = arr[i]; if (!q) return 0; n = n == null ? q.n : Math.max(1, Math.min(q.n, n | 0)); const left = MPRules.slotsAdd(dstArrs, q.id, n, q.dur), moved = n - left; q.n -= moved; if (q.n <= 0) arr[i] = null; return moved; }
// 땅에 떨어진 물건 (1시간 뒤 사라짐 · 아무나 주움). bundle = 보자기 (여러 칸)
function dropLoot(x, y, item, scene) {
  if (scene && scene !== 'ground') return null; const id = ++lootSeq;
  const L = Object.assign({ id, x, y, exp: now() + NUM.dropMin * 60e3 }, item); LOOT.set(id, L);
  const msg = JSON.stringify({ t: 'loot', l: L }); for (const o of online.values()) if (o.scene === 'ground' && o.ws.readyState === 1) o.ws.send(msg); return L;
}
// 내 가방에 넣기: 넘치면 발밑에 떨어뜨림. 넣은 개수를 돌려줌
function give(s, id, n, dur) {
  const left = MPRules.invAdd(ensureInv(s.acc), id, n, dur); dirty = true;
  if (left > 0) { if (s.scene === 'ground' && s.x != null) { let r = left, k = 0; while (r > 0) { const c = Math.min(r, MPRules.stackMax(id)); dropLoot(s.x + (k % 3 - 1) * 20, s.y + 18 + Math.floor(k / 3) * 14, { k: id, n: c, dur }, 'ground'); r -= c; k++; } }
    send(s.ws, { t: 'err', text: `가방이 꽉 찼어요 · ${left}개는 ${s.scene === 'ground' ? '발밑에 떨어졌어요' : '넣지 못했어요'}` }); }
  sendInv(s); return n - left;
}
const takeItems = (s, need) => MPRules.invTakeMany(ensureInv(s.acc), need); // 모자라면 아무것도 안 빼고 false
const jobOf = (s) => (s && s.acc && MPRules.jobKey(s.acc.job)) || null; // 직업 (예전 이름이면 새 이름으로)
const jobSt = (s) => MPRules.jobStage(s && s.acc);
const JOB_TOOL_OF = (j) => MPRules.JOBS[j] && MPRules.JOBS[j].tool;
function jobToolTake(acc) { const inv = ensureInv(acc); let n = 0; for (const arr of [inv.h, inv.s]) for (let i = 0; i < arr.length; i++) if (arr[i] && MPRules.isBound(arr[i].id)) { arr[i] = null; n++; } return n; }
const jobRoom = (acc) => { const inv = ensureInv(acc); return [...inv.h, ...inv.s].some((q) => !q || MPRules.isBound(q.id)); }; // 직업 도구 넣을 칸 (바꿀 때는 예전 도구 자리)
function jobToolGive(acc) { // 직업 도구가 없으면 줌: 빈 도구칸 → 가방 빈칸 (꽉 찼으면 못 줌 → 다음 접속 때 다시)
  const j = MPRules.jobKey(acc.job), id = JOB_TOOL_OF(j); if (!id) return false; const inv = ensureInv(acc);
  if ([...inv.h, ...inv.s].some((q) => q && q.id === id)) return false;
  for (const arr of [inv.h, inv.s]) { const i = arr.findIndex((q) => !q); if (i >= 0) { arr[i] = { id, n: 1, dur: 1 }; return true; } }
  return false;
}
function jobFix(acc) { // 예전 직업 이름 → 새 이름 · 단계 · 칭호 정리 (접속할 때)
  if (acc.job && !MPRules.JOBS[acc.job]) { acc.job = MPRules.OLD_JOB[acc.job] || null; dirty = true; }
  if (!acc.job) { if (acc.jobStage || acc.title) { acc.jobStage = 0; acc.title = null; dirty = true; } return; }
  if (!(acc.jobStage >= 1)) { acc.jobStage = 1; dirty = true; }
  if (!acc.title || !MPRules.jobTitles(acc).includes(acc.title)) { acc.title = MPRules.JOBS[acc.job].stage[acc.jobStage - 1]; dirty = true; }
}
// 우리 나라 각성3 효과 (같은 효과는 겹치지 않음 · docs/JOBS.md 4장): 대마법사 = 모두 마나 −30% · 명궁 = 모두 이동 +5% · 대연금술사 = 모두 물약 효과 +15%
const NATB_C = new Map();
function natBuff(nid) { if (!nid) return {}; const c = NATB_C.get(nid); if (c && now() - c.at < 10000) return c.b; const N = world.nation(nid), b = {};
  if (N) for (const tok of N.members || []) { const a = state.accounts[tok]; if (!a || MPRules.jobStage(a) < 3) continue; const j = MPRules.jobKey(a.job); if (j === 'mage') b.mp3 = 1; if (j === 'archer') b.spd3 = 1; if (j === 'alchemist') b.pot3 = 1; }
  NATB_C.set(nid, { at: now(), b }); return b; }
const natBOf = (s) => { const n = s && world.nationOfPlayer(s.token); return n ? natBuff(n.id) : {}; };
function natBSend(nid) { NATB_C.delete(nid); const N = world.nation(nid); if (!N) return; const b = natBuff(nid); for (const o of online.values()) if ((N.members || []).includes(o.token)) send(o.ws, { t: 'natB', b }); }
function jobSet(token, acc, job, stage, text, opt = {}) { // 직업·단계 정하기: 도구 바꾸기 · 단계 칭호 · 서버 최초 각성3
  const prev = MPRules.jobKey(acc.job); if (prev !== job) jobToolTake(acc);
  acc.job = job || null; acc.jobStage = job ? stage : 0; acc.title = job ? MPRules.JOBS[job].stage[stage - 1] : null;
  let first = '';
  if (job && stage >= 3 && opt.first !== false) { state.jobFirst = state.jobFirst || {}; if (!state.jobFirst[job]) { state.jobFirst[job] = { name: acc.name, at: Date.now() }; acc.firsts = [...new Set([...(acc.firsts || []), job])]; first = MPRules.jobFirstTitle(job); } }
  if (job) jobToolGive(acc); dirty = true;
  const o = [...online.values()].find((x) => x.token === token);
  if (o) { send(o.ws, jobMsg(acc, text)); sendInv(o); sendMeta(o); }
  { const n = world.nationOfPlayer(token); if (n) natBSend(n.id); } // 나라 효과 다시 계산
  if (first) { const msg = JSON.stringify({ t: 'ok', text: `🏆 ${acc.name}님이 서버 최초 ${MPRules.JOBS[job].stage[2]}! 칭호 「${first}」` }); for (const x of online.values()) if (x.ws.readyState === 1) x.ws.send(msg); }
  return first;
}
const jobMsg = (acc, text) => ({ t: 'job', job: acc.job || null, stage: MPRules.jobStage(acc), title: acc.title || null, titles: MPRules.jobTitles(acc), text: text || '' });
// ---- 실시간 전투 (땅 어디서나 · 같은 나라·동맹은 못 때림 · 쓰러지면 10초 뒤 수도에서 부활 + 물고기 일부 떨어뜨림)
const weaponOf = (s) => { const a = s.acc, hq = MPRules.heldSlot(ensureInv(a)), JT = hq && MPRules.TOOL_ITEMS[hq.id]; if (JT && JT.w) return JT.w; return a.weapon && a.weapons && a.weapons[a.weapon] ? a.weapon : 'fist'; }; // 무기는 직접 사야 함 (직업은 관리자가 주고 효과만) · 안 샀으면 맨주먹
const LOOT = new Map(); let lootSeq = 0;
const BIT_AT = new Map(), ROCK_AT = new Map(); // 바닥 재료 주운 칸 · 캔 산 칸 → 시각 (10분·3분 뒤 다시, 메모리만)
setInterval(() => { const t = Date.now(); for (const [i, v] of BIT_AT) if (!MPRules.bitGone(v, t)) BIT_AT.delete(i); for (const [i, v] of ROCK_AT) if (t - v >= MPRules.MINE_REST) ROCK_AT.delete(i); }, 60e3).unref();
function canHurt(a, b) {
  if (!a || !b || a === b || b.x == null || jailed(b.acc)) return false;
  if (a.scene === 'dungeon' || b.scene === 'dungeon') { // 던전 안: 같은 던전끼리 · 노란 구역 안은 싸움 없음
    if (a.scene !== b.scene || a.room !== b.room) return false; const D = DGI.get(dgTid(a.room)); if (!D || MPRules.dgYellow(D.M, a.x, a.y) || MPRules.dgYellow(D.M, b.x, b.y)) return false;
  } else if (a.scene !== 'ground' || b.scene !== 'ground') return false;
  if ((b.deadUntil || 0) > now() || (b.invUntil || 0) > now()) return false;
  if (a.scene === 'ground' && (zoneOf(a) === 1 || zoneOf(b) === 1)) return false; // 중립 지역: 싸움 없음
  const na = world.nationOfPlayer(a.token), nb = world.nationOfPlayer(b.token);
  if (!na) return false; if (nb && (nb.id === na.id || world.allyOf(na.id).includes(nb.id))) return false;
  return true;
}
function areaSend(s, msg) { const str = JSON.stringify(msg); for (const o of online.values()) if ((o === s || o.known.has(s.id) || (o.scene === s.scene && ((s.scene !== 'inside' && s.scene !== 'dungeon') || o.room === s.room) && o.x != null && Math.hypot(o.x - s.x, o.y - s.y) < 900)) && o.ws.readyState === 1) o.ws.send(str); }
const atkMul = (s) => (s.scene === 'dungeon' ? turAtk(s) : 1) * MPRules.enhMul(s.acc.enh) * ((s.acc.buff && s.acc.buff.power > now()) ? ((s.acc.buffMul || {}).power || MPRules.POTIONS.p_power.mul) : 1); // 대장간 강화 × 힘 물약 (연금술사·대연금술사면 더 셈)
function hurt(att, t, dmg, crit, howO) {
  if (t.scene === 'dungeon') dmg = Math.max(1, Math.round(dmg * turDef(t))); // 응원 깃발: 받는 피해 −10%
  t.acc.hp = Math.max(0, (t.acc.hp ?? NUM.pvp.hp) - dmg); t.lastHurt = now(); dirty = true;
  if (t.acc.hp > 0) return { id: t.id, dmg, hp: t.acc.hp, crit };
  // 쓰러짐: 훔친 것은 원래 나라로, 내 가방 물고기 30%를 그 자리에 떨어뜨림
  t.deadUntil = now() + NUM.pvp.respawnSec * 1000; t.acc.hp = 0; stat(t.acc, 'deaths');
  const inDg = t.scene === 'dungeon' && DGI.get(dgTid(t.room)); // 던전에서 쓰러지면: 수식 조각만 떨어뜨림 · 10분 동안 그 던전 ✋
  const dgN = inDg ? (t.fbag || []).length : 0, hadCarry = !!t.acc.carry; let coinLost = 0, where = '수식 던전', lostBag = false; // 12/10 죽는 창: 어디서 · 무엇을 잃었는지 다 알려 줌
  if (inDg) { dgReturnBoard(inDg, t); dgDrop(inDg, t); t.acc.dgBan = Object.assign({}, t.acc.dgBan, { [inDg.tid]: now() + DG.banMin * 60e3 }); t.dgInY = false;
    if (att && att.acc && att !== t && dgSide(att, inDg.tid) === 'def') { const dn = world.nationOfPlayer(att.token); if (dn) { contrib(att.acc, dn.id, MPRules.CONTRIB.defendKill); stat(att.acc, 'defendKills'); } } }
  if (t.acc.carry) { const c = t.acc.carry, V = world.nation(c.from); if (V && !V.dead) { giveLoot(V, c); sendViews([V.id]); } t.acc.carry = null; sendMeta(t); }
  const drops = []; if (!inDg) { // 죽으면: 적 나라 땅에서만 가방 18칸이 보자기로 떨어짐 (도구칸·돈은 그대로) · 우리 땅·중립·몬스터 영역은 안 떨어짐
    const own = world.ownerOf(terrAtPx(t.x, t.y)), mine = world.nationOfPlayer(t.token), inv = ensureInv(t.acc);
    const enemy = own && !(mine && (own === mine.id || world.allyOf(mine.id).includes(own)));
    const ON = own && world.nation(own); where = enemy ? `적 나라 땅${ON ? ' (' + ON.name + ')' : ''}` : own ? (mine && own === mine.id ? '우리 나라 땅' : `동맹 나라 땅${ON ? ' (' + ON.name + ')' : ''}`) : (MPRules.ZONE_NAME[zoneOf(t)] || '중립 영역'); lostBag = !!enemy;
    if (enemy && inv.s.some((q) => q && !MPRules.isBound(q.id))) { const slots = inv.s.map((q) => q && !MPRules.isBound(q.id) ? Object.assign({}, q) : null); inv.s = inv.s.map((q) => (q && MPRules.isBound(q.id) ? q : null)); for (const q of slots) if (q) drops.push({ k: q.id, n: q.n }); dropLoot(t.x, t.y, { k: 'bundle', slots, who: t.acc.name }, 'ground'); sendInv(t); }
  }
  const an = world.nationOfPlayer(att.token), wk = att.atkW || 'fist', W3 = MPRules.WEAPONS[wk];
  if (att && att.acc && att !== t && jobOf(att) === 'thief') { const take = Math.floor((t.acc.pcoin | 0) * MPRules.JOBS.thief.coinTake[jobSt(att) - 1]); coinLost = Math.max(0, take); if (take > 0) { addPcoin(t, -take, `${att.acc.name}(도적)에게 뺏김`); addPcoin(att, take, '도적: 쓰러뜨린 사람 코인'); } }
  if (att && att.acc && att !== t) { stat(att.acc, 'kills'); const tn = world.nationOfPlayer(t.token); // 우리 땅에서 적(동맹 아님)을 쓰러뜨리면 기여도
    if (!inDg && an && world.ownerOf(terrAtPx(t.x, t.y)) === an.id && !(tn && (tn.id === an.id || world.allyOf(an.id).includes(tn.id)))) { contrib(att.acc, an.id, MPRules.CONTRIB.defendKill); stat(att.acc, 'defendKills'); } }
  const how = howO || `${att.atkName || W3.name}${att.atkLv ? ' 차징 공격' : ' 공격'}${crit ? ' (치명타!)' : ''}`;
  send(t.ws, { t: 'dead', by: att.acc.name, byNation: an ? an.name : '', byJob: jobOf(att) ? MPRules.jobLabel(jobOf(att), jobSt(att)) : '', how, dmg, sec: NUM.pvp.respawnSec, drops,
    where, lostBag, coinLost, carryBack: hadCarry, dg: inDg ? { pieces: dgN, banMin: DG.banMin } : null, respawn: capitalPos(t.acc, t.token) ? '우리 수도' : '처음 자리', dropMin: NUM.dropMin, invSec: Math.round(NUM.pvp.invMs / 100) / 10 });
  areaSend(t, { t: 'ko', a: att.id, v: t.id, by: att.acc.name, who: t.acc.name, how, sec: NUM.pvp.respawnSec });
  return { id: t.id, dmg, hp: 0, crit, dead: true };
}
setInterval(() => { // 부활 · 체력 회복 · 떨어진 물건 사라짐
  const t0 = now();
  for (const o of online.values()) {
    if (o.deadUntil && o.deadUntil <= t0) { o.deadUntil = 0; if (o.scene === 'dungeon') { o.dgFrom = o.acc.dgFrom = null; o.fbag = []; o.dgInY = false; } o.acc.hp = NUM.pvp.hp; o.invUntil = t0 + NUM.pvp.invMs; placeAt(o, capitalPos(o.acc, o.token) || spawnPos(o.token)); send(o.ws, { t: 'hp', id: o.id, hp: o.acc.hp, respawn: true }); areaSend(o, { t: 'hp', id: o.id, hp: o.acc.hp }); }
    else if (!o.deadUntil && (o.acc.hp ?? NUM.pvp.hp) < NUM.pvp.hp && t0 - (o.lastHurt || 0) > NUM.pvp.regenAfterMs) { o.acc.hp = Math.min(NUM.pvp.hp, (o.acc.hp ?? NUM.pvp.hp) + NUM.pvp.regen); send(o.ws, { t: 'hp', id: o.id, hp: o.acc.hp }); }
  }
  for (const [id, L] of LOOT) if (L.exp < t0) { LOOT.delete(id); for (const o of online.values()) if (o.scene === 'ground') send(o.ws, { t: 'lootGone', id }); }
}, 1000);
// 거래할 수 있는 개인 물건: 내 가방(물고기) · 모자 · 도구
const LOOT_K = ['wood', 'stone', 'ore']; // 훔치기·체포: 나라 저장소 재료 (나라 코인 없음)
function lootText(c, sign = '') { return LOOT_K.filter((k) => c[k]).map((k) => `${MPRules.MAT_NAME[k]} ${sign}${c[k]}`).join(', ') || '없음'; }
function giveLoot(to, c) { for (const k of LOOT_K) to[k] = (to[k] || 0) + (c[k] | 0); }
// 마법 ↔ 나무: 속성마다 나무에 다른 일 (불=태움 · 번개=쪼갬 · 바람=넘어뜨림 · 어둠=분해 · 얼음=서리 · 자연=다시 자라게)
// 마법이 모닥불에 닿으면: 불 → 켜짐, 물·얼음·바람 → 꺼짐 (앞쪽 2칸을 가운데로 반지름 4칸)
function magicFire(M, tx, ty, D) { const on = M.el === 'fire', off = M.el === 'water' || M.el === 'ice' || M.el === 'wind'; if (!on && !off) return ''; let n = 0; const cx = tx + D[0] * 2, cy = ty + D[1] * 2;
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const i = tileIdx(cx + dx, cy + dy), e = world.s.tiles[i]; if (!e || e.id !== 'd_campfire') continue; if (on && e.off) { delete e.off; n++; sendTile(i); } else if (off && !e.off) { e.off = 1; n++; sendTile(i); } }
  if (n) dirty = true; return n ? (on ? `🔥 모닥불 ${n}개에 불이 붙었어요` : `💨 모닥불 ${n}개가 꺼졌어요`) : ''; }
function magicTrees(s, M, tx, ty, D) {
  const el = M.el, tier = M.tier, alive = (x, y) => treeHere(x, y) && !world.s.chopped[tileIdx(x, y)], hit = [], seen = new Set();
  const push = (x, y) => { const i = tileIdx(x, y); if (!seen.has(i)) { seen.add(i); hit.push([x, y]); } };
  const area = (cx, cy, r) => { for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r + 0.5 && alive(cx + dx, cy + dy)) push(cx + dx, cy + dy); };
  const line = (len, w = 0) => { for (let k = 1; k <= len; k++) { const x = tx + D[0] * k, y = ty + D[1] * k; for (let o = -w; o <= w; o++) { const xx = x + (D[0] ? 0 : o), yy = y + (D[0] ? o : 0); if (alive(xx, yy)) { push(xx, yy); return; } } } };
  const near = (r, n) => { const c = []; for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (alive(tx + dx, ty + dy)) c.push([tx + dx, ty + dy, dx * dx + dy * dy]); c.sort((a, b) => a[2] - b[2]); c.slice(0, n).forEach(([x, y]) => push(x, y)); };
  let how = null, give = 1;
  if (el === 'fire') { how = 'burn'; if (tier === 't1') line(2); else if (tier === 'a') line(7, 1); else if (tier === 'b') area(tx, ty, 2); else area(tx + D[0] * 3, ty + D[1] * 3, 3); }
  else if (el === 'bolt' && tier !== 'b') { how = 'bolt'; give = 2; near(4, tier === 't1' ? 1 : tier === 'a' ? 3 : 6); }
  else if (el === 'wind' && (tier === 'a' || tier === 'ult')) { how = 'wind'; if (tier === 'a') line(4, 1); else area(tx, ty, 3); }
  else if (el === 'dark' && tier === 'b') { how = 'break'; give = 2; line(3, 1); }
  else if (el === 'ice') { const fr = []; area(tx + D[0] * 2, ty + D[1] * 2, tier === 'ult' ? 4 : 2); for (const [x, y] of hit) fr.push(tileIdx(x, y)); if (fr.length) { const msg = JSON.stringify({ t: 'frost', list: fr, until: now() + 30e3 }); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg); } return fr.length ? `❄ 나무 ${fr.length}그루에 서리가 앉았어요` : ''; }
  else if (el === 'nature' && (tier === 't1' || tier === 'ult')) { const r = tier === 'ult' ? 4 : 2, back = []; for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const x = tx + D[0] * 2 + dx, y = ty + D[1] * 2 + dy, i = tileIdx(x, y); if (world.s.chopped[i] && treeHere(x, y)) { const blocked = [...online.values()].some((o) => o.scene === 'ground' && Math.floor(o.x / 32) === x && Math.floor(o.y / 32) === y); if (!blocked) { delete world.s.chopped[i]; back.push(i); } } }
    if (back.length) { dirty = true; const msg = JSON.stringify({ t: 'treeBack', list: back }); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg); return `🌱 베인 나무 ${back.length}그루가 다시 자랐어요`; } return ''; }
  if (!how || !hit.length) return '';
  for (const [x, y] of hit) { const i = tileIdx(x, y); world.s.chopped[i] = 1; const msg = JSON.stringify({ t: 'chopped', i, how, by: s.id }); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg); }
  dirty = true; addMat(s, 'm_wood', hit.length * give);
  return `${{ burn: '🔥 나무', bolt: '⚡ 나무', wind: '🌪 나무', break: '🌑 나무' }[how]} ${hit.length}그루 → 목재 +${hit.length * give}`;
}
// 맵 초기화 (1일차로 돌릴 때): 베인 나무·뜯은 풀꽃·설치물·덫·판 땅을 처음으로. 나라·계정은 그대로
setInterval(() => { const r = MPRules.lastRegen(now()); let n = 0; for (const [i, t] of Object.entries(world.s.picked || {})) if (t < r) { delete world.s.picked[i]; n++; } if (n) dirty = true; }, 60e3); // 다시 자란 풀·꽃 기록 정리
function resetMap() { world.s.chopped = {}; world.s.picked = {}; world.s.tiles = {}; world.s.traps = {}; world.s.dug = {}; dirty = true; console.log('[관리자] 맵 초기화');
  for (const n of Object.values(world.s.nations || {})) sendViews([n.id]);
  const msg = JSON.stringify({ t: 'mapReset' }); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg); }
function addMat(s, k, v) { give(s, k, v); } // 채집 재료 → 내 가방 (넘치면 발밑에)
function tradables(acc) { const out = []; for (const [k, v] of Object.entries(MPRules.invCounts(ensureInv(acc)))) if (!MPRules.isBound(k)) out.push({ k, n: v }); for (const k of Object.keys(acc.hats || {})) out.push({ k: 'hat:' + k, n: 1 }); return out; }
function okOffer(acc, items) { const need = {}; for (const q of items) need[q.k] = (need[q.k] || 0) + q.n; const inv = ensureInv(acc); return Object.entries(need).every(([k, n]) => !MPRules.isBound(k) && (k.startsWith('hat:') ? n === 1 && (acc.hats || {})[k.slice(4)] : n > 0 && MPRules.invCount(inv, k) >= n)); }
function moveItems(from, to, items) { // 거래: 도구는 내구도째로 옮김. 받는 쪽 칸이 모자라면 남는 건 버리지 않도록 tradeFits로 먼저 확인
  for (const q of items) {
    if (q.k.startsWith('hat:')) { delete from.hats[q.k.slice(4)]; to.hats = to.hats || {}; to.hats[q.k.slice(4)] = 1; continue; }
    if (MPRules.isTool(q.k)) { for (let c = 0; c < q.n; c++) { let got = null; for (const arr of [from.inv.s, from.inv.h]) { const i = arr.findIndex((x) => x && x.id === q.k); if (i >= 0 && !got) { got = arr[i]; arr[i] = null; } } if (got) MPRules.invAdd(to.inv, q.k, 1, got.dur); } continue; }
    if (MPRules.invTake(from.inv, q.k, q.n)) MPRules.invAdd(to.inv, q.k, q.n);
  }
}
function tradeFits(A, B, ia, ib) { // 둘이 맞바꾼 뒤 가방에 다 들어가는지 (복사본으로 해 봄)
  const a = { inv: JSON.parse(JSON.stringify(ensureInv(A))), hats: {} }, b = { inv: JSON.parse(JSON.stringify(ensureInv(B))), hats: {} };
  const items = (l) => l.filter((q) => !q.k.startsWith('hat:'));
  for (const q of items(ia)) MPRules.invTake(a.inv, q.k, q.n); for (const q of items(ib)) MPRules.invTake(b.inv, q.k, q.n);
  return items(ib).every((q) => MPRules.invAdd(a.inv, q.k, q.n) === 0) && items(ia).every((q) => MPRules.invAdd(b.inv, q.k, q.n) === 0);
}
let tradeSeq = 0; const trades = new Map();
const itemNameS = (k) => (MPRules.MATS[k] || MPRules.TOOL_ITEMS[k] || MPRules.FISH[String(k).replace(/^fi_/, '')] || {}).name || k; // 물건 이름 (쿠폰 알림용)
function addPcoin(s, n, why) { n = Math.round(n); if (!s || !n) return; s.acc.pcoin = (s.acc.pcoin || 0) + n; statMax(s.acc, 'maxCoin', s.acc.pcoin); dirty = true; send(s.ws, { t: 'pcoin', v: s.acc.pcoin, add: n, why }); } // 개인 지갑
const MPRulesPortal = (t) => MPRules.portalSpot(t, tileAt);
{ const NM = MPRules.nameAll(MAP.territories); for (const t of MAP.territories) world.t[t.id].name = NM[t.id]; } // 알림에 쓰는 영토 이름 (겹치지 않게)
world.tileTerr = (i) => terrAtTile(i % MAP.width, Math.floor(i / MAP.width)); // 영역이 넘어갈 때 그 땅의 설치물도 같이
// ---- 영지: 지형·저장소·설치물
const TERRAIN = Buffer.from(MAP.terrain_b64, 'base64');
// 관리자가 '나무·산 없애기'로 비운 칸 (산 → 풀밭, 나무 없음)
let CLEAR_SET = new Set();
function rebuildClear() { CLEAR_SET = new Set(Object.keys((state.groundEdits || {}).clear || {}).map((k) => { const [x, y] = k.split(',').map(Number); return y * MAP.width + x; })); for (const i of Object.keys((world && world.s && world.s.dug) || {})) CLEAR_SET.add(+i); } // 관리자가 치운 산 + 곡괭이로 캔 산
const tileAt = (x, y) => { if (x < 0 || y < 0 || x >= MAP.width || y >= MAP.height) return TT.VOID; const i = y * MAP.width + x, t = TERRAIN[i]; return t === TT.MOUNTAIN && CLEAR_SET.has(i) ? TT.GRASS : t; };
for (const t of MAP.territories) if (t && t.portal) { const q = MPRules.portalSpot(Object.assign({}, t, { portal: null }), tileAt); t.portal = q; if (world.t[t.id]) world.t[t.id].portal = q; } // 비석이 커져서 하늘 포털 기본 자리를 비석 옆으로
const ROAD_CLEAR = MPRules.roadCells((MAP.zoneInfo || {}).roads, MAP.width).clear; // 흙길 둘레엔 나무 없음 (화면과 같게)
const TERRACE = MPRules.makeTerrace((x, y) => (x < 0 || y < 0 || x >= MAP.width || y >= MAP.height ? TT.VOID : TERRAIN[y * MAP.width + x]), (MAP.territories || []).filter((t) => t && t.altar).map((t) => t.altar), MAP.zoneInfo && MAP.zoneInfo.roads); // 돌 고원 (화면과 같음)
const TOWN = MPRules.townAll((MAP.zoneInfo || {}).spawns, MPRules.townFns((x, y) => (x < 0 || y < 0 || x >= MAP.width || y >= MAP.height ? TT.VOID : TERRAIN[y * MAP.width + x]), zoneAt, TERRACE, new Set(MPRules.roadCells((MAP.zoneInfo || {}).roads, MAP.width).road), MAP.width, MAP.height));
const TOWN_CLEAR = new Set(); // 마을 건물 둘레(지붕 그림·문 앞 포함)엔 나무 없음 (화면과 같게)
for (const L of TOWN) for (const b of L) { const top = (b.k === 'shop' ? MPRules.TOWN_SHOP : MPRules.NBLD[b.k]).top; for (let y = b.y - top; y <= b.y + b.h + 2; y++) for (let x = b.x - 1; x <= b.x + b.w; x++) TOWN_CLEAR.add(y * MAP.width + x); }
const treeHere = (x, y) => !CLEAR_SET.has(y * MAP.width + x) && !ROAD_CLEAR.has(y * MAP.width + x) && !TOWN_CLEAR.has(y * MAP.width + x) && TERRACE.treeOK(x, y) && treeKind(tileAt(x, y), x, y);
const terrAtTile = (x, y) => terrAtPx(x * 32 + 16, y * 32 + 16);
const walkableTerrain = (k) => k === TT.GRASS || k === TT.FOREST || k === TT.SAND;
const tileIdx = (x, y) => y * MAP.width + x;
// 전선 자리: 공격받는 영토 안에서 공격 나라 땅과 맞닿은 국경 칸들 중, 서로 떨어진 3곳
let TERR_TILES = null;
function frontsFor(attNid, tid) {
  if (!TERR_TILES) { TERR_TILES = new Map(); for (let i = 0; i < TERR.length; i++) { const v = TERR[i]; if (v === 65535) continue; let a = TERR_TILES.get(v); if (!a) TERR_TILES.set(v, a = []); a.push(i); } }
  const W = MAP.width, border = [];
  for (const i of TERR_TILES.get(tid) || []) {
    const x = i % W, y = (i / W) | 0; if (!walkableTerrain(tileAt(x, y))) continue;
    if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => { const q = terrAtTile(x + dx, y + dy); return q > 0 && q !== tid && world.ownerOf(q) === attNid; })) border.push([x, y]);
  }
  const t = world.t[tid];
  if (!border.length) return [t.altar, t.altar, t.altar].map((p) => [p[0], p[1]]);
  const xs = border.map((p) => p[0]), ys = border.map((p) => p[1]);
  const horiz = Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys);
  border.sort((a, b) => horiz ? a[0] - b[0] || a[1] - b[1] : a[1] - b[1] || a[0] - b[0]);
  return [1 / 6, 1 / 2, 5 / 6].map((k) => border[Math.min(border.length - 1, Math.floor(border.length * k))]);
}
function portalOf(n) { return n && world.t[n.capital] ? (n.portalPos || MPRules.portalSpot(world.t[n.capital], tileAt)) : null; }
function storageOf(n) { return n && world.t[n.capital] ? (n.storePos || storageSpot(world.t[n.capital], tileAt)) : null; }
// 저장소 입구 전부 (수도 옆 본 저장소 + 빼앗은 땅·옛 수도에 남은 입구). 재료는 하나로 통합
function storesOf(n) { if (!n || n.dead) return []; const main = storageOf(n); return (main ? [main] : []).concat((n.extraStores || []).filter((p) => world.ownerOf(terrAtTile(p[0], p[1])) === n.id)); }
const pubNations = () => { const o = world.publicNations(); for (const n of world.alive()) if (o[n.id]) { o[n.id].stores = storesOf(n); o[n.id].steles = stelesOf(n.id).map((t) => [t, Math.round(dgHp(t)), dgMax(t)]); } return o; }; // steles: 비석 [땅, 수정 체력, 최대] (밖에서 E 안내)
const nearStore = (s, n, r = 2) => storesOf(n).some((p) => nextTo(s, p[0], p[1], r));
// 금광 위치: 옮겼으면 그 자리, 아니면 기본 자리
const MINE_DEF = {};
function mineOf(tid) { if (world.s.mines[tid]) return world.s.mines[tid]; if (!(tid in MINE_DEF)) MINE_DEF[tid] = world.t[tid] ? mineSpot(world.t[tid], tileAt, terrAtTile) : null; return MINE_DEF[tid]; }
// 건물(저장소·금광) 자리 사이 거리 확인: 다른 건물과 2칸 이상 떨어져야 함 (E가 헷갈리지 않게)
function buildingNear(x, y, skip) {
  for (const n of world.alive()) { if (skip === 'store:' + n.id) continue; const p = storageOf(n); if (p && Math.max(Math.abs(p[0] - x), Math.abs(p[1] - y)) <= 2) return true; }
  for (const tid of Object.keys(world.t)) { if (skip === 'mine:' + tid) continue; const p = mineOf(+tid); if (p && Math.max(Math.abs(p[0] - x), Math.abs(p[1] - y)) <= 2) return true; }
  return false;
}
// 플레이어가 그 칸 바로 옆(가로·세로·대각선 1칸 정도)에 있는지
function nextTo(s, x, y, r = 1.6) { return s.scene === 'ground' && s.x != null && Math.hypot(s.x / 32 - (x + 0.5), s.y / 32 - (y + 0.5)) <= r; }
// 12/11 가두리 막기: 제단(비석) 둘레 9×9 (가운데에서 4칸) 안엔 벽·수로 ✋ → 비석으로 가는 길을 벽으로 못 막음 (밖의 벽은 남이 5초 만에 부술 수 있음)
const ALTARS = (MAP.territories || []).filter((t) => t && t.altar).map((t) => t.altar);
const steleGuard = (x, y) => ALTARS.some((a) => Math.abs(a[0] - x) <= 4 && Math.abs(a[1] - y) <= 4);
// 설치 금지: 제단·포털·저장소 둘레 1칸
function reservedTile(x, y) {
  const t = world.t[terrAtTile(x, y)]; if (!t) return true;
  if (palAt(x, y) || palReserved(x, y) || townAt(x, y)) return true; // 왕궁 안 · 왕궁 예약 땅 (Lv3 크기) · 마을 건물
  const near = (p) => p && Math.abs(p[0] - x) <= 1 && Math.abs(p[1] - y) <= 1;
  if (near(t.altar) || near(t.portal)) return true;
  for (const n of world.alive()) if (near(portalOf(n))) return true; // 옮긴 하늘 포털 둘레
  if (t.capitalCandidate && near(storageSpot(t, tileAt))) return true;
  return false;
}
function sendTile(i) { const e = world.s.tiles[i] || null; const msg = JSON.stringify({ t: 'tile', i, e }); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg); }
function sendTrap(nid, i, on) { const n = world.nation(nid); if (!n) return; for (const o of online.values()) if (n.members.includes(o.token)) send(o.ws, { t: 'trap', i, on }); }
function trapsOf(nid) { return Object.keys(world.s.traps).filter((i) => world.s.traps[i] === nid).map(Number); }
// 문제 은행: server/puzzles.local.json (저장소에 안 올림) 이 있으면 그것, 없으면 샘플
// Render 의 Secret File 은 /etc/secrets/ 에 들어간다
const PUZZLE_FILE = [process.env.PUZZLES_FILE, '/etc/secrets/puzzles.local.json', path.join(__dirname, 'puzzles.local.json')].find((f) => f && fs.existsSync(f)) || path.join(__dirname, 'puzzles.sample.json');
let FILE_PUZZLES = [];
function loadPuzzles() { try { FILE_PUZZLES = JSON.parse(fs.readFileSync(PUZZLE_FILE, 'utf8')).puzzles || []; console.log(`문제 파일 ${FILE_PUZZLES.length}개 (${path.basename(PUZZLE_FILE)})`); } catch (e) { console.log('문제 파일 오류:', e.message); } }
const SAMPLE_FILE = PUZZLE_FILE.endsWith('puzzles.sample.json');
// 실제로 내는 문제: 관리자 화면에서 넣은 문제(켜진 것) + 문제 파일. 관리자 문제가 하나라도 있으면 샘플 파일은 뺀다
function bank() {
  const mine = (state.puzzles || []).filter((q) => q.on);
  return SAMPLE_FILE && (state.puzzles || []).length ? mine : mine.concat(FILE_PUZZLES);
}
const findPuzzle = (id) => (state.puzzles || []).find((q) => q.id === id) || FILE_PUZZLES.find((q) => q.id === id);
loadPuzzles();
fs.watchFile(PUZZLE_FILE, { interval: 5000 }, loadPuzzles); // 문제 파일을 고치면 서버 재시작 없이 반영
state.world = world.s;
state.texts = state.texts || {}; // 관리자가 고친 말투 (원래 문장 → 바꿀 문장)
state.tune = state.tune || {}; MPRules.applyTune(state.tune); // 관리자 조정값 (낚시 확률·마법 쿨타임)
state.recipes = state.recipes || {}; MPRules.applyRecipes(state.recipes); // 관리자가 고친 조합법
state.settings = state.settings || {};   // 관리자 설정: testMode(true/false/없음=환경변수), founding('auto'|'open'|'closed')
state.coupons = state.coupons || {};     // 쿠폰 코드 -> { r:{coin|army}, memo, at, used:{name,nation,ts} }
state.groundEdits = state.groundEdits || { floor: {}, walls: {} }; state.groundEdits.clear = state.groundEdits.clear || {}; rebuildClear(); // 관리자 '맵 고치기': 땅 지도 { floor: {'x,y': '시트:번호'}, walls: {'x,y': 1} }
state.roomEdits = state.roomEdits || {}; // 관리자 '맵 고치기': 하늘 방별 { floor: {'x,y': '시트:번호'}, walls: {'x,y': 1}, hideProps }
state.puzzles = state.puzzles || [];     // 관리자 화면에서 넣은 문제 [{ id, type, question, image, answer:[], on, at }]
const testMode = () => typeof state.settings.testMode === 'boolean' ? state.settings.testMode : ENV_TEST_MODE;
const kstDay = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
// ---- 게임 시계: 1일차(12/14) ~ 15일차(12/28), 하루 3시간대 (아침 9시 · 점심 1시 · 밤 10시)
// 기본은 실제 한국 시간. 관리자 화면에서 '수동'으로 날짜·시간대를 바꿀 수 있다
const EVENT_START = process.env.EVENT_START || '2026-12-14', LAST_DAY = 15;
const SLOTS = ['morning', 'lunch', 'night'], SLOT_LABEL = { morning: '아침 9시', lunch: '점심 1시', night: '밤 10시' };
function realClock() {
  const k = new Date(Date.now() + 9 * 3600e3); let h = k.getUTCHours(), slot = h < 9 ? 'night' : h < 13 ? 'morning' : h < 22 ? 'lunch' : 'night';
  if (h < 9) k.setUTCDate(k.getUTCDate() - 1); // 새벽은 전날 밤
  const day = Math.floor((Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate()) - Date.parse(EVENT_START + 'T00:00:00Z')) / 86400e3) + 1;
  if (day < 1) return { day: 1, slot: 'morning', before: true };
  if (day > LAST_DAY) return { day: LAST_DAY, slot: 'night', after: true };
  return { day, slot };
}
function gameClock() { const c = state.clock || {}; return c.mode === 'manual' ? { day: c.day, slot: c.slot, manual: true } : realClock(); }
const clockKey = (c) => (c.day - 1) * 3 + SLOTS.indexOf(c.slot);
const fromKey = (k) => ({ day: Math.floor(k / 3) + 1, slot: SLOTS[k % 3] });
const gameDayKey = () => 'D' + gameClock().day; // 하루 단위(금광 등)는 게임 날짜 기준
// 행동력·하루 점령 수는 매일 0시(한국 시간)에 다시 (관리자가 시계를 손으로 정했으면 게임 일차 기준)
const actionDayKey = () => { const c = gameClock(); if (c.manual) return 'D' + c.day; const k = new Date(Date.now() + 9 * 3600e3); return 'K' + k.toISOString().slice(0, 10); };
const memberCap = () => (gameClock().day >= 3 ? Infinity : NUM.maxMembersEarly); // 1~2일차 6명, 3일차부터 제한 없음
// 전투 시간 번호: 일차×3 + (아침0·점심1·밤2). 선전포고는 다음 전투 시간에 들어가는데,
// 실제 시계일 때 그 전투 30분 전이 지났으면 그다음 전투 시간으로 넘어감
const slotIdx = (day, slot) => day * 3 + SLOTS.indexOf(slot);
function battleSlotFor() {
  const c = gameClock();
  let idx = c.slot === 'morning' ? slotIdx(c.day, 'lunch') : c.slot === 'lunch' ? slotIdx(c.day, 'night') : slotIdx(c.day + 1, 'lunch');
  if (!c.manual) {
    const k = new Date(Date.now() + 9 * 3600e3), mins = k.getUTCHours() * 60 + k.getUTCMinutes();
    const at = SLOTS[idx % 3] === 'lunch' ? 13 * 60 : 22 * 60;
    const left = (at - mins + 1440) % 1440;
    if (left < 30) idx = SLOTS[idx % 3] === 'lunch' ? idx + 1 : idx + 2;
  }
  return idx;
}
function slotLabel(idx) { const d = Math.floor(idx / 3), c = gameClock(); const when = d === c.day ? '오늘' : d === c.day + 1 ? '내일' : `${d}일차`; return `${when} ${SLOTS[idx % 3] === 'lunch' ? '점심 1시' : '밤 10시'}`; }
function nextSlotLabel() { const c = gameClock(); return c.slot === 'morning' ? '오늘 점심 1시' : c.slot === 'lunch' ? '오늘 밤 10시' : '내일 점심 1시'; }
const FOUNDING_LAST_DAY = process.env.FOUNDING_LAST_DAY || '2026-12-15'; // 건국은 D2(12/15)까지
const foundingOpen = () => state.settings.founding === 'open' ? true : state.settings.founding === 'closed' ? false : testMode() || gameClock().day <= 2;
const online = new Map(); // id -> session
let nextId = 1;

let dirty = false, saving = false;
async function saveState() {
  if (!dirty || saving || !store) return;
  saving = true; dirty = false;
  try { await store.save(state); }
  catch (e) { dirty = true; console.error('저장 실패 (다음에 다시 시도):', e.message); }
  finally { saving = false; }
}
setInterval(saveState, 10000);
process.on('unhandledRejection', (e) => console.error('[처리 안 된 오류 · 서버는 계속]', e && e.stack || e));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { dirty = true; saving = false; await saveState(); if (store) await store.close(); process.exit(0); });

const clean = (s, n) => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
const HEX = /^#[0-9a-f]{6}$/i;
function cleanLook(l) {
  l = l || {};
  return { char: Math.max(0, Math.min(127, l.char | 0)), hue: Math.max(0, Math.min(5, l.hue | 0)), hair: HEX.test(l.hair) ? l.hair : '#4a3428', outfit: HEX.test(l.outfit) ? l.outfit : '#5b7fd6', skin: HEX.test(l.skin) ? l.skin : '#ffe1cc', accent: HEX.test(l.accent) ? l.accent : '#ff5d7a', sk: Math.max(0, Math.min(8, l.sk | 0)), hat: /^[a-z]{1,12}$/.test(l.hat || '') ? l.hat : '', long: !!l.long };
}
// ---- 이름 (동명이인 금지, 바꾸기 3번)
const NAME_CHANGES = 3;
const normName = (n) => String(n || '').replace(/\s/g, '').toLowerCase();
function nameTaken(name, token) { const k = normName(name); return Object.entries(state.accounts).some(([t, a]) => t !== token && a.nameSet && normName(a.name) === k); }
function uniqueName(base, token) { base = base.slice(0, 8); if (!nameTaken(base, token)) return base; for (let i = 2; ; i++) if (!nameTaken(base + i, token)) return base + i; }
function filterBad(text) { let t = text; for (const w of BANNED.concat(state.banned || [])) if (w) t = t.split(w).join('♡'.repeat(w.length)); return t; } // state.banned = 관리자가 더한 금지어
const CHAT_LOG = []; // 12/10 관리자 채팅 보기: 모든 채널 최근 300개 (메모리에만)

// ------------------------------------------------------------ WebSocket
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 65536 }); // 동맹 계약서 서명 그림 때문에 64KB (서명은 60KB 아래로 확인)

function send(ws, obj) { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); }
function meta(s) {
  const n = world.nationOfPlayer(s.token);
  const inv0 = s.acc.inv, hq = inv0 && inv0.hand > 0 && inv0.h ? inv0.h[inv0.hand - 1] : null;
  return { held: hq ? hq.id : null, id: s.id, name: s.acc.name, team: s.acc.team, look: s.acc.look, nid: n ? n.id : null, king: !!(n && n.king === s.token), job: MPRules.jobKey(s.acc.job), js: MPRules.jobStage(s.acc), title: s.acc.title || null, lv: MPRules.levelOf(s.acc.xp | 0), weapon: weaponOf(s), teacher: !!s.acc.teacher, room: s.scene === 'sky' ? s.room : null, side: s.acc.side || null, carry: !!s.acc.carry, red: s.acc.arrestStack | 0, jailed: jailed(s.acc), badge: MPRules.notorietyBadge(s.acc.notoriety | 0), bad: s.acc.notoriety | 0 };
}
// 체포 횟수 (하루 단위), 감옥
function arrestsToday(acc) { return acc.arrests && acc.arrests.day === gameDayKey() ? acc.arrests.n : 0; }
const jailed = (acc) => (acc.jailUntil || 0) > Date.now();
function sendMeta(s) { const mm = { t: 'meta', p: meta(s) }; s.heldSent = mm.p.held; for (const o of online.values()) if (o === s || o.known.has(s.id)) send(o.ws, mm); }
// 순간이동 막기 도우미: 크게 건너뛰어도 되는 자리인지
const JUMP_R = 8 * 32;
function okJumpTarget(s, x, y) {
  const near = (px, py) => Math.hypot(px - x, py - y) <= JUMP_R;
  const n = world.nationOfPlayer(s.token);
  const c = n && capitalPos(s.acc, s.token);
  if (c) { const p = portalOf(n); if (p && near(p[0] * 32 + 16, (p[1] + 1) * 32 + 16)) return true; if (near(c.x, c.y)) return true; }
  else if (SPAWNS.some((p) => near(p.x, p.y))) return true; // 나라(수도) 없는 사람: 가까운 중립 광장
  if (s.skyFrom && near(s.skyFrom.x, s.skyFrom.y)) return true; // 하늘에서 내려올 때: 올라간 포털 앞
  if (s.scene === 'inside') { const d = roomDoor(s.room); if ((d && near(d.x, d.y)) || (s.inFrom && near(s.inFrom.x, s.inFrom.y))) return true; } // 가게·왕궁에서 나올 때: 문 앞
  return false;
}
// 꾸미기 가게 실내: 방 'shop<광장 번호>' (12×9칸). 문 앞 = 광장 가운데에서 위로 2칸
const SHOP_W = 19 * 32, SHOP_H = 21 * 32; // 꾸미기 가게 실내 19×21칸 (12/11 새 구조: 재봉실 · 홀 + 계산대 방 · 탈의실)
const shopK = (room) => { const m = /^shop(\d{1,3})$/.exec(room || ''); return m && +m[1] < SPAWNS.length ? +m[1] : -1; };
function shopDoor(room) { const k = shopK(room); if (k < 0) return null; const q = townK(room); return q ? townDoor(q.b) : { x: SPAWNS[k].x, y: SPAWNS[k].y - 64, scene: 'ground', room: null }; } // 문 앞 = 마을 배치 (rules.js townLayout)
const nearShopDoor = (room, x, y) => { const d = shopDoor(room); return !!d && x != null && Math.hypot(x - d.x, y - d.y) <= 2.5 * 32; };
// ---- 왕궁 (나라마다 1개 · 수도 땅 안 · 20×20칸). 성 안뜰은 걸어 다님, 본관 문 → 실내 방 'pal<나라 번호>' (우리 나라·동맹만)
const PAL = MPRules.PALACE, PAL_W = PAL.inW * 32, PAL_H = PAL.inH * 32, palG = (p) => PAL.of(p && p.lv); // 왕궁 Lv1·2·3 = 20·24·28칸
const palOf = (nid) => (world.s.pal || {})[nid] || null;
const palAlive = (nid) => world.alive().some((n) => n.id === nid);
const palList = () => Object.entries(world.s.pal || {}).filter(([nid]) => palAlive(nid)).map(([nid, p]) => [nid, p.x, p.y, p.lv || 1]);
const palK = (room) => { const m = /^pal([a-z]{0,2}\d{1,5})$/.exec(room || ''); return m && palOf(m[1]) && palAlive(m[1]) ? m[1] : null; }; // 방 'pal<나라 id>' → 나라 id
function palDoor(nid) { const p = palOf(nid), G = palG(p); return p ? { x: (p.x + G.door[0]) * 32 + 32, y: (p.y + G.door[1] + 1) * 32 + 16, scene: 'ground', room: null } : null; } // 본관 계단 위 (문 두 칸 사이)
function palAt(x, y) { for (const [nid, p] of Object.entries(world.s.pal || {})) { const G = palG(p); if (x >= p.x && y >= p.y && x < p.x + G.w && y < p.y + G.h && palAlive(nid)) return p; } return null; } // 칸 좌표
const palRectLv = (p, lv) => { const G = palG(p), H = PAL.of(lv); return { x: p.x - (H.w - G.w) / 2, y: p.y - (H.h - G.h), w: H.w, h: H.h }; }; // 12/10 왕궁은 가운데 아래(정문)를 기준으로 커짐
function palReserved(x, y) { const ow = world.ownerOf(terrAtTile(x, y)); for (const [nid, p] of Object.entries(world.s.pal || {})) { if (!palAlive(nid) || (ow && ow !== nid)) continue; const r = palRectLv(p, 3); if (x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h) return nid; } return null; } // 왕궁 예약 땅 = Lv3 크기 (28×28) · 설치 ✋
const PAL_RES = '🏰 왕궁 예약 땅 = 설치 ✋ (왕궁이 커질 자리)';
function palMayEnter(s, nid) { if (s.acc.admin || s.acc.teacher) return true; const n = world.nationOfPlayer(s.token); return !!n && (n.id === nid || world.allyOf(n.id).includes(nid)); }
function palFits(n, x, y, force, lv = 1, o = {}) { // 놓을 수 있으면 '' · 아니면 까닭 · o.res = Lv3 예약 칸 검사(땅 주인·설치물은 안 봄) · o.self = 키울 때 우리 왕궁은 겹쳐도 됨
  const G = PAL.of(lv), own = !force && !o.res, tilesOk = force || o.res || o.self;
  if (!n || !world.t[n.capital]) return '수도가 없어요';
  if (x < 1 || y < 1 || x + G.w >= MAP.width - 1 || y + G.h >= MAP.height - 1) return '맵 밖이에요';
  const t = world.t[n.capital], keep = [[t.altar, 2], [portalOf(n), 1], [storageOf(n), 2]];
  const mn = mineOf(n.capital); if (mn) keep.push([Array.isArray(mn) ? mn : [mn.x, mn.y], 1]);
  for (const [q, r] of keep) { if (!q) continue; // 비석·포털·저장소·광산은 왕궁 안뜰(걸어 다니는 칸)에 있어도 됨, 벽·망루 밑은 ✋
    for (let yy = q[1] - r; yy <= q[1] + r; yy++) for (let xx = q[0] - r; xx <= q[0] + r; xx++) if (xx >= x && yy >= y && xx < x + G.w && yy < y + G.h && G.grid[(yy - y) * G.w + (xx - x)] !== '0') return '비석·포털·저장소·광산이 벽 밑에 깔려요'; }
  for (const [q, r] of keep) if (q && q[0] + r >= x + G.gate[0] && q[0] - r <= x + G.gate[1] && q[1] + r >= y + G.h - 2 && q[1] - r <= y + G.h + 3) return '정문 앞을 막아요'; // 정문 통로·계단·문 앞 3칸은 비움
  for (const [q, r] of keep) if (q && q[0] + r >= x + G.door[0] - 3 && q[0] - r <= x + G.door[0] + 4 && q[1] + r >= y + G.door[1] - 1 && q[1] - r <= y + G.door[1] + 3) return '본관 계단을 막아요'; // 본관 문·계단 앞은 비움
  for (let yy = y + G.h; yy < y + G.h + 2; yy++) for (let xx = x + G.door[0] - 1; xx <= x + G.door[0] + 2; xx++) if (!walkableTerrain(tileAt(xx, yy))) return '정문 앞이 물·산이에요';
  for (const [nid2, p2] of Object.entries(world.s.pal || {})) { if (nid2 === n.id || !palAlive(nid2)) continue; const r2 = palRectLv(p2, 3); if (x < r2.x + r2.w + 1 && x + G.w + 1 > r2.x && y < r2.y + r2.h + 1 && y + G.h + 1 > r2.y) return '다른 왕궁(예약 땅)과 겹쳐요'; }
  for (let yy = y; yy < y + G.h; yy++) for (let xx = x; xx < x + G.w; xx++) {
    if (own) { const ow = world.ownerOf(terrAtTile(xx, yy)); // (12/10) 우리 땅 + 주인 없는 나라 땅(왕궁이 '먹음') · 남의 나라 땅·중립·몬스터 영역 ✋ — 수도 땅만으로는 20×20이 들어가는 수도가 없어서
      if (ow !== n.id && (ow || zoneAt(xx, yy) !== 2)) return ow ? (o.self ? `${G.w}×${G.h} 안에 남의 나라 땅 → 그 땅을 먼저 가져와요` : '남의 나라 땅이 겹쳐요') : '중립·몬스터 영역이 겹쳐요'; }
    if (!walkableTerrain(tileAt(xx, yy))) return '물·산이 있어요';
    if (!tilesOk && world.s.tiles[tileIdx(xx, yy)]) return '설치물이 있어요';
  }
  if (lv === 1 && !o.res && !o.nores) { const w3 = palFits(n, x - 4, y - 8, force, 3, { res: true }); if (w3) return 'Lv3 예약 땅(28×28): ' + w3; } // Lv1을 놓을 때 Lv3 크기가 비어 있어야 (물·산·비석 밑 ✋)
  return '';
}
function palAuto(n, force, lv = 1) { // 수도 비석 가까운 빈자리 (문 앞이 비석에 가까운 순)
  const G = PAL.of(lv); palAuto.small = false;
  const t = n && world.t[n.capital]; if (!t || !t.altar) return null; const [ax, ay] = t.altar, cand = [];
  for (let y = ay - G.h - 14; y <= ay + 14; y++) for (let x = ax - G.w - 10; x <= ax + 10; x++) cand.push([x, y, Math.hypot(x + G.door[0] + 1 - ax, y + G.door[1] + 2 - ay)]);
  cand.sort((a, b) => a[2] - b[2]);
  const why = {}; for (const [x, y] of cand) { const w = palFits(n, x, y, force, lv); if (!w) return [x, y]; why[w] = (why[w] || 0) + 1; }
  if (lv === 1) for (const [x, y] of cand) if (!palFits(n, x, y, force, lv, { nores: true })) { palAuto.small = true; return [x, y]; } // 예약 땅(28×28)까지 비는 자리가 없으면 → 20×20만 들어가는 자리 (커지기는 나중에 막힐 수 있음)
  palAuto.why = why; return null;
}
function palPlace(n, x, y, lv) { // 왕궁 놓기·키우기 공통: 자리 저장 · 안에 있던 사람 문 앞으로 · 그 자리 설치물 치움 · 모두에게 알림
  const G = PAL.of(lv); world.s.pal = world.s.pal || {}; world.s.pal[n.id] = { x, y, lv, at: now() };
  for (const o of online.values()) if (o.scene === 'inside' && o.room === 'pal' + n.id) placeAt(o, palDoor(n.id)); // 크기가 바뀌면 안에 있던 사람은 문 앞으로
  for (let yy = y; yy < y + G.h; yy++) for (let xx = x; xx < x + G.w; xx++) { const i = tileIdx(xx, yy); if (world.s.tiles[i]) { delete world.s.tiles[i]; sendTile(i); } if (world.s.traps[i]) delete world.s.traps[i]; }
  dirty = true; palBroadcast();
}
function palBroadcast() { const msg = JSON.stringify({ t: 'pal', list: palList() }); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg); }
// ---- 중립 마을 (12/10 · 선생님: "하늘 상점 모인 거 없애고 중립 영역에 상점을 다 건물로 · 건물은 중립 영역에")
//  광장(스폰)마다: 꾸미기 가게 shop<i> · 대장간 frg<i> · 물약제작소 pot<i> · 훈련소 trn<i> · 건축 상점 bld<i> = 누구나 들어감
//  자리 = MPRules.townLayout (원래 지형만 보고 계산 → 화면과 같은 자리) · 실내 크기 = rules.js NBLD_IN (그림 = tools/sprites/nbld/compose_nbld.py)
//  제작소(= 나라 저장소) sto<나라 id>: 저장소 입구로 들어감 · 우리 나라만 (적은 입구에서 털기만)
const NBI = MPRules.NBLD_IN;
const townAt = (x, y) => { for (const L of TOWN) for (const b of L) if (x >= b.x && y >= b.y && x < b.x + b.w && y < b.y + b.h) return b; return null; }; // 칸
const TOWN_RE = /^(shop|frg|pot|trn|bld)(\d{1,2})$/, STO_RE = /^sto([a-z]{0,2}\d{1,5})$/;
const townK = (room) => { const m = TOWN_RE.exec(room || ''); if (!m) return null; const i = +m[2], b = TOWN[i] && TOWN[i].find((q) => q.k === m[1]); return b ? { k: m[1], i, b } : null; };
const townDoor = (b) => ({ x: Math.round(b.dx * 32), y: b.dy * 32 + 16, scene: 'ground', room: null }); // 문 바로 아래 칸 (문 가운데)
const nbK = (room) => { const m = STO_RE.exec(room || ''); if (m) return palAlive(m[1]) ? { k: 'sto', nid: m[1] } : null; const q = townK(room); return q && q.k !== 'shop' ? q : null; };
const stoK = (room) => { const q = nbK(room); return q && q.k === 'sto' ? q.nid : null; };
const inTown = (s, k) => { if (s.scene !== 'inside') return false; const q = townK(s.room); return !!q && (Array.isArray(k) ? k.includes(q.k) : q.k === k); }; // 그 마을 건물 안
const stoFront = (p) => ({ x: p[0] * 32 + 16, y: (p[1] + 1) * 32 + 24, scene: 'ground', room: null }); // 저장소 문 앞 (입구 칸 바로 아래)
function stoDoor(nid) { const n = world.alive().find((q) => q.id === nid), p = storageOf(n); return p ? stoFront(p) : null; }
const nbDoor = (q) => (q.k === 'sto' ? stoDoor(q.nid) : townDoor(q.b));
function nbMayEnter(s, q) { if (q.k !== 'sto' || s.acc.admin || s.acc.teacher) return true; const n = world.nationOfPlayer(s.token); return !!n && n.id === q.nid; }
const roomSize = (room) => { if (shopK(room) >= 0) return [SHOP_W, SHOP_H]; if (palK(room) != null) return [PAL_W, PAL_H]; const q = nbK(room); return q ? [NBI[q.k][0] * 32, NBI[q.k][1] * 32] : null; };
const roomOk = (room, x, y) => { const z = roomSize(room); return !!z && x >= 0 && y >= 0 && x <= z[0] && y <= z[1]; };
const roomDoor = (room) => { if (shopK(room) >= 0) return shopDoor(room); if (palK(room) != null) return palDoor(palK(room)); const q = nbK(room); return q ? nbDoor(q) : null; };
const nearRoomDoor = (room, x, y) => { if (x == null) return false; const nid = stoK(room); if (nid) { const n = world.alive().find((q) => q.id === nid); return storesOf(n).some((p) => { const d = stoFront(p); return Math.hypot(x - d.x, y - d.y) <= 3.2 * 32; }); } const d = roomDoor(room); return !!d && Math.hypot(x - d.x, y - d.y) <= (nbK(room) ? 3.2 : 2.5) * 32; }; // 제작소는 입구 여럿 중 아무 데나 · 나라 건물 문 둘레 3.2칸 · 가게·왕궁 2.5칸
function nearPortal(x, y) { // 하늘 포털(나라 수도 · 주인 없는 수도 후보) 3칸 안
  const near = (p) => p && Math.hypot(p[0] * 32 + 16 - x, p[1] * 32 + 16 - y) <= 3 * 32;
  for (const n of world.alive()) if (near(portalOf(n))) return true;
  for (const t of Object.values(world.t)) if (t && t.capitalCandidate && near(t.portal)) return true;
  return false;
}
function capitalPos(acc, token) { // 그 사람 나라 수도 포털 앞 (나라 없으면 null)
  const n = world.nationOfPlayer(token); const t = n && world.t[n.capital];
  const pt = t && MPRulesPortal(t);
  return t ? { x: pt[0] * 32 + 16, y: (pt[1] + 1) * 32 + 16, scene: 'ground', room: null } : null;
}
// 감옥: 나라별 방 6칸 (위쪽), 아래는 면회실. 방 자리는 나라 번호로 고정
const JAIL_CELLS = 6, JAIL_CELL_W = 5; // 방 k: x = 1+5k .. 4+5k, y = 9..14 (위쪽은 면회실)
const jailCell = (acc, token) => { const n = world.nationOfPlayer(token); return ((n ? n.team : 0) % JAIL_CELLS + JAIL_CELLS) % JAIL_CELLS; };
const jailPos = (acc, token) => { const k = jailCell(acc, token); return { x: (2 + k * JAIL_CELL_W) * 32 + 16, y: 11 * 32 + 16, scene: 'sky', room: 'jail' }; };
const inCell = (acc, token, x, y) => { const k = jailCell(acc, token), tx = Math.floor(x / 32), ty = Math.floor(y / 32); return tx >= 1 + k * JAIL_CELL_W && tx <= 4 + k * JAIL_CELL_W && ty >= 9 && ty <= 14; };
const JAIL_POS = { x: 3 * 32 + 16, y: 5 * 32 + 16, scene: 'sky', room: 'jail' };
// 개인 기록 (칭호용): 최고 악명, 체포 수, 털기 수, 정찰 수, 감옥 수, 퍼즐 수
// 지도 안개: 8×8칸 묶음 = 1비트 (720×720 ➔ 90×90 = 8,100비트 ≈ 1KB, acc.fog 에 base64). 둘레 12칸을 지나가면 밝아지고 계속 밝음. 같은 나라끼리 공유
const FOG_C = 8, FOG_R = 12, FOG_W = Math.ceil(MAP.width / FOG_C), FOG_H = Math.ceil(MAP.height / FOG_C), FOG_BYTES = Math.ceil(FOG_W * FOG_H / 8), FOG_BUF = new WeakMap();
function fogOf(acc) { let b = FOG_BUF.get(acc); if (!b) { b = Buffer.alloc(FOG_BYTES); if (typeof acc.fog === 'string') Buffer.from(acc.fog, 'base64').copy(b); FOG_BUF.set(acc, b); } return b; }
function fogReveal(s, tx, ty) {
  if (s.fogT === ty * 65536 + tx) return; const prev = s.fogT; s.fogT = ty * 65536 + tx;
  const walked = prev != null && Math.abs((prev & 0xffff) - tx) <= 3 && Math.abs(Math.floor(prev / 65536) - ty) <= 3; // 걸어서 밝힌 곳만 경험치 (처음 나타난 곳·순간이동한 곳 둘레는 그냥 밝아짐)
  const b = fogOf(s.acc), add = [];
  for (let cy = Math.max(0, Math.floor((ty - FOG_R) / FOG_C)); cy <= Math.min(FOG_H - 1, Math.floor((ty + FOG_R) / FOG_C)); cy++) for (let cx = Math.max(0, Math.floor((tx - FOG_R) / FOG_C)); cx <= Math.min(FOG_W - 1, Math.floor((tx + FOG_R) / FOG_C)); cx++) {
    const nx = Math.max(cx * FOG_C, Math.min(tx, cx * FOG_C + FOG_C - 1)), ny = Math.max(cy * FOG_C, Math.min(ty, cy * FOG_C + FOG_C - 1));
    if (Math.hypot(nx - tx, ny - ty) > FOG_R) continue;
    const k = cy * FOG_W + cx; if (b[k >> 3] & (1 << (k & 7))) continue; b[k >> 3] |= 1 << (k & 7); add.push(k);
  }
  if (!add.length) return;
  s.acc.fog = b.toString('base64'); if (walked) stat(s.acc, 'explore', add.length); else { s.acc.stats = s.acc.stats || {}; s.acc.stats.explore = (s.acc.stats.explore || 0) + add.length; } dirty = true;
  const n = world.nationOfPlayer(s.token), msg = JSON.stringify({ t: 'fog', add });
  for (const o of online.values()) if (o.ws.readyState === 1 && (o === s || (n && o.token && world.nationOfPlayer(o.token) === n))) o.ws.send(msg);
}
function nationFog(token) { // 나 + 같은 나라 사람들이 밝힌 곳을 합친 것
  const acc = state.accounts[token]; if (!acc) return ''; const out = Buffer.from(fogOf(acc)), n = world.nationOfPlayer(token);
  if (n) for (const t of n.members || []) { const a = state.accounts[t]; if (a && a !== acc && typeof a.fog === 'string') { const b = fogOf(a); for (let i = 0; i < FOG_BYTES; i++) out[i] |= b[i]; } }
  return out.toString('base64');
}
function sendNationFog(nid) { for (const o of online.values()) { const n = o.token && world.nationOfPlayer(o.token); if (n && n.id === nid) send(o.ws, { t: 'fogAll', fog: nationFog(o.token) }); } }
function stat(acc, k, d = 1) { acc.stats = acc.stats || {}; acc.stats[k] = (acc.stats[k] || 0) + d; const x = MPRules.XP[k]; if (x && d > 0) addXp(acc, x * d, MPRules.XP_LIFE.has(k)); }
// 경험치 (12/10): 관리자 배수(NUM.xpMul) · 생활은 하루 상한(NUM.xpLifeCap, 게임 날짜 기준). 레벨은 MPRules.levelOf(acc.xp). 접속한 사람에게는 아래 xpTick 이 보냄
function addXp(acc, n, life) {
  n = Math.round(n * (NUM.xpMul ?? 1)); if (!acc || !(n > 0)) return 0;
  if (life) { const day = gameDayKey(); if (!acc.xpDay || acc.xpDay.day !== day) acc.xpDay = { day, life: 0 }; const left = Math.max(0, (NUM.xpLifeCap | 0) - acc.xpDay.life); n = Math.min(n, left); if (n <= 0) return 0; acc.xpDay.life += n; }
  acc.xp = Math.max(0, acc.xp | 0) + n; dirty = true; return n;
}
const LV_MILESTONE = { 10: '🎓 Lv10! 직업을 고를 수 있어요 (L)', 20: '🎓 Lv20! 각성2 전직을 할 수 있어요 (L)', 40: '🎓 Lv40! 각성3 전직을 할 수 있어요 (L)' };
function dexAdd(acc, k) { acc.dex = acc.dex || {}; acc.dex[k] = (acc.dex[k] | 0) + 1; } // 도감 기록 (물고기 fi_ · 식물 pl_ · 물약 po_)
function statMax(acc, k, v) { acc.stats = acc.stats || {}; if (v > (acc.stats[k] || 0)) acc.stats[k] = v; }
// 기여도: 어느 나라를 위해 한 일 (나라를 옮겨도 예전 나라 점수는 그 나라 기록으로 남음) · cap: 하루 상한 이름 (게임 날짜 기준)
function contrib(acc, nid, pts, cap) {
  if (!acc || !nid || !(pts > 0)) return 0;
  if (cap) { const C = MPRules.CONTRIB.dayCap[cap] || 0, day = gameDayKey(); acc.cday = acc.cday && acc.cday.day === day ? acc.cday : { day }; const left = C - (acc.cday[cap] || 0); if (left <= 0) return 0; pts = Math.min(pts, left); acc.cday[cap] = (acc.cday[cap] || 0) + pts; }
  // (축제 레이드가 생기면 그 동안은 × CONTRIB.raidX)
  acc.contrib = acc.contrib || {}; acc.contrib[nid] = Math.round(((acc.contrib[nid] || 0) + pts) * 10) / 10; dirty = true; return pts;
}
function markDay(acc) { acc.daysSeen = acc.daysSeen || {}; const d = kstDay(); if (!acc.daysSeen[d]) { acc.daysSeen[d] = 1; acc.stats = acc.stats || {}; acc.stats.days = Object.keys(acc.daysSeen).length; dirty = true; } } // 접속한 날 수 (개근상)
function addNotoriety(acc, d) { acc.notoriety = Math.round((acc.notoriety || 0) + d); acc.stats = acc.stats || {}; acc.stats.maxNotoriety = Math.max(acc.stats.maxNotoriety || 0, acc.notoriety); acc.stats.minNotoriety = Math.min(acc.stats.minNotoriety || 0, acc.notoriety); }
function placeAt(s, pos) { if (!pos) return; Object.assign(s, { x: pos.x, y: pos.y, scene: pos.scene, room: pos.room, moved: true }); Object.assign(s.acc, pos); dirty = true; send(s.ws, { t: 'warp', pos }); }

wss.on('connection', (ws) => {
  let s = null;
  let msgBudget = 40; // 초당 메시지 제한
  const refill = setInterval(() => { msgBudget = 40; }, 1000);

  const onMessage = (raw) => {
    if (--msgBudget < 0) return;
    let m;
    try { m = JSON.parse(raw); } catch (e) { return; }
    if (!s) {
      if (m.t !== 'hello') return;
      const team = Math.max(1, Math.min(TEAM_MAX, parseInt(m.team, 10) || 1));
      let token = typeof m.token === 'string' && Object.prototype.hasOwnProperty.call(state.accounts, m.token) && state.accounts[m.token] ? m.token : null;
      if (rosterOn()) { // 명단 로그인: 그 학번에 연결된 계정 + 로그인 버전이 맞아야
        const a0 = token && state.accounts[token], r0 = a0 && a0.sid && (state.roster || {})[a0.sid];
        if (!r0 || r0.token !== token || (m.lv | 0) !== (r0.lv | 0) || r0.banned) { send(ws, { t: 'needLogin', mode: 'roster', banned: !!(r0 && r0.banned) }); setTimeout(() => ws.close(4002, 'login'), 200); return; }
        r0.last = Date.now();
      } else if (GOOGLE_ID && (!token || !state.accounts[token].email)) { send(ws, { t: 'needLogin', mode: 'google', domain: LOGIN_DOMAIN }); setTimeout(() => ws.close(4002, 'login'), 200); return; } // 학교 계정 로그인 먼저
      if (!token) { token = crypto.randomBytes(12).toString('hex'); state.accounts[token] = { x: null, y: null, scene: 'ground', room: null }; }
      const acc = state.accounts[token];
      // 이름: 중복 금지. 이미 정한 이름은 그대로, 새 계정은 겹치지 않는 임시 이름
      if (!acc.nameSet) {
        if (acc.name && !nameTaken(acc.name, token)) acc.nameSet = true; // 예전 계정
        else acc.name = uniqueName(clean(m.name, 10) || '손님', token);
      }
      acc.team = team;
      acc.look = cleanLook(m.look);
      if (acc.pcoin == null) acc.pcoin = Math.max(0, state.settings.startPcoin | 0); // 처음 시작할 때 내 코인 (관리자가 정함)
      dirty = true;
      // 같은 계정으로 이미 접속 중이면 이전 접속을 끊는다
      for (const o of online.values()) if (o.token === token) o.ws.close(4000, 'replaced');
      if (acc.scene === 'inside') { const d = acc.inFrom || roomDoor(acc.room) || spawnPos(token); Object.assign(acc, { x: d.x, y: d.y, scene: 'ground', room: null }); }
      if (acc.scene === 'dungeon') { const d = acc.dgFrom || capitalPos(acc, token) || spawnPos(token); Object.assign(acc, { x: d.x, y: d.y, scene: 'ground', room: null, dgFrom: null }); } // 던전에서 끊겼으면 비석 앞
      s = { id: nextId++, ws, token, acc, x: acc.x, y: acc.y, dir: 1, moving: 0, scene: acc.scene || 'ground', room: acc.room || null, lastMove: Date.now(), known: new Set() };
      online.set(s.id, s);
      const nat = world.nationOfPlayer(token); // 나라는 건국 화면에서 세우거나 초대 코드로 들어간다
      if (nat) { world.refreshActions(nat, actionDayKey()); if (nat.memberNames) nat.memberNames[token] = acc.name; }
      ensureInv(acc); jobFix(acc); if (jobToolGive(acc)) dirty = true;
      if (!acc.rootGiven) { acc.rootGiven = 1; acc.skills = acc.skills || {}; if (Object.keys(acc.skills).length) acc.skills.root = 1; else MPRules.invAdd(acc.inv, 'ms_root_0', 1); dirty = true; } // 처음 마법석 1개 (이미 마법을 배운 사람은 마력 깨우기를 배운 걸로)
      send(ws, {
        t: 'welcome', _d: markDay(acc), xp: acc.xp | 0, xpLife: acc.xpDay && acc.xpDay.day === gameDayKey() ? acc.xpDay.life : 0, admin: !!acc.admin, chp: Object.fromEntries(Object.entries(world.s.chp || {}).map(([k, v]) => [k, Math.round(v)])), tune: state.tune, recipes: state.recipes, texts: state.texts, bgm: bgmMsg(), id: s.id, token, name: acc.name, nameSet: !!acc.nameSet, renamesLeft: NAME_CHANGES - (acc.renames || 0), pos: jailed(acc) ? jailPos(acc, token) : acc.x == null ? null : { x: acc.x, y: acc.y, scene: s.scene, room: s.room }, carry: acc.carry || null, red: acc.arrestStack | 0, jailUntil: jailed(acc) ? acc.jailUntil : 0,
        chat: nat ? (state.chats['nation:' + nat.id] || []).slice(-30) : [], emotes: EMOTES, wander: state.wander.map(({ token, ...r }) => r), board: boardPub(),
        view: nat ? world.view(nat.id, token) : null, fog: nationFog(token), owners: world.s.owner, nations: pubNations(), testMode: testMode(), foundingOpen: foundingOpen(), notice: state.notice || null,
        frags: fragList(), myFrags: myFrags(acc), side: acc.side || null, hp: acc.hp ?? NUM.pvp.hp, loot: [...LOOT.values()], picked: Object.entries(world.s.picked || {}).filter(([, t]) => MPRules.stillPicked(t, now())).map(([i]) => +i), bits: [...BIT_AT].filter(([, t]) => MPRules.bitGone(t, now())).map(([i, t]) => [i, now() - t]), rest: [...ROCK_AT].filter(([, t]) => now() - t < MPRules.MINE_REST).map(([i, t]) => [i, now() - t]), job: acc.job || null, jobStage: MPRules.jobStage(acc), natB: nat ? natBuff(nat.id) : {}, bosses: bossList(), title: acc.title || null, titles: MPRules.jobTitles(acc), tools: toolKinds(acc.inv), inv: acc.inv, can: acc.can ?? MPRules.GARDEN.canMax, skills: acc.skills || {}, slots: acc.slots || [null, null], mana: Math.min(MPRules.MANA.max, (acc.mana ?? MPRules.MANA.max) + (Date.now() - (acc.manaAt || 0)) / 1000 * MPRules.MANA.rate), pcoin: acc.pcoin || 0, hats: acc.hats || {}, bag: MPRules.invCounts(acc.inv), roomEdits: state.roomEdits, groundEdits: state.groundEdits, clock: clockMsg(), battles: world.publicBattles(), mines: world.s.mines, pal: palList(), enh: acc.enh | 0, tiles: world.s.tiles, chopped: Object.keys(world.s.chopped).map(Number), dug: Object.keys(world.s.dug || {}).map(Number), weapons: acc.weapons || {}, weapon: acc.weapon || null, startDay: gameClock().day, traps: nat ? trapsOf(nat.id) : [], stun: Math.max(0, (acc.stunUntil || 0) - Date.now()),
      });
      if (nat && nat.king === token && nat.kingName !== acc.name) { nat.kingName = acc.name; broadcastOwners(); } // 접속할 때마다 모두에게 나라 정보를 다시 보내지 않음 (전송량 절약)
      return;
    }
    switch (m.t) {
      case 'move': {
        const now = Date.now();
        const x = +m.x, y = +m.y;
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        if (jailed(s.acc) && (m.scene !== 'sky' || m.room !== 'jail' || !inCell(s.acc, s.token, x, y))) { send(ws, { t: 'warp', pos: jailPos(s.acc, s.token) }); return; }
        if ((s.deadUntil || 0) > Date.now()) return; // 쓰러진 동안은 못 움직임
        const scene = m.scene === 'sky' ? 'sky' : m.scene === 'inside' ? 'inside' : m.scene === 'dungeon' ? 'dungeon' : 'ground';
        const room = scene === 'sky' ? clean(m.room, 16) : scene === 'inside' || scene === 'dungeon' ? clean(m.room, 8) : null;
        if (scene === 'dungeon' || s.scene === 'dungeon') { // 던전: 서버가 넣고(dgEnter) 빼 줌(dgLeave) · 벽 칸 ✋
          const D = DGI.get(dgTid(s.room)), bad = scene !== 'dungeon' || s.scene !== 'dungeon' || room !== s.room || !D || x < 0 || y < 0 || x >= DG.N * 32 || y >= DG.N * 32 || MPRules.dgCell(D.M, Math.floor(x / 32), Math.floor(y / 32)) === 1;
          if (bad && s.x != null) { send(ws, { t: 'warp', pos: { x: s.x, y: s.y, scene: s.scene, room: s.room } }); return; } }
        if (scene === 'inside' && !roomOk(room, x, y)) { if (s.x == null) placeAt(s, capitalPos(s.acc, s.token) || spawnPos(s.token)); else send(ws, { t: 'warp', pos: { x: s.x, y: s.y, scene: s.scene, room: s.room } }); return; } // 가게 방 이름·크기 확인
        const sameArea = scene === s.scene && room === s.room, roomMoved = scene === 'sky' && s.scene === 'sky' && room !== s.room; // 하늘섬: 걸어서 다른 방으로
        // 훔친 걸 들고 있으면 포털·워프·순간이동 불가 (걸어서 가져가야 함)
        if (s.acc.carry && s.x != null && !roomMoved && (scene !== s.scene || room !== s.room || Math.hypot(x - s.x, y - s.y) > 160)) { send(ws, { t: 'pos', x: s.x, y: s.y, text: '훔친 걸 든 동안 ➔ 포털 · 순간이동 ✋ · 걸어서 우리 저장소로' }); return; }
        const dt = Math.min(2, Math.max(0.05, (now - s.lastMove) / 1000)); // 오래 쉬었다 보내도 2초 몫까지만
        // 순간이동 막기: 크게 건너뛰는 건 [집(수도 포털)·중립 광장·올라간 포털 자리] 로만. 테스트 모드·관리자는 자유
        const free = testMode() || s.acc.admin;
        const jump = sameArea && s.x != null && Math.hypot(x - s.x, y - s.y) > MAX_SPEED * dt + 64;
        if (jump && !free && !(scene === 'ground' && okJumpTarget(s, x, y))) { send(ws, { t: 'pos', x: s.x, y: s.y }); return; }
        if (scene === 'inside' && s.scene !== 'inside' && nbK(room) && !nbMayEnter(s, nbK(room))) { send(ws, { t: 'err', text: nbK(room).k === 'sto' ? '🔨 남의 나라 제작소는 못 들어가요 (입구에서 털기만)' : `들어갈 수 없어요` }); send(ws, { t: 'warp', pos: { x: s.x, y: s.y, scene: s.scene, room: s.room } }); return; } // 제작소: 우리 나라만
        if (scene === 'inside' && s.scene !== 'inside' && palK(room) != null && !palMayEnter(s, palK(room))) { send(ws, { t: 'err', text: '🏰 다른 나라 왕궁은 못 들어가요' }); send(ws, { t: 'warp', pos: { x: s.x, y: s.y, scene: s.scene, room: s.room } }); return; } // 왕궁: 우리 나라·동맹만
        if (!free && s.x == null && scene === 'inside') { placeAt(s, capitalPos(s.acc, s.token) || spawnPos(s.token)); return; } // 가게 안에서 시작 ✋
        if (!free && scene === 'inside' && s.scene === 'inside' && room !== s.room) { send(ws, { t: 'warp', pos: { x: s.x, y: s.y, scene: s.scene, room: s.room } }); return; } // 가게 → 다른 가게 바로 ✋
        if (!free && s.x == null && scene === 'ground' && !okJumpTarget(s, x, y)) { placeAt(s, capitalPos(s.acc, s.token) || spawnPos(s.token)); return; } // 처음 자리: 집·광장에서만 시작
        if (!free && s.x != null && scene !== s.scene) { // 땅 ↔ 하늘
          if (scene === 'inside' && (s.scene !== 'ground' || !nearRoomDoor(room, s.x, s.y))) { send(ws, { t: 'warp', pos: { x: s.x, y: s.y, scene: s.scene, room: s.room } }); return; } // 가게 문 앞에서만 들어감
          if (scene === 'sky' && (s.scene !== 'ground' || room !== 'temple' || !nearPortal(s.x, s.y))) { send(ws, { t: 'warp', pos: { x: s.x, y: s.y, scene: s.scene, room: s.room } }); return; } // 포털 앞에서만 하늘 신전으로
          if (scene === 'ground' && !okJumpTarget(s, x, y)) { placeAt(s, capitalPos(s.acc, s.token) || spawnPos(s.token)); return; } // 내려올 땐 올라간 자리·집으로
        }
        if (scene === 'sky' && s.scene === 'ground' && s.x != null) s.skyFrom = { x: s.x, y: s.y }; // 내려올 자리 기억
        if (scene === 'inside' && s.scene === 'ground' && s.x != null) s.inFrom = s.acc.inFrom = { x: s.x, y: s.y }; // 가게 나올 자리 기억
        if (scene === 'ground' && s.scene === 'inside') s.inFrom = s.acc.inFrom = null;
        if (!sameArea && !roomMoved) { for (const id of s.known) send(ws, { t: 'leave', id }); s.known.clear(); }
        if (sameArea && s.x != null && !jump) { const d = Math.hypot(x - s.x, y - s.y); if (d < 200) { s.walk = (s.walk || 0) + d / 32; if (s.walk >= 10) { stat(s.acc, 'walk', Math.floor(s.walk)); s.walk -= Math.floor(s.walk); } } } // 걸은 칸 수 (걸음왕)
        if (scene === 'ground') {
          const tx = Math.floor(x / 32), ty = Math.floor(y / 32), i = tileIdx(tx, ty), e = world.s.tiles[i];
          const myN = world.nationOfPlayer(s.token);
          if (!jump || free) fogReveal(s, tx, ty);
          // 남의 나라 방벽은 못 지나감 → 원래 자리로
          if (e && ((e.k === 'wall' && (!myN || myN.id !== e.n)) || e.k === 'water')) { send(ws, { t: 'pos', x: s.x, y: s.y }); return; } // 수로는 아무도 못 지나감
          if (Date.now() < (s.acc.stunUntil || 0) && s.x != null && sameArea && Math.hypot(x - s.x, y - s.y) > 40) { send(ws, { t: 'pos', x: s.x, y: s.y }); return; }
          const trapN = world.s.traps[i];
          if (trapN && (!myN || myN.id !== trapN)) { // 덫: 3초 동안 못 움직임
            delete world.s.traps[i]; s.acc.stunUntil = Date.now() + 3000; dirty = true;
            sendTrap(trapN, i, false); send(ws, { t: 'stun', ms: 3000, text: '덫에 걸렸어요! 3초 동안 못 움직여요' });
            notifyNation(trapN, `🪤 덫에 ${myN ? myN.name + '의 ' : ''}${s.acc.name}이(가) 걸렸어요! (${world.t[terrAtTile(tx, ty)] ? world.t[terrAtTile(tx, ty)].name : ''})`);
          }
        }
        { const nd = m.dir < 0 ? -1 : 1, nf = Math.max(0, Math.min(3, m.f | 0)), nm = m.moving ? 1 : 0; if (s.x !== x || s.y !== y || s.dir !== nd || s.face !== nf || s.moving !== nm || s.scene !== scene || s.room !== room) s.moved = true;
        if (s.x == null || Math.abs(s.x - x) + Math.abs(s.y - y) > 1 || s.scene !== scene) s.stillAt = now; // 궁수: 가만히 있던 시간
        s.x = x; s.y = y; s.dir = nd; s.face = nf; s.moving = nm; s.scene = scene; s.room = room; s.lastMove = now; }
        if (roomMoved) { const mm = meta(s); for (const o of online.values()) if (o !== s && o.known.has(s.id)) send(o.ws, { t: 'meta', p: mm }); } // 다른 사람 화면에서도 그 방 위치로
        Object.assign(s.acc, { x, y, scene, room }); dirty = true;
        break;
      }
      case 'chat': { // 채팅 3종: 팀(우리 나라) · 주변(땅에서 가까운 사람) · 하늘(하늘에 있는 모두). 감옥 안은 감옥 채팅
        const text = filterBad(clean(m.text, CHAT_MAX));
        if (!text) return;
        // 도배 방지: 0.8초 간격, 10초에 5번까지, 같은 말 3번 연속 금지 → 어기면 30초 동안 채팅 금지
        const t0 = now();
        if ((s.acc.chatBan || 0) > Date.now()) return send(ws, { t: 'chatErr', text: `🔇 선생님이 채팅을 막았어요 (${Math.ceil((s.acc.chatBan - Date.now()) / 60000)}분 남음)` });
        if (t0 < (s.muteUntil || 0)) return send(ws, { t: 'chatErr', text: `도배 방지: ${Math.ceil((s.muteUntil - t0) / 1000)}초 뒤에 채팅할 수 있어요` });
        if (t0 - (s.lastChat || 0) < 800) return;
        s.chatTimes = (s.chatTimes || []).filter((x) => t0 - x < 10000); s.chatTimes.push(t0);
        s.sameN = text === s.lastText ? (s.sameN || 1) + 1 : 1; s.lastText = text;
        if (s.chatTimes.length > 5 || s.sameN >= 3) { s.muteUntil = t0 + 30000; s.chatTimes = []; s.sameN = 0; return send(ws, { t: 'chatErr', text: '도배 방지: 30초 동안 채팅할 수 없어요' }); }
        s.lastChat = t0; stat(s.acc, 'chat');
        const myNat = world.nationOfPlayer(s.token);
        let ch = ['all', 'team', 'near', 'sky'].includes(m.ch) ? m.ch : 'all';
        if (jailed(s.acc) && ch !== 'team') ch = 'jail';
        if (ch === 'team' && !myNat) return send(ws, { t: 'chatErr', text: '나라가 없어서 팀 채팅을 쓸 수 없어요' });
        if (ch === 'sky' && s.scene !== 'sky') ch = 'all';
        if (ch === 'near' && s.scene === 'sky') ch = 'sky';
        const msg = { t: 'chat', ch, from: s.id, name: s.acc.name, nat: myNat ? myNat.name : null, text, ts: Date.now() };
        CHAT_LOG.push({ ch, name: s.acc.name, nat: msg.nat, text, ts: msg.ts }); if (CHAT_LOG.length > 300) CHAT_LOG.splice(0, CHAT_LOG.length - 300);
        let to;
        if (ch === 'team') { to = (o) => myNat.members.includes(o.token); const key = 'nation:' + myNat.id; const list = state.chats[key] || (state.chats[key] = []); list.push(msg); if (list.length > CHAT_KEEP) list.splice(0, list.length - CHAT_KEEP); dirty = true; }
        else if (ch === 'all') to = () => true; // 전체 채팅: 접속한 모두
        else if (ch === 'near') to = (o) => o === s || near(o, s);
        else if (ch === 'sky') to = (o) => o.scene === 'sky';
        else to = (o) => o.scene === 'sky' && o.room === 'jail';
        for (const o of online.values()) if (to(o)) send(o.ws, msg);
        break;
      }
      case 'emote': {
        const text = EMOTES[m.i | 0];
        if (!text || now() - (s.lastEmote || 0) < 1500) return;
        s.lastEmote = now();
        for (const o of online.values()) if (o !== s && near(o, s)) send(o.ws, { t: 'emote', id: s.id, text });
        send(ws, { t: 'emote', id: s.id, text });
        break;
      }
      case 'look': {
        s.acc.look = cleanLook(m.look); if (s.acc.look.hat && !(s.acc.hats || {})[s.acc.look.hat]) s.acc.look.hat = ''; dirty = true; // 산 머리 장식만 // 이름은 setName 으로만 바꾼다
        const mm = { t: 'meta', p: meta(s) };
        for (const o of online.values()) if (o.known.has(s.id) || o === s) send(o.ws, mm);
        break;
      }
      case 'found': case 'join': {
        if (m.t === 'found' && !foundingOpen()) return send(ws, { t: 'err', text: '건국 기간(12/14~12/15)이 끝났어요. 유랑민으로 시작해 주세요' });
        if (m.t === 'join' && (s.acc.joinBanUntil || 0) > Date.now()) return send(ws, { t: 'err', text: `나라를 떠난 지 ${NUM.joinBanH}시간이 안 됐어요 (${Math.ceil((s.acc.joinBanUntil - Date.now()) / 3600e3)}시간 뒤 가입 가능)` });
        const r = m.t === 'found' ? world.foundNation(s.token, s.acc.name, m.name, m.capital | 0, String(m.color || '')) : world.joinNation(s.token, s.acc.name, m.code, memberCap());
        if (!r.ok) return send(ws, { t: 'err', text: r.err });
        world.refreshActions(r.nation, actionDayKey());
        dirty = true; broadcastOwners(); sendViews([r.nation.id]);
        send(ws, { t: 'joined', founded: m.t === 'found', chat: (state.chats['nation:' + r.nation.id] || []).slice(-30) });
        sendMeta(s); sendNationFog(r.nation.id); natBSend(r.nation.id); // 새 국민 ↔ 나라가 밝힌 지도 합치기 · 나라 효과 다시
        if (m.t === 'join') notifyNation(r.nation.id, `${s.acc.name}님이 우리 나라에 들어왔어요`);
        break;
      }
      case 'puzzle': { // 제단 퍼즐 시작 (스도쿠·슬라이딩): 시작할 때 행동력 1
        const t = world.t[m.terr | 0]; const n = world.nationOfPlayer(s.token);
        if (!t) return;
        if (s.scene !== 'ground' || s.x == null || Math.hypot(s.x / 32 - t.altar[0] - 0.5, s.y / 32 - t.altar[1] - 0.5) > 3) return send(ws, { t: 'err', text: '제단 가까이에서만 풀 수 있어요' });
        if (!n) return send(ws, { t: 'err', text: '나라가 있어야 퍼즐 보상을 받을 수 있어요' });
        const own = world.ownerOf(t.id);
        if (world.s.gone[t.id]) return send(ws, { t: 'err', text: '균열에 삼켜진 땅이에요' });
        if (own && own !== n.id) return send(ws, { t: 'err', text: '다른 나라 땅 ➔ 비석 던전에서 수식으로 공격 (비석 가까이 E)' }); // 옛 퍼즐 공격은 던전으로 바뀜
        if (own === n.id && !stelesOf(n.id).includes(t.id)) return send(ws, { t: 'err', text: '비석이 아닌 제단 ➔ 고칠 수정 없음' });
        if (own === n.id && dgHp(t.id) >= dgMax(t.id)) return send(ws, { t: 'err', text: '우리 수정 꽉 참 · 깎였을 때 ➔ 문제 풀기 = 고치기' });
        if (!own && !world.touches(n.id, t.id)) return send(ws, { t: 'err', text: '우리 땅과 붙어 있어야 점령할 수 있어요' });
        world.refreshActions(n, actionDayKey());
        if (!own) { const blk = world.claimBlock(n, gameClock().day, actionDayKey()); if (blk) return send(ws, { t: 'err', text: blk }); }
        if (!world.useAction(n.id, actionDayKey())) return send(ws, { t: 'err', text: '오늘 행동력을 다 썼어요 (0시에 다시 10)' });
        const kind = Math.random() < 0.5 ? 'sudoku' : 'slide';
        const id = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        const board = kind === 'sudoku' ? MPRules.genSudoku() : MPRules.genSlide();
        const sec = kind === 'sudoku' ? NUM.sudokuSec : NUM.slideSec;
        s.pending = s.acc.pending = { id, terr: t.id, kind, board, at: now(), sec, mode: own ? (own === n.id ? 'repair' : 'crystal') : 'claim' }; // 계정에도 저장 (푸는 중에 연결이 끊겼다 붙어도 이어서)
        dirty = true; sendViews([n.id]);
        send(ws, { t: 'puzzle', id, terr: t.id, kind, board, sec, mode: own ? (own === n.id ? 'repair' : 'crystal') : 'claim', dmg: NUM.crystal.dmg[kind], heal: NUM.crystal.repair });
        break;
      }
      case 'answer': { // 퍼즐 답: 스도쿠는 판 전체, 슬라이딩은 움직인 숫자 순서
        const n = world.nationOfPlayer(s.token), P = s.pending || s.acc.pending;
        if (!n) return send(ws, { t: 'answer', id: m.id, correct: false, done: true, text: '나라가 있어야 퍼즐로 점령할 수 있어요' });
        if (!P || String(P.id) !== String(m.id)) { if (P && String(P.id) !== String(m.id)) { s.pending = s.acc.pending = null; } return send(ws, { t: 'answer', id: m.id, correct: false, done: true, text: '퍼즐 기록이 없어요 (서버 재시작 · 다른 퍼즐) ➔ 다시 도전' }); }
        s.pending = P;
        if (m.giveUp) { s.pending = s.acc.pending = null; return send(ws, { t: 'answer', id: P.id, correct: false, done: true, text: '퍼즐을 그만뒀어요 (행동력 1은 쓴 걸로 쳐요)' }); }
        if (now() - P.at > (P.sec + 5) * 1000) { s.pending = s.acc.pending = null; return send(ws, { t: 'answer', id: P.id, correct: false, done: true, text: '⏰ 시간 끝 · 다시 도전 = 행동력 1' }); }
        const right = P.kind === 'sudoku' ? MPRules.checkSudoku(P.board, m.grid) : MPRules.checkSlide(P.board, m.moves);
        if (!right) return send(ws, { t: 'answer', id: P.id, correct: false, text: P.kind === 'sudoku' ? '아직 틀린 칸이 있어요' : '아직 다 맞추지 못했어요' });
        s.pending = s.acc.pending = null; dirty = true;
        stat(s.acc, 'puzzles');
        if (P.mode === 'repair') { const own3 = world.ownerOf(P.terr); if (own3 !== n.id) return send(ws, { t: 'answer', id: P.id, correct: true, done: true, text: '정답! 그런데 이미 우리 땅이 아니에요' }); // 우리 수정 고치기
          stat(s.acc, 'repairs'); contrib(s.acc, n.id, MPRules.CONTRIB.repair);
          world.s.dgh = world.s.dgh || {}; const mx = dgMax(P.terr), hp2 = Math.min(mx, dgHp(P.terr) + NUM.crystal.repair); if (hp2 >= mx) delete world.s.dgh[P.terr]; else world.s.dgh[P.terr] = hp2; dirty = true; dghAll(P.terr); dgSend(P.terr, { t: 'dgHp', hp: Math.round(hp2), max: mx }); // 비석 던전 수정을 고침
          return send(ws, { t: 'answer', id: P.id, correct: true, done: true, text: `정답! 수정을 +${NUM.crystal.repair} 고쳤어요 · ${Math.round(hp2)}/${mx}` }); }
        if (P.mode === 'crystal') { const own2 = world.ownerOf(P.terr);
          if (!own2 || own2 === n.id) { n.actions += 1; sendViews([n.id]); return send(ws, { t: 'answer', id: P.id, correct: true, done: true, text: '정답! 그새 주인이 바뀜 ➔ 행동력 1 돌려받음' }); }
          return send(ws, { t: 'answer', id: P.id, correct: true, done: true, text: hitCrystal(P.terr, n, NUM.crystal.dmg[P.kind] || 40, s) }); }
        const owner = world.ownerOf(P.terr);
        if (P.mode === 'claim' && owner) { // 푸는 동안 다른 나라(또는 팀원)가 먼저 점령 → 행동력 돌려줌
          n.actions += 1; sendViews([n.id]);
          return send(ws, { t: 'answer', id: P.id, correct: true, done: true, text: owner === n.id ? '정답! 그런데 팀원이 먼저 점령했어요 · 행동력 1을 돌려받았어요' : '정답! 그런데 다른 나라가 먼저 점령했어요 · 행동력 1을 돌려받았어요' });
        }
        const r = world.puzzleReward(n.id, P.terr, actionDayKey(), gameClock().day);
        if (r.kind === 'claim') { stat(s.acc, 'claims'); contrib(s.acc, n.id, MPRules.CONTRIB.claim); broadcastOwners(); notifyNation(n.id, `🏳 ${s.acc.name}님이 ${world.t[P.terr].name}을(를) 점령했어요`); }
        if (r.kind === 'none') { n.actions += 1; }
        sendViews([n.id]);
        send(ws, { t: 'answer', id: P.id, correct: true, done: true, text: r.kind === 'claim' ? '정답! 영토를 점령했어요' : r.kind === 'army' ? `정답! 병력 +${r.army}` : `정답! 하지만 ${r.err || '점령할 수 없어요'} · 행동력 1을 돌려받았어요` });
        break;
      }
      case 'leave': { // 나라 나가기
        const r = world.leaveNation(s.token); if (!r.ok) return send(ws, { t: 'err', text: r.err });
        s.acc.joinBanUntil = Date.now() + NUM.joinBanH * 3600e3; dirty = true;
        broadcastOwners(); if (!r.disbanded) { sendViews([r.nation.id]); notifyNation(r.nation.id, `${s.acc.name}님이 나라를 떠났어요`); natBSend(r.nation.id); }
        send(ws, { t: 'natB', b: {} });
        send(ws, { t: 'left', text: r.disbanded ? `나라를 해체했어요 · 이제 유랑민이에요 (${NUM.joinBanH}시간 동안 가입 불가)` : `나라를 떠났어요 · 이제 유랑민이에요 (${NUM.joinBanH}시간 동안 가입 불가)` });
        sendMeta(s);
        break;
      }
      case 'kick': { // 왕이 팀원 내보내기
        const n = world.nationOfPlayer(s.token); if (!n) return;
        const r = world.kick(n.id, s.token, m.idx | 0); if (!r.ok) return send(ws, { t: 'err', text: r.err });
        const acc = state.accounts[r.key]; if (acc) acc.joinBanUntil = Date.now() + NUM.joinBanH * 3600e3;
        dirty = true; broadcastOwners(); sendViews([n.id]);
        const o = [...online.values()].find((x) => x.token === r.key);
        if (o) { send(o.ws, { t: 'left', text: `${n.name}에서 내보내졌어요 · 이제 유랑민이에요 (${NUM.joinBanH}시간 동안 가입 불가)` }); sendMeta(o); send(o.ws, { t: 'natB', b: {} }); }
        natBSend(n.id);
        notifyNation(n.id, `${acc ? acc.name : '팀원'}님을 내보냈어요`);
        break;
      }
      case 'kingTo': {
        const n = world.nationOfPlayer(s.token); if (!n) return;
        const r = world.transferKing(n.id, s.token, m.idx | 0);
        if (!r.ok) return send(ws, { t: 'err', text: r.err });
        dirty = true; broadcastOwners(); sendViews([n.id]); notifyNation(n.id, `새 왕: ${n.kingName}`);
        break;
      }
      case 'war': { const n = world.nationOfPlayer(s.token); if (n) send(ws, { t: 'view', view: world.view(n.id, s.token) }); break; }
      case 'allyMeet': { // 동맹은 왕끼리 직접 만나서: 상대 왕 옆(3칸 안)에서 계약서를 펼침
        const n = world.nationOfPlayer(s.token), o = online.get(m.id | 0), N2 = o && world.nationOfPlayer(o.token);
        if (!n || n.king !== s.token) return send(ws, { t: 'err', text: '동맹 계약은 왕만 할 수 있어요' });
        if (!o || !N2 || N2.king !== o.token) return send(ws, { t: 'err', text: '상대 나라의 왕과만 계약할 수 있어요' });
        if (o.scene !== s.scene || o.room !== s.room || s.x == null || o.x == null || Math.hypot(o.x - s.x, o.y - s.y) > NUM.allyMeetTiles * 32) return send(ws, { t: 'err', text: '두 왕이 바로 옆에 있어야 계약할 수 있어요' });
        const err = world.allyCheck(n.id, N2.id); if (err) return send(ws, { t: 'err', text: err });
        const cid = 'c' + (++contractSeq), C = { cid, a: { s, nid: n.id }, b: { s: o, nid: N2.id }, sig: {} };
        contracts.set(cid, C);
        const info = (x) => ({ nid: x.nid, nation: world.nation(x.nid).name, king: x.s.acc.name, color: world.nation(x.nid).color });
        for (const [side, x] of [['a', C.a], ['b', C.b]]) send(x.s.ws, { t: 'contract', cid, me: side, a: info(C.a), b: info(C.b) });
        break;
      }
      case 'contractSign': case 'contractCancel': {
        const C = contracts.get(String(m.cid || '')); if (!C) return;
        const side = C.a.s === s ? 'a' : C.b.s === s ? 'b' : null; if (!side) return;
        const both = (msg) => { for (const x of [C.a, C.b]) send(x.s.ws, msg); };
        if (m.t === 'contractCancel') { contracts.delete(C.cid); both({ t: 'contractEnd', cid: C.cid, text: `${s.acc.name} 왕이 계약서를 찢었어요` }); break; }
        const sig = String(m.sig || ''); if (!/^data:image\/png;base64,/.test(sig) || sig.length > 60000) return;
        C.sig[side] = sig; both({ t: 'contractSig', cid: C.cid, side, sig });
        if (C.sig.a && C.sig.b) {
          contracts.delete(C.cid);
          if (Math.hypot(C.a.s.x - C.b.s.x, C.a.s.y - C.b.s.y) > NUM.allyMeetTiles * 32 * 2) return both({ t: 'contractEnd', cid: C.cid, text: '두 왕이 멀어져서 계약이 무효가 됐어요' });
          const r = world.allyForm(C.a.nid, C.b.nid); if (!r.ok) return both({ t: 'contractEnd', cid: C.cid, text: r.err });
          dirty = true; sendViews(r.members); broadcastOwners(); both({ t: 'contractDone', cid: C.cid });
          for (const x of r.members) notifyNation(x, `🤝 동맹 계약 체결! ${r.members.map((y) => world.nation(y).name).join(' · ')}`);
        }
        break;
      }
      case 'allyLeave': case 'allyJoin': { // 동맹 나가기(언제든) · 참전 (왕만)
        const n = world.nationOfPlayer(s.token); if (!n) return;
        if (n.king !== s.token) return send(ws, { t: 'err', text: '동맹은 왕만 정할 수 있어요' });
        const T2 = String(m.nid || '');
        if (false) { const r = world.allyPropose(n.id, T2); if (!r.ok) return send(ws, { t: 'err', text: r.err }); dirty = true; sendViews([n.id, T2]); notifyNation(T2, `🤝 ${n.name}이(가) 동맹을 제안했어요 · 왕이 나라 창(B) → 동맹에서 받을 수 있어요`); send(ws, { t: 'ok', text: '동맹을 제안했어요' }); }
        else if (m.t === 'allyAnswer') { const before = world.allyGroup(T2); const r = world.allyAnswer(n.id, T2, !!m.yes); if (!r.ok) return send(ws, { t: 'err', text: r.err }); dirty = true; if (r.declined) { sendViews([n.id, T2]); notifyNation(T2, `🤝 ${n.name}이(가) 동맹 제안을 거절했어요`); } else { sendViews(r.members); broadcastOwners(); for (const x of r.members) notifyNation(x, `🤝 동맹 결성! ${r.members.map((y) => world.nation(y).name).join(' · ')}`); } void before; }
        else if (m.t === 'allyLeave') { const r = world.allyLeave(n.id); if (!r.ok) return send(ws, { t: 'err', text: r.err }); dirty = true; sendViews([n.id, ...r.left]); broadcastOwners(); for (const x of r.left) notifyNation(x, `🤝 ${n.name}이(가) 동맹에서 나갔어요`); send(ws, { t: 'ok', text: '동맹에서 나왔어요' }); }
        else { const r = world.allyJoin(n.id, m.battle | 0, m.troops); if (!r.ok) return send(ws, { t: 'err', text: r.err }); dirty = true; const b = r.battle, main = r.side === 'att' ? b.att : b.def; sendViews([n.id, main]); notifyNation(main, `🤝 동맹 ${n.name}이(가) ${world.t[b.target].name} 전투에 참전했어요! (병력 ${m.troops.reduce((x, y) => x + (y | 0), 0)})`); send(ws, { t: 'ok', text: '참전했어요 · 이 병력은 뺄 수 없어요' }); }
        break;
      }
      case 'moveCapital': { // 천도 (왕)
        const n = world.nationOfPlayer(s.token); if (!n) return;
        if (n.king !== s.token) return send(ws, { t: 'err', text: '천도는 왕만 할 수 있어요' });
        const before = storageOf(n), old = n.capital;
        const r = world.moveCapital(n.id, m.terr | 0, Date.now()); if (!r.ok) return send(ws, { t: 'err', text: r.err });
        if (before) { n.extraStores = (n.extraStores || []).concat([before]); delete n.storePos; } // 옛 저장소 건물은 입구로 남고, 본 저장소는 새 수도로
        delete n.portalPos; // 하늘 포털도 새 수도로
        dirty = true; broadcastOwners(); sendViews([n.id]);
        notifyNation(n.id, `🏰 천도! 수도가 ${world.t[old].name || old}에서 ${world.t[n.capital].name || n.capital}(으)로 옮겨졌어요`);
        break;
      }
      case 'redeem': { // 쿠폰: 한 번 쓰면 모두에게 사라진다
        if (now() - (s.lastRedeem || 0) < 1500) return send(ws, { t: 'redeem', ok: false, text: '잠시 후 다시 입력해 주세요' });
        s.lastRedeem = now();
        const raw = String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
        const code = /^MP[A-Z0-9]{8}$/.test(raw) ? `MP-${raw.slice(2, 6)}-${raw.slice(6)}` : '';
        const c = code && state.coupons[code];
        if (!c) return send(ws, { t: 'redeem', ok: false, text: '없는 코드예요. 다시 확인해 주세요' });
        if (c.used) return send(ws, { t: 'redeem', ok: false, text: '이미 사용된 코드예요' });
        const n = world.nationOfPlayer(s.token), r = c.r || {};
        if (r.item) { // 12/10: 물건 쿠폰 → 내 가방
          if (MPRules.invRoom(ensureInv(s.acc), r.item) < (r.n | 0 || 1)) return send(ws, { t: 'redeem', ok: false, text: '가방 자리가 모자라요. 칸을 비우고 다시 입력해 주세요 (코드는 그대로예요)' });
          const left = MPRules.invAdd(ensureInv(s.acc), r.item, r.n | 0 || 1);
          c.used = { name: s.acc.name, nation: n ? n.name : '', ts: Date.now() }; dirty = true; send(ws, invMsg(s.acc)); send(ws, { t: 'redeem', ok: true, text: `받았어요: ${itemNameS(r.item)} ×${(r.n | 0 || 1) - left} (내 가방)` }); break; }
        if (r.pcoin || r.coin) { const v = (r.pcoin | 0) + (r.coin | 0); c.used = { name: s.acc.name, nation: n ? n.name : '', ts: Date.now() }; addPcoin(s, v, '쿠폰'); send(ws, { t: 'redeem', ok: true, text: `받았어요: 내 돈 +${v}` }); break; } // 개인 돈 (예전 '코인' 쿠폰도 개인 돈으로)
        if (!n) return send(ws, { t: 'redeem', ok: false, text: '나라에 들어간 뒤에 쓸 수 있어요' }); // 옛 쿠폰(병력·첩보)만
        for (const [k, v] of Object.entries(r)) { if (k === 'army') n.army += v; else if (k === 'intel') n.intelAny = (n.intelAny || 0) + v; }
        c.used = { name: s.acc.name, nation: n.name, ts: Date.now() }; dirty = true;
        sendViews([n.id]);
        send(ws, { t: 'redeem', ok: true, text: `받았어요: ${Object.entries(r).map(([k, v]) => `${{ army: '병력', intel: '첩보' }[k] || k} +${v}`).join(', ')} (우리 나라)` });
        break;
      }
      case 'setName': { // 이름 정하기 (처음은 무료) / 바꾸기 (3번까지)
        const name = clean(m.name, 10);
        if (name.replace(/\s/g, '').length < 2) return send(ws, { t: 'name', ok: false, text: '이름은 2글자 이상이에요' });
        if (filterBad(name) !== name) return send(ws, { t: 'name', ok: false, text: '쓸 수 없는 말이 들어 있어요' });
        if (s.acc.nameSet && normName(name) === normName(s.acc.name)) { s.acc.name = name; dirty = true; return send(ws, { t: 'name', ok: true, name, left: NAME_CHANGES - (s.acc.renames || 0) }); }
        if (nameTaken(name, s.token)) return send(ws, { t: 'name', ok: false, text: `'${name}'은(는) 이미 누가 쓰고 있어요` });
        if (s.acc.nameSet) { if ((s.acc.renames || 0) >= NAME_CHANGES) return send(ws, { t: 'name', ok: false, text: `이름은 ${NAME_CHANGES}번까지만 바꿀 수 있어요` }); s.acc.renames = (s.acc.renames || 0) + 1; }
        s.acc.name = name; s.acc.nameSet = true; dirty = true;
        const n = world.nationOfPlayer(s.token); if (n) { if (n.memberNames) n.memberNames[s.token] = name; if (n.king === s.token) n.kingName = name; sendViews([n.id]); broadcastOwners(); }
        sendMeta(s);
        send(ws, { t: 'name', ok: true, name, left: NAME_CHANGES - (s.acc.renames || 0) });
        break;
      }
      case 'chop': { // 나무 베기 (화면에서 2초 게이지가 찬 뒤 보냄)
        const x = m.x | 0, y = m.y | 0, i = tileIdx(x, y);
        const axe = needTool(s, 'axe'); // 도끼를 손에 들어야만 벰
        if (!axe) return send(ws, { t: 'err', text: '🪓 도끼를 손에 들기 (F · 숫자키) ➔ 베기' });
        if (now() - (s.lastChop || 0) < NUM.chopSec * 900) return;
        { const e = world.s.tiles[i]; if (e && e.k === 'sapling' && nextTo(s, x, y)) { // 묘목이 다 자란 나무 → 베면 풀밭으로
          if (Date.now() - e.tree.at < e.tree.d) return send(ws, { t: 'err', text: '아직 다 자라지 않았어요' });
          s.lastChop = now(); delete world.s.tiles[i]; stat(s.acc, 'chop'); dirty = true; const got = axe ? MPRules.GARDEN.treeWood : 1, sap = Math.random() < MPRules.GARDEN.saplingChance + 0.25;
          addMat(s, 'm_wood', got); if (sap) addMat(s, 'm_sapling', 1); if (axe) wearTool(s, 'axe'); const msg = JSON.stringify({ t: 'chopped', i, grown: 1 }); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg); sendTile(i);
          return send(ws, { t: 'ok', text: `🪵 목재 +${got}${sap ? ' · 🌱 묘목 +1' : ''} (내 가방)` }); } }
        if (!nextTo(s, x, y) || !treeHere(x, y) || world.s.chopped[i]) return send(ws, { t: 'err', text: '벨 수 있는 나무가 없어요' });
        s.lastChop = now(); world.s.chopped[i] = 1; stat(s.acc, 'chop'); { const tk = MPRules.treeKind(tileAt(x, y), x, y); if (tk) dexAdd(s.acc, 'pl_' + tk); } dirty = true;
        const got = axe ? NUM.woodPerTree : 1, sap = Math.random() < MPRules.GARDEN.saplingChance; addMat(s, 'm_wood', got); if (sap) addMat(s, 'm_sapling', 1); if (axe) wearTool(s, 'axe');
        const msg = JSON.stringify({ t: 'chopped', i }); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg);
        send(ws, { t: 'ok', text: `🪵 목재 +${got}${sap ? ' · 🌱 묘목 +1' : ''} (내 가방)` });
        break;
      }
      case 'till': case 'water': case 'fillCan': case 'sapling': case 'hole': { // 텃밭: 괭이질 · 물 주기 · 물뿌리개 채우기 · 묘목 심기 · 삽으로 땅 파기
        const G = MPRules.GARDEN, x = m.x | 0, y = m.y | 0, i = tileIdx(x, y), e = world.s.tiles[i], ADM = !!s.acc.admin;
        if (!nextTo(s, x, y, 2.4)) return send(ws, { t: 'err', text: '너무 멀어요' });
        if (m.t === 'fillCan') { if (!needTool(s, 'can')) return; const wet = tileAt(x, y) === TT.WATER || (e && (e.k === 'water' || e.canal)); if (!wet) return send(ws, { t: 'err', text: '물가에서 채워요' }); s.acc.can = G.canMax; dirty = true; return send(ws, { t: 'can', n: s.acc.can, text: `💧 물뿌리개를 가득 채웠어요 (${G.canMax}번)` }); }
        const n = world.nationOfPlayer(s.token);
        if (m.t === 'hole') { // 삽: 빈 풀밭을 파서 구덩이 (묘목은 구덩이에만) · 구덩이에 다시 R = 메우기
          if (palAt(x, y)) return send(ws, { t: 'err', text: '🏰 왕궁 안에서는 못 파요' }); if (palReserved(x, y)) return send(ws, { t: 'err', text: PAL_RES });
          if (!needTool(s, 'shovel')) return send(ws, { t: 'err', text: '삽을 손에 들어요' });
          if (zoneOf(s) === 1 || zoneAt(x, y) === 1) return send(ws, { t: 'err', text: NO_BUILD });
          if (now() - (s.lastTill || 0) < 450) return;
          if (e && e.k === 'hole') { delete world.s.tiles[i]; s.lastTill = now(); dirty = true; sendTile(i); return; }
          const own = world.ownerOf(terrAtTile(x, y)); if (own && (!n || own !== n.id)) return send(ws, { t: 'err', text: '다른 나라 땅이에요' });
          if (e || tileAt(x, y) !== TT.GRASS || (treeHere(x, y) && !world.s.chopped[i])) return send(ws, { t: 'err', text: '빈 풀밭만 팔 수 있어요' });
          s.lastTill = now(); world.s.tiles[i] = { k: 'hole', n: n ? n.id : null, at: Date.now() }; dirty = true; sendTile(i); wearTool(s, 'shovel'); stat(s.acc, 'dig'); return;
        }
        if (m.t === 'sapling') { // 묘목: 삽으로 판 구덩이에만 심음 (다른 나라 땅은 안 됨)
          const own = world.ownerOf(terrAtTile(x, y)); if (own && (!n || own !== n.id)) return send(ws, { t: 'err', text: '다른 나라 땅에는 못 심어요' });
          if (!e || e.k !== 'hole') return send(ws, { t: 'err', text: '삽으로 땅을 먼저 파요' });
          if (!ADM && !takeItems(s, { m_sapling: 1 })) return send(ws, { t: 'err', text: '묘목이 없어요 · 나무를 베면 가끔 나와요' });
          if (!ADM) sendInv(s);
          world.s.tiles[i] = { k: 'sapling', n: n ? n.id : null, tree: { at: Date.now(), d: Math.round(G.treeMin * 60e3 * (jobOf(s) === 'gardener' ? 1 / MPRules.JOBS.gardener.grow[jobSt(s) - 1] : 1) / (+process.env.CROP_FAST || 1)) } };
          dirty = true; sendTile(i); stat(s.acc, 'plant'); return send(ws, { t: 'ok', text: `🌱 ${Math.round(world.s.tiles[i].tree.d / 60e3)}분 뒤 나무` });
        }
        if (!n && !(m.t === 'water' && e && e.k === 'sapling')) return send(ws, { t: 'err', text: '나라가 있어야 밭을 가꿀 수 있어요' });
        if (m.t === 'till') {
          if (palAt(x, y)) return send(ws, { t: 'err', text: '🏰 왕궁 안에서는 못 일궈요' }); if (palReserved(x, y)) return send(ws, { t: 'err', text: PAL_RES });
          if (!needTool(s, 'hoe')) return send(ws, { t: 'err', text: '괭이가 있어야 해요 · 작업대에서 만들어요' });
          if (now() - (s.lastTill || 0) < G.tillSec * 800) return;
          if (world.ownerOf(terrAtTile(x, y)) !== n.id) return send(ws, { t: 'err', text: '우리 나라 땅에서만 일굴 수 있어요' });
          if (e || tileAt(x, y) !== TT.GRASS || (treeHere(x, y) && !world.s.chopped[i])) return send(ws, { t: 'err', text: '빈 풀밭만 일굴 수 있어요' });
          s.lastTill = now(); world.s.tiles[i] = { k: 'farm', n: n.id, id: 'farm', till: 1 }; dirty = true; sendTile(i); stat(s.acc, 'till'); wearTool(s, 'hoe'); return send(ws, { t: 'ok', text: '🟫 밭 완성 ➔ 씨앗 심기 (G)' });
        }
        if (!e || !(e.k === 'sapling' || (e.k === 'farm' && n && e.n === n.id))) return send(ws, { t: 'err', text: '우리 밭이나 묘목에만 할 수 있어요' });
        if (m.t === 'water') {
          if (!needTool(s, 'can')) return send(ws, { t: 'err', text: '물뿌리개가 있어야 해요' });
          const left = ADM ? G.canMax : s.acc.can ?? G.canMax; if (left <= 0) return send(ws, { t: 'err', text: '물뿌리개가 비었어요 · 물가에서 E로 채워요' });
          if ((e.wet || 0) > Date.now() && !(e.crop && !e.crop.wt) && !(e.tree && !e.tree.wt)) return send(ws, { t: 'err', text: '이미 촉촉해요' });
          if (!ADM) s.acc.can = left - 1; e.wet = Date.now() + G.wetMin * 60e3; let boost = '';
          for (const c of [e.crop, e.tree]) if (c && !c.wt) { const rest = c.d - (Date.now() - c.at); if (rest > 0) { c.at -= rest * G.waterCut; boost = ' · 남은 시간 30% 줄었어요'; } c.wt = 1; }
          dirty = true; sendTile(i); stat(s.acc, 'water'); const msg = JSON.stringify({ t: 'watered', i, by: s.id }); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg);
          return send(ws, { t: 'can', n: s.acc.can ?? G.canMax, text: `💧 물을 줬어요${boost} (남은 물 ${ADM ? '∞' : s.acc.can})` });
        }
        return;
      }
      case 'dig': { // 산 캐기 (12/8): 곡괭이로 · 산은 안 없어지고 여러 번 · 한 번 캐면 그 칸은 쉼(NUM.mineRestSec) · 돌 2 + 철 1 (NUM.mineOre / 몬스터 지역 mineOreMon)
        const x = m.x | 0, y = m.y | 0, i = tileIdx(x, y);
        if (now() - (s.lastChop || 0) < NUM.chopSec * 900) return;
        if (!needTool(s, 'pick')) return send(ws, { t: 'err', text: '곡괭이가 있어야 산을 캘 수 있어요' });
        if (!nextTo(s, x, y) || tileAt(x, y) !== TT.MOUNTAIN) return send(ws, { t: 'err', text: '캘 수 있는 산이 없어요' });
        { const left = MPRules.MINE_REST - (now() - (ROCK_AT.get(i) || 0)); if (left > 0) return send(ws, { t: 'err', text: `쉬는 바위 · ${Math.ceil(left / 1000)}초 뒤 ✅ (옆 칸 캐기)` }); }
        const ore = Math.random() < (MPRules.isMonZone(zoneAt(x, y)) ? MPRules.MINE_ORE_MON : MPRules.MINE_ORE); s.lastChop = now(); ROCK_AT.set(i, now()); give(s, 'm_stone', 2); if (ore) give(s, 'm_ore', 1); wearTool(s, 'pick'); stat(s.acc, 'dig'); stat(s.acc, 'stone', 2); if (ore) stat(s.acc, 'ore'); dirty = true;
        const msg = JSON.stringify({ t: 'rock', i }); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg);
        send(ws, { t: 'ok', text: `⛏ 돌 +2${ore ? ' · ✨ 철 +1' : ''} (내 가방) · 이 칸은 3분 쉬어요` });
        break;
      }
      case 'buyWeapon': { // 3일차부터: 대장장이 천사에게 내 코인으로 무기 사기 (사면 바로 듦)
        if (!NUM.pvp.on) return send(ws, { t: 'err', text: '무기 상점은 지금 닫혀 있어요' });
        if (!inTown(s, 'frg')) return send(ws, { t: 'err', text: '⚒ 무기 = 광장 대장간 볼트에게' }); // 12/10 하늘 상점가 → 광장 대장간
        if (gameClock().day < NUM.weaponDay) return send(ws, { t: 'err', text: `무기 상점은 ${NUM.weaponDay}일차에 열려요` });
        const w = String(m.w || ''), W4 = MPRules.WEAPONS[w]; if (!W4 || !W4.price) return;
        s.acc.weapons = s.acc.weapons || {}; if (s.acc.weapons[w]) return send(ws, { t: 'err', text: '이미 가지고 있어요' });
        if ((s.acc.pcoin || 0) < W4.price) return send(ws, { t: 'err', text: `내 코인이 ${W4.price - (s.acc.pcoin || 0)} 모자라요` });
        s.acc.pcoin -= W4.price; s.acc.weapons[w] = 1; s.acc.weapon = w; dirty = true;
        send(ws, { t: 'weapons', weapons: s.acc.weapons, weapon: s.acc.weapon, pcoin: s.acc.pcoin, text: `⚔ ${W4.name}을(를) 샀어요! 바로 들었어요 (R로 공격)` }); sendMeta(s); break;
      }
      case 'equipWeapon': { const w = String(m.w || ''); if (w && !(s.acc.weapons || {})[w]) return; s.acc.weapon = w || null; dirty = true; send(ws, { t: 'weapons', weapons: s.acc.weapons || {}, weapon: s.acc.weapon, text: w ? `${MPRules.WEAPONS[w].name}을(를) 들었어요` : '무기를 내려놓았어요 (맨주먹)' }); sendMeta(s); break; }
      case 'mineStart': { if (!needTool(s, 'pick')) return send(ws, { t: 'err', text: '곡괭이가 있어야 캐요 · 작업대에서 재료로 만들어요' }); s.mining = { tid: m.terr | 0, at: now() }; return; } // 곡괭이질 시작 (꾹 누르기)
      case 'mine': { // 금광: 영토마다 하루 1번, 사람마다 · 곡괭이로 꾹 눌러야 함
        const n = world.nationOfPlayer(s.token); const tid = m.terr | 0;
        const mp = mineOf(tid); if (!mp || !nextTo(s, mp[0], mp[1], 2.2)) return send(ws, { t: 'err', text: '금광 바로 옆에서 캐요' });
        const day = gameDayKey(); s.acc.mined = s.acc.mined && s.acc.mined.day === day ? s.acc.mined : { day, ids: [] };
        if (s.acc.mined.ids.includes(tid)) return send(ws, { t: 'err', text: '이 금광은 오늘 이미 캤어요' });
        if (!s.mining || s.mining.tid !== tid || now() - s.mining.at < NUM.mineHoldMs - 300) return; s.mining = null;
        const got = Math.round((300 + Math.floor(Math.random() * 31) * 10) * (m.grade === 'perfect' ? 1.2 : 1)); // 문제를 빨리 맞히면 +20%
        const ore = Math.max(2, Math.round(got / 100)); s.acc.mined.ids.push(tid); addMat(s, 'm_ore', ore); wearTool(s, 'pick'); dirty = true;
        send(ws, { t: 'mined', terr: tid, text: `금광에서 철 ${ore}개를 캤어요 (내 가방)` });
        break;
      }
      case 'buy': { // 광장 건축 상점(아라엘 · 건축물) · 물약제작소(플로라 · 씨앗·비료) — 12/10 하늘 상점가에서 옮김
        const n = world.nationOfPlayer(s.token);
        if (!n) return send(ws, { t: 'err', text: '나라 있어야 ✅ (나라 저장소에서 내요)' });
        if (!inTown(s, ['bld', 'pot'])) return send(ws, { t: 'err', text: '🧱 광장 건축 상점 · ⚗ 물약제작소 안에서 사요' });
        const item = String(m.item), cnt = Math.max(1, Math.min(50, m.n | 0));
        let cost, label;
        if (item.startsWith('tool_')) return send(ws, { t: 'err', text: '도구는 작업대에서 재료로 만들어요' });
        const B = BUILD_BY[item], mc = MPRules.costOf(B);
        if (B && MPRules.BUILD_RECIPE[item]) return send(ws, { t: 'err', text: '건축 자재 = 우리 제작소 안 제작대에서' });
        if (B && B.cat !== 'crop' && mc) { // 건축물: 나라 저장소의 목재·돌·철으로 만들기 (나라 코인 없음)
          if (!inTown(s, 'bld')) return send(ws, { t: 'err', text: '🧱 건축물 = 광장 건축 상점 아라엘에게' });
          const lack = Object.entries(mc).filter(([k, v]) => (n[k] || 0) < v * cnt).map(([k, v]) => `${MPRules.MAT_NAME[k]} ${v * cnt - (n[k] || 0)}`);
          if (lack.length) return send(ws, { t: 'err', text: `저장소 재료 부족: ${lack.join(', ')} ➔ 채집해서 넣기` });
          for (const [k, v] of Object.entries(mc)) n[k] -= v * cnt;
          n.items = normItems(n.items); n.items[item] = (n.items[item] || 0) + cnt; dirty = true; sendViews([n.id]);
          notifyNation(n.id, `🔨 ${s.acc.name}님이 ${B.name} ${cnt}개를 만들었어요 (${MPRules.costText(mc, cnt)})`); break;
        }
        // 씨앗·비료: 내 코인으로 사서 나라 저장소에
        if (B && (B.cat === 'seed' || B.cat === 'fert')) { if (!inTown(s, 'pot')) return send(ws, { t: 'err', text: '🌱 씨앗 = 광장 물약제작소 플로라에게' }); cost = (B.price ?? 0) * cnt; label = `${B.name} ${cnt}개`; }
        else return;
        if ((s.acc.pcoin || 0) < cost) return send(ws, { t: 'err', text: `내 코인이 ${cost - (s.acc.pcoin || 0)} 모자라요` });
        addPcoin(s, -cost, label);
        n.items = normItems(n.items); n.items[item] = (n.items[item] || 0) + cnt;
        dirty = true; sendViews([n.id]);
        notifyNation(n.id, `🛒 ${s.acc.name}님이 내 코인으로 ${label}을(를) 사서 저장소에 넣었어요`);
        break;
      }
      case 'place': case 'pickup': { // 우리 땅에 건축물 놓기 / 거두기. 바닥·벽은 한 번에 최대 9칸 (1칸·가로3·세로3·3×3)
        const n = world.nationOfPlayer(s.token); if (!n) return send(ws, { t: 'err', text: '나라가 있어야 설치할 수 있어요' });
        const B = BUILD_BY[String(m.id || '')] || (m.k === 'trap' ? BUILD_BY.trap : null), k = B ? B.cat : null; // k: floor·wall·deco·trap
        let list = Array.isArray(m.tiles) ? m.tiles.slice(0, 9) : [[m.x, m.y]];
        if ((k === 'trap' || k === 'deco') && m.t === 'place') list = list.slice(0, 1);
        if (m.t === 'place' && (k === 'seed' || k === 'fert' || k === 'crop')) return; // 씨앗·비료는 plant·fert로
        list = list.map((p) => [p[0] | 0, p[1] | 0]);
        n.items = normItems(n.items);
        let done = 0, why = '';
        for (const [x, y] of list) {
          const i = tileIdx(x, y);
          if (!nextTo(s, x, y, 3.6)) { why = '너무 멀어요'; continue; }
          const own = world.ownerOf(terrAtTile(x, y)) === n.id;
          if (m.t === 'pickup' && world.s.tiles[i] && world.s.tiles[i].k === 'bridge' && world.s.tiles[i].n === n.id) { const e = world.s.tiles[i]; if (e.canal) world.s.tiles[i] = { k: 'water', n: n.id, id: 'canal' }; else delete world.s.tiles[i]; n.items[e.id] = (n.items[e.id] || 0) + 1; sendTile(i); done++; continue; } // 다리 거두기 (수로 위였으면 수로로)
          if (m.t === 'place' && k === 'bridge') { // 다리: 물 위에만, 우리 땅이거나 우리 땅·우리 다리에 붙은 물
            const cur = world.s.tiles[i], onCanal = cur && cur.k === 'water' && cur.n === n.id;
            if (!(tileAt(x, y) === TT.WATER && !cur) && !onCanal) { why = '다리는 물(강·호수·우리 수로) 위에만 놓아요'; continue; }
            const touch = own || [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => { const q = world.s.tiles[tileIdx(x + dx, y + dy)]; return (tileAt(x + dx, y + dy) !== TT.WATER && world.ownerOf(terrAtTile(x + dx, y + dy)) === n.id) || (q && q.k === 'bridge' && q.n === n.id); });
            if (!touch) { why = '우리 땅이나 우리 다리에 이어서 놓아요'; continue; }
            if (!(n.items[B.id] > 0)) { why = '저장소에 남은 게 없어요 (하늘 건축 상점에서 사요)'; break; }
            n.items[B.id]--; done++; world.s.tiles[i] = { k: 'bridge', n: n.id, id: B.id }; if (onCanal) world.s.tiles[i].canal = 1; sendTile(i); continue;
          }
          if (!own) { why = '우리 나라 땅에만 놓을 수 있어요'; continue; }
          if (m.t === 'pickup') {
            const e = world.s.tiles[i];
            if (e && e.n === n.id && e.crop) { why = '작물이 자라는 밭은 못 거둬요 (수확 먼저)'; continue; }
            if (e && e.n === n.id) { const id = tileItem(e); if (e.under) world.s.tiles[i] = { k: 'floor', n: n.id, id: e.under }; else delete world.s.tiles[i]; if (id && !e.till) n.items[id] = (n.items[id] || 0) + 1; sendTile(i); done++; } // 괭이로 일군 밭은 되돌려도 물건이 안 생김 · 위에 놓인 것부터 거둠 (밑의 바닥은 남음)
            else if (world.s.traps[i] === n.id) { delete world.s.traps[i]; n.items.trap = (n.items.trap || 0) + 1; sendTrap(n.id, i, false); done++; }
            continue;
          }
          if (!k) return;
          if (!(n.items[B.id] > 0)) { why = '저장소에 남은 게 없어요 (하늘 건축 상점에서 사요)'; break; }
          if (!walkableTerrain(tileAt(x, y)) || treeHere(x, y) && !world.s.chopped[i]) { why = '놓을 수 없는 칸이 있어요'; continue; }
          if (reservedTile(x, y)) { why = palReserved(x, y) && !palAt(x, y) ? PAL_RES : '제단·포털·저장소 바로 옆엔 못 놓아요'; continue; }
          if ((k === 'wall' || k === 'water') && steleGuard(x, y)) { why = '비석(제단) 둘레 9×9엔 벽·수로를 못 놓아요 (길 막기 ✋)'; continue; } // 12/11 가두리 막기
          const cur = world.s.tiles[i], mineFloor = cur && cur.k === 'floor' && cur.n === n.id;
          if ((k === 'farm' || k === 'water') && cur) { why = '빈 땅에만 놓을 수 있어요'; continue; }
          if (world.s.traps[i] || (cur && !mineFloor)) { why = '이미 뭔가 놓인 칸이 있어요'; continue; } // 우리 바닥 위엔 벽·기둥·장식을 올릴 수 있음
          if (k === 'wall' && Object.values(world.s.tiles).filter((e) => e.n === n.id && e.k === 'wall').length >= NUM.maxWalls) { why = `벽·기둥은 나라당 ${NUM.maxWalls}개까지예요`; break; }
          if (k === 'farm' && Object.values(world.s.tiles).filter((e) => e.n === n.id && e.k === 'farm').length >= NUM.maxFarms) { why = `밭은 나라당 ${NUM.maxFarms}칸까지예요`; break; }
          if (k === 'water' && Object.values(world.s.tiles).filter((e) => e.n === n.id && e.k === 'water').length >= NUM.maxCanals) { why = `수로는 나라당 ${NUM.maxCanals}칸까지예요`; break; }
          if (k === 'deco' && Object.values(world.s.tiles).filter((e) => e.n === n.id && e.k === 'deco').length >= NUM.maxDeco) { why = `장식은 나라당 ${NUM.maxDeco}개까지예요`; break; }
          if (k === 'trap' && trapsOf(n.id).length >= NUM.maxTraps) { why = `덫은 나라당 ${NUM.maxTraps}개까지예요`; break; }
          if ((k === 'wall' || k === 'water') && [...online.values()].some((o) => o.scene === 'ground' && o.x != null && Math.floor(o.x / 32) === x && Math.floor(o.y / 32) === y)) { why = '사람이 서 있는 칸은 빼고 놓았어요'; continue; }
          const under = mineFloor && (k === 'wall' || k === 'deco') ? tileItem(cur) : null;
          if (mineFloor && k === 'floor') { const old = tileItem(cur); if (old === B.id) continue; n.items[old] = (n.items[old] || 0) + 1; } // 우리 바닥 위에 다른 디자인: 바꿔 깔기 (원래 바닥은 돌려받음)
          n.items[B.id]--; done++; stat(s.acc, 'builds'); if (k === 'trap') contrib(s.acc, n.id, MPRules.CONTRIB.trap, 'trap'); else if (k === 'deco') contrib(s.acc, n.id, MPRules.CONTRIB.deco, 'deco');
          if (k === 'trap') { world.s.traps[i] = n.id; sendTrap(n.id, i, true); }
          else { world.s.tiles[i] = k === 'farm' || k === 'water' ? { k, n: n.id, id: B.id } : k === 'wall' ? { k, n: n.id, id: B.id, hp: NUM.buildHp } : { k, n: n.id, id: B.id }; if (under) world.s.tiles[i].under = under; sendTile(i); }
        }
        if (done || m.t === 'place') { dirty = true; sendViews([n.id]); }
        if (!done && why) send(ws, { t: 'err', text: why });
        else if (done && why && list.length > 1) send(ws, { t: 'ok', text: `${done}칸 ${m.t === 'pickup' ? '거둠' : '놓음'} · ${why}` });
        break;
      }
      case 'fishCast': { // 낚시: 물을 바라보고 던짐 → 서버가 입질 시간을 정함
        const n = world.nationOfPlayer(s.token); if (!n) return send(ws, { t: 'err', text: '나라가 있어야 잡은 물고기를 모을 수 있어요' });
        if (!needTool(s, 'rod')) return send(ws, { t: 'err', text: '낚싯대 필요 ➔ 가방 🔨 만들기' });
        const x = m.x | 0, y = m.y | 0, e = world.s.tiles[tileIdx(x, y)];
        if (!nextTo(s, x, y, 1.8) || !(tileAt(x, y) === TT.WATER || (e && (e.k === 'water' || e.canal)))) return send(ws, { t: 'err', text: '물을 바라보고 던져요' });
        const day = gameDayKey(); s.acc.fished = s.acc.fished && s.acc.fished.day === day ? s.acc.fished : { day, n: 0 };
        const fk = jobOf(s) === 'fisher' ? MPRules.JOBS.fisher.fishMul : 1, perDay = NUM.fishPerDay * fk; // 어부: 2배
        if (s.acc.fished.n >= perDay) return send(ws, { t: 'err', text: `오늘은 물고기를 ${perDay}마리 다 잡았어요 · 내일 또!` });
        const hot = MPRules.fishHot(x, y, gameClock().day), rain = curWeather() === 'rain', [a, b] = NUM.fishBite, wait = (a + Math.random() * (b - a)) * (rain ? NUM.fishRainK : 1) * (hot ? MPRules.FISH_HOT.wait : 1) / fk * 1000; // 잘 낚이는 곳: 누구나 빨리 물지만, 알려 주는 건 낚시꾼에게만
        const skip = jobOf(s) === 'fisher' && Math.random() < (MPRules.JOBS.fisher.skipQ[jobSt(s) - 1] || 0); // 낚시꾼 각성2·3: 30%·60% 문제 없이 낚기
        s.fishing = { at: now() + wait, rain, skip, hot }; send(ws, { t: 'fishBite', wait: Math.round(wait), rain, skip: skip || undefined, hot: (hot && jobOf(s) === 'fisher') || undefined });
        break;
      }
      case 'fishCatch': { // 타이밍 결과: perfect / good / miss
        const n = world.nationOfPlayer(s.token); const F = s.fishing; s.fishing = null;
        if (!n || !F) return; const late = now() - F.at;
        if (late < -250 || late > 10000) return send(ws, { t: 'fished', fish: null, text: '물고기가 도망갔어요…' }); // 수학 문제 푸는 시간 (최대 8초)
        if (m.grade === 'skip' && F.skip) m.grade = 'good';
        if (m.grade !== 'perfect' && m.grade !== 'good') return send(ws, { t: 'fished', fish: null, text: '아깝다! 놓쳤어요' });
        const list = Object.entries(FISH).map(([k, f]) => [k, f.w * (f.rare ? (F.rain ? 1.5 : 1) * (m.grade === 'perfect' ? 1.6 : 1) * (F.hot ? MPRules.FISH_HOT.rare : 1) : 1)]);
        let r = Math.random() * list.reduce((a, [, w]) => a + w, 0), pick = list[0][0]; for (const [k, w] of list) { if ((r -= w) <= 0) { pick = k; break; } }
        const gk = jobOf(s) === 'fisher' && Math.random() < (MPRules.JOBS.fisher.goldFish[jobSt(s) - 1] || 0); // 낚시꾼 각성2·3: 황금 손맛 = 2마리 (가치 2배)
        const FJ = MPRules.JOBS.fisher, pearl = jobOf(s) === 'fisher' && Math.random() < (FJ.pearl[jobSt(s) - 1] || 0) ? FJ.pearlCoin[jobSt(s) - 1] : 0; if (pearl) { addPcoin(s, pearl, '🐚 물속 진주'); stat(s.acc, 'pearls'); } // 12/11 낚시꾼 특수 아이템
        give(s, 'fi_' + pick, gk ? 2 : 1); wearTool(s, 'rod'); s.acc.fished.n++; s.acc.dex = s.acc.dex || {}; s.acc.dex['fi_' + pick] = (s.acc.dex['fi_' + pick] | 0) + 1; stat(s.acc, 'fish'); statMax(s.acc, 'bigFish', FISH[pick].sell || 0); dirty = true; // 물고기는 내 가방
        send(ws, { t: 'fished', fish: pick, rare: !!FISH[pick].rare, gold: gk || undefined, text: `${gk ? '✨ 황금 손맛! ' : FISH[pick].rare ? '✨ ' : ''}${FISH[pick].name}${gk ? ' 2마리를' : '을(를)'} 낚았어요! (오늘 ${s.acc.fished.n}/${NUM.fishPerDay * (jobOf(s) === 'fisher' ? MPRules.JOBS.fisher.fishMul : 1)}) → 내 가방${pearl ? ` · 🐚 진주! +${pearl}코인` : ''}` });
        if (FISH[pick].gold) notifyNation(n.id, `🎣 ${s.acc.name}님이 ${FISH[pick].name}을(를) 낚았어요!`);
        break;
      }
      case 'act': { // 작업 중인 도구를 주변 사람에게 보여 주기 (낚싯대·곡괭이·도끼)
        const a = ['fish', 'mine', 'chop', 'hit', 'farm'].includes(m.a) ? m.a : null; if (s.act === a) return; s.act = a;
        for (const o of online.values()) if (o !== s && o.scene === s.scene && o.room === s.room && o.ws.readyState === 1) send(o.ws, { t: 'act', id: s.id, a, fx: m.fx | 0, fy: m.fy | 0 });
        break;
      }
      case 'plant': case 'fert': case 'harvest': { const G = MPRules.GARDEN; // 농사: 씨앗 심기(여러 칸) · 비료 주기 · 수확
        const n = world.nationOfPlayer(s.token); if (!n) return send(ws, { t: 'err', text: '나라가 있어야 농사지을 수 있어요' });
        if (!needTool(s, 'shovel')) return send(ws, { t: 'err', text: '삽 필요 ➔ 가방 🔨 만들기' });
        n.items = normItems(n.items);
        const GJ = MPRules.JOBS.gardener, gN = jobOf(s) === 'gardener' && m.t !== 'fert' ? (m.t === 'harvest' ? GJ.harvestN : GJ.plantN)[jobSt(s) - 1] || 3 : 3, reach = gN > 3 ? (Math.ceil((gN - 1) / 2) + 0.5) * Math.SQRT2 + 1 : 2.4; // 정원사 각성2·3: 10×10 · 15×15 수확 / 20×20 심기
        let list = (Array.isArray(m.tiles) ? m.tiles.slice(0, gN * gN) : [[m.x, m.y]]).map((q) => [q[0] | 0, q[1] | 0]);
        const allFarm = m.t === 'harvest' && jobOf(s) === 'gardener' && !!(GJ.harvestAll || [])[jobSt(s) - 1]; // 정원사 각성3: 우리 나라 다 자란 작물 전부 (우리 밭 옆에 서서)
        if (allFarm) { const a = list[0], e0 = a && world.s.tiles[tileIdx(a[0], a[1])]; if (!e0 || e0.k !== 'farm' || e0.n !== n.id || !nextTo(s, a[0], a[1], 2.4)) return send(ws, { t: 'err', text: '우리 밭 옆에서 해요' });
          list = Object.keys(world.s.tiles).map(Number).filter((i) => { const e = world.s.tiles[i]; return e.k === 'farm' && e.n === n.id && e.crop; }).map((i) => [i % MAP.width, Math.floor(i / MAP.width)]); }
        const B = BUILD_BY[String(m.id || '')];
        let done = 0, why = '', got = {}, gold = 0;
        for (const [x, y] of list) {
          const i = tileIdx(x, y), e = world.s.tiles[i];
          if (!allFarm && !nextTo(s, x, y, reach)) { why = '너무 멀어요'; continue; }
          if (!e || e.k !== 'farm' || e.n !== n.id) { why = '우리 밭에만 할 수 있어요'; continue; }
          if (m.t === 'plant') {
            if (!B || B.cat !== 'seed') return;
            if (e.crop) { why = '이미 심은 칸이 있어요'; continue; }
            if (!(n.items[B.id] > 0)) { why = '씨앗이 모자라요 (하늘 정원 천사에게서 사요)'; break; }
            let near = false; for (let dy = -NUM.canalRange; dy <= NUM.canalRange && !near; dy++) for (let dx = -NUM.canalRange; dx <= NUM.canalRange; dx++) { const w2 = world.s.tiles[tileIdx(x + dx, y + dy)]; if (w2 && (w2.k === 'water' || w2.canal)) { near = true; break; } }
            n.items[B.id]--; e.crop = { c: B.crop, at: Date.now(), d: Math.round(CROPS[B.crop].min * 60e3 * (near ? NUM.canalBoost : 1) * (jobOf(s) === 'gardener' ? 1 / MPRules.JOBS.gardener.grow[jobSt(s) - 1] : 1) / (+process.env.CROP_FAST || 1)), w: near ? 1 : 0 }; if ((e.wet || 0) > Date.now()) { e.crop.d = Math.round(e.crop.d * (1 - G.waterCut)); e.crop.wt = 1; }
            if (jobOf(s) === 'gardener') { const st2 = jobSt(s); if (Math.random() < (GJ.gold[st2 - 1] || 0)) e.crop.g = 1; if ((GJ.mine[st2 - 1] || 1) > 1) e.crop.k = GJ.mine[st2 - 1]; } // 정원사: 황금 작물 (5배) · 각성3이 심은 작물 1.25배
            done++; sendTile(i);
          } else if (m.t === 'fert') {
            if (!e.crop) { why = '심은 작물이 없어요'; continue; }
            if (e.crop.f) { why = '이미 비료를 준 작물이에요'; continue; }
            const left = e.crop.d - (Date.now() - e.crop.at); if (left <= 0) { why = '다 자랐어요 · 수확하세요'; continue; }
            if (!(n.items.fert > 0)) { why = '비료가 없어요 (하늘 정원 천사에게서 사요)'; break; }
            n.items.fert--; e.crop.at -= left / 2; e.crop.f = 1; done++; sendTile(i);
          } else {
            if (!e.crop) continue;
            if (Date.now() - e.crop.at < e.crop.d) { why = '아직 덜 자랐어요'; continue; }
            const c = e.crop.c, k2 = 'p_' + c, yf = CROPS[c].yield * (e.crop.g ? GJ.goldX : 1) * (e.crop.k || 1), y2 = Math.floor(yf) + (Math.random() < yf % 1 ? 1 : 0); if (e.crop.g) gold++;
            n.items[k2] = (n.items[k2] || 0) + y2; got[c] = (got[c] || 0) + y2; dexAdd(s.acc, 'pl_' + c); if (e.crop.g) dexAdd(s.acc, 'pl_g_' + c); delete e.crop; done++; sendTile(i);
          }
        }
        if (done) { dirty = true; sendViews([n.id]); stat(s.acc, m.t === 'harvest' ? 'harvest' : m.t === 'plant' ? 'plant' : 'fert', done); wearTool(s, 'shovel'); }
        if (done && m.t === 'harvest') send(ws, { t: 'ok', text: '수확! ' + Object.entries(got).map(([c, v]) => `${CROPS[c].name} ${v}개`).join(', ') + (gold ? ` · ✨ 황금 작물 ${gold}칸 (5배)` : '') + (allFarm ? ` · 🌱 우리 나라 밭 전부 ${done}칸` : '') + ' → 우리 저장소' });
        else if (done && m.t === 'fert') send(ws, { t: 'ok', text: '비료를 줬어요 · 남은 시간이 절반으로!' });
        else if (!done && why) send(ws, { t: 'err', text: why });
        break;
      }
      case 'learnSkill': { // 마법석을 칸에 끼워서 배우기 / 강화
        const key = String(m.key || ''), M = MPRules.MAGIC[key]; if (!M) return; s.acc.skills = s.acc.skills || {};
        const why = MPRules.canLearn(s.acc.skills, key, s.acc.admin ? null : { job: jobOf(s), st: jobSt(s) }); if (why) return send(ws, { t: 'err', text: why });
        const sk = MPRules.stoneKey(M.el, MPRules.MAGIC_TIER[M.tier].n);
        if (!s.acc.admin && !(MPRules.invCount(ensureInv(s.acc), sk) > 0)) return send(ws, { t: 'err', text: `${MPRules.stoneName(M.el, MPRules.MAGIC_TIER[M.tier].n)}이(가) 필요해요` });
        if (!s.acc.admin) takeItems(s, { [sk]: 1 }); s.acc.skills[key] = (s.acc.skills[key] | 0) + 1; dirty = true;
        s.acc.slots = s.acc.slots || [null, null]; if (!s.acc.slots.includes(key)) { const i = s.acc.slots.indexOf(null); if (i >= 0) s.acc.slots[i] = key; } // 빈 칸이 있으면 바로 걸어 둠
        sendInv(s); send(ws, { t: 'skills', skills: s.acc.skills, slots: s.acc.slots, text: key === 'root' ? '✨ 마력이 깨어났어요! R 키(패드는 오른쪽 아래 동그라미)를 눌러 첫 마법을 써 보세요' : `✨ ${M.name}${s.acc.skills[key] > 1 ? ` ${s.acc.skills[key]}단계로 강화` : '을(를) 배웠어요'}!` }); break;
      }
      case 'equipSkill': { // 마법 2칸 중 하나에 걸기
        const key = m.key ? String(m.key) : null, i = m.slot === 1 ? 1 : 0; s.acc.skills = s.acc.skills || {}; s.acc.slots = s.acc.slots || [null, null];
        if (key && !(s.acc.skills[key] > 0)) return; if (key) { const j = s.acc.slots.indexOf(key); if (j >= 0) s.acc.slots[j] = null; } s.acc.slots[i] = key; dirty = true;
        send(ws, { t: 'skills', skills: s.acc.skills, slots: s.acc.slots }); break;
      }
      case 'cast': { // 마법 쓰기 (R/F, 패드 동그라미)
        if (s.scene !== 'ground' || s.x == null || (s.deadUntil || 0) > now() || jailed(s.acc)) return;
        const slots = s.acc.slots || [], key = slots[m.slot === 1 ? 1 : 0], M = key && MPRules.MAGIC[key]; if (!M) return;
        const lv = (s.acc.skills || {})[key] | 0; if (!lv) return; const T = MPRules.magicCost(key); s.acc.cdAt = s.acc.cdAt || {};
        const manaNow = () => Math.min(MPRules.MANA.max, (s.acc.mana ?? MPRules.MANA.max) + (now() - (s.acc.manaAt || 0)) / 1000 * MPRules.MANA.rate);
        const ADM = !!s.acc.admin; // 관리자 계정: 마나·쿨타임·하루 1번 제한 없음
        const MP = Math.round(T.mp * MPRules.jobMpMul(s.acc, natBOf(s))); if (!ADM && manaNow() < MP) return send(ws, { t: 'err', text: `마나가 모자라요 (${MP} 필요)` });
        if (ADM) { /* 제한 없음 */ } else if (T.cd) { if (now() - (s.acc.cdAt[key] || 0) < T.cd * 1000 - 300) return; s.acc.cdAt[key] = now(); }
        else { const day = gameDayKey(); s.acc.ultDay = s.acc.ultDay || {}; if (s.acc.ultDay[key] === day) return send(ws, { t: 'err', text: '궁극기는 하루에 1번만 써요' }); s.acc.ultDay[key] = day; }
        const face = m.face | 0, D = [[0, 1], [0, -1], [-1, 0], [1, 0]][face] || [0, 1], tx = Math.floor(s.x / 32), ty = Math.floor(s.y / 32);
        let text = '', extra = {};
        if (M.eff === 'grow') { let n2 = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const e = world.s.tiles[tileIdx(tx + D[0] + dx, ty + D[1] + dy)]; if (e && e.k === 'farm' && e.crop) { const left = Math.max(0, e.crop.at + e.crop.d - Date.now()); e.crop.at -= left * Math.min(0.6, 0.2 + 0.1 * (lv - 1)); n2++; sendTile(tileIdx(tx + D[0] + dx, ty + D[1] + dy)); } } if (n2) dirty = true; text = n2 ? `🌱 밭 ${n2}칸이 쑥쑥 자랐어요` : '🌱 앞에 밭이 없어요'; }
        else if (M.eff === 'boulder' || M.eff === 'quake') { const R2 = M.eff === 'quake' ? 2 : 0; let n2 = 0; for (let dy = -R2; dy <= R2; dy++) for (let dx = -R2; dx <= R2; dx++) { const x = tx + D[0] * (R2 ? 2 : 1) + dx, y = ty + D[1] * (R2 ? 2 : 1) + dy, i = tileIdx(x, y); if (tileAt(x, y) !== TT.MOUNTAIN) continue; world.s.dug = world.s.dug || {}; world.s.dug[i] = 1; CLEAR_SET.add(i); n2++; const msg = JSON.stringify({ t: 'dug', i }); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg); } if (n2) { addMat(s, 'm_stone', n2 * 2); dirty = true; } text = n2 ? `⛰ 산 ${n2}칸을 부쉈어요 · 돌 +${n2 * 2}` : '⛰ 앞에 산이 없어요'; }
        else if (M.eff === 'gatherArea' || M.eff === 'gatherBig') { const R2 = M.eff === 'gatherBig' ? 5 : 3; world.s.picked = world.s.picked || {}; const got = {}; for (let dy = -R2; dy <= R2; dy++) for (let dx = -R2; dx <= R2; dx++) { const x = tx + dx, y = ty + dy, i = tileIdx(x, y), P2 = MPRules.plantKind(tileAt(x, y), x, y); if (!P2 || treeHere(x, y) || MPRules.stillPicked(world.s.picked[i], now())) continue; world.s.picked[i] = now(); got[P2.mat] = (got[P2.mat] || 0) + P2.n; dexAdd(s.acc, 'pl_' + P2.k); const msg = JSON.stringify({ t: 'picked', i }); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg); } for (const [k, v] of Object.entries(got)) addMat(s, k, v); dirty = true; text = Object.keys(got).length ? `🍃 ${Object.entries(got).map(([k, v]) => `${MPRules.MATS[k].name} +${v}`).join(', ')}` : '🍃 둘레에 뜯을 풀·꽃이 없어요'; }
        else if (M.eff === 'freeze' || M.eff === 'bridge') { const len = M.eff === 'bridge' ? 6 : 2 + lv, tiles = []; for (let k = 1; k <= len; k++) { const x = tx + D[0] * k, y = ty + D[1] * k; if (tileAt(x, y) === TT.WATER || tileAt(x, y) === TT.VOID) tiles.push(tileIdx(x, y)); } extra = { frozen: tiles, sec: M.eff === 'bridge' ? 30 : 10 }; text = tiles.length ? `❄ 물 ${tiles.length}칸이 얼었어요` : '❄ 앞에 물이 없어요'; }
        else if (M.eff === 'blink') { let x = tx, y = ty; for (let k = 1; k <= 4; k++) { const nx = tx + D[0] * k, ny = ty + D[1] * k; if (!walkableTerrain(tileAt(nx, ny)) || treeHere(nx, ny) && !world.s.chopped[tileIdx(nx, ny)]) break; const e = world.s.tiles[tileIdx(nx, ny)]; if (e && (e.k === 'wall' || e.k === 'water')) break; x = nx; y = ny; } if (x !== tx || y !== ty) { s.x = x * 32 + 16; s.y = y * 32 + 16; send(ws, { t: 'pos', x: s.x, y: s.y }); } }
        else if (M.eff === 'recall') { const pos = capitalPos(s.acc, s.token); if (pos) { placeAt(s, pos); text = '✨ 우리 수도로 돌아왔어요'; } else text = '나라가 없어서 돌아갈 수도가 없어요'; }
        else if (M.eff === 'speed') extra = { speed: 5 + lv - 1 };
        else if (M.eff === 'light') extra = { light: 30 };
        else if (M.eff === 'heal') extra = { heal: 1 };
        { const tt = magicTrees(s, M, tx, ty, D); if (tt) text = text ? `${text} · ${tt}` : tt; } // 마법이 나무에 닿으면
        { const ff = magicFire(M, tx, ty, D); if (ff) text = text ? `${text} · ${ff}` : ff; }
        s.acc.mana = ADM ? MPRules.MANA.max : manaNow() - MP; s.acc.manaAt = now(); stat(s.acc, 'magic'); dirty = true;
        spellMobs(s, key, lv, D); // 몬스터 영역: 마법이 몬스터에게 피해
        areaSend(s, Object.assign({ t: 'cast', id: s.id, key, x: s.x, y: s.y, face }, extra));
        send(ws, { t: 'castOk', key, slot: m.slot === 1 ? 1 : 0, cd: ADM ? 0 : T.cd, text, mana: s.acc.mana });
        break;
      }
      case 'stats': { send(ws, { t: 'stats', stats: s.acc.stats || {} }); break; } // 프로필 통계
      case 'contribList': { // 나라 창 '기여도' 탭: 우리 나라를 위해 한 점수 순위 (나라 안 공개)
        const n = world.nationOfPlayer(s.token); if (!n) return send(ws, { t: 'contribList', rows: [] });
        const rows = []; for (const [tok, a] of Object.entries(state.accounts)) { if (!a) continue; const v = (a.contrib || {})[n.id] || 0, mem = n.members.includes(tok); if (v > 0 || mem) rows.push({ name: a.name, v, me: tok === s.token, mem }); }
        rows.sort((p, q) => q.v - p.v || (p.name < q.name ? -1 : 1)); send(ws, { t: 'contribList', nid: n.id, rows }); break;
      }
      case 'craft': { // 작업대: 내 가방 재료로 도구·횃불·가구 만들기 (광장 대장간·건축 상점 작업대, 또는 우리 제작소 안)
        const R = MPRules.RECIPE_BY[String(m.id || '')], cnt = Math.max(1, Math.min(20, m.n | 0)); if (!R) return;
        const n = world.nationOfPlayer(s.token), inSto = !!n && s.scene === 'inside' && s.room === 'sto' + n.id, here = inSto || inTown(s, ['frg', 'bld']); // 제작대 = 광장 대장간·건축 상점 · 우리 제작소 안 (12/10 밤 9: 저장소 밖 제작대 → 안으로)
        const ADMC = !!s.acc.admin;
        if (!here && !ADMC && R.cat !== 'tool') return send(ws, { t: 'err', text: '빛 · 가구 = 작업대 앞에서 (광장 대장간·건축 상점 · 우리 제작소 안) · 도구 = 어디서나' }); // 도구·나뭇가지·풀실은 어디서나 (가방 → 🔨 만들기)
        if (R.cat === 'build' && !n) return send(ws, { t: 'err', text: '건축 자재는 나라가 있어야 만들어요' });
        if (R.cat === 'build' && !ADMC && !inSto) return send(ws, { t: 'err', text: '건축 자재 = 우리 제작소 안 제작대 (저장소 문 → 들어가기)' });
        const k2 = R.tool || R.cat === 'magic' ? 1 : cnt; const inv = ensureInv(s.acc), have = (k) => MPRules.invCount(inv, k), outId = R.tool ? (MPRules.TOOL_ITEMS[R.id] ? R.id : MPRules.OLD_TOOL[R.tool] || 't_' + R.tool) : R.out || R.id;
        if (R.hidden && !MPRules.hiddenOpen(s.acc.skills || {}, R.el)) return send(ws, { t: 'err', text: '아직 알 수 없는 힘이에요' });
        if (R.quiz && m.quiz !== 'ok') return send(ws, { t: 'err', text: '문제를 맞혀야 만들어져요' });
        if (R.daily) { const day = gameDayKey(); if (s.acc.ms3Day === day) return send(ws, { t: 'err', text: '마법석 Ⅲ은 하루에 1번만 만들 수 있어요' }); }
        const fishHave = () => Object.entries(MPRules.invCounts(inv)).filter(([k]) => k.startsWith('fi_')).reduce((a, [, v]) => a + v, 0);
        const matName = (k) => (k === 'fish' ? '물고기' : (MPRules.MATS[k] || MPRules.RECIPE_BY[k] || { name: k }).name);
        const lack = Object.entries(R.mats).filter(([k, v]) => (k === 'fish' ? fishHave() : have(k)) < v * k2).map(([k, v]) => `${matName(k)} ${v * k2 - (k === 'fish' ? fishHave() : have(k))}`);
        if (lack.length && !ADMC) return send(ws, { t: 'err', text: `재료가 모자라요: ${lack.join(', ')}` });
        if (R.cat !== 'build' && MPRules.invRoom(inv, outId) < (R.tool ? 1 : (R.give || 1) * k2)) return send(ws, { t: 'err', text: '가방 꽉 참 ➔ 버리기(Q) · 상자에 넣기' });
        if (!ADMC) for (const [k, v] of Object.entries(R.mats)) { if (k === 'fish') { let left = v * k2; for (const [fk, fv] of Object.entries(MPRules.invCounts(inv))) { if (!fk.startsWith('fi_') || left <= 0) continue; const t2 = Math.min(left, fv); MPRules.invTake(inv, fk, t2); left -= t2; } continue; } MPRules.invTake(inv, k, v * k2); }
        if (R.daily) s.acc.ms3Day = gameDayKey(); stat(s.acc, 'craft'); if (R.tool) stat(s.acc, 'craftTool');
        if (R.cat === 'build') { const g = (R.give || 1) * k2; n.items = normItems(n.items); n.items[R.item] = (n.items[R.item] || 0) + g; sendViews([n.id]); // 건축 자재 → 나라 저장소
          send(ws, { t: 'ok', text: `🔨 ${R.name} ${g}개 → 우리 저장소` }); notifyNation(n.id, `🔨 ${s.acc.name}님이 ${R.name} ${g}개를 만들어 저장소에 넣었어요`); }
        else if (R.tool) { const inv0 = ensureInv(s.acc), hb = inv0.h.map((q) => !!q); give(s, outId, 1); const hk = inv0.h.findIndex((q, i) => q && q.id === outId && !hb[i]) + 1; const tn = MPRules.TOOL_ITEMS[outId] ? MPRules.TOOL_ITEMS[outId].name : R.name, jc = tn.charCodeAt(tn.length - 1) - 0xAC00; send(ws, { t: 'ok', text: `🔨 ${tn}${jc >= 0 && jc < 11172 && jc % 28 ? '을' : '를'} 만들었어요! (내구도 ${MPRules.TOOL_ITEMS[outId] ? MPRules.TOOL_ITEMS[outId].dur : '-'})${hk > 0 ? ` · 도구칸 ${hk}번 ➔ ${hk} 누르면 들기` : ''}` }); } // 빈 도구칸에 들어가면 몇 번인지 알려 줌
        else { const g = (R.give || 1) * k2; give(s, outId, g); send(ws, { t: 'ok', text: `🔨 ${R.name} ${g}개를 만들었어요 (내 가방)` }); }
        dirty = true; sendInv(s); break;
      }
      case 'bit': { // 바닥 재료 줍기 (나뭇가지·돌멩이·잡초): 아무 손으로나 R · 주운 칸은 10분 뒤 다시 생김
        const x = m.x | 0, y = m.y | 0, i = tileIdx(x, y), k = !world.s.tiles[i] && MPRules.groundBit(tileAt, x, y);
        if (!k || !nextTo(s, x, y) || now() - (s.lastBit || 0) < 180) return;
        if (MPRules.bitGone(BIT_AT.get(i), now())) return send(ws, { t: 'err', text: '누가 먼저 주웠어요 · 10분 뒤에 다시 생겨요' });
        const B = MPRules.BITS[k], inv = ensureInv(s.acc);
        if (MPRules.invRoom(inv, B.mat) < 1) return send(ws, { t: 'err', text: '가방이 꽉 찼어요 · 물건을 버리거나 상자에 넣어요' });
        s.lastBit = now(); BIT_AT.set(i, now()); MPRules.invAdd(inv, B.mat, 1); stat(s.acc, 'pickup'); dirty = true; sendInv(s);
        const msg = JSON.stringify({ t: 'bit', i }); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg);
        send(ws, { t: 'ok', text: `${B.name} +1` }); break;
      }
      case 'gather': { // 풀·꽃 채집 → 내 가방 (20분 뒤 다시 자람)
        const x = m.x | 0, y = m.y | 0, i = tileIdx(x, y), P = MPRules.plantKind(tileAt(x, y), x, y);
        if (!P || !nextTo(s, x, y) || treeHere(x, y) || now() - (s.lastGather || 0) < NUM.gatherSec * 800) return;
        world.s.picked = world.s.picked || {}; if (MPRules.stillPicked(world.s.picked[i], now())) return send(ws, { t: 'err', text: '아직 안 자람 ➔ 밤 12시 · 낮 12시에 다시' });
        s.lastGather = now(); world.s.picked[i] = now(); addMat(s, P.mat, P.n); stat(s.acc, 'gather'); dexAdd(s.acc, 'pl_' + P.k); dirty = true;
        const msg = JSON.stringify({ t: 'picked', i }); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg);
        send(ws, { t: 'ok', text: `${P.mat === 'm_flower' ? '🌸' : '🌿'} ${MPRules.MATS[P.mat].name} +${P.n} (내 가방)` }); break;
      }
      case 'donateMat': { // 내 가방의 건축 재료(목재·돌·철) → 나라 저장소
        const n = world.nationOfPlayer(s.token); if (!n) return send(ws, { t: 'err', text: '나라가 있어야 저장소에 넣을 수 있어요' });
        const inv = ensureInv(s.acc), got = [];
        for (const [k, M] of Object.entries(MPRules.MATS)) { if (!M.shared) continue; const v = MPRules.invCount(inv, k); if (v <= 0) continue; MPRules.invTake(inv, k, v); n[M.shared] = (n[M.shared] || 0) + v; got.push(`${M.name} ${v}`); contrib(s.acc, n.id, v * (MPRules.CONTRIB.mat[M.shared] || 0)); stat(s.acc, 'donated', v); }
        if (!got.length) return send(ws, { t: 'err', text: '넣을 목재·돌·철이 없어요' });
        dirty = true; sendViews([n.id]); sendInv(s); send(ws, { t: 'ok', text: `📦 저장소에 넣었어요: ${got.join(', ')}` });
        notifyNation(n.id, `📦 ${s.acc.name}님이 저장소에 ${got.join(', ')}을(를) 넣었어요`); break;
      }
      case 'donate': { // 나라 코인이 없어져서 코인 기부는 안 씀
        return send(ws, { t: 'err', text: '나라 코인은 없어졌어요 · 목재·돌·철을 저장소에 넣어요' });
        const n = world.nationOfPlayer(s.token); if (!n) return; const amt = Math.max(1, Math.min(s.acc.pcoin || 0, m.n | 0));
        if (!(s.acc.pcoin > 0) || !(m.n > 0)) return send(ws, { t: 'err', text: '기부할 내 코인이 없어요' });
        s.acc.pcoin -= amt; n.coin += amt; dirty = true; sendViews([n.id]); send(ws, { t: 'pcoin', v: s.acc.pcoin, add: -amt, why: '나라에 기부' });
        notifyNation(n.id, `💝 ${s.acc.name}님이 나라에 코인 ${amt}을(를) 기부했어요`); break;
      }
      case 'tradeAsk': { // 거래 신청: 바로 옆(2칸 안) 사람에게
        const o = online.get(m.id | 0);
        if (!o || o === s || o.scene !== s.scene || o.room !== s.room || s.x == null || o.x == null || Math.hypot(o.x - s.x, o.y - s.y) > NUM.tradeTiles * 32 + 8) return send(ws, { t: 'err', text: '바로 옆에 있는 사람과만 거래할 수 있어요' });
        if (zoneOf(s) !== 1 || zoneOf(o) !== 1) return send(ws, { t: 'err', text: '🔄 거래 = 중립 · 하늘에서만' });
        if ([...trades.values()].some((T) => [T.a, T.b].includes(s) || [T.a, T.b].includes(o))) return send(ws, { t: 'err', text: '이미 거래 중이에요' });
        s.tradeAsk = { to: o.id, at: now() }; send(o.ws, { t: 'tradeReq', from: s.id, name: s.acc.name }); send(ws, { t: 'ok', text: `${o.acc.name}님에게 거래를 신청했어요` }); break;
      }
      case 'tradeAnswer': {
        const o = online.get(m.from | 0); if (!o || !o.tradeAsk || o.tradeAsk.to !== s.id || now() - o.tradeAsk.at > 30000) return send(ws, { t: 'err', text: '거래 신청이 사라졌어요' });
        o.tradeAsk = null; if (!m.yes) return send(o.ws, { t: 'err', text: `${s.acc.name}님이 거래를 거절했어요` });
        const T = { id: 't' + (++tradeSeq), a: o, b: s, offer: { a: { coin: 0, items: [] }, b: { coin: 0, items: [] } }, ready: {}, go: {} }; trades.set(T.id, T);
        for (const [side, x, y] of [['a', o, s], ['b', s, o]]) send(x.ws, { t: 'tradeOpen', tid: T.id, me: side, other: { id: y.id, name: y.acc.name, look: y.acc.look }, mine: tradables(x.acc) });
        break;
      }
      case 'tradeSet': case 'tradeReady': case 'tradeGo': case 'tradeCancel': {
        const T = trades.get(String(m.tid || '')); if (!T) return; const side = T.a === s ? 'a' : T.b === s ? 'b' : null; if (!side) return;
        const both = (msg) => { for (const x of [T.a, T.b]) send(x.ws, msg); };
        const state2 = () => both({ t: 'tradeState', tid: T.id, offer: T.offer, ready: T.ready, go: T.go });
        if (m.t === 'tradeCancel') { trades.delete(T.id); both({ t: 'tradeEnd', tid: T.id, text: `${s.acc.name}님이 거래를 그만뒀어요` }); break; }
        if (m.t === 'tradeSet') { // 올린 물건·코인 바꾸기 → 둘 다 준비 풀림
          const items = (Array.isArray(m.items) ? m.items : []).slice(0, NUM.tradeSlots).map((q) => ({ k: String(q.k || ''), n: Math.max(1, q.n | 0) }));
          const coin = Math.max(0, Math.min(s.acc.pcoin || 0, m.coin | 0));
          if (!okOffer(s.acc, items)) return send(ws, { t: 'err', text: '가지고 있지 않은 물건이 있어요' });
          T.offer[side] = { coin, items }; T.ready = {}; T.go = {}; state2(); break;
        }
        if (m.t === 'tradeReady') { T.ready[side] = !T.ready[side]; T.go = {}; state2(); break; }
        if (!T.ready.a || !T.ready.b) return send(ws, { t: 'err', text: '둘 다 준비를 눌러야 교환할 수 있어요' });
        T.go[side] = true; state2();
        if (T.go.a && T.go.b) { // 교환: 다시 확인하고 한 번에 맞바꿈
          trades.delete(T.id);
          if (Math.hypot(T.a.x - T.b.x, T.a.y - T.b.y) > NUM.tradeTiles * 32 * 2) return both({ t: 'tradeEnd', tid: T.id, text: '둘이 멀어져서 거래가 취소됐어요' });
          const A = T.a.acc, B2 = T.b.acc, oa = T.offer.a, ob = T.offer.b;
          if (!okOffer(A, oa.items) || !okOffer(B2, ob.items) || (A.pcoin || 0) < oa.coin || (B2.pcoin || 0) < ob.coin) return both({ t: 'tradeEnd', tid: T.id, text: '물건이나 코인이 모자라서 거래가 취소됐어요' });
          const dup = (to, items) => items.some((q) => q.k.startsWith('hat:') && (to.hats || {})[q.k.slice(4)]);
          if (dup(B2, oa.items) || dup(A, ob.items)) return both({ t: 'tradeEnd', tid: T.id, text: '이미 가진 모자는 받을 수 없어서 거래가 취소됐어요' });
          if (!tradeFits(A, B2, oa.items, ob.items)) return both({ t: 'tradeEnd', tid: T.id, text: '가방 칸이 모자라서 거래가 취소됐어요' });
          moveItems(A, B2, oa.items); moveItems(B2, A, ob.items); A.pcoin = (A.pcoin || 0) - oa.coin + ob.coin; B2.pcoin = (B2.pcoin || 0) - ob.coin + oa.coin; dirty = true; stat(A, 'trades'); stat(B2, 'trades'); statMax(A, 'maxCoin', A.pcoin); statMax(B2, 'maxCoin', B2.pcoin);
          for (const x of [T.a, T.b]) { send(x.ws, Object.assign(invMsg(x.acc), { t: 'tradeDone', tid: T.id, pcoin: x.acc.pcoin, hats: x.acc.hats || {} })); if (x.acc.look && x.acc.look.hat && !(x.acc.hats || {})[x.acc.look.hat]) { x.acc.look.hat = ''; } }
        }
        break;
      }
      case 'buyHat': { // 꾸미기 상점: 개인 지갑으로 머리 장식
        if (!(s.scene === 'inside' && shopK(s.room) >= 0)) return; // 광장 꾸미기 가게 안 (12/10 하늘 장터 없앰)
        const id = String(m.id || ''), price = MPRules.HAT_PRICE[id]; if (!price) return;
        s.acc.hats = s.acc.hats || {}; if (s.acc.hats[id]) return send(ws, { t: 'err', text: '이미 가지고 있어요' });
        if ((s.acc.pcoin || 0) < price) return send(ws, { t: 'err', text: `내 코인이 ${price - (s.acc.pcoin || 0)} 모자라요` });
        s.acc.pcoin -= price; s.acc.hats[id] = 1; dirty = true;
        send(ws, { t: 'hats', hats: s.acc.hats, pcoin: s.acc.pcoin, id }); break;
      }
      case 'sell': { // 정원 천사 플로라에게 작물 팔기 (광장 물약제작소 안 · 12/10 하늘에서 옮김)
        const n = world.nationOfPlayer(s.token); if (!n) return;
        if (!inTown(s, 'pot')) return send(ws, { t: 'err', text: '🌾 작물 팔기 = 광장 물약제작소 플로라에게' });
        const B = BUILD_BY[String(m.item || '')]; if (!B || B.cat !== 'crop') return;
        if (B.fish) { // 물고기: 내 가방에서 → 100% 내 코인
          const hv = MPRules.invCount(ensureInv(s.acc), B.id), cnt = Math.max(1, Math.min(hv, m.n | 0));
          if (!(hv > 0)) return send(ws, { t: 'err', text: '팔 물고기가 없어요' });
          takeItems(s, { [B.id]: cnt }); sendInv(s); addPcoin(s, B.sell * cnt, `${B.name} ${cnt}마리 판매`); break;
        }
        n.items = normItems(n.items); const cnt = Math.max(1, Math.min(n.items[B.id] || 0, m.n | 0));
        if (!(n.items[B.id] > 0)) return send(ws, { t: 'err', text: '팔 작물이 없어요' });
        n.items[B.id] -= cnt; const coin = B.sell * cnt; dirty = true; sendViews([n.id]); addPcoin(s, coin, `${B.name} ${cnt}개 판매`); // 판 돈은 전부 내 코인 (나라 코인 없음)
        notifyNation(n.id, `🧺 ${s.acc.name}님이 저장소 ${B.name} ${cnt}개를 팔았어요`);
        break;
      }
      case 'drown': { // 깊은 물에 너무 들어가면 익사 (주변에 땅이 없는 물 칸인지 서버가 확인)
        if (s.scene !== 'ground' || s.x == null || (s.deadUntil || 0) > now()) return;
        const tx = Math.floor(s.x / 32), ty = Math.floor(s.y / 32), wet = (a, b) => { const q = tileAt(a, b), e = world.s.tiles[tileIdx(a, b)]; return (q === TT.WATER || q === TT.VOID) && !(e && e.k === 'bridge'); };
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!wet(tx + dx, ty + dy)) return;
        hurt({ id: s.id, token: null, atkW: 'fist', atkLv: 0, acc: { name: '깊은 바다' } }, s, s.acc.hp ?? NUM.pvp.hp, false, '물에 빠짐');
        break;
      }
      case 'atk': { // 공격: 바라보는 방향 앞 네모 (멀리 쏘는 무기는 직선) · 서버가 판정
        const inTrn = s.scene === 'inside' && (nbK(s.room) || {}).k === 'trn'; // 훈련소 안: 허수아비만 맞음
        const mobZone = s.scene === 'ground' && s.x != null && zoneOf(s) >= 3; // 몬스터 영역: 싸우기 꺼 둬도 몬스터는 때림 (12/10 밤 11)
        if (!NUM.pvp.on && s.scene !== 'dungeon' && !inTrn && !mobZone) return; // 플레이어끼리 싸우기 꺼 둠 (던전 안은 언제나 켬)
        if ((s.scene !== 'ground' && s.scene !== 'dungeon' && !inTrn) || s.x == null || (s.deadUntil || 0) > now() || jailed(s.acc)) return;
        const W2 = MPRules.WEAPONS[weaponOf(s)], lv = m.lv ? 1 : 0, cd = W2.cd * (lv ? 1.5 : 1) * MPRules.jobAtkCd(jobOf(s), jobSt(s), W2, mobZone); // 궁수: 몬스터 영역에서 활 빨라짐
        if (now() - (s.lastAtk || 0) < cd - 60) return; s.lastAtk = now(); s.invUntil = 0; s.atkW = weaponOf(s); s.atkLv = lv; { const hq = MPRules.heldSlot(ensureInv(s.acc)), JT = hq && MPRules.TOOL_ITEMS[hq.id]; s.atkName = JT && JT.w ? JT.wName || null : null; } // 때리면 무적 풀림
        const D = [[0, 1], [0, -1], [-1, 0], [1, 0]][m.dir | 0] || [0, 1], cx = s.x, cy = s.y - 20, k = lv ? 1.3 : 1, roll = () => { const c = Math.random() < NUM.pvp.crit; const v = (W2.dmg[0] + Math.random() * (W2.dmg[1] - W2.dmg[0])) * (lv ? 1.8 : 1) * (c ? 1.8 : 1) * atkMul(s); return [Math.round(v), c]; };
        if (inTrn) { // 허수아비: 맞은 만큼 경험치 (한 대 TRN.xpHit · 하루 TRN.xpDay까지)
          const hitsD = [], reach = (W2.proj ? Math.min(W2.range, 260) : W2.reach) * k, wide = W2.proj ? 36 : W2.wide * k;
          MPRules.TRN_DUMMY.forEach(([tx, ty], i) => { const dx = (tx + 0.5) * 32 - cx, dy = (ty + 1) * 32 - 30 - cy, along = dx * D[0] + dy * D[1], side = Math.abs(dx * D[1] - dy * D[0]); if (along > -10 && along < reach + 14 && side < wide / 2 + 14) { const [d, c] = roll(); hitsD.push({ i, dmg: d, crit: c }); } });
          let xp = 0; if (hitsD.length) { const day = gameDayKey(); if (!s.acc.trnDay || s.acc.trnDay.day !== day) s.acc.trnDay = { day, xp: 0 }; const want = Math.min(hitsD.length * MPRules.TRN.xpHit, MPRules.TRN.xpDay - s.acc.trnDay.xp); if (want > 0) { xp = addXp(s.acc, want, false); s.acc.trnDay.xp += want; } stat(s.acc, 'dummyHits', hitsD.length); }
          areaSend(s, { t: 'fx', a: s.id, w: weaponOf(s), dir: m.dir | 0, lv, x: Math.round(s.x), y: Math.round(s.y), hits: [] }); areaSend(s, { t: 'dmy', a: s.id, hits: hitsD });
          if (hitsD.length) send(ws, { t: 'dmyXp', xp, left: Math.max(0, MPRules.TRN.xpDay - s.acc.trnDay.xp) }); break; }
        const hits = [], targets = NUM.pvp.on || s.scene === 'dungeon' ? [...online.values()].filter((o) => canHurt(s, o)) : [], mh = [];
        let rgOut = 0; if (mobZone) { const J = jobOf(s), JS = jobSt(s), ranged = !!W2.proj, wk2 = weaponOf(s), SW = J === 'sword' && !ranged ? MPRules.JOBS.sword : null; // 몬스터: 직업 보너스 (검사 범위·차징 · 궁수 원거리·사거리 · 마법사 보스 · 도적 뒤치기)
          const rAdd = ranged ? MPRules.jobRangeAdd(J, JS, (now() - (s.stillAt || 0)) / 1000) : 0, WM = Object.assign({}, W2, { ray: wk2 === 'bow' && lv }, SW ? { wide: Math.max(W2.wide, SW.mobWide[JS - 1]), reach: Math.max(W2.reach, SW.mobReach[JS - 1]) } : null, rAdd ? { range: W2.range + rAdd } : null);
          if (rAdd) rgOut = Math.round(WM.range * k); const MT = mobTargets(s, WM, D, cx, cy, k, lv), raid = MT.some((M) => MPRules.MOBS[M.k].tier >= 4) && raidNear(s);
          for (const M of MT) { const SP = MPRules.MOBS[M.k], F = [[0, 1], [0, -1], [-1, 0], [1, 0]][M.face & 3], ax = s.x - M.x, ay = s.y - M.y, al = Math.hypot(ax, ay) || 1, back = !ranged && !M.tgt ? true : !ranged && (F[0] * ax + F[1] * ay) / al < -0.3;
            if (ranged && Math.hypot(M.x - cx, M.y - 12 - cy) >= WM.range * k * 0.85) stat(s.acc, 'farHits'); // 궁수 각성3 조건: 최대 사거리에서 맞히기
            const mul = MPRules.mobDmgMul(J, JS, SP.tier, { ranged, back, magic: !!W2.boom }) * (lv && SW ? SW.charge[JS - 1] / 1.8 : 1) * (raid && SP.tier >= 4 ? MPRules.JOBS.sword.raid.dmg : 1);
            const [d, c] = roll(), r = mobHurt(s, M, Math.max(1, Math.round(d * mul)), c, { ranged, back }); if (r) { if (back && J === 'thief') r.back = 1; mh.push(r); } }
          if (s.sneak) { s.sneak = false; areaSend(s, { t: 'sneak', id: s.id, on: 0 }); } } // 때리면 은신 풀림
        if (!W2.proj) {
          const reach = W2.reach * k, wide = W2.wide * k;
          for (const o of targets) { const dx = o.x - cx, dy = (o.y - 20) - cy, along = dx * D[0] + dy * D[1], side = Math.abs(dx * D[1] - dy * D[0]); if (along > -10 && along < reach + 14 && side < wide / 2 + 14) { const [d, c] = roll(); hits.push(hurt(s, o, d, c)); } }
        } else {
          const rays = weaponOf(s) === 'bow' && lv ? [-0.22, 0, 0.22] : [0];
          for (const a of rays) { const ca = Math.cos(a), sa = Math.sin(a), dx0 = D[0] * ca - D[1] * sa, dy0 = D[0] * sa + D[1] * ca; let best = null, bd = W2.range * k;
            for (const o of targets) { const dx = o.x - cx, dy = (o.y - 20) - cy, along = dx * dx0 + dy * dy0, side = Math.abs(dx * dy0 - dy * dx0); if (along > 0 && along < bd && side < 18) { bd = along; best = o; } }
            if (W2.boom) { const ex = cx + dx0 * bd, ey = cy + dy0 * bd, r = W2.boom * (lv ? 2 : 1); for (const o of targets) if (Math.hypot(o.x - ex, o.y - 20 - ey) < r + 14 && !hits.some((h) => h.id === o.id)) { const [d, c] = roll(); hits.push(hurt(s, o, d, c)); } }
            else if (best && !hits.some((h) => h.id === best.id)) { const [d, c] = roll(); hits.push(hurt(s, best, d, c)); } }
        }
        if (s.scene === 'dungeon') { turHitBy(s, W2, D, cx, cy, k, roll); if (lv) turBoost(s); } // 공격팀: 터렛 부수기 · 명장: 차징 = 내 터렛 빠르게
        areaSend(s, Object.assign({ t: 'fx', a: s.id, w: weaponOf(s), dir: m.dir | 0, lv, x: Math.round(s.x), y: Math.round(s.y), hits, mh }, rgOut ? { rg: rgOut } : null));
        break;
      }
      case 'sneak': { // 도적 각성2~: R 꾹 누른 동안 은신 (몬스터가 바로 옆이 아니면 못 알아챔)
        const on = !!m.on && MPRules.canSneak(jobOf(s), jobSt(s)) && s.scene === 'ground' && s.x != null && !((s.deadUntil || 0) > now());
        if (!!s.sneak === on) return; s.sneak = on; areaSend(s, { t: 'sneak', id: s.id, on: on ? 1 : 0 }); break;
      }
      case 'dgEnter': { // 비석 5×5 안에서 E → 던전 (우리 나라·동맹 = 노란 구역 · 다른 나라 = 파란 모서리)
        const tid = m.terr | 0, t = world.t[tid]; if (!t || s.scene !== 'ground' || s.x == null || (s.deadUntil || 0) > now() || jailed(s.acc)) return;
        if (Math.abs(s.x / 32 - t.altar[0] - 0.5) > 3 || Math.abs(s.y / 32 - t.altar[1] - 0.5) > 3) return send(ws, { t: 'err', text: '비석 가까이(5×5)에서 E' });
        if (s.acc.carry) return send(ws, { t: 'err', text: '훔친 걸 든 동안 ➔ 던전 ✋' });
        const own = world.ownerOf(tid); if (!own) return send(ws, { t: 'err', text: '주인 없는 땅 ➔ 던전 없음 · 문제 풀어 점령' });
        const st = stelesOf(own); if (!st.includes(tid)) return send(ws, { t: 'err', text: '이 제단은 비석이 아니에요 · 비석 = 수도 (+ 땅 10·15·20곳마다 1개)' });
        const n = world.nationOfPlayer(s.token); if (!n) return send(ws, { t: 'err', text: '나라가 있어야 던전에 들어가요' });
        const side = dgSide(s, tid), O = world.nation(own);
        if (side === 'att') {
          if (gameClock().day < DG.day && !testMode()) return send(ws, { t: 'err', text: `${DG.day}일차부터 다른 나라 던전에 들어가요` });
          if (O.capital === tid && st.length > 1) return send(ws, { t: 'err', text: `${O.name} 수도 비석 ➔ 다른 비석 ${st.length - 1}개가 다 깨진 뒤에 열려요` });
        }
        const ban = (s.acc.dgBan || {})[tid] || 0; if (ban > now()) return send(ws, { t: 'err', text: `쓰러져서 ${Math.ceil((ban - now()) / 60000)}분 동안 이 던전 ✋` });
        const D = dgOf(tid); s.dgFrom = s.acc.dgFrom = { x: s.x, y: s.y }; s.fbag = []; s.dgInY = false;
        const ys = []; for (let y = DG.ring[0] + 1; y < DG.ring[1]; y++) for (let x = DG.ring[0] + 1; x < DG.ring[1]; x++) if (Math.hypot(x - DG.center, y - DG.center) > 1.5) ys.push([x, y]);
        const [cx, cy] = side === 'def' ? ys[Math.floor(Math.random() * ys.length)] : D.M.corners[Math.floor(Math.random() * 4)];
        placeAt(s, { x: cx * 32 + 16, y: cy * 32 + 16, scene: 'dungeon', room: dgRoom(tid) }); send(ws, dgState(s, D)); stat(s.acc, 'dgEnter');
        if (side === 'att') { const k = n.id; if (now() - (D.alert[k] || 0) > DG.alertSec * 1000) { D.alert[k] = now(); notifyNation(own, `⚠ ${n.name} 사람이 우리 ${t.name} 비석 던전에 들어왔어요!`); } }
        break;
      }
      case 'dgLeave': { // 사다리(파란 모서리 · 노란 구역 모서리) 앞에서 M → 밖으로
        if (s.scene !== 'dungeon' || s.x == null) return; const D = DGI.get(dgTid(s.room)); if (!D) return dgExit(s);
        const tx = s.x / 32 - 0.5, ty = s.y / 32 - 0.5; if (![...D.M.corners, D.M.ladder].some(([x, y]) => Math.hypot(x - tx, y - ty) < 1.8)) return send(ws, { t: 'err', text: '사다리 앞에서 나가요 (모서리 · 노란 구역 왼쪽 위)' });
        dgExit(s); break;
      }
      case 'dgPick': { // 조각 줍기 (M) → 수식 주머니
        if (s.scene !== 'dungeon' || s.x == null || (s.deadUntil || 0) > now()) return; const D = DGI.get(dgTid(s.room)); if (!D) return;
        const p = D.pieces.get(m.id | 0); if (!p || Math.hypot(p.x * 32 + 16 - s.x, p.y * 32 + 16 - s.y) > 56) return;
        s.fbag = s.fbag || []; if (s.fbag.length + dgOnBoard(D, s) >= dgBagMax(s)) return send(ws, { t: 'err', text: `수식 주머니 꽉 참 (${dgBagMax(s)}칸)` });
        D.pieces.delete(p.id); s.fbag.push(p.s); dgSend(D.tid, { t: 'dgPieces', del: [p.id] }); send(ws, { t: 'dgBag', bag: s.fbag, got: p.s }); break;
      }
      case 'tuCraft': { // 대장간 모루: 터렛 만들기 (재료 = 내 가방)
        if (!inTown(s, 'frg')) return send(ws, { t: 'err', text: '⚒ 대장간 모루에서 만들어요' });
        const id = String(m.id || ''), T = Object.prototype.hasOwnProperty.call(MPRules.TURRET, id) ? MPRules.TURRET[id] : null; if (!T) return;
        if (!MPRules.turCanMake(s.acc, T)) return send(ws, { t: 'err', text: `🔧 ${T.name} = ${MPRules.JOBS[T.job].stage[(T.st || 1) - 1]}부터 만들어요` });
        const inv = ensureInv(s.acc), lack = Object.entries(T.mats).filter(([mid, v]) => MPRules.invCount(inv, mid) < v).map(([mid, v]) => `${MPRules.MATS[mid].name} ${v - MPRules.invCount(inv, mid)}`);
        if (lack.length) return send(ws, { t: 'err', text: `재료가 모자라요: ${lack.join(' · ')}` });
        if (!MPRules.invRoom(inv, id, 1)) return send(ws, { t: 'err', text: '가방이 꽉 찼어요' });
        for (const [mid, v] of Object.entries(T.mats)) MPRules.invTake(inv, mid, v);
        give(s, id, 1); stat(s.acc, 'turretsBuilt'); dirty = true; sendInv(s);
        return send(ws, { t: 'ok', text: `🔧 ${T.name} 완성 · 우리 비석 던전에서 들고 R = 놓기 (노란 구역 밖)` });
      }
      case 'tuPut': { // 던전: 손에 든 터렛을 앞 칸에 놓기 (우리 나라 비석 던전 · 노란 구역 밖 · 던전마다 TUR.max)
        if (s.scene !== 'dungeon' || s.x == null || (s.deadUntil || 0) > now()) return; const tid = dgTid(s.room), D = DGI.get(tid); if (!D) return;
        const hq = MPRules.heldSlot(ensureInv(s.acc)), T = hq && MPRules.TURRET[hq.id]; if (!T) return send(ws, { t: 'err', text: '터렛을 손에 들고 R' });
        const n = world.nationOfPlayer(s.token); if (!n || n.id !== world.ownerOf(tid)) return send(ws, { t: 'err', text: '🔧 터렛 = 우리 나라 비석 던전에만' });
        const x = m.x | 0, y = m.y | 0; if (Math.hypot(x * 32 + 16 - s.x, y * 32 + 16 - (s.y - 8)) > 64) return;
        if (MPRules.dgCell(D.M, x, y) !== 0) return send(ws, { t: 'err', text: MPRules.dgCell(D.M, x, y) === 1 ? '벽엔 못 놓아요' : '노란 구역·문·모서리엔 못 놓아요' });
        if (D.M.corners.some(([a, b]) => Math.max(Math.abs(a - x), Math.abs(b - y)) <= MPRules.TUR.corner)) return send(ws, { t: 'err', text: `파란 모서리(들어오는 곳) 둘레 ${MPRules.TUR.corner}칸 ✋` });
        const L = turOf(tid); if (L.some((t) => t.x === x && t.y === y)) return send(ws, { t: 'err', text: '이미 터렛이 있어요' });
        if (L.length >= MPRules.TUR.max) return send(ws, { t: 'err', text: `터렛은 던전마다 ${MPRules.TUR.max}개까지 (부서진 것 포함 · M = 치우기)` });
        if (!MPRules.invTake(ensureInv(s.acc), hq.id, 1)) return; const mst = jobOf(s) === 'mechanic' ? jobSt(s) : 0, S = MPRules.turStat(T, mst);
        world.s.turSeq = (world.s.turSeq || 0) + 1; L.push({ id: world.s.turSeq, k: hq.id, x, y, hp: S.hp, max: S.hp, by: s.token, byName: s.acc.name, nid: n.id, mst, broken: 0 });
        stat(s.acc, 'turretsPut'); dirty = true; sendInv(s); turSend(tid); send(ws, { t: 'ok', text: `🔧 ${T.name} 놓음 (${L.length}/${MPRules.TUR.max})${mst ? ` · 정비공 보너스` : ''}` }); break;
      }
      case 'tuFix': { // 던전: 터렛 앞 M → 부서짐 = 정비공 고치기 / 아니면 치우기 · 멀쩡함 = 놓은 사람이 다시 줍기
        if (s.scene !== 'dungeon' || s.x == null || (s.deadUntil || 0) > now()) return; const tid = dgTid(s.room); if (tid < 0) return;
        const L = turOf(tid), t = L.find((q) => q.id === (m.id | 0)); if (!t || Math.hypot(t.x * 32 + 16 - s.x, t.y * 32 + 16 - (s.y - 8)) > 72) return;
        const n = world.nationOfPlayer(s.token); if (!n || n.id !== t.nid) return send(ws, { t: 'err', text: '우리 나라 터렛이 아니에요' });
        const T = MPRules.TURRET[t.k], inv = ensureInv(s.acc), mst = jobOf(s) === 'mechanic' ? jobSt(s) : 0;
        if (t.broken && mst && !m.remove) { const need = MPRules.turFixMats(T, mst), lack = Object.entries(need).filter(([mid, v]) => MPRules.invCount(inv, mid) < v).map(([mid, v]) => `${MPRules.MATS[mid].name} ${v - MPRules.invCount(inv, mid)}`);
          if (lack.length) return send(ws, { t: 'err', text: `고칠 재료가 모자라요: ${lack.join(' · ')}` }); for (const [mid, v] of Object.entries(need)) MPRules.invTake(inv, mid, v);
          const S = MPRules.turStat(T, Math.max(t.mst, mst)); t.mst = Math.max(t.mst, mst); t.max = S.hp; t.hp = S.hp; t.broken = 0; stat(s.acc, 'turretFixes'); dirty = true; sendInv(s); turSend(tid);
          return send(ws, { t: 'ok', text: `🔧 ${T.name} 고침${Object.keys(need).length ? '' : ' (공짜)'}` }); }
        if (t.broken) { L.splice(L.indexOf(t), 1); dirty = true; turSend(tid); return send(ws, { t: 'ok', text: `🧹 부서진 ${T.name} 치움 (정비공은 고칠 수 있어요)` }); }
        if (t.by !== s.token) return send(ws, { t: 'err', text: `${t.byName}님이 놓은 ${T.name} · 놓은 사람만 다시 주워요` });
        if (!MPRules.invRoom(inv, t.k, 1)) return send(ws, { t: 'err', text: '가방이 꽉 찼어요' });
        L.splice(L.indexOf(t), 1); give(s, t.k, 1); dirty = true; sendInv(s); turSend(tid); return send(ws, { t: 'ok', text: `🔧 ${T.name} 다시 주움` });
      }
      case 'dgPut': case 'dgTake': case 'dgClear': case 'dgFire': { // 수식판: 노란 구역 안 공격팀만
        if (s.scene !== 'dungeon' || s.x == null || (s.deadUntil || 0) > now()) return; const D = DGI.get(dgTid(s.room)); if (!D) return;
        const n = world.nationOfPlayer(s.token); if (!n || dgSide(s, D.tid) !== 'att') return send(ws, { t: 'err', text: '수식판은 공격하는 나라만' });
        if (!MPRules.dgYellow(D.M, s.x, s.y)) return send(ws, { t: 'err', text: '노란 구역 안에서만' });
        const B = dgBoard(D, n.id); s.fbag = s.fbag || [];
        if (m.t === 'dgPut') { const i = m.i | 0; if (i < 0 || i >= s.fbag.length) return; if (B.slots.length >= DG.board) return send(ws, { t: 'err', text: `수식판 ${DG.board}칸 꽉 참` });
          B.slots.push({ s: s.fbag.splice(i, 1)[0], tok: s.token, name: s.acc.name }); }
        else if (m.t === 'dgTake') { const k = m.k | 0, q = B.slots[k]; if (!q || q.tok !== s.token) return; B.slots.splice(k, 1); s.fbag.push(q.s); }
        else if (m.t === 'dgClear') { const mine = B.slots.filter((q) => q.tok === s.token); B.slots = B.slots.filter((q) => q.tok !== s.token); for (const q of mine) s.fbag.push(q.s); }
        else { // 발사
          const left = (s.dgFireAt || 0) + DG.fireCd * 1000 - now(); if (left > 0) return send(ws, { t: 'err', text: `발사 쿨 ${Math.ceil(left / 1000)}초` });
          if (!B.slots.length) return send(ws, { t: 'err', text: '조각을 올려요' });
          const toks = B.slots.map((q) => q.s), r = MPRules.formulaEval(toks); if (!r.ok) return send(ws, { t: 'err', text: '발사 ✋ ' + r.err });
          const who = [...new Set(B.slots.map((q) => q.tok))], dm = MPRules.formulaDamage(r.v, D.target, r.rare, who.length); s.dgFireAt = now();
          B.slots = []; world.s.dgh = world.s.dgh || {}; (world.s.dgl = world.s.dgl || {})[D.tid] = now();
          const hp = dgHp(D.tid) - dm.dmg; stat(s.acc, 'crystalHits');
          for (const tk of who) { const o = [...online.values()].find((q) => q.token === tk), acc = state.accounts[tk]; if (!acc) continue; stat(acc, 'crystalDmg', Math.round(dm.dmg / who.length)); contrib(acc, n.id, (dm.dmg / who.length) * MPRules.CONTRIB.crystalDmg); if (dm.exact) stat(acc, 'dgExact'); if (o) send(o.ws, { t: 'dgBag', bag: o.fbag || [] }); }
          const shot = { t: 'dgShot', by: s.acc.name, nation: n.name, toks, v: r.v, dmg: dm.dmg, exact: dm.exact, people: who.length, crowd: dm.crowd, rare: !!r.rare };
          if (hp > 0) { world.s.dgh[D.tid] = hp; dghAll(D.tid); if (dm.exact) dgTarget(D); dgSend(D.tid, Object.assign(shot, { hp: Math.round(hp), max: dgMax(D.tid), target: D.target, targetLeft: Math.round((D.targetAt + DG.targetMin * 60e3 - now()) / 1000) })); dirty = true;
            const own = world.ownerOf(D.tid); if (now() - (D.alert['hit' + n.id] || 0) > DG.alertSec * 1000) { D.alert['hit' + n.id] = now(); notifyNation(own, `⚠ ${n.name}이(가) ${world.t[D.tid].name} 비석 수정을 공격 중! ${Math.round(hp)}/${dgMax(D.tid)}`); } }
          else { dgSend(D.tid, Object.assign(shot, { hp: 0, max: dgMax(D.tid), broke: true })); const text = dgBreak(D, n, s); send(ws, { t: 'toast', text }); return; }
        }
        send(ws, { t: 'dgBag', bag: s.fbag }); dgBoardSend(D, n.id); break;
      }
      case 'frag': { // 멸망 조각 줍기 (사람마다 따로 모음)
        const f = fragList().find((q) => q.i === (m.i | 0)); if (!f || s.scene !== 'ground' || s.x == null || Math.hypot(f.x - s.x, f.y - s.y) > 80) return;
        s.acc.frags = s.acc.frags || {}; if (s.acc.frags[f.i]) return; s.acc.frags[f.i] = 1; dirty = true;
        const have = myFrags(s.acc); send(ws, { t: 'frag', i: f.i, have, all: have.length >= FRAG_N });
        break;
      }
      case 'side': { // 13일차: 천사 편 / 악마 편 (한 번만)
        if (gameClock().day < MPRules.STORY.sideDay || s.acc.side || !['angel', 'devil'].includes(m.side)) return;
        s.acc.side = m.side; dirty = true; send(ws, { t: 'side', side: m.side }); sendMeta(s);
        break;
      }
      case 'jobInfo': { const j = MPRules.jobKey(s.acc.job); send(ws, { t: 'jobInfo', job: j, c2: j ? MPRules.jobCond(s.acc, j, 2) : null, c3: j ? MPRules.jobCond(s.acc, j, 3) : null, first: Object.fromEntries(Object.entries(state.jobFirst || {}).map(([k, v]) => [k, v.name])) }); break; }
      case 'jobPick': { // Lv10부터 견습 고르기 · 견습 동안은 바꾸기 OK
        const j = String(m.job || ''), J = MPRules.isJob(j) ? MPRules.JOBS[j] : null; if (!J) return;
        const lv = MPRules.levelOf(s.acc.xp | 0), cur = MPRules.jobKey(s.acc.job), st = MPRules.jobStage(s.acc);
        if (lv < MPRules.JOB_LV[0]) return send(ws, { t: 'err', text: `Lv${MPRules.JOB_LV[0]}부터 직업을 고를 수 있어요` });
        if (cur === j) return send(ws, { t: 'err', text: '이미 그 직업이에요' });
        if (cur && st >= 2) return send(ws, { t: 'err', text: '각성2부터는 직업을 바꿀 수 없어요' });
        if (!jobRoom(s.acc)) return send(ws, { t: 'err', text: '도구칸이나 가방에 빈칸이 하나 있어야 해요 (직업 도구 자리)' });
        stat(s.acc, 'jobPicks');
        jobSet(s.token, s.acc, j, 1, cur ? `🔁 ${J.stage[0]}(으)로 바꿨어요 · ${MPRules.TOOL_ITEMS[MPRules.JOBS[cur].tool].name} → ${MPRules.TOOL_ITEMS[J.tool].name}` : `🎓 ${J.stage[0]}! ${MPRules.TOOL_ITEMS[J.tool].name}을(를) 받았어요 (내구도 무한)`);
        break;
      }
      case 'jobUp': { // 각성2 (Lv20) · 각성3 (Lv40) + 직업 조건
        const j = MPRules.jobKey(s.acc.job), st = MPRules.jobStage(s.acc); if (!j) return send(ws, { t: 'err', text: '먼저 직업을 골라요' });
        if (st >= 3) return send(ws, { t: 'err', text: '이미 각성3이에요' });
        const next = st + 1, lv = MPRules.levelOf(s.acc.xp | 0);
        if (lv < MPRules.JOB_LV[next - 1]) return send(ws, { t: 'err', text: `각성${next}은 Lv${MPRules.JOB_LV[next - 1]}부터예요` });
        if (!MPRules.jobCond(s.acc, j, next).ok) return send(ws, { t: 'err', text: '조건이 아직 모자라요 (L 창에서 확인)' });
        const J = MPRules.JOBS[j]; stat(s.acc, 'jobUps');
        jobSet(s.token, s.acc, j, next, `✨ 각성${next}! 이제 ${J.stage[next - 1]}${next === 2 ? ' · 이제 평생 이 직업이에요' : ' · 칭호를 고를 수 있어요 (L)'}`);
        break;
      }
      case 'jobTitle': { const t = String(m.title || ''); if (!MPRules.jobTitles(s.acc).includes(t)) return; s.acc.title = t; dirty = true; send(ws, jobMsg(s.acc, `칭호: 「${t}」`)); sendMeta(s); break; }
      case 'hand': { const i = Math.max(0, Math.min(MPRules.INV.hot, m.i | 0)); ensureInv(s.acc).hand = i; dirty = true; sendMeta(s); break; } // 도구칸 고르기 (0 = 빈손) · 손에 든 도구를 주변에 보여 줌
      case 'invMove': { // 내 가방 안에서 칸 옮기기: s = 가방 18칸, h = 도구칸 6칸
        const inv = ensureInv(s.acc), A = inv[m.a && m.a.c === 'h' ? 'h' : 's'], B = inv[m.b && m.b.c === 'h' ? 'h' : 's'], ai = (m.a || {}).i | 0, bi = (m.b || {}).i | 0;
        if (ai < 0 || ai >= A.length || bi < 0 || bi >= B.length) return;
        if (MPRules.slotMove(A, ai, B, bi, m.n == null ? null : m.n | 0)) dirty = true; sendInv(s); break;
      }
      case 'invSort': { MPRules.slotSort(ensureInv(s.acc).s); dirty = true; sendInv(s); break; } // 가방 정리 (도구칸은 그대로)
      case 'drop': { // 버리기: 발밑에 떨어뜨림 (1시간 뒤 사라짐, 아무나 주움)
        if (s.scene !== 'ground' || s.x == null || (s.deadUntil || 0) > now()) return send(ws, { t: 'err', text: '땅에서만 버릴 수 있어요' });
        const inv = ensureInv(s.acc), A = inv[m.c === 'h' ? 'h' : 's'], i = m.i | 0, q = A[i]; if (!q) return;
        if (MPRules.isBound(q.id)) return send(ws, { t: 'err', text: '직업 도구는 버릴 수 없어요' });
        const n = Math.max(1, Math.min(q.n, m.n == null ? q.n : m.n | 0));
        if (now() - (s.lastDrop || 0) < 250) return; s.lastDrop = now();
        const D = s.dir === -1 ? -1 : 1; dropLoot(s.x + D * 18, s.y + 10, { k: q.id, n, dur: q.dur, by: s.id }, 'ground');
        q.n -= n; if (q.n <= 0) A[i] = null; dirty = true; sendInv(s); stat(s.acc, 'drop'); break;
      }
      case 'boxOpen': { const B = boxGet(m.id); if (!boxNear(s, B)) return send(ws, { t: 'err', text: '너무 멀어요' }); s.box = B.id; send(ws, { t: 'box', id: B.id, kind: B.kind, name: B.name, slots: B.slots }); sendInv(s); break; }
      case 'boxShut': { s.box = null; break; }
      case 'boxMove': case 'boxAll': case 'boxSort': { // 상자 ↔ 내 가방
        const B = boxGet(m.id); if (!B || s.box !== B.id || !boxNear(s, B)) return send(ws, { t: 'boxClose', id: m.id });
        const inv = ensureInv(s.acc); let moved = 0;
        if (m.t === 'boxSort') MPRules.slotSort(B.slots);
        else if (m.t === 'boxAll') { if (m.dir === 'in') { for (let i = 0; i < inv.s.length; i++) if (!(inv.s[i] && MPRules.isBound(inv.s[i].id))) moved += slotTo(inv.s, i, [B.slots]); } else for (let i = 0; i < B.slots.length; i++) moved += slotTo(B.slots, i, [inv.s, inv.h]); } // 모두 넣기는 가방 18칸만 (도구칸은 그대로)
        else { const from = m.from === 'box' ? B.slots : m.from === 'h' ? inv.h : inv.s, fi = m.i | 0; if (fi < 0 || fi >= from.length) return;
          if (from[fi] && MPRules.isBound(from[fi].id)) return send(ws, { t: 'err', text: '직업 도구는 상자에 못 넣어요' });
          moved = slotTo(from, fi, m.from === 'box' ? [inv.s, inv.h] : [B.slots], m.n == null ? null : m.n | 0); }
        if (m.t !== 'boxSort' && !moved) send(ws, { t: 'err', text: m.t === 'boxAll' && m.dir !== 'in' || m.from === 'box' ? '가방이 꽉 찼어요' : '상자가 꽉 찼어요' });
        sendInv(s); boxSend(B); break;
      }
      case 'pickLoot': { // 떨어진 물건 줍기 (내 가방) · 보자기는 들어가는 만큼만, 남은 건 그대로
        const L = LOOT.get(m.id | 0); if (!L || s.scene !== 'ground' || s.x == null || Math.hypot(L.x - s.x, L.y - s.y) > 56 || (s.deadUntil || 0) > now()) return;
        const inv = ensureInv(s.acc), nm = (k) => (MPRules.TOOL_ITEMS[k] || MPRules.MATS[k] || BUILD_BY[k] || MPRules.RECIPE_BY[k] || { name: '물건' }).name;
        let got = 0;
        if (L.k === 'bundle') { for (let i = 0; i < L.slots.length; i++) { const q = L.slots[i]; if (!q) continue; const left = MPRules.invAdd(inv, q.id, q.n, q.dur); got += q.n - left; if (left) q.n = left; else L.slots[i] = null; } }
        else { const left = MPRules.invAdd(inv, L.k, L.n, L.dur); got = L.n - left; L.n = left; }
        if (!got) return send(ws, { t: 'err', text: '가방이 꽉 찼어요' });
        dirty = true; sendInv(s); stat(s.acc, 'pickup');
        const empty = L.k === 'bundle' ? !L.slots.some(Boolean) : L.n <= 0;
        send(ws, { t: 'ok', text: L.k === 'bundle' ? `보자기에서 ${got}개를 주웠어요${empty ? '' : ' · 가방이 꽉 차서 남은 건 그대로 있어요'}` : `${nm(L.k)} ${got}개를 주웠어요 → 내 가방` });
        if (empty) { LOOT.delete(L.id); for (const o of online.values()) if (o.scene === 'ground') send(o.ws, { t: 'lootGone', id: L.id }); }
        else { const msg = JSON.stringify({ t: 'loot', l: L }); for (const o of online.values()) if (o.scene === 'ground' && o.ws.readyState === 1) o.ws.send(msg); }
        break;
      }
      case 'repairB': { // 정비공: 우리 벽·기둥 고치기 (한 번에 +20)
        if (jobOf(s) !== 'mechanic') return send(ws, { t: 'err', text: '정비공만 고칠 수 있어요' });
        const x = m.x | 0, y = m.y | 0, i = tileIdx(x, y), e = world.s.tiles[i], n = world.nationOfPlayer(s.token);
        if (!e || e.k !== 'wall' || !n || e.n !== n.id || !nextTo(s, x, y)) return;
        if (now() - (s.lastRepair || 0) < 400) return; s.lastRepair = now();
        const mx = e.max || NUM.buildHp; if ((e.hp ?? mx) >= mx) return; e.hp = Math.min(mx, (e.hp ?? mx) + 20); dirty = true; sendTile(i); break;
      }
      case 'hitB': { // 남의 벽·기둥 때리기: 한 번에 내구도 −10, 0이 되면 부서짐 (내구도는 맞을 때만 보임)
        const x = m.x | 0, y = m.y | 0, i = tileIdx(x, y), e = world.s.tiles[i];
        const n = world.nationOfPlayer(s.token);
        if (!e || e.k !== 'wall' || (n && n.id === e.n) || !nextTo(s, x, y)) return;
        if (now() - (s.lastHitB || 0) < NUM.hitCdMs) return; s.lastHitB = now();
        if (now() - (s.lastBreakAlert || 0) > 15000) { s.lastBreakAlert = now(); notifyNation(e.n, `🧱 ${(BUILD_BY[tileItem(e)] || {}).name || '벽'}이(가) 공격받고 있어요! (${(world.t[terrAtTile(x, y)] || {}).name} · ${n ? n.name + '의 ' : ''}${s.acc.name})`); }
        e.hp = (e.hp ?? NUM.buildHp) - NUM.hitDmg; dirty = true;
        if (e.hp <= 0) { if (e.under) world.s.tiles[i] = { k: 'floor', n: e.n, id: e.under }; else delete world.s.tiles[i]; sendTile(i); notifyNation(e.n, `🧱 ${(world.t[terrAtTile(x, y)] || {}).name}의 ${(BUILD_BY[tileItem(e)] || {}).name || '벽'}이(가) 부서졌어요!`); send(ws, { t: 'ok', text: '부쉈어요!' }); }
        else sendTile(i);
        break;
      }
      case 'palBuild': { // 12/10 왕궁 짓기(Lv1) · 키우기(Lv2·3): 왕만 · 나라 저장소 재료 · 키울 땐 더 큰 크기가 다 우리 땅이어야 (옆 땅을 먹어야 커짐)
        const n = world.nationOfPlayer(s.token); if (!n) return send(ws, { t: 'err', text: '나라가 있어야 해요' });
        if (n.king !== s.token) return send(ws, { t: 'err', text: '왕궁은 왕만 짓고 키울 수 있어요' });
        const cur = palOf(n.id), lv = cur ? (cur.lv || 1) + 1 : 1; if (lv > 3) return send(ws, { t: 'err', text: '왕궁이 이미 Lv3 (가장 커요)' });
        const cost = NUM.pal.cost[lv], lack = Object.entries(cost).filter(([k, v]) => (n[k] || 0) < v).map(([k, v]) => `${MPRules.MAT_NAME[k] || k} ${v - (n[k] || 0)}`);
        let x, y, small = false;
        if (!cur) { const q = palAuto(n, false, 1); small = palAuto.small; if (!q) { const top = Object.entries(palAuto.why || {}).sort((a2, b2) => b2[1] - a2[1])[0]; return send(ws, { t: 'err', text: `수도 근처에 20×20 자리가 없어요${top ? ' (' + top[0] + ')' : ''} → 저장소·포털 옮기기(G) 또는 천도` }); } [x, y] = q; }
        else { const r = palRectLv(cur, lv); x = r.x; y = r.y; const why = palFits(n, x, y, false, lv, { self: true }); if (why) return send(ws, { t: 'err', text: `Lv${lv}로 못 키워요: ${why}` }); }
        if (lack.length) return send(ws, { t: 'err', text: `나라 저장소 재료가 모자라요: ${lack.join(' · ')}` });
        for (const [k, v] of Object.entries(cost)) n[k] = (n[k] || 0) - v;
        palPlace(n, x, y, lv); sendViews([n.id]); notifyNation(n.id, lv === 1 ? `🏰 ${s.acc.name} 왕이 왕궁을 지었어요! (Lv1 · 20×20)` : `🏰 왕궁이 Lv${lv}로 커졌어요! (${PAL.of(lv).w}×${PAL.of(lv).h})`);
        return send(ws, { t: 'ok', text: lv === 1 ? `🏰 왕궁 Lv1 완성 · 둘레 28×28 = 예약 땅 (설치 ✋)${small ? ' · 둘레에 물·산이 있어 커지기는 어려울 수 있어요' : ''}` : `🏰 왕궁 Lv${lv} 완성` });
      }
      case 'enh': { // 대장간 모루: 내 강화 단계 +1 (직업을 바꿔도 그대로) · 실패해도 안 내려감 · 재료 = 내 가방
        if (!inTown(s, 'frg')) return send(ws, { t: 'err', text: '⚒ 대장간 모루에서 해요' });
        const E = MPRules.ENH, lv = s.acc.enh | 0; if (lv >= E.max) return send(ws, { t: 'err', text: `이미 +${E.max} (가장 셈)` });
        if (now() - (s.lastEnh || 0) < 600) return; s.lastEnh = now();
        const cost = E.cost(lv), inv = ensureInv(s.acc), lack = Object.entries(cost).filter(([id, v]) => MPRules.invCount(inv, id) < v).map(([id, v]) => `${MPRules.MATS[id].name} ${v - MPRules.invCount(inv, id)}`);
        if (lack.length) return send(ws, { t: 'err', text: `재료가 모자라요: ${lack.join(' · ')}` });
        for (const [id, v] of Object.entries(cost)) MPRules.invTake(inv, id, v);
        const ok = Math.random() < E.rate[lv]; if (ok) s.acc.enh = lv + 1; stat(s.acc, 'enhTry'); if (ok) statMax(s.acc, 'enhMax', s.acc.enh); dirty = true; sendInv(s);
        return send(ws, { t: 'enh', lv: s.acc.enh | 0, ok, text: ok ? `⚒ 강화 성공! +${s.acc.enh} (공격 ×${MPRules.enhMul(s.acc.enh).toFixed(2)})` : `💥 강화 실패… +${lv} 그대로 (재료만 사라짐)` });
      }
      case 'brew': { // 물약제작소 가마솥: 재료 → 물약 (한 번에 1~10번) · 재료 = 내 가방 · 연금술사: 재료 −20/35/50% · 한 번에 1/2/3개
        if (!inTown(s, 'pot')) return send(ws, { t: 'err', text: '⚗ 물약제작소 가마솥에서 해요' });
        const id = String(m.id || ''), P = Object.prototype.hasOwnProperty.call(MPRules.POTIONS, id) ? MPRules.POTIONS[id] : null; if (!P) return;
        if (!MPRules.potCanBrew(s.acc, P)) return send(ws, { t: 'err', text: `⚗ ${P.name} = ${MPRules.JOBS[P.job].stage[(P.st || 1) - 1]}부터 만들어요` });
        const AJ = MPRules.JOBS.alchemist, al = jobOf(s) === 'alchemist' ? jobSt(s) : 0, cut = al ? AJ.potCut[al - 1] : 0, per = al ? AJ.potN[al - 1] : 1;
        const cnt = Math.max(1, Math.min(10, m.n | 0)), inv = ensureInv(s.acc), need = (v) => Math.max(1, Math.ceil(v * cnt * (1 - cut) - 1e-9));
        const lack = Object.entries(P.mats).filter(([mid, v]) => MPRules.invCount(inv, mid) < need(v)).map(([mid, v]) => `${MPRules.MATS[mid].name} ${need(v) - MPRules.invCount(inv, mid)}`);
        if (lack.length) return send(ws, { t: 'err', text: `재료가 모자라요: ${lack.join(' · ')}` });
        for (const [mid, v] of Object.entries(P.mats)) MPRules.invTake(inv, mid, need(v));
        const got = give(s, id, cnt * per); stat(s.acc, 'brew', cnt * per); dexAdd(s.acc, 'po_' + id); dirty = true; sendInv(s);
        return send(ws, { t: 'ok', text: `⚗ ${P.name} ${got}개 완성${per > 1 ? ` (연금술사 ×${per})` : ''}${cut ? ` · 재료 −${Math.round(cut * 100)}%` : ''} · 도구칸에 놓고 R` });
      }
      case 'drink': { // 손에 든 물약 (R): 마시기 · 연금술사 = 회복 물약 던지기 (둘레 우리 편) · 독 물약 던지기 · 부활 물약
        if (s.x == null || (s.deadUntil || 0) > now()) return; const inv = ensureInv(s.acc), hq = MPRules.heldSlot(inv), id = hq && hq.id, P = id && Object.prototype.hasOwnProperty.call(MPRules.POTIONS, id) ? MPRules.POTIONS[id] : null;
        if (!P) return; if (now() - (s.lastDrink || 0) < 800) return; s.lastDrink = now();
        const fx = MPRules.potFxOf(s.acc, natBOf(s)), AJ = MPRules.JOBS.alchemist, al = jobOf(s) === 'alchemist' ? jobSt(s) : 0, D = [[0, 1], [0, -1], [-1, 0], [1, 0]][m.face | 0] || [0, 1];
        const friend = (o) => { if (o === s) return true; const a = world.nationOfPlayer(s.token), b = world.nationOfPlayer(o.token); return !!(a && b && (a.id === b.id || world.allyOf(a.id).includes(b.id))); };
        const healTo = (o, n) => { o.acc.hp = Math.min(NUM.pvp.hp, (o.acc.hp ?? NUM.pvp.hp) + n); send(o.ws, { t: 'hp', id: o.id, hp: o.acc.hp }); areaSend(o, { t: 'hp', id: o.id, hp: o.acc.hp }); };
        if (P.revive) { // 부활 물약: 가까이 쓰러진 우리 편 (나라·동맹)
          let best = null, bd = 72; for (const o of online.values()) if (o !== s && (o.deadUntil || 0) > now() && o.scene === s.scene && o.room === s.room && friend(o)) { const d = Math.hypot(o.x - s.x, o.y - s.y); if (d < bd) { bd = d; best = o; } }
          if (!best) return send(ws, { t: 'err', text: '💫 쓰러진 우리 편 옆(2칸)에서 써요' }); if (!MPRules.invTake(inv, id, 1)) return;
          best.deadUntil = 0; best.acc.hp = Math.round(NUM.pvp.hp / 2); best.invUntil = now() + NUM.pvp.invMs; best.lastHurt = now();
          send(best.ws, { t: 'hp', id: best.id, hp: best.acc.hp, respawn: true, revive: s.acc.name }); areaSend(best, { t: 'hp', id: best.id, hp: best.acc.hp, revive: 1 }); areaSend(s, { t: 'potFx', k: 'revive', x: Math.round(best.x), y: Math.round(best.y), r: 40 });
          stat(s.acc, 'revives'); dirty = true; sendInv(s); return send(ws, { t: 'drank', id, text: `✨ ${best.acc.name}님을 일으켰어요` }); }
        if (P.toss) { // 독 물약: 앞 2.5칸에 던짐 → 둘레 몬스터 독
          if (!MPRules.invTake(inv, id, 1)) return; const r = ((al ? AJ.throwR[al - 1] : 1) + 0.5) * 32, ex = s.x + D[0] * 80, ey = s.y - 16 + D[1] * 80, Q = P.poison, dmg = Math.max(1, Math.round(Q.dmg * fx)), sec = Math.round(Q.sec * (al ? AJ.potSec[al - 1] : 1));
          areaSend(s, { t: 'potFx', k: 'poison', x: Math.round(ex), y: Math.round(ey + 16), r: Math.round(r), ms: sec * 1000 });
          const hit = s.scene === 'ground' && zoneOf(s) >= 3 ? [...MOBS.values()].filter((M) => M.hp > 0 && Math.hypot(M.x - ex, M.y - 12 - ey) < r + 14 * ((MPRules.MOBS[M.k].look || {}).sz || 1)) : [];
          for (let k = 1; k <= sec; k++) setTimeout(() => { const mh = []; for (const M of hit) if (MOBS.has(M.id) && M.hp > 0) { const q = mobHurt(s, M, dmg, false, {}); if (q) mh.push(q); } if (mh.length && s.x != null) areaSend(s, { t: 'mh', a: s.id, x: Math.round(s.x), y: Math.round(s.y), mh }); }, k * 1000);
          stat(s.acc, 'drink'); dirty = true; sendInv(s); return send(ws, { t: 'drank', id, text: `☠ ${P.name} · ${hit.length ? `몬스터 ${hit.length}마리 독` : '맞은 몬스터 없음'}` }); }
        if (P.hp && al) { // 연금술사: 회복 물약 = 던지기 (앞 1.5칸 · 3×3/5×5/7×7 안 우리 편 모두)
          const half = (AJ.throwR[al - 1] + 0.5) * 32, ex = s.x + D[0] * 48, ey = s.y + D[1] * 48, n = Math.round(P.hp * fx);
          const who = [...online.values()].filter((o) => o.scene === s.scene && o.room === s.room && o.x != null && !((o.deadUntil || 0) > now()) && Math.abs(o.x - ex) <= half && Math.abs(o.y - ey) <= half && friend(o) && (o.acc.hp ?? NUM.pvp.hp) < NUM.pvp.hp);
          if (!who.length) return send(ws, { t: 'err', text: `던질 곳(앞 ${AJ.throwR[al - 1] * 2 + 1}×${AJ.throwR[al - 1] * 2 + 1})에 다친 우리 편이 없어요` }); if (!MPRules.invTake(inv, id, 1)) return;
          for (const o of who) healTo(o, n); areaSend(s, { t: 'potFx', k: 'heal', x: Math.round(ex), y: Math.round(ey), r: Math.round(half) });
          stat(s.acc, 'drink'); if (who.length > 1) stat(s.acc, 'healOthers', who.length - 1); dirty = true; sendInv(s); return send(ws, { t: 'drank', id, text: `🧪 ${P.name} 던짐 · ${who.length}명 체력 +${n}` }); }
        if (P.hp && (s.acc.hp ?? NUM.pvp.hp) >= NUM.pvp.hp) return send(ws, { t: 'err', text: '체력이 꽉 차 있어요' });
        if (!MPRules.invTake(inv, id, 1)) return; const out = { t: 'drank', id, text: `🧪 ${P.name} · ${P.desc}${fx > 1 ? ` (효과 ×${fx})` : ''}` };
        if (P.hp) healTo(s, Math.round(P.hp * fx));
        if (P.mp) { const mn = Math.min(MPRules.MANA.max, (s.acc.mana ?? MPRules.MANA.max) + (now() - (s.acc.manaAt || 0)) / 1000 * MPRules.MANA.rate); s.acc.mana = Math.min(MPRules.MANA.max, mn + Math.round(P.mp * fx)); s.acc.manaAt = now(); out.mana = s.acc.mana; }
        if (P.buff) { const sec = P.sec * (al ? AJ.potSec[al - 1] : 1), mul = 1 + (P.mul - 1) * fx; s.acc.buff = Object.assign({}, s.acc.buff, { [P.buff]: now() + sec * 1000 }); s.acc.buffMul = Object.assign({}, s.acc.buffMul, { [P.buff]: mul }); out.buff = P.buff; out.ms = sec * 1000; out.mul = mul; }
        stat(s.acc, 'drink'); dirty = true; sendInv(s); return send(ws, out);
      }
      case 'moveB': { // 설치 모드: 우리 저장소·우리 땅 금광 옮기기
        const n = world.nationOfPlayer(s.token); if (!n) return;
        const x = m.x | 0, y = m.y | 0, i = tileIdx(x, y), kind = m.kind === 'mine' ? 'mine' : m.kind === 'portal' ? 'portal' : 'store', tid = m.terr | 0;
        if (kind === 'portal' && n.king !== s.token) return send(ws, { t: 'err', text: '하늘 포털은 왕만 옮길 수 있어요' });
        if (kind === 'mine' && world.ownerOf(tid) !== n.id) return send(ws, { t: 'err', text: '우리 땅의 금광만 옮길 수 있어요' });
        if (!nextTo(s, x, y, 2.2)) return send(ws, { t: 'err', text: '바로 앞 칸에 놓아요' });
        if (world.ownerOf(terrAtTile(x, y)) !== n.id) return send(ws, { t: 'err', text: '우리 나라 땅에만 놓을 수 있어요' });
        if (!walkableTerrain(tileAt(x, y)) || (treeHere(x, y) && !world.s.chopped[i]) || world.s.tiles[i] && world.s.tiles[i].k === 'wall' || world.s.traps[i]) return send(ws, { t: 'err', text: '여기 ✋ (나무 · 방벽 · 덫 · 못 걷는 칸)' });
        if (reservedTile(x, y) && !(kind === 'portal' && n.portalPos && Math.abs(n.portalPos[0] - x) <= 1 && Math.abs(n.portalPos[1] - y) <= 1)) return send(ws, { t: 'err', text: palReserved(x, y) && !palAt(x, y) ? PAL_RES : '제단·포털 바로 옆엔 못 놓아요' });
        if (buildingNear(x, y, kind === 'mine' ? 'mine:' + tid : 'store:' + n.id)) return send(ws, { t: 'err', text: '다른 저장소·금광과 2칸 넘게 떨어져야 해요' });
        if (kind === 'portal' && terrAtTile(x, y) !== n.capital) return send(ws, { t: 'err', text: '하늘 포털은 수도 영토 안에서만 옮길 수 있어요' });
        if (kind === 'portal') { if (world.s.tiles[i] || reservedTile(x, y) && !(n.portalPos && Math.abs(n.portalPos[0] - x) <= 1 && Math.abs(n.portalPos[1] - y) <= 1)) return send(ws, { t: 'err', text: '여기엔 포털을 놓을 수 없어요' }); n.portalPos = [x, y]; dirty = true; broadcastOwners(); return send(ws, { t: 'ok', text: '하늘 포털을 옮겼어요' }); }
        if (kind === 'store') n.storePos = [x, y]; else world.s.mines[tid] = [x, y];
        dirty = true; broadcastOwners();
        send(ws, { t: 'ok', text: kind === 'store' ? '저장소를 옮겼어요' : '금광을 옮겼어요' });
        break;
      }
      case 'breakStart': case 'breakWall': { // 남의 방벽 부수기: 5초 동안 붙어 있어야 함
        const x = m.x | 0, y = m.y | 0, i = tileIdx(x, y), e = world.s.tiles[i];
        const n = world.nationOfPlayer(s.token);
        if (!e || e.k !== 'wall' || (n && n.id === e.n) || !nextTo(s, x, y)) return;
        if (m.t === 'breakStart') {
          s.breaking = { i, at: now() };
          if (now() - (s.lastBreakAlert || 0) > 15000) { s.lastBreakAlert = now(); notifyNation(e.n, `🧱 방벽이 공격받고 있어요! (${(world.t[terrAtTile(x, y)] || {}).name} · ${n ? n.name + '의 ' : ''}${s.acc.name})`); }
          return;
        }
        if (!s.breaking || s.breaking.i !== i || now() - s.breaking.at < NUM.wallBreakSec * 1000 - 300) return;
        s.breaking = null; delete world.s.tiles[i]; dirty = true; sendTile(i);
        notifyNation(e.n, `🧱 ${(world.t[terrAtTile(x, y)] || {}).name}의 방벽이 부서졌어요!`);
        send(ws, { t: 'ok', text: '방벽을 부쉈어요' });
        break;
      }
      case 'stealStart': case 'steal': { // 적 저장소 털기: 3초 꾹 → 들 수 있는 만큼
        const n = world.nationOfPlayer(s.token), V = world.nation(String(m.nid || ''));
        if (!n || !V || V.dead || V.id === n.id) return;
        if (!nearStore(s, V)) return send(ws, { t: 'err', text: '저장소 입구 바로 옆에서만 털 수 있어요' });
        if (s.acc.carry) return send(ws, { t: 'err', text: '이미 훔친 걸 들고 있어요 ➔ 우리 저장소에 먼저' });
        s.acc.stoleAt = s.acc.stoleAt || {};
        const wait = (s.acc.stoleAt[V.id] || 0) + 30 * 60e3 - Date.now();
        if (wait > 0) return send(ws, { t: 'err', text: `이 나라 저장소는 ${Math.ceil(wait / 60e3)}분 뒤에 다시 털 수 있어요` });
        if (m.t === 'stealStart') {
          s.stealing = { nid: V.id, at: now() };
          if (now() - (s.lastStealAlert || 0) > 15000) { s.lastStealAlert = now(); notifyNation(V.id, `🚨 ${n.name}의 ${s.acc.name}이(가) 우리 저장소를 털고 있어요! 수도로!`); }
          return;
        }
        if (!s.stealing || s.stealing.nid !== V.id || now() - s.stealing.at < NUM.stealSec * 1000 - 300) return;
        s.stealing = null;
        const rk = jobOf(s) === 'thief' ? MPRules.JOBS.thief.stealMul : 1; // 도적: 2배
        const c = { from: V.id }; for (const k of LOOT_K) { c[k] = Math.min(NUM.stealMax.wood * rk, Math.floor((V[k] || 0) * NUM.stealPct * rk)); V[k] = (V[k] || 0) - c[k]; }
        if (!LOOT_K.some((k) => c[k])) return send(ws, { t: 'err', text: '저장소가 텅 비었어요' });
        s.acc.carry = c; s.acc.stoleAt[V.id] = Date.now(); dirty = true;
        if (MPRules.notorietyTier(s.acc.notoriety | 0) >= 1) stat(s.acc, 'wantedSteals'); // 12/11 현상금 걸린 채(악명 200↑ = 잡히면 보상금) 털기 → 도적 각성3 조건
        addNotoriety(s.acc, NUM.notoriety.steal); stat(s.acc, 'steals');
        sendViews([V.id]); sendMeta(s);
        notifyNation(V.id, `💰 저장소를 털렸어요! ${lootText(c, '−')} · ${s.acc.name}을(를) 우리 땅에서 잡으면 돌려받아요`);
        send(ws, { t: 'carry', carry: s.acc.carry, text: `훔쳤어요! ${lootText(c)} ➔ 우리 저장소까지 (잡히면 ✋ 다 뺏김)` });
        break;
      }
      case 'deposit': { // 훔친 것 우리 저장소에 넣기
        const n = world.nationOfPlayer(s.token), c = s.acc.carry; if (!n || !c) return;
        if (!nearStore(s, n)) return;
        giveLoot(n, c); s.acc.carry = null; dirty = true;
        sendViews([n.id]); sendMeta(s); send(ws, { t: 'carry', carry: null, text: `우리 저장소에 넣었어요: ${lootText(c, '+')}` });
        notifyNation(n.id, `💰 ${s.acc.name}님이 훔쳐 온 ${lootText(c)}을(를) 저장소에 넣었어요`);
        break;
      }
      case 'arrest': { // 우리 땅에 들어온 적 체포
        const n = world.nationOfPlayer(s.token); const o = online.get(m.id | 0);
        if (!n || !o || o === s || now() - (s.lastArrest || 0) < 5000) return;
        const on = world.nationOfPlayer(o.token);
        if (!on || on.id === n.id) return send(ws, { t: 'err', text: '다른 나라 사람만 체포할 수 있어요' });
        if (s.scene !== 'ground' || o.scene !== 'ground' || o.x == null || Math.hypot(o.x - s.x, o.y - s.y) > 56) return send(ws, { t: 'err', text: '더 가까이 가야 해요' });
        if (world.ownerOf(terrAtPx(o.x, o.y)) !== n.id) return send(ws, { t: 'err', text: '우리 땅 안에 있는 사람만 체포할 수 있어요' });
        s.lastArrest = now();
        const c = o.acc.carry; let back = '';
        if (c) { const V = world.nation(c.from); const to = V && !V.dead ? V : n; giveLoot(to, c); o.acc.carry = null; back = ` · 훔친 ${lootText(c)}을(를) ${to === n ? '되찾았어요' : to.name + '에 돌려줬어요'}`; sendViews([to.id]); }
        // 보상금: 일정 악명 이상을 잡으면 (잡힌 사람 개인 코인 → 잡은 사람 개인 코인)
        const tier = MPRules.notorietyTier(o.acc.notoriety | 0), bounty = Math.min(NUM.notorietyTiers[tier].bounty, o.acc.pcoin | 0);
        if (bounty > 0) { addPcoin(o, -bounty, '보상금으로 뺏김'); addPcoin(s, bounty, '도둑 잡은 보상금'); back += ` · 보상금 ${bounty} (내 코인)`; }
        addNotoriety(o.acc, (o.acc.notoriety | 0) * (NUM.notoriety.arrestedMul - 1)); addNotoriety(s.acc, NUM.notoriety.arrest);
        stat(s.acc, 'arrests'); stat(o.acc, 'arrested');
        // 영지의 신의 가호: 잡힐 때마다 스택 1, 3스택이면 감옥 (날마다 초기화 안 됨, 감옥에 가면 0)
        o.acc.arrestStack = (o.acc.arrestStack | 0) + 1;
        let jail = false;
        if (o.acc.arrestStack >= NUM.arrestJail) { jail = true; o.acc.jailTier = tier; o.acc.jailUntil = Date.now() + NUM.notorietyTiers[tier].jailMin * 60e3; o.acc.arrestStack = 0; stat(o.acc, 'jails'); }
        dirty = true; sendViews([n.id, on.id]); sendMeta(s);
        placeAt(o, jail ? jailPos(o.acc, o.token) : capitalPos(o.acc, o.token));
        const jm = NUM.notorietyTiers[tier].jailMin;
        send(o.ws, { t: 'arrested', jailUntil: jail ? o.acc.jailUntil : 0, carry: null, text: jail ? `⛓ 3번째로 잡혔어요. 감옥 ${jm}분! (팀원이 면회실에서 보석금을 내면 바로 나가요)` : `🚔 ${n.name}의 ${s.acc.name}에게 잡혀서 수도로 돌아왔어요 (스택 ${o.acc.arrestStack}/${NUM.arrestJail})` });
        sendMeta(o);
        notifyNation(n.id, `🚔 ${s.acc.name}님이 ${on.name}의 ${o.acc.name}을(를) 체포했어요${jail ? ' · 감옥행!' : ''}${back}`);
        notifyNation(on.id, `🚔 ${o.acc.name}님이 ${n.name}에게 잡혔어요${jail ? ` · 감옥 ${jm}분 (면회실에서 보석금으로 꺼낼 수 있어요)` : ''}${bounty ? ` · 보상금 ${bounty} 빠져나감` : ''}`);
        break;
      }
      case 'bailList': { // 감옥 면회실: 우리 나라 죄수 목록
        const n = world.nationOfPlayer(s.token); if (!n || s.scene !== 'sky' || s.room !== 'jail') return;
        const list = n.members.map((k) => [k, state.accounts[k]]).filter(([, a]) => a && jailed(a)).map(([k, a]) => { const tr = NUM.notorietyTiers[a.jailTier | 0]; return { idx: n.members.indexOf(k), name: a.name, left: Math.ceil((a.jailUntil - Date.now()) / 60e3), bail: tr.bail, bad: a.notoriety | 0 }; });
        send(ws, { t: 'bailList', list, coin: s.acc.pcoin || 0 });
        break;
      }
      case 'bail': { // 보석금 내기 (같은 나라 팀원 누구나, 면회실에서, 나라 저장소 코인)
        const n = world.nationOfPlayer(s.token); if (!n || s.scene !== 'sky' || s.room !== 'jail' || jailed(s.acc)) return;
        const key = n.members[m.idx | 0], a = key && state.accounts[key];
        if (!a || !jailed(a)) return send(ws, { t: 'err', text: '감옥에 있는 우리 팀원이 아니에요' });
        const bail = NUM.notorietyTiers[a.jailTier | 0].bail;
        if ((s.acc.pcoin || 0) < bail) return send(ws, { t: 'err', text: `내 코인이 모자라요 (보석금 ${bail})` });
        addPcoin(s, -bail, `${a.name} 보석금`); a.jailUntil = Date.now() - 1; dirty = true; /* 보석금은 내 코인으로 */
        const o = [...online.values()].find((x) => x.token === key);
        if (o) { placeAt(o, capitalPos(o.acc, o.token) || spawnPos(o.token)); a.jailUntil = 0; send(o.ws, { t: 'released', text: `🔓 ${s.acc.name}님이 보석금 ${bail}을 내 줘서 풀려났어요` }); sendMeta(o); }
        notifyNation(n.id, `🔓 ${s.acc.name}님이 보석금 ${bail}을 내고 ${a.name}님을 꺼냈어요`);
        break;
      }
      case 'wander': { // 유랑민 등록소 (회담장·유랑민 캠프): 귀화 신청 / 용병 등록 / 건국 대기 / 나라 이름으로 인재 모집
        if (s.scene !== 'sky' || !['wander', 'council'].includes(s.room)) return;
        const kind = ['naturalize', 'mercenary', 'found', 'recruit'].includes(m.kind) ? m.kind : null;
        if (!kind) return;
        const nat = world.nationOfPlayer(s.token);
        if (kind === 'recruit' && !m.cancel && !nat) return send(ws, { t: 'err', text: '나라가 있어야 인재 모집을 올릴 수 있어요' });
        if (kind !== 'recruit' && !m.cancel && nat) return send(ws, { t: 'err', text: '이미 나라 있음 ➔ 인재 모집 올리기' });
        if (!m.cancel && (s.acc.chatBan || 0) > Date.now()) return send(ws, { t: 'err', text: '🔇 선생님이 글쓰기를 막았어요' });
        let target = filterBad(clean(m.target, 16));
        if (kind === 'naturalize' && !m.cancel) { const tn = Object.values(world.s.nations).find((n) => !n.dead && n.name === target); if (!tn) return send(ws, { t: 'err', text: '그런 나라가 없어요' }); }
        if (kind === 'recruit') target = filterBad(clean(m.target, 40)); // 모집 한 줄 (예: 용병 2명, 퍼즐 잘하는 사람)
        state.wander = state.wander.filter((w) => w.token !== s.token);
        if (!m.cancel) state.wander.push({ token: s.token, id: s.id, name: s.acc.name, kind, target, nation: nat ? nat.name : '', color: nat ? nat.color : '', ts: Date.now() });
        dirty = true;
        const pub = state.wander.map(({ token, ...rest }) => rest);
        for (const o of online.values()) if (o.scene === 'sky' && ['wander', 'council'].includes(o.room)) send(o.ws, { t: 'wander', list: pub });
        send(ws, { t: 'wander', list: pub });
        break;
      }
      case 'boardPost': { // 하늘 신전 자유 게시판에 글 올리기 (한 사람 3개까지, 30초에 한 번)
        if (s.scene !== 'sky' || s.room !== 'temple') return;
        if ((s.acc.chatBan || 0) > Date.now()) return send(ws, { t: 'err', text: '🔇 선생님이 글쓰기를 막았어요' });
        const title = filterBad(clean(m.title, 30)), body = filterBad(clean(m.body, 160)); if (!title) return send(ws, { t: 'err', text: '제목을 적어 주세요' });
        if (Date.now() - (s.acc.lastPost || 0) < 30e3) return send(ws, { t: 'err', text: '글은 30초에 하나씩 올릴 수 있어요' });
        state.board = state.board || []; if (state.board.filter((q) => q.tok === s.token).length >= 3) return send(ws, { t: 'err', text: '글은 1인 3개까지 ➔ 예전 글 지우기' });
        const nat = world.nationOfPlayer(s.token), asN = !!m.asNation && !!nat;
        state.board.push({ id: (state.boardSeq = (state.boardSeq || 0) + 1), tok: s.token, name: s.acc.name, nat: nat ? nat.id : null, nation: asN ? nat.name : '', color: asN ? nat.color : '', title, body, ts: Date.now() });
        if (state.board.length > 100) state.board.splice(0, state.board.length - 100);
        s.acc.lastPost = Date.now(); dirty = true; broadcastBoard(); send(ws, { t: 'ok', text: '게시판에 글을 올렸어요' });
        break;
      }
      case 'boardDel': { // 내 글 지우기 (나라 이름으로 올린 글은 그 나라 왕도 지울 수 있음)
        const b = (state.board || []).find((q) => q.id === (m.id | 0)); if (!b) return;
        const nat = world.nationOfPlayer(s.token), ok = b.tok === s.token || (b.nation && nat && nat.id === b.nat && nat.king === s.token);
        if (!ok) return send(ws, { t: 'err', text: '내가 쓴 글만 지울 수 있어요' });
        state.board = state.board.filter((q) => q !== b); dirty = true; broadcastBoard();
        break;
      }
    }
  };
  ws.on('message', (raw) => { try { onMessage(raw); } catch (e) { console.error('[메시지 오류 · 서버는 계속]', String(raw).slice(0, 120), e && e.stack || e); } }); // 한 사람의 이상한 메시지로 서버 전체가 꺼지지 않게

  ws.on('close', () => {
    clearInterval(refill);
    if (!s) return;
    if ((s.deadUntil || 0) > 0) { s.acc.hp = NUM.pvp.hp; const cp = capitalPos(s.acc, s.token); if (cp) Object.assign(s.acc, cp); } // 쓰러진 채 나가면 다음엔 수도에서
    if (s.scene === 'dungeon') { const D = DGI.get(dgTid(s.room)); if (D) { dgReturnBoard(D, s); dgDrop(D, s); } } // 던전에서 끊기면 조각은 그 자리에
    for (const T of [...trades.values()]) if (T.a === s || T.b === s) { trades.delete(T.id); for (const x of [T.a, T.b]) if (x !== s) send(x.ws, { t: 'tradeEnd', tid: T.id, text: '상대의 접속이 끊겨서 거래가 취소됐어요' }); }
    for (const C of [...contracts.values()]) if (C.a.s === s || C.b.s === s) { contracts.delete(C.cid); for (const x of [C.a, C.b]) if (x.s !== s) send(x.s.ws, { t: 'contractEnd', cid: C.cid, text: '상대 왕의 접속이 끊겨서 계약이 취소됐어요' }); }
    if (s.acc.carry) { // 훔친 걸 들고 접속이 끊기면 원래 나라로 돌아감
      const c = s.acc.carry, V = world.nation(c.from); if (V && !V.dead) { giveLoot(V, c); notifyNation(V.id, `💰 도둑 ${s.acc.name}의 접속이 끊겨서 훔쳐 간 ${lootText(c)}을(를) 돌려받았어요`); }
      s.acc.carry = null; dirty = true;
    }
    online.delete(s.id);
    for (const o of online.values()) if (o.known.has(s.id)) { o.known.delete(s.id); send(o.ws, { t: 'leave', id: s.id }); }
  });
});

const now = () => Date.now();
function near(a, b) {
  if (a.x == null || b.x == null || a.scene !== b.scene) return false;
  if (a.scene === 'sky') return true; // 하늘섬: 방이 구름다리로 이어져 있어서 하늘에 있는 사람은 다 보임
  if (a.scene === 'inside' || a.scene === 'dungeon') return a.room === b.room; // 가게 안 · 던전: 같은 방끼리만
  return Math.abs(a.x - b.x) < AOI_X && Math.abs(a.y - b.y) < AOI_Y;
}

// 주변 사람 위치만 묶어서 보낸다 (전송량 절약)
//  - 움직인 사람(또는 새로 보이게 된 사람)만 보냄
//  - 이진 형식: [1][접속자 수 u16] + 사람마다 [id u32][x u16][y u16][방향·걷기·얼굴 1바이트] = 9바이트
//  - 너무 많으면 가까운 VIEW_CAP명만
let lastCountSent = 0, countAt = 0;
setInterval(() => {
  const n = online.size, sendCount = n !== lastCountSent || Date.now() - countAt > 5000;
  if (sendCount) { lastCountSent = n; countAt = Date.now(); }
  for (const viewer of online.values()) {
    if (viewer.x == null || viewer.ws.readyState !== 1) continue;
    let list = [];
    for (const o of online.values()) if (o !== viewer && near(viewer, o)) list.push(o);
    if (list.length > VIEW_CAP) { // 이미 보이던 사람은 그대로 두고, 남는 자리만 가까운 새 사람으로 채움 (들락날락 메시지 방지)
      const keep = list.filter((o) => viewer.known.has(o.id)).slice(0, VIEW_CAP);
      if (keep.length < VIEW_CAP) { const d = (o) => (o.x - viewer.x) ** 2 + (o.y - viewer.y) ** 2; const fresh = list.filter((o) => !viewer.known.has(o.id)).sort((a, b) => d(a) - d(b)); list = keep.concat(fresh.slice(0, VIEW_CAP - keep.length)); }
      else list = keep;
    }
    const seen = new Set(), out = [];
    for (const o of list) {
      seen.add(o.id);
      const fresh = !viewer.known.has(o.id);
      if (fresh) { viewer.known.add(o.id); send(viewer.ws, { t: 'meta', p: meta(o) }); }
      if (fresh || o.moved) out.push(o);
    }
    for (const id of viewer.known) if (!seen.has(id)) { viewer.known.delete(id); send(viewer.ws, { t: 'leave', id }); }
    if (!out.length && !sendCount) continue;
    const b = Buffer.allocUnsafe(3 + out.length * 9); b[0] = 1; b.writeUInt16LE(Math.min(n, 65535), 1);
    out.forEach((o, i) => { const q = 3 + i * 9; b.writeUInt32LE(o.id >>> 0, q); b.writeUInt16LE(Math.max(0, Math.min(65535, Math.round(o.x))), q + 4); b.writeUInt16LE(Math.max(0, Math.min(65535, Math.round(o.y))), q + 6); b[q + 8] = (o.dir < 0 ? 1 : 0) | (o.moving ? 2 : 0) | ((o.face & 3) << 2); });
    viewer.ws.send(b);
  }
  for (const o of online.values()) o.moved = false;
}, TICK_MS);

// ------------------------------------------------------------ 몬스터 (12/10 밤 11 · rules.js MOBS)
// 몬스터 영역(3·4·5) 칸만 다님 = 밖으로 안 나옴 · 둘레에 사람이 있을 때만 움직임 (아무도 없으면 집에서 잠듦 · 체력 다 참)
// 화면에는 이진 묶음 [2][수 u16] + 마리마다 [id u16][종 u8][x u16][y u16][체력% u8][상태 u8] = 9바이트 · 사라짐 = { t: 'mobGone' }
const MOBR = MPRules.MOB, MW = MAP.width, MH = MAP.height;
const MOB_WALK = new Uint8Array(MW * MH); // 1 = 걷는 몬스터 OK · 2 = 나는 몬스터만 (나무·물 위)
for (let y = 1; y < MH - 1; y++) for (let x = 1; x < MW - 1; x++) { const i = y * MW + x, z = zoneAt(x, y); if (z < 3) continue; const t = TERRAIN[i];
  if (walkableTerrain(t) && !TERRACE.wallRow(x, y)) MOB_WALK[i] = treeHere(x, y) ? 2 : 1; else if (t === TT.WATER || t === TT.FOREST) MOB_WALK[i] = 2; }
for (const L of TOWN) for (const b of L) for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) MOB_WALK[y * MW + x] = 0;
const mobStand = (SP, x, y) => { const tx = Math.floor(x / 32), ty = Math.floor(y / 32); if (tx < 1 || ty < 1 || tx >= MW - 1 || ty >= MH - 1) return false; const w = MOB_WALK[ty * MW + tx]; return w === 1 || (w === 2 && !!SP.fly); };
const mobStep = (SP, x0, y0, x1, y1) => { if (!mobStand(SP, x1, y1)) return false; if (SP.fly) return true; const a = Math.floor(x0 / 32), b = Math.floor(y0 / 32), c = Math.floor(x1 / 32), d = Math.floor(y1 / 32); return (a === c && b === d) || !TERRACE.blocked(a, b, c, d); };
let mobRnd = 20261210; const mrand = () => { mobRnd = (mobRnd * 1103515245 + 12345) >>> 0; return mobRnd / 4294967296; }; // 자리 정하기용 (늘 같은 자리)
const MOB_SLOTS = []; // { id, z, hx, hy, boss?, mob, respawnAt }
(function mobSlots() {
  const B = (MAP.zoneInfo || {}).bosses || [], near = (x, y, r) => MOB_SLOTS.some((q) => Math.abs(q.hx / 32 - x) < r && Math.abs(q.hy / 32 - y) < r);
  const nearWalk = (cx, cy, r0 = 0) => { for (let r = r0; r < 14; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue; const x = cx + dx, y = cy + dy; if (x > 0 && y > 0 && x < MW && y < MH && MOB_WALK[y * MW + x] === 1 && MOB_WALK[(y + 1) * MW + x] === 1) return [x, y]; } return null; };
  const lairs = B.map((b) => [b.x, b.y + 3]); // 보스 제단 3곳 (제단 바로 아래)
  { let best = null, bs = -1; for (const bl of (MAP.zoneInfo || {}).blobs || []) { if (bl.kind !== 'monster' || B.some((b) => Math.hypot(b.x - bl.center[0], b.y - bl.center[1]) < 40)) continue; // 보스 없는 몬스터 숲 중 가장 큰 곳 → 4번째 보스
    const cx = Math.round(bl.center[0]), cy = Math.round(bl.center[1]); let n = 0; for (let y = cy - 24; y <= cy + 24; y += 2) for (let x = cx - 24; x <= cx + 24; x += 2) if (zoneAt(x, y) >= 3) n++; if (n > bs) { bs = n; best = [cx, cy + 5]; } }
    if (best) lairs.push(best); }
  lairs.slice(0, MPRules.MOB_BOSS.length).forEach(([x, y], i) => { const p = nearWalk(x, y); if (p) MOB_SLOTS.push({ id: MOB_SLOTS.length, z: 5, hx: p[0] * 32 + 16, hy: p[1] * 32 + 16, boss: MPRules.MOB_BOSS[i], mob: null, respawnAt: 0 }); });
  const cand = { 3: [], 4: [], 5: [] }; for (let y = 2; y < MH - 2; y += 2) for (let x = 2; x < MW - 2; x += 2) { const i = y * MW + x; if (MOB_WALK[i] === 1) { const z = zoneAt(x, y); if (cand[z]) cand[z].push(i); } }
  for (const z of [5, 4, 3]) { const A = cand[z]; for (let i = A.length - 1; i > 0; i--) { const j = Math.floor(mrand() * (i + 1)); [A[i], A[j]] = [A[j], A[i]]; }
    const want = z === 5 ? Math.min(30, Math.round(A.length * 4 / 300)) : Math.round(A.length * 4 / (z === 4 ? MOBR.per4 : MOBR.per3)); let got = 0;
    for (const i of A) { if (got >= want || MOB_SLOTS.length >= MOBR.cap) break; const x = i % MW, y = Math.floor(i / MW); if (near(x, y, z === 3 ? 6 : 5)) continue; MOB_SLOTS.push({ id: MOB_SLOTS.length, z, hx: x * 32 + 16, hy: y * 32 + 16, mob: null, respawnAt: 0 }); got++; } }
  console.log(`몬스터 자리 ${MOB_SLOTS.length}곳 (보스 ${MOB_SLOTS.filter((q) => q.boss).length})`);
})();
const MOBS = new Map(); let mobSeq = 0;
function mobPick(sl) { if (sl.boss) return sl.boss; if (sl.z >= 4 && mrand() < MOBR.rare) return MPRules.MOB_RARE[Math.floor(Math.random() * MPRules.MOB_RARE.length)];
  const L = MPRules.MOB_SPAWN[sl.z] || MPRules.MOB_SPAWN[3]; let s = 0; for (const [, w] of L) s += w; let r = Math.random() * s; for (const [k, w] of L) { r -= w; if (r <= 0) return k; } return L[0][0]; }
function mobSpawn(sl) { const k = mobPick(sl), SP = MPRules.MOBS[k]; mobSeq = (mobSeq % 65000) + 1; while (MOBS.has(mobSeq)) mobSeq = (mobSeq % 65000) + 1;
  const M = { id: mobSeq, k, si: MPRules.MOB_KEYS.indexOf(k), sl, x: sl.hx, y: sl.hy, hp: SP.hp, max: SP.hp, tgt: null, atkAt: 0, novaAt: now() + 3000, dir: 1, face: 0, moving: 0, goal: null, goalAt: 0, awake: false, seen: 0, by: new Map(), atkFx: 0, back: false, ch: 1 };
  sl.mob = M; MOBS.set(M.id, M); return M; }
{ const bt = (world.s.bossAt = world.s.bossAt || {}); for (const sl of MOB_SLOTS) { if (sl.boss && bt[sl.boss] && bt[sl.boss] > now()) sl.respawnAt = bt[sl.boss]; else mobSpawn(sl); } } // 보스 부활 시각은 저장 (서버를 다시 켜도 그대로)
const bossList = () => MOB_SLOTS.filter((sl) => sl.boss).map((sl) => ({ k: sl.boss, x: Math.floor(sl.hx / 32), y: Math.floor(sl.hy / 32), left: sl.mob ? 0 : Math.max(0, (sl.respawnAt || 0) - now()) })); // 지도 보스 표시 (남은 부활 시간 ms)
function bossSend() { const str = JSON.stringify({ t: 'bosses', b: bossList() }); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(str); }
const mobOk = (o) => o && o.ws && o.ws.readyState === 1 && o.scene === 'ground' && o.x != null && !((o.deadUntil || 0) > now()) && !jailed(o.acc) && zoneAtPx(o.x, o.y) >= 3; // 몬스터가 노릴 수 있는 사람 (몬스터 영역 안)
function mobHit(M, o, dmg, how) { // 몬스터 → 사람
  if ((o.invUntil || 0) > now()) return; const SP = MPRules.MOBS[M.k], att = { mob: M, id: -M.id, acc: { name: SP.name }, token: null, atkName: SP.name };
  if (SP.tier >= 4 && raidNear(o)) dmg = Math.max(1, Math.round(dmg * MPRules.JOBS.sword.raid.guard)); // 소드마스터 둘레: 보스에게 받는 피해 −20%
  const h = hurt(att, o, dmg, false, how || `${SP.name}에게 맞음`); M.atkFx = now(); M.ch = 1;
  areaSend(o, { t: 'mobAtk', m: M.id, v: o.id, dmg, hp: h.hp, dead: !!h.dead, nova: how ? 1 : 0 });
}
function raidNear(o) { // 소드마스터(검사 각성3)가 8칸 안에 있나 (나 또는 우리 나라)
  const n = world.nationOfPlayer(o.token), R = MPRules.JOBS.sword.raid.r * 32;
  for (const p of online.values()) { if (jobOf(p) !== 'sword' || jobSt(p) < 3 || p.scene !== 'ground' || p.x == null || (p.deadUntil || 0) > now() || Math.hypot(p.x - o.x, p.y - o.y) > R) continue; if (p === o) return true; const pn = world.nationOfPlayer(p.token); if (n && pn && pn.id === n.id) return true; }
  return false;
}
function mobMove(M, SP, gx, gy, k) { // 목표 쪽으로 한 걸음 (막히면 옆으로 미끄러짐)
  const dx = gx - M.x, dy = gy - M.y, L = Math.hypot(dx, dy); if (L < 2) { M.moving = 0; return true; }
  const st = Math.min(L, SP.spd * k * MOBR.tick / 1000), ux = dx / L * st, uy = dy / L * st; let ok = false;
  if (mobStep(SP, M.x, M.y, M.x + ux, M.y + uy)) { M.x += ux; M.y += uy; ok = true; }
  else if (Math.abs(ux) > 0.3 && mobStep(SP, M.x, M.y, M.x + Math.sign(ux) * st, M.y)) { M.x += Math.sign(ux) * st; ok = true; }
  else if (Math.abs(uy) > 0.3 && mobStep(SP, M.x, M.y, M.x, M.y + Math.sign(uy) * st)) { M.y += Math.sign(uy) * st; ok = true; }
  if (ok) { M.moving = 1; if (Math.abs(ux) > 0.5) M.dir = ux < 0 ? -1 : 1; M.face = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 2 : 3) : (dy < 0 ? 1 : 0); M.ch = 1; } else { M.moving = 0; M.goal = null; }
  return ok;
}
function mobWander(M, SP) { const r = MOBR.wander * 32; for (let i = 0; i < 6; i++) { const x = M.sl.hx + (Math.random() * 2 - 1) * r, y = M.sl.hy + (Math.random() * 2 - 1) * r; if (mobStand(SP, x, y)) { M.goal = [x, y]; return; } } M.goal = [M.sl.hx, M.sl.hy]; }
function mobAI(M, SP, t, ppl) {
  const home = Math.hypot(M.x - M.sl.hx, M.y - M.sl.hy), leash = (SP.tier >= 4 ? 9 : MOBR.leash) * 32;
  if (M.back) { if (home < 24) { M.back = false; M.hp = M.max; M.by.clear(); M.ch = 1; } else { if (!mobMove(M, SP, M.sl.hx, M.sl.hy, 1.2)) { M.x = M.sl.hx; M.y = M.sl.hy; } return; } } // 집으로 돌아가는 중: 사람 무시 · 도착하면 체력 다 참
  if (home > leash) { M.tgt = null; M.back = true; return; }
  if (M.tgt && (!mobOk(M.tgt) || Math.hypot(M.tgt.x - M.sl.hx, M.tgt.y - M.sl.hy) > leash + 96)) M.tgt = null;
  if (!M.tgt) { let best = null, bd = SP.see * 32; for (const o of ppl) { const d = Math.hypot(o.x - M.x, o.y - 16 - M.y); if (o.sneak && d > MPRules.JOBS.thief.sneakSee) continue; if (d < bd) { bd = d; best = o; } } /* 은신한 도적은 바로 옆이 아니면 못 알아챔 */ if (best && !SP.flee) M.tgt = best; if (SP.flee && best) M.flee = best; else M.flee = null; }
  if (SP.nova && t >= M.novaAt && ppl.some((o) => Math.hypot(o.x - M.x, o.y - 16 - M.y) < SP.nova.r * 1.8)) { // 보스: 둘레 공격 (빨간 원이 먼저 보이고 0.7초 뒤 터짐)
    M.novaAt = t + SP.nova.every; areaSend(M.tgt || ppl[0], { t: 'mobNova', m: M.id, r: SP.nova.r, el: SP.el, ms: 700 });
    setTimeout(() => { if (!MOBS.has(M.id)) return; for (const o of online.values()) if (mobOk(o) && Math.hypot(o.x - M.x, o.y - 16 - M.y) < SP.nova.r + 12) mobHit(M, o, SP.nova.dmg, `${SP.name}의 ${({ fire: '불꽃 폭발', ice: '얼음 폭풍', earth: '땅 울림', wind: '회오리' })[SP.el] || '둘레 공격'}`); }, 700); }
  if (SP.flee && M.flee) { const o = M.flee, dx = M.x - o.x, dy = M.y - o.y, L = Math.hypot(dx, dy) || 1; if (!mobMove(M, SP, M.x + dx / L * 64, M.y + dy / L * 64, 1)) mobWander(M, SP); return; }
  if (M.tgt) { const o = M.tgt, reach = (SP.reach || 30 + 10 * ((SP.look && SP.look.sz) || 1)), d = Math.hypot(o.x - M.x, o.y - M.y); // 발끼리 거리 · 옆에 서서 때림 (몸 위에 안 겹침)
    if (d <= reach) { M.moving = 0; if (t - M.atkAt >= SP.cd) { M.atkAt = t; const k = M.k; setTimeout(() => { const P = M.tgt; if (MOBS.has(M.id) && M.k === k && P && mobOk(P) && Math.hypot(P.x - M.x, P.y - M.y) <= reach + 14) mobHit(M, P, Math.round(SP.dmg * (0.85 + Math.random() * 0.3))); }, 260); M.atkFx = t; M.ch = 1; } return; } // 때리기: 0.26초 앞 동작 → 아직 가까우면 맞음
    if (!SP.still) mobMove(M, SP, o.x + (M.x < o.x ? -1 : 1) * reach * 0.7, o.y + (M.y < o.y - 8 ? -6 : 4), 1); return; }
  if (SP.still) return;
  if (!M.goal || t > M.goalAt) { if (Math.random() < 0.55) mobWander(M, SP); else M.goal = null; M.goalAt = t + 2500 + Math.random() * 3500; }
  if (M.goal && mobMove(M, SP, M.goal[0], M.goal[1], 0.45)) M.goal = null;
}
setInterval(() => { // 몬스터 한 걸음 (MOB.tick ms)
  const t = now(), ppl = [], wake = 30 * 32;
  for (const o of online.values()) if (mobOk(o)) ppl.push(o);
  for (const sl of MOB_SLOTS) {
    const M = sl.mob;
    if (!M) { if (t >= sl.respawnAt) { const N = mobSpawn(sl); N.ch = 1; N.fresh = 1; if (sl.boss) bossSend(); } continue; }
    const SP = MPRules.MOBS[M.k], near = ppl.filter((o) => Math.abs(o.x - M.x) < wake && Math.abs(o.y - M.y) < wake);
    if (!near.length) { if (M.awake && t - M.seen > MOBR.sleepSec * 1000) { M.awake = false; M.tgt = null; M.back = false; M.goal = null; M.x = sl.hx; M.y = sl.hy; M.hp = M.max; M.by.clear(); M.moving = 0; M.ch = 1; } continue; }
    M.awake = true; M.seen = t; mobAI(M, SP, t, near);
  }
  for (const viewer of online.values()) { // 보이는 몬스터만 보냄 (바뀐 것 · 새로 보인 것)
    if (viewer.ws.readyState !== 1) continue; const K = viewer.mobKnown || (viewer.mobKnown = new Set());
    if (viewer.scene !== 'ground' || viewer.x == null) { if (K.size) { send(viewer.ws, { t: 'mobGone', ids: [...K] }); K.clear(); } continue; }
    const out = [], seen = new Set();
    for (const M of MOBS.values()) { if (Math.abs(M.x - viewer.x) > AOI_X || Math.abs(M.y - viewer.y) > AOI_Y) continue; seen.add(M.id); if (!K.has(M.id)) { K.add(M.id); out.push(M); } else if (M.ch) out.push(M); }
    const gone = []; for (const id of K) if (!seen.has(id)) { K.delete(id); gone.push(id); } if (gone.length) send(viewer.ws, { t: 'mobGone', ids: gone });
    if (!out.length) continue; const b = Buffer.allocUnsafe(3 + out.length * 9); b[0] = 2; b.writeUInt16LE(out.length, 1);
    out.forEach((M, i) => { const q = 3 + i * 9; b.writeUInt16LE(M.id, q); b[q + 2] = M.si; b.writeUInt16LE(Math.max(0, Math.min(65535, Math.round(M.x))), q + 3); b.writeUInt16LE(Math.max(0, Math.min(65535, Math.round(M.y))), q + 5); b[q + 7] = Math.max(M.hp > 0 ? 1 : 0, Math.min(100, Math.round(M.hp / M.max * 100))); b[q + 8] = (M.dir < 0 ? 1 : 0) | (M.moving ? 2 : 0) | (t - M.atkFx < 320 ? 4 : 0) | (M.fresh ? 8 : 0) | ((M.face & 3) << 4) | (M.back ? 64 : 0); });
    viewer.ws.send(b);
  }
  for (const M of MOBS.values()) { M.ch = 0; M.fresh = 0; }
}, MOBR.tick);
function mobHurt(s, M, dmg, crit, o = {}) { // 사람 → 몬스터. 돌려줌: 화면에 보낼 맞은 정보
  const SP = MPRules.MOBS[M.k]; if (M.hp <= 0) return null;
  M.hp = Math.max(0, M.hp - dmg); M.by.set(s.token, (M.by.get(s.token) || 0) + dmg); M.ch = 1; if (!M.back && !SP.flee) M.tgt = M.tgt && mobOk(M.tgt) ? M.tgt : s; M.awake = true; M.seen = now();
  const out = { id: M.id, dmg, hp: Math.round(M.hp / M.max * 100), crit };
  if (M.hp <= 0) { out.dead = true; mobKill(M, s, o); } return out;
}
function mobKill(M, killer, o = {}) {
  const SP = MPRules.MOBS[M.k], sl = M.sl; MOBS.delete(M.id); sl.mob = null;
  if (SP.tier >= 4) { sl.respawnAt = now() + MOBR.bossMin * 60e3; (world.s.bossAt = world.s.bossAt || {})[M.k] = sl.respawnAt; dirty = true; }
  else sl.respawnAt = now() + (MOBR.respawnSec[0] + Math.random() * (MOBR.respawnSec[1] - MOBR.respawnSec[0])) * 1000;
  if (sl.boss) bossSend();
  for (const v of online.values()) if (v.mobKnown && v.mobKnown.has(M.id)) { v.mobKnown.delete(M.id); send(v.ws, { t: 'mobDie', id: M.id, k: M.k, x: Math.round(M.x), y: Math.round(M.y), by: killer.acc.name }); }
  const total = [...M.by.values()].reduce((a, b) => a + b, 0) || 1;
  for (const [tok, d] of M.by) { // 보상: 막타 = 다 · 도운 사람 = 경험치 절반 · 보스는 3% 넘게 때린 사람 모두 다
    const p = [...online.values()].find((q) => q.token === tok); if (!p || !p.acc || p.scene !== 'ground' || p.x == null || Math.hypot(p.x - M.x, p.y - M.y) > 900) continue;
    const isK = p === killer, full = isK || (SP.tier >= 4 && d / M.max >= MOBR.bossShare); if (!full && d / total < 0.1) continue;
    const xp = addXp(p.acc, Math.round(SP.xp * (full ? 1 : MOBR.assistXp)), false), items = [];
    let coin = 0; if (full) { coin = Math.round(SP.coin[0] + Math.random() * (SP.coin[1] - SP.coin[0])) + MPRules.mobGold(jobOf(p), jobSt(p)); if (coin > 0) addPcoin(p, coin, `${SP.name} 잡음`);
      if (Math.random() < SP.drop) { const nT = SP.tier >= 4 && jobOf(p) === 'thief' && jobSt(p) >= 3 ? 2 : 1; items.push(['mo_' + M.k, nT]); p.acc.tro = p.acc.tro || {}; p.acc.tro[M.k] = (p.acc.tro[M.k] | 0) + nT; } // 전리품 (누적 기록 = 직업 조건) · 괴도: 보스 전리품 2개
      for (const [id, n, pr] of SP.mats || []) if (Math.random() < pr) items.push([id, n]);
      for (const [id, n] of items) give(p, id, n); }
    stat(p.acc, isK ? 'mobKills' : 'mobAssists'); if (isK || full) { p.acc.mobs = p.acc.mobs || {}; p.acc.mobs[M.k] = (p.acc.mobs[M.k] || 0) + 1; if (SP.tier >= 4) stat(p.acc, 'bossKills'); if (SP.tier === 3) stat(p.acc, 'rareKills'); }
    if (isK && o.ranged) stat(p.acc, 'rangedKills'); if (isK && o.back) stat(p.acc, 'backKills');
    dirty = true; send(p.ws, { t: 'mobLoot', k: M.k, xp, coin, items, kill: isK });
  }
  if (SP.tier >= 4) { const msg = JSON.stringify({ t: 'toast', text: `👑 ${killer.acc.name}${M.by.size > 1 ? ` 외 ${M.by.size - 1}명` : ''}이(가) ${SP.name}을(를) 쓰러뜨렸어요! (${MOBR.bossMin / 60}시간 뒤 다시 나타나요)` }); for (const v of online.values()) if (v.ws.readyState === 1) v.ws.send(msg); }
}
// 사람의 공격이 몬스터에 닿는지: 근접 = 앞 네모 · 멀리 = 직선 (가장 가까운 한 마리) · 폭발 = 둘레
function mobTargets(s, W2, D, cx, cy, k, lv) {
  const list = []; for (const M of MOBS.values()) if (M.hp > 0 && Math.abs(M.x - s.x) < 420 && Math.abs(M.y - s.y) < 420) list.push(M); if (!list.length) return [];
  const rad = (M) => 14 * ((MPRules.MOBS[M.k].look || {}).sz || 1), out = [];
  if (!W2.proj) { const reach = W2.reach * k, wide = W2.wide * k; for (const M of list) { const dx = M.x - cx, dy = M.y - 12 - cy, along = dx * D[0] + dy * D[1], side = Math.abs(dx * D[1] - dy * D[0]); if (along > -10 - rad(M) && along < reach + 10 + rad(M) && side < wide / 2 + 10 + rad(M)) out.push(M); } return out; }
  const rays = W2.ray ? [-0.22, 0, 0.22] : [0];
  for (const a of rays) { const ca = Math.cos(a), sa = Math.sin(a), dx0 = D[0] * ca - D[1] * sa, dy0 = D[0] * sa + D[1] * ca; let best = null, bd = W2.range * k;
    for (const M of list) { const dx = M.x - cx, dy = M.y - 12 - cy, along = dx * dx0 + dy * dy0, side = Math.abs(dx * dy0 - dy * dx0); if (along > 0 && along < bd && side < 14 + rad(M)) { bd = along; best = M; } }
    if (W2.boom) { const ex = cx + dx0 * bd, ey = cy + dy0 * bd, r = W2.boom * (lv ? 2 : 1); for (const M of list) if (Math.hypot(M.x - ex, M.y - 12 - ey) < r + rad(M) && !out.includes(M)) out.push(M); }
    else if (best && !out.includes(best)) out.push(best); }
  return out;
}

// 마법 → 몬스터 (12/10 밤 12): MAGIC_COMBAT 모양대로 맞는 몬스터를 찾고 피해 · 몬스터 영역 안만 · 여러 번 맞는 마법(머무름·연타)은 합쳐서
function spellMobs(s, key, lv, D) {
  if (s.scene !== 'ground' || s.x == null || zoneOf(s) < 3) return; const C = MPRules.MAGIC_COMBAT[key]; if (!C || !(C.dmg || C.end)) return;
  const cx = s.x, cy = s.y - 16, list = []; for (const M of MOBS.values()) if (M.hp > 0 && Math.abs(M.x - cx) < 480 && Math.abs(M.y - cy) < 480) list.push(M); if (!list.length) return;
  const rad = (M) => 14 * ((MPRules.MOBS[M.k].look || {}).sz || 1), my = (M) => M.y - 12, circ = (x0, y0, r) => list.filter((M) => Math.hypot(M.x - x0, my(M) - y0) < r + rad(M));
  const strip = (len, half) => list.filter((M) => { const dx = M.x - cx, dy = my(M) - cy, al = dx * D[0] + dy * D[1], sd = Math.abs(dx * D[1] - dy * D[0]); return al > -8 && al < len + rad(M) && sd < half + rad(M); }).sort((a, b) => ((a.x - cx) * D[0] + (my(a) - cy) * D[1]) - ((b.x - cx) * D[0] + (my(b) - cy) * D[1]));
  let hit = [];
  if (C.shape === 'self' || C.shape === 'nova') hit = circ(cx, cy, C.r || 40);
  else if (C.shape === 'zone') hit = circ(cx + D[0] * (C.at || 0), cy + D[1] * (C.at || 0), C.r || 30);
  else if (C.shape === 'beam') hit = strip(C.len || 120, (C.w || 20) / 2);
  else if (C.shape === 'line') hit = strip(C.len || 120, (C.step || 18));
  else if (C.shape === 'wave') hit = strip(C.range || 200, (C.w || 120) / 2);
  else if (C.shape === 'orb') { const L = strip(C.range || 200, C.r || 8); if (C.pierce) hit = L; else if (C.boom) { const f = L[0], ex = f ? f.x : cx + D[0] * (C.range || 200), ey = f ? my(f) : cy + D[1] * (C.range || 200); hit = circ(ex, ey, C.boom); } else hit = L.slice(0, 1); }
  else if (C.shape === 'chain') { let cur = null, bd = C.range || 160; for (const M of list) { const d = Math.hypot(M.x - cx, my(M) - cy); if (d < bd) { bd = d; cur = M; } } while (cur && hit.length <= (C.jumps || 1)) { hit.push(cur); let nx = null, nd = 110; for (const M of list) if (!hit.includes(M)) { const d = Math.hypot(M.x - cur.x, M.y - cur.y); if (d < nd) { nd = d; nx = M; } } cur = nx; } }
  if (!hit.length) return;
  const n = C.linger && C.tick ? C.linger / C.tick : C.strikes ? C.strikes * 0.5 : C.dur && C.tick ? C.dur / C.tick : C.tick ? 3 : 1; // 여러 번 맞는 마법
  const J = jobOf(s), JS = jobSt(s), base = ((C.dmg || 0) * n * (1 + 0.2 * Math.max(0, lv - 1)) * (J === 'mage' ? MPRules.JOBS.mage.spellMob[JS - 1] : 1) + (C.end || 0)) * atkMul(s);
  const go = () => { const mh = []; for (const M of hit) { if (!MOBS.has(M.id) || M.hp <= 0) continue; const SP = MPRules.MOBS[M.k], c = Math.random() < NUM.pvp.crit; const r = mobHurt(s, M, Math.max(1, Math.round(base * (c ? 1.8 : 1) * MPRules.mobDmgMul(J, JS, SP.tier, { magic: true }))), c, {}); if (r) mh.push(r); }
    if (mh.length) areaSend(s, { t: 'mh', a: s.id, x: Math.round(s.x), y: Math.round(s.y), mh }); };
  const dl = (C.delay || 0) + (C.shape === 'orb' ? Math.min(1, (C.range || 200) / (C.speed || 200)) * 0.5 : 0); if (dl > 0.05) setTimeout(go, dl * 1000); else go();
}

// ------------------------------------------------------------ 나라·전투 방송
// ---- 수정: 영토마다 체력 (깨지면 영토를 잃고, 수도 수정이면 나라가 무너짐)
const crystalMax = (tid) => { const own = world.ownerOf(tid), N = own && world.nation(own); return N && N.capital === tid ? NUM.crystal.capHp : NUM.crystal.hp; };
const crystalHp = (tid) => { world.s.chp = world.s.chp || {}; return world.s.chp[tid] ?? crystalMax(tid); };
function sendChp(tid) { const msg = JSON.stringify({ t: 'chp', terr: tid, hp: Math.round(crystalHp(tid)), max: crystalMax(tid) }); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg); }
function hitCrystal(tid, A, dmg, s) {
  const t = world.t[tid], D = world.nation(world.ownerOf(tid)); if (!t || !D) return '수정이 없어요';
  world.s.chp = world.s.chp || {}; const hp = crystalHp(tid) - dmg; dirty = true; stat(s.acc, 'crystalHits'); stat(s.acc, 'crystalDmg', dmg); contrib(s.acc, A.id, dmg * MPRules.CONTRIB.crystalDmg);
  if (hp <= 0) { stat(s.acc, 'crystalBreaks'); contrib(s.acc, A.id, MPRules.CONTRIB.crystalLast); }
  if (hp > 0) { world.s.chp[tid] = hp; sendChp(tid); notifyNation(D.id, `⚠ ${A.name}이(가) ${t.name} 수정을 공격했어요! 남은 체력 ${Math.round(hp)}/${crystalMax(tid)}`); return `정답! ${t.name} 수정에 −${dmg} · 남은 체력 ${Math.round(hp)}/${crystalMax(tid)}`; }
  return breakCrystal(tid, A);
}
function breakCrystal(tid, A) {
  const t = world.t[tid], D = world.nation(world.ownerOf(tid)); const isCap = D.capital === tid;
  const lost = isCap ? world.territoriesOf(D.id) : [tid];
  for (const x of lost) { delete world.s.owner[x]; if (world.s.chp) delete world.s.chp[x]; }
  if (world.touches(A.id, tid) || world.territoriesOf(A.id).some((x) => world.t[x].neighbors.includes(tid))) world.s.owner[tid] = A.id; // 붙어 있으면 공격한 나라 땅
  for (const [ti, e] of Object.entries(world.s.tiles || {})) { if (e.n !== D.id) continue; const tt = world.tileTerr(+ti); if (!lost.includes(tt)) continue; if (world.s.owner[tt] === A.id) e.n = A.id; else delete world.s.tiles[ti]; }
  let text;
  if (isCap || world.territoriesOf(D.id).length === 0) { const members = D.members.slice(); notifyNation(D.id, `💥 수도 수정이 ${A.name}에게 깨졌어요… ${D.name}이(가) 무너졌어요. 이제 유랑민이에요 (다른 나라에 들어가거나 새로 세울 수 있어요)`); world.destroy(D);
    for (const o of online.values()) if (members.includes(o.token)) { send(o.ws, { t: 'nationLost', text: `${D.name}이(가) 무너졌어요` }); sendMeta(o); }
    text = `💥 ${D.name}의 수도 수정을 깼어요! ${D.name}이(가) 무너졌어요`; notifyNation(A.id, `💥 ${D.name}의 수도 수정을 깼어요! 그 나라가 무너졌어요`); }
  else { notifyNation(D.id, `💥 ${t.name} 수정이 ${A.name}에게 깨져서 그 땅을 잃었어요`); text = `💥 ${t.name} 수정을 깼어요!${world.s.owner[tid] === A.id ? ' 이제 우리 땅이에요' : ' 주인 없는 땅이 됐어요'}`; notifyNation(A.id, `💥 ${t.name} 수정을 깼어요${world.s.owner[tid] === A.id ? ' · 우리 땅이 됐어요' : ''}`); }
  const msg = JSON.stringify({ t: 'crystalBreak', terr: tid, cap: isCap }); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg);
  dirty = true; broadcastOwners(); sendViews([A.id]); return text;
}
setInterval(() => { const c = world.s.chp; if (!c) return; for (const k of Object.keys(c)) { const max = crystalMax(+k); c[k] += NUM.crystal.regenPerH / 60; if (!world.ownerOf(+k) || c[k] >= max) { delete c[k]; sendChp(+k); } else if (Math.round(c[k]) % 5 === 0) sendChp(+k); } dirty = true; }, 60e3); // 수정은 1시간에 20씩 회복
// ---- 수식 던전 (12/10): 비석마다 지하 49×49 미로(길 2칸 · 지도 없음) · 조각 줍기(M) → 노란 구역 수식판 → 수정 공격 (REDESIGN 3-2·3-3 · QUESTIONS 12/10)
//  - 비석 = 수도 + 땅 10·15·20곳마다 1개 (수도에서 가장 먼 우리 땅 제단, 서로 멀리). 수도 비석은 다른 비석이 다 깨진 뒤에 열림
//  - 수정이 깨지면: 가장 나중에 먹은 땅 5곳 → 공격한 나라 (수도 비석이면 남은 땅 전부 + 나라 무너짐)
const DG = MPRules.DG, DGI = new Map(); // 비석 영토 번호 → { M 미로, pieces 조각, boards 나라별 수식판, target 목표 수 }
const dgRoom = (tid) => 'dg' + tid, dgTid = (room) => (/^dg\d+$/.test(room || '') ? +room.slice(2) : -1);
function stelesOf(nid) {
  const N = world.nation(nid); if (!N || N.dead) return []; const lands = world.territoriesOf(nid), k = MPRules.steleCount(lands.length); if (!lands.length) return [];
  const out = [lands.includes(N.capital) ? N.capital : lands[0]], al = (t) => world.t[t].altar;
  while (out.length < k) { let best = -1, bd = -1; for (const t of lands) { if (out.includes(t)) continue; const d = Math.min(...out.map((o) => Math.hypot(al(t)[0] - al(o)[0], al(t)[1] - al(o)[1]))); if (d > bd) { bd = d; best = t; } } if (best < 0) break; out.push(best); }
  return out;
}
const dgMax = (tid) => { const N = world.nation(world.ownerOf(tid)); return N && N.capital === tid ? DG.capHp : DG.hp; };
const dgHp = (tid) => { const h = (world.s.dgh = world.s.dgh || {}); return h[tid] ?? dgMax(tid); };
function dghAll(tid) { const nid = world.ownerOf(tid); if (!nid) return; const msg = JSON.stringify({ t: 'dgh', nid, terr: tid, hp: Math.round(dgHp(tid)), max: dgMax(tid) }); for (const o of online.values()) if (o.ws.readyState === 1 && o.scene !== 'dungeon') o.ws.send(msg); } // 밖에 있는 사람: 비석 수정 체력
const dgSide = (s, tid) => { const own = world.ownerOf(tid), n = world.nationOfPlayer(s.token); if (!n) return null; return n.id === own || world.allyOf(own).includes(n.id) ? 'def' : 'att'; };
const DG_COMMON = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '2', '3', '5', '+', '+', '+', '−', '−', '×', '×', '×', '÷', '(', ')'];
function dgTarget(D) { const N = world.nation(world.ownerOf(D.tid)), [a, b] = N && N.capital === D.tid ? DG.capTarget : DG.target; D.target = a + Math.floor(Math.random() * (b - a + 1)); D.targetAt = now(); }
function dgRefill(D, n) {
  const M = D.M, used = new Set([...D.pieces.values()].map((p) => p.y * M.N + p.x)), deadFree = M.dead.filter(([x, y]) => !used.has(y * M.N + x)), add = [];
  for (let k = 0; k < n && D.pieces.size < DG.pieces; k++) {
    const rare = deadFree.length && Math.random() < 0.25; let x, y; // 귀한 기호는 막다른 길에
    if (rare) [x, y] = deadFree.splice(Math.floor(Math.random() * deadFree.length), 1)[0];
    else for (let t = 0; t < 40; t++) { [x, y] = M.floor[Math.floor(Math.random() * M.floor.length)]; if (!used.has(y * M.N + x)) break; }
    used.add(y * M.N + x); const p = { id: D.seq++, x, y, s: rare ? MPRules.DG_RARE[Math.floor(Math.random() * MPRules.DG_RARE.length)] : DG_COMMON[Math.floor(Math.random() * DG_COMMON.length)] };
    D.pieces.set(p.id, p); add.push(p); }
  return add;
}
function dgOf(tid) {
  let D = DGI.get(tid); if (D) return D;
  D = { tid, M: MPRules.dungeonMaze(MPRules.dgSeed(tid)), pieces: new Map(), seq: 1, boards: new Map(), target: 0, targetAt: 0, alert: {}, refillAt: now() };
  DGI.set(tid, D); dgTarget(D); dgRefill(D, DG.pieces); return D;
}
const dgPub = (p) => [p.id, p.x, p.y, p.s];
function dgSend(tid, msg, filter) { const str = JSON.stringify(msg), room = dgRoom(tid); for (const o of online.values()) if (o.scene === 'dungeon' && o.room === room && o.ws.readyState === 1 && (!filter || filter(o))) o.ws.send(str); }
const dgBagMax = () => DG.bag; // 왕궁 '수식 주머니 +2' 는 왕궁이 생기면
const dgOnBoard = (D, s) => { let k = 0; for (const B of D.boards.values()) for (const q of B.slots) if (q.tok === s.token) k++; return k; };
function dgBoard(D, nid) { let B = D.boards.get(nid); if (!B) D.boards.set(nid, (B = { slots: [] })); return B; }
function dgBoardSend(D, nid) {
  const B = dgBoard(D, nid), toks = B.slots.map((q) => q.s), r = MPRules.formulaEval(toks), people = new Set(B.slots.map((q) => q.tok)).size, dm = r.ok ? MPRules.formulaDamage(r.v, D.target, r.rare, people) : null;
  for (const o of online.values()) { if (o.scene !== 'dungeon' || o.room !== dgRoom(D.tid)) continue; const n = world.nationOfPlayer(o.token); if (!n || n.id !== nid) continue;
    send(o.ws, { t: 'dgBoard', slots: B.slots.map((q) => [q.s, q.name, q.tok === o.token ? 1 : 0]), ok: r.ok, v: r.v ?? null, err: r.err || '', rare: !!r.rare, people, dmg: dm ? dm.dmg : 0, exact: dm ? dm.exact : false, target: D.target }); }
}
function dgReturnBoard(D, s) { // 노란 구역을 나가거나 쓰러지면: 내가 올린 조각은 다시 내 주머니로
  let ch = []; for (const [nid, B] of D.boards) { const mine = B.slots.filter((q) => q.tok === s.token); if (!mine.length) continue; B.slots = B.slots.filter((q) => q.tok !== s.token); s.fbag = (s.fbag || []).concat(mine.map((q) => q.s)); ch.push(nid); }
  for (const nid of ch) dgBoardSend(D, nid); if (ch.length) send(s.ws, { t: 'dgBag', bag: s.fbag });
}
function dgDrop(D, s) { // 주머니 조각을 그 자리에 떨어뜨림
  const bag = s.fbag || []; s.fbag = []; if (!bag.length || s.x == null) return; const x = Math.floor(s.x / 32), y = Math.floor(s.y / 32), add = [];
  for (const sym of bag) { const p = { id: D.seq++, x, y, s: sym }; D.pieces.set(p.id, p); add.push(p); }
  dgSend(D.tid, { t: 'dgPieces', add: add.map(dgPub) }); send(s.ws, { t: 'dgBag', bag: [] });
}
function dgExit(s, pos) { // 던전에서 나오기 (주머니 조각은 던전에 두고 나옴)
  const D = DGI.get(dgTid(s.room)); if (D) { dgReturnBoard(D, s); dgDrop(D, s); }
  s.dgInY = false; s.fbag = []; const p = pos || s.dgFrom || s.acc.dgFrom || capitalPos(s.acc, s.token) || spawnPos(s.token); s.dgFrom = s.acc.dgFrom = null;
  placeAt(s, { x: p.x, y: p.y, scene: 'ground', room: null }); send(s.ws, { t: 'dgOut' });
}
function dgState(s, D) {
  const own = world.ownerOf(D.tid), N = world.nation(own);
  return { t: 'dg', terr: D.tid, name: world.t[D.tid].name, nation: N ? N.name : '', color: N ? N.color : null, cap: !!(N && N.capital === D.tid), hp: Math.round(dgHp(D.tid)), max: dgMax(D.tid),
    target: D.target, targetLeft: Math.max(0, Math.round((D.targetAt + DG.targetMin * 60e3 - now()) / 1000)), pieces: [...D.pieces.values()].map(dgPub), bag: s.fbag || [], bagMax: dgBagMax(s), side: dgSide(s, D.tid), yellowSec: DG.yellowSec, tur: turView(D.tid, dgSide(s, D.tid)) };
}
// ---- 던전 터렛 (12/10 밤): world.s.tur[tid] = [{ id, k, x, y(칸), hp, max, by(토큰), byName, nid, mst(놓은 사람 정비공 단계), broken, next, armAt, trigAt }]
const turOf = (tid) => { const A = (world.s.tur = world.s.tur || {}), own = world.ownerOf(tid); let L = A[tid] || []; if (L.length && L.some((t) => t.nid !== own)) { L = L.filter((t) => t.nid === own); dirty = true; } return (A[tid] = L); }; // 주인이 바뀐 던전의 터렛은 사라짐
function turView(tid, side) { const t0 = now(); return turOf(tid).filter((t) => side === 'def' || t.broken || MPRules.TURRET[t.k].kind !== 'spike' || t0 - (t.trigAt || 0) < 1500).map((t) => ({ id: t.id, k: t.k, x: t.x, y: t.y, hp: Math.round(t.hp), max: t.max, broken: t.broken ? 1 : 0, by: t.byName, mst: t.mst })); } // 공격팀 눈엔 덫이 안 보임 (밟은 직후·부서진 것만)
function turSend(tid) { const room = dgRoom(tid); for (const o of online.values()) if (o.scene === 'dungeon' && o.room === room && o.ws.readyState === 1) send(o.ws, { t: 'tur', list: turView(tid, dgSide(o, tid)) }); }
function turNear(o, kind) { const tid = dgTid(o.room); if (o.scene !== 'dungeon' || tid < 0) return []; const n = world.nationOfPlayer(o.token); if (!n) return [];
  return turOf(tid).filter((t) => !t.broken && t.nid === n.id && MPRules.TURRET[t.k].kind === kind && Math.hypot(t.x * 32 + 16 - o.x, t.y * 32 + 16 - o.y) <= MPRules.TURRET[t.k].r * 32 + 16); }
const turAtk = (o) => { let b = 0; for (const t of turNear(o, 'flag')) b = Math.max(b, MPRules.turStat(MPRules.TURRET[t.k], t.mst).atk); return 1 + b; }; // 응원 깃발 (겹치지 않음)
const turDef = (o) => { let b = 0; for (const t of turNear(o, 'flag')) b = Math.max(b, MPRules.turStat(MPRules.TURRET[t.k], t.mst).def); return 1 - b; };
function turHurt(t, T, o, dmg) { // 터렛 → 공격팀 사람 (쓰러뜨리면 놓은 사람 기록 = 정비공 조건)
  const r = hurt({ id: 0, token: t.by, acc: { name: `${t.byName}의 ${T.name}` }, atkName: T.name, tur: 1 }, o, dmg, false, `${T.name} (${t.byName})`);
  if (r && r.dead) { const A = state.accounts[t.by]; if (A) { stat(A, 'turretKills'); stat(A, 'defendKills'); contrib(A, t.nid, MPRules.CONTRIB.defendKill); } }
  return r; }
setInterval(() => { // 터렛 쏘기 · 덫 (0.2초마다 · 던전에 공격팀이 있을 때만)
  const t0 = now(); for (const tidS of Object.keys(world.s.tur || {})) { const tid = +tidS, L = turOf(tid); if (!L.length) continue; const room = dgRoom(tid);
    const en = []; for (const o of online.values()) if (o.scene === 'dungeon' && o.room === room && o.x != null && !((o.deadUntil || 0) > t0) && !o.dgInY && !((o.invUntil || 0) > t0) && dgSide(o, tid) === 'att') en.push(o);
    if (!en.length) continue; let ch = false;
    for (const t of L) { if (t.broken) continue; const T = MPRules.TURRET[t.k]; if (!T) continue; const S = MPRules.turStat(T, t.mst), tx = t.x * 32 + 16, ty = t.y * 32 + 16;
      if (T.kind === 'tower') { if (t0 < (t.next || 0)) continue; let best = null, bd = T.range * 32 + 8; for (const o of en) { if ((o.acc.hp ?? 1) <= 0) continue; const d = Math.hypot(o.x - tx, o.y - 20 - ty); if (d < bd) { bd = d; best = o; } } if (!best) continue;
        t.next = t0 + S.cd / ((t.fastUntil || 0) > t0 ? MPRules.JOBS.mechanic.boost.mul : 1); const r = turHurt(t, T, best, S.dmg); dgSend(tid, { t: 'tuShot', id: t.id, v: best.id, hit: r }); }
      else if (T.kind === 'spike') { if (t0 < (t.armAt || 0)) continue; const o = en.find((q) => (q.acc.hp ?? 1) > 0 && Math.abs(q.x - tx) < 20 && Math.abs(q.y - 8 - ty) < 20); if (!o) continue;
        t.armAt = t0 + T.rearm / ((t.fastUntil || 0) > t0 ? MPRules.JOBS.mechanic.boost.mul : 1); t.trigAt = t0; const r = turHurt(t, T, o, S.dmg); if (!(r && r.dead)) { o.acc.stunUntil = t0 + T.stun; send(o.ws, { t: 'stun', ms: T.stun, text: '가시 덫! 잠깐 못 움직여요' }); } dgSend(tid, { t: 'tuShot', id: t.id, v: o.id, hit: r, spike: 1 }); ch = true; } }
    if (ch) { dirty = true; turSend(tid); setTimeout(() => turSend(tid), 1600); } } // 덫: 밟힌 뒤 1.5초만 공격팀에게 보임
}, 200);
function turBoost(s) { // 명장 차징 스킬: 던전에서 망치 R 꾹 → 이 던전의 내 터렛 3초 동안 공격 속도 2배 (5분에 한 번)
  const B = MPRules.JOBS.mechanic.boost; if (jobOf(s) !== 'mechanic' || jobSt(s) < B.st) return; const hq = MPRules.heldSlot(ensureInv(s.acc)); if (!hq || hq.id !== 'j_mechanic') return;
  const tid = dgTid(s.room); if (tid < 0) return; const L = turOf(tid).filter((t) => t.by === s.token && !t.broken); if (!L.length) return send(s.ws, { t: 'err', text: '⚡ 이 던전에 내가 놓은 터렛이 없어요' });
  const left = (s.acc.tuBoostAt || 0) + B.cdMs - now(); if (left > 0) { const sec = Math.ceil(left / 1000); return send(s.ws, { t: 'err', text: `⚡ 터렛 차징 스킬: ${sec >= 60 ? Math.floor(sec / 60) + '분 ' : ''}${sec % 60}초 뒤` }); }
  const t0 = now(); s.acc.tuBoostAt = t0; for (const t of L) { t.fastUntil = t0 + B.ms; t.next = Math.min(t.next || 0, t0); t.armAt = Math.min(t.armAt || 0, t0); }
  dirty = true; stat(s.acc, 'turretBoosts'); dgSend(tid, { t: 'tuBoost', ids: L.map((t) => t.id), ms: B.ms }); send(s.ws, { t: 'ok', text: `⚡ 내 터렛 ${L.length}개 · ${B.ms / 1000}초 동안 공격 속도 ×${B.mul}!` });
}
function turHitBy(s, W2, D, cx, cy, k, roll) { // 공격팀이 R로 터렛 때리기 (근접 = 앞 네모 · 멀리 = 직선 가장 가까운 것)
  const tid = dgTid(s.room); if (s.scene !== 'dungeon' || tid < 0 || dgSide(s, tid) !== 'att') return; const L = turOf(tid).filter((t) => !t.broken); if (!L.length) return; let hitT = [];
  if (!W2.proj) { const reach = W2.reach * k, wide = W2.wide * k; for (const t of L) { const dx = t.x * 32 + 16 - cx, dy = t.y * 32 + 16 - cy, along = dx * D[0] + dy * D[1], side = Math.abs(dx * D[1] - dy * D[0]); if (along > -10 && along < reach + 18 && side < wide / 2 + 18) hitT.push(t); } }
  else { let best = null, bd = W2.range * k; for (const t of L) { const dx = t.x * 32 + 16 - cx, dy = t.y * 32 + 16 - cy, along = dx * D[0] + dy * D[1], side = Math.abs(dx * D[1] - dy * D[0]); if (along > 0 && along < bd && side < 20) { bd = along; best = t; } } if (best) hitT = [best]; }
  if (!hitT.length) return; const out = [];
  for (const t of hitT) { const [d, c] = roll(); t.hp = Math.max(0, t.hp - d); if (t.hp <= 0) { t.broken = 1; const T = MPRules.TURRET[t.k]; notifyNation(t.nid, `🔧 우리 ${world.t[tid].name} 던전 ${T.name}이(가) 부서졌어요`); } out.push({ id: t.id, dmg: d, crit: c, hp: Math.round(t.hp), broken: t.broken ? 1 : 0 }); }
  dirty = true; dgSend(tid, { t: 'tuHit', a: s.id, hits: out }); if (out.some((h) => h.broken)) turSend(tid);
}
const landTime = (tid, nid) => { const L = state.terrLog || []; for (let i = L.length - 1; i >= 0; i--) if (L[i].t === tid && L[i].to === nid) return L[i].at; return 0; };
function dgBreak(D, A, s) {
  const tid = D.tid, V = world.nation(world.ownerOf(tid)); if (!V || !A) return '';
  const isCap = V.capital === tid, t = world.t[tid];
  const lost = isCap ? world.territoriesOf(V.id) : world.territoriesOf(V.id).filter((x) => x !== V.capital).map((x) => [x, landTime(x, V.id)]).sort((a, b) => b[1] - a[1]).slice(0, 5).map((q) => q[0]);
  for (const x of lost) { world.s.owner[x] = A.id; if (world.s.dgh) delete world.s.dgh[x]; if (world.s.chp) delete world.s.chp[x]; }
  for (const [ti, e] of Object.entries(world.s.tiles || {})) if (e.n === V.id && lost.includes(world.tileTerr(+ti))) e.n = A.id; // 그 땅의 밭·방벽·건물도 공격한 나라 것
  stat(s.acc, 'crystalBreaks'); contrib(s.acc, A.id, MPRules.CONTRIB.crystalLast);
  const names = lost.slice(0, 5).map((x) => world.t[x].name).join(' · ');
  let text;
  if (isCap || world.territoriesOf(V.id).length === 0) {
    const members = V.members.slice(); notifyNation(V.id, `💥 수도 비석이 ${A.name}에게 깨졌어요… ${V.name}이(가) 무너졌어요. 이제 유랑민이에요 (다른 나라에 들어가거나 새로 세울 수 있어요)`); world.destroy(V);
    for (const o of online.values()) if (members.includes(o.token)) { send(o.ws, { t: 'nationLost', text: `${V.name}이(가) 무너졌어요` }); sendMeta(o); }
    text = `💥 ${V.name}의 수도 비석을 깼어요! 땅 ${lost.length}곳이 우리 땅 · ${V.name} 무너짐`; notifyNation(A.id, text);
  } else { notifyNation(V.id, `💥 ${t.name} 비석이 ${A.name}에게 깨졌어요 · 땅 ${lost.length}곳을 빼앗겼어요 (${names})`); text = `💥 ${t.name} 비석을 깼어요! 땅 ${lost.length}곳이 우리 땅 (${names})`; notifyNation(A.id, text); }
  if (world.s.dgh) delete world.s.dgh[tid];
  for (const o of online.values()) if (o.scene === 'dungeon') { const ot = dgTid(o.room), own = world.ownerOf(ot); if (ot === tid || !own || !stelesOf(own).includes(ot)) dgExit(o); } // 깨진 비석 · 바뀐 비석 던전에서 모두 밖으로
  DGI.delete(tid); dirty = true; broadcastOwners(); sendViews([A.id]); return text;
}
setInterval(() => { // 1초마다: 노란 구역 30초 (공격팀) · 목표 수 2분 · 조각 다시 생김 3분
  const t0 = now();
  for (const o of online.values()) {
    if (o.scene !== 'dungeon' || o.x == null || (o.deadUntil || 0) > t0) continue; const D = DGI.get(dgTid(o.room)); if (!D) continue;
    const inY = MPRules.dgYellow(D.M, o.x, o.y), side = dgSide(o, D.tid);
    if (inY !== !!o.dgInY) { o.dgInY = inY; o.dgYAt = t0; if (!inY) dgReturnBoard(D, o); send(o.ws, { t: 'dgZone', in: inY, left: inY && side === 'att' ? DG.yellowSec : 0 }); if (inY && side === 'att') { const an = world.nationOfPlayer(o.token); if (an) dgBoardSend(D, an.id); } }
    if (inY && side === 'att' && t0 - o.dgYAt > DG.yellowSec * 1000) { // 오래 있으면 파란 모서리로 튕김 · HP −10%
      dgReturnBoard(D, o); const c = D.M.corners[Math.floor(Math.random() * 4)]; o.acc.hp = Math.max(1, Math.round((o.acc.hp ?? NUM.pvp.hp) - NUM.pvp.hp * DG.yellowHurt)); o.lastHurt = t0;
      placeAt(o, { x: c[0] * 32 + 16, y: c[1] * 32 + 16, scene: 'dungeon', room: o.room }); o.dgInY = false; send(o.ws, { t: 'hp', id: o.id, hp: o.acc.hp });
      send(o.ws, { t: 'dgZone', in: false, left: 0, bounced: true, text: `노란 구역 ${DG.yellowSec}초 넘음 ➔ 모서리로 · HP −${Math.round(DG.yellowHurt * 100)}%` }); }
  }
  for (const D of DGI.values()) {
    if (t0 - D.targetAt > DG.targetMin * 60e3) { dgTarget(D); dgSend(D.tid, { t: 'dgTarget', target: D.target, left: DG.targetMin * 60 }); for (const nid of D.boards.keys()) dgBoardSend(D, nid); }
    if (t0 - D.refillAt > DG.refillMin * 60e3) { D.refillAt = t0; const add = dgRefill(D, DG.refillN); if (add.length) dgSend(D.tid, { t: 'dgPieces', add: add.map(dgPub) }); }
  }
}, 1000).unref();
setInterval(() => { // 수정 회복: 1시간 +30 · 10분 동안 공격이 없으면 1분에 +6
  const h = world.s.dgh; if (!h) return; const L = (world.s.dgl = world.s.dgl || {});
  for (const k of Object.keys(h)) { const tid = +k, max = dgMax(tid); if (!world.ownerOf(tid)) { delete h[k]; continue; }
    h[k] += now() - (L[k] || 0) > DG.quietMin * 60e3 ? DG.quietPerMin : DG.regenPerH / 60; if (h[k] >= max) delete h[k]; dgSend(tid, { t: 'dgHp', hp: Math.round(dgHp(tid)), max }); }
  dirty = true;
}, 60e3).unref();
// ---- 영역 변화 기록 (결산 때 '영역 변화 다시 보기'): 땅 주인이 바뀔 때마다 { at, d(일차), t(영토), from, to } · 매일 0시(한국)에 나라별 땅 수와 주인 지도
let OWN_SNAP = null;
function natNamesNow() { const o = state.natNames = state.natNames || {}; for (const n of Object.values(world.s.nations || {})) if (n && n.id) o[n.id] = { name: n.name, color: n.color }; return o; }
function logOwners() {
  const cur = world.s.owner || {}; if (!OWN_SNAP) { OWN_SNAP = Object.assign({}, cur); return; }
  const at = Date.now(), d = gameClock().day, log = state.terrLog = state.terrLog || []; let ch = 0;
  for (const k of new Set([...Object.keys(cur), ...Object.keys(OWN_SNAP)])) { const a = OWN_SNAP[k] || null, b = cur[k] || null; if (a !== b) { log.push({ at, d, t: +k, from: a, to: b }); ch++; } }
  if (ch) { OWN_SNAP = Object.assign({}, cur); natNamesNow(); dirty = true; }
}
function landSnap() {
  const day = kstDay(), L = state.landDaily = state.landDaily || {}; if (L[day]) return;
  const count = {}; for (const nid of Object.values(world.s.owner || {})) if (nid) count[nid] = (count[nid] || 0) + 1;
  L[day] = { at: Date.now(), d: gameClock().day, owners: Object.assign({}, world.s.owner), count }; natNamesNow(); dirty = true;
  for (const o of online.values()) if (o.acc) markDay(o.acc); // 자정을 넘겨 접속 중인 사람도 그날 접속으로
}
setTimeout(() => { logOwners(); landSnap(); }, 0);
setInterval(() => { logOwners(); }, 5e3).unref();
setInterval(() => {
  for (const o of online.values()) { if (!o.acc) continue; const xp = o.acc.xp | 0; if (xp === o.xpSent) continue;
    const lv = MPRules.levelOf(xp), was = o.lvSent ?? lv; o.xpSent = xp; o.lvSent = lv;
    send(o.ws, { t: 'xp', xp, life: o.acc.xpDay && o.acc.xpDay.day === gameDayKey() ? o.acc.xpDay.life : 0, up: lv > was ? lv : 0, text: lv > was ? (LV_MILESTONE[[40, 20, 10].find((k) => was < k && lv >= k)] || '') : '' });
    if (lv !== was) sendMeta(o); }
}, 400);
setInterval(() => { landSnap(); for (const o of online.values()) if (o.acc && o.x != null) stat(o.acc, 'playMin'); dirty = true;
  { const t = Date.now(), T = world.s.tiles; for (const k of Object.keys(T)) { const e = T[k]; if (e && e.k === 'hole' && t - (e.at || 0) > 30 * 60e3) { delete T[k]; sendTile(+k); } } } // 안 심은 구덩이는 30분 뒤 메워짐
}, 60e3).unref(); // 플레이 시간 (분)
function broadcastOwners() {
  logOwners();
  const msg = JSON.stringify({ t: 'owners', owners: world.s.owner, nations: pubNations(), battles: world.publicBattles(), mines: world.s.mines, pal: palList(), gone: Object.keys(world.s.gone).map(Number) });
  for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg);
}
function sendViews(nids) {
  // 목재가 늘어 저장소 모습 단계가 바뀌면 모두에게 알림
  let lv = false; for (const id of nids) { const n = world.nation(id); if (!n) continue; const v = (n.wood || 0) >= 1000 ? 2 : (n.wood || 0) >= 500 ? 1 : 0; if (n._lv !== v) { n._lv = v; lv = true; } }
  if (lv) broadcastOwners();
  for (const o of online.values()) {
    const n = world.nationOfPlayer(o.token);
    if (n && nids.includes(n.id)) send(o.ws, { t: 'view', view: world.view(n.id, o.token) });
  }
}
function notifyNation(nid, text) {
  const n = world.nation(nid); if (!n) return;
  for (const o of online.values()) if (n.members.includes(o.token)) send(o.ws, { t: 'ok', text });
}
// 감옥에서 풀어 주기
setInterval(() => {
  for (const o of online.values()) if (o.acc.jailUntil && !jailed(o.acc)) { o.acc.jailUntil = 0; dirty = true; placeAt(o, capitalPos(o.acc, o.token) || spawnPos(o.token)); send(o.ws, { t: 'released', text: '감옥에서 풀려났어요. 수도로 돌아왔어요' }); sendMeta(o); }
}, 5000);
// 멸망 선포일: 공지만 한다 (12/8 대개편: 균열·침식·백신 없앰. 마지막 날 레이드 예고용)
const doomDay = () => state.doomDay || 5;
function curWeather() { return state.weather === 'rain' || state.weather === 'clear' ? state.weather : weatherOf(Date.now()); }
let lastWeather = null, contractSeq = 0; const contracts = new Map(); // 동맹 계약서 (서명 기다리는 중)
setInterval(() => { const w = curWeather(); if (w !== lastWeather) { lastWeather = w; const msg = JSON.stringify(clockMsg()); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg); } }, 20e3); // 날씨가 바뀌면 알림 // 관리자가 정하면 그 날씨
// ---- 스토리: 멸망 조각 (선포일부터 하루에 하나, 아직 안 무너진 땅 아무 데나) · 13일차 편 고르기
const PASS = new Set(['grass', 'sand'].map((n) => MAP.terrainNames.indexOf(n))); // 숲은 나무에 가려질 수 있어서 뺌
const FRAG_N = MPRules.STORY.frags.length, fragDay = (i) => doomDay() + i;
function placeFrag() {
  const nearAltar = (tx, ty, t) => Math.hypot(tx - t.altar[0], ty - t.altar[1]) < 4; // 제단 E 안내와 겹치지 않게
  const cand = MAP.territories.filter((t) => !world.s.gone[t.id] && t.area > 300);
  for (let tries = 0; tries < 60 && cand.length; tries++) {
    const t = cand[Math.floor(Math.random() * cand.length)], cx = Math.round(t.center[0]), cy = Math.round(t.center[1]);
    for (let r = 3; r < 14; r++) for (let k = 0; k < 12; k++) { const a = Math.random() * Math.PI * 2, tx = Math.round(cx + Math.cos(a) * r), ty = Math.round(cy + Math.sin(a) * r), i = ty * MAP.width + tx;
      if (tx < 1 || ty < 1 || tx >= MAP.width - 1 || ty >= MAP.height - 1 || TERR[i] !== t.id || !PASS.has(tileAt(tx, ty)) || nearAltar(tx, ty, t) || world.s.tiles[i]) continue;
      return { x: tx * 32 + 16, y: ty * 32 + 16, tid: t.id }; }
  }
  return null;
}
function fragList() {
  const day = gameClock().day; state.story = state.story || { frags: {} }; const F = state.story.frags, out = [];
  for (let i = 0; i < FRAG_N; i++) {
    if (fragDay(i) > day) break;
    if (!F[i] || world.s.gone[F[i].tid]) { const f = placeFrag(); if (!f) continue; F[i] = f; dirty = true; } // 땅이 무너지면 다른 곳으로
    out.push({ i, x: F[i].x, y: F[i].y, tid: F[i].tid, day: fragDay(i) });
  }
  return out;
}
const myFrags = (acc) => Object.keys(acc.frags || {}).map(Number);
const boardPub = () => (state.board || []).map(({ tok, nat, ...r }) => r);
function broadcastBoard() { const msg = JSON.stringify({ t: 'board', posts: boardPub() }); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg); }
function skyNow() { const k = state.sky; if (!k) return null; return { h: ((k.h + (Date.now() - k.at) / 3600e3 * (k.speed || 0)) % 24 + 24) % 24, speed: k.speed || 0 }; } // 관리자가 정한 하늘 시간 (보기용 · 배속)
function clockMsg() { const c = gameClock(); return { t: 'clock', mood: state.mood == null ? 2 : state.mood, sky: skyNow(), manual: !!c.manual, frags: fragList(), day: c.day, slot: c.slot, weather: curWeather(), doomDay: doomDay(), lastDay: LAST_DAY, gone: Object.keys(world.s.gone).map(Number) }; }
function onEnter(c) {
  // (예전 영역전 13시·22시 전투 처리는 없앰 → 수정 공격으로 바뀜)
  // 멸망 선포: 선포일 점심에 공지만 (마지막 날 몬스터 레이드 예고)
  if (c.slot === 'lunch' && c.day === doomDay()) broadcastNotice(`⚡ 신들이 선포했다: ${LAST_DAY}일차(12/28), 세계의 균열이 열리고 몬스터가 쏟아져 나온다. 그날까지 나라를 키우고 지킬 준비를 하라.`);
}
function broadcastNotice(text) { state.notice = { text, ts: Date.now() }; dirty = true; const msg = JSON.stringify({ t: 'notice', notice: state.notice }); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg); }
function tickClock() {
  world.s.curSlot = battleSlotFor();
  const cur = clockKey(gameClock());
  if (state.lastClockKey == null) state.lastClockKey = cur; // 처음 켤 때는 지난 일을 다시 하지 않음
  if (cur < state.lastClockKey) state.lastClockKey = cur; // 관리자가 되돌리면 그냥 맞춤
  let steps = 0;
  while (state.lastClockKey < cur && steps++ < 60) { state.lastClockKey++; onEnter(fromKey(state.lastClockKey)); }
  if (steps || clockSig !== cur) { clockSig = cur; dirty = true; const msg = JSON.stringify(clockMsg()); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg); }
}
let clockSig = null;
setInterval(tickClock, 10000);

// ------------------------------------------------------------ 관리자(신) 화면 API: POST /admin/api
// 비밀번호는 Render 환경변수 ADMIN_KEY. 없으면 관리자 기능 전체가 꺼진다.
const adminFails = new Map(); // ip -> { n, until }
function keyOk(k) {
  if (!ADMIN_KEY || typeof k !== 'string') return false;
  const a = crypto.createHash('sha256').update(k).digest(), b = crypto.createHash('sha256').update(ADMIN_KEY).digest();
  return crypto.timingSafeEqual(a, b);
}
function adminHttp(req, res) {
  const out = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
  if (req.method !== 'POST') return out(405, { ok: false, err: 'POST only' });
  if (!ADMIN_KEY) return out(503, { ok: false, err: '서버에 ADMIN_KEY가 설정되지 않았어요 (Render → Environment)' });
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const f = adminFails.get(ip);
  if (f && f.until > Date.now()) return out(429, { ok: false, err: '비밀번호를 여러 번 틀렸어요. 30초 뒤에 다시 해 주세요' });
  let body = '';
  req.on('data', (c) => { body += c; if (body.length > 14e6) req.destroy(); }); // 문제 그림·배경음악 파일 때문에 넉넉하게
  req.on('end', async () => {
    let m; try { m = JSON.parse(body); } catch (e) { return out(400, { ok: false, err: '잘못된 요청' }); }
    if (!keyOk(m.key)) {
      const g = adminFails.get(ip) || { n: 0, until: 0 }; g.n++; if (g.n >= 10) { g.n = 0; g.until = Date.now() + 30e3; } adminFails.set(ip, g); // 같은 학교 와이파이로 여럿이 들어와도 덜 막히게
      return out(401, { ok: false, err: '비밀번호가 달라요' });
    }
    adminFails.delete(ip);
    try { out(200, await adminOp(m)); } catch (e) { console.error('[관리자] 오류:', e); out(500, { ok: false, err: '서버 오류: ' + e.message }); }
  });
}
const COUPON_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // 헷갈리는 0/O, 1/I/L 제외
function newCouponCode() {
  for (;;) {
    const b = Array.from(crypto.randomBytes(8), (x) => COUPON_CHARS[x % COUPON_CHARS.length]).join('');
    const code = `MP-${b.slice(0, 4)}-${b.slice(4)}`;
    if (!state.coupons[code]) return code;
  }
}
function adminStatus() {
  const nations = Object.values(world.s.nations).map((n) => ({
    id: n.id, name: n.name, color: n.color, king: n.kingName, dead: !!n.dead, mergedInto: n.mergedInto || null,
    wood: n.wood || 0, stone: n.stone || 0, ore: n.ore || 0, members: n.members.map((k) => (n.memberNames || {})[k] || '?'), online: n.members.filter((k) => [...online.values()].some((o) => o.token === k)).length,
    territories: world.territoriesOf(n.id).length, army: n.army, coin: n.coin, code: n.code,
  })).sort((a, b) => a.dead - b.dead || b.territories - a.territories);
  const coupons = Object.entries(state.coupons).map(([code, c]) => ({ code, r: c.r, memo: c.memo || '', at: c.at, used: c.used || null }));
  return {
    ok: true, now: Date.now(), bgm: state.settings.bgm || 'peace', bgmFiles: state.bgmFiles || [], kstDay: kstDay(), clock: gameClock(), clockMode: (state.clock || {}).mode || 'auto', doomDay: doomDay(), goneCount: Object.keys(world.s.gone).length, uptimeSec: Math.round((Date.now() - BOOT_AT) / 1000), storage: store ? store.kind : '없음',
    online: online.size, accounts: Object.keys(state.accounts).length, nations,
    onlineList: [...online.values()].filter((o) => o.acc && o.acc.name).slice(0, 300).map((o) => { const n = world.nationOfPlayer(o.token); return { name: o.acc.name, nation: n ? n.name : '', sky: o.scene === 'sky' ? (o.room || '') : o.scene === 'inside' ? 'shop' : o.scene === 'dungeon' ? 'dungeon' : null, zone: o.scene !== 'ground' || o.x == null ? 0 : zoneAtPx(o.x, o.y), jail: jailed(o.acc), admin: !!o.acc.admin }; }), // 12/10 현황: 지금 접속 중 + 어디
    battles: world.s.battles.length, night: world.s.night,
    lastResolved: state.lastResolved || null, testMode: testMode(), envTestMode: ENV_TEST_MODE, rosterLogin: rosterOn(), mailOn: mailOn(), mailFrom: MAIL_FROM, rosterCount: Object.keys(state.roster || {}).length, settings: state.settings, foundingOpen: foundingOpen(),
    foundingLastDay: FOUNDING_LAST_DAY, puzzles: bank().length, puzzleFile: path.basename(PUZZLE_FILE), samplePuzzlesOnly: SAMPLE_FILE && !state.puzzles.length, notice: state.notice || null, coupons,
    wander: state.wander.length,
  };
}
// ---- 맵 고치기 소품: { r: 'x:그림이름' | 'u:동물이름', b: 1(막힘)|0 }
function cleanProp(v) { if (!v || typeof v !== 'object') return null; const r = String(v.r || ''); if (!/^[xu]:[a-z0-9_]{1,24}$/.test(r)) return null; return { r, b: v.b ? 1 : 0 }; }
// ---- 문제 관리
const PUZZLE_TYPES = ['기하', '대수', '확통', '미적분', '수열', '논리'];
function newPuzzleId() { for (;;) { const id = 'q' + crypto.randomBytes(4).toString('hex'); if (!findPuzzle(id)) return id; } }
function cleanPuzzle(m) {
  const type = PUZZLE_TYPES.includes(String(m.type || '').trim()) ? String(m.type).trim() : null;
  if (!type) return { err: `유형은 ${PUZZLE_TYPES.join(', ')} 중 하나여야 해요` };
  const question = String(m.question || '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, 1000);
  const raw = Array.isArray(m.answer) ? m.answer : String(m.answer || '').split(/[\n|]/);
  const answer = [...new Set(raw.map((a) => String(a).trim().slice(0, 50)).filter(Boolean))].slice(0, 10);
  if (!answer.length) return { err: '정답을 적어 주세요' };
  return { type, question, answer };
}
const IMG_TYPES = { 'image/png': [0x89, 0x50], 'image/jpeg': [0xff, 0xd8], 'image/webp': [0x52, 0x49], 'image/gif': [0x47, 0x49] };
function parseImage(dataUrl) {
  const mm = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!mm) return { err: '그림은 png, jpg, webp, gif 만 돼요' };
  const buf = Buffer.from(mm[2], 'base64');
  if (buf.length > 2.5e6) return { err: '그림이 너무 커요 (2.5MB 이하)' };
  const sig = IMG_TYPES[mm[1]]; if (buf[0] !== sig[0] || buf[1] !== sig[1]) return { err: '그림 파일이 깨졌어요' };
  return { buf, mime: mm[1] };
}
const imgCache = new Map();
async function savePuzzleImage(img) {
  const id = 'img' + crypto.randomBytes(8).toString('hex');
  if (store && store.putImage) await store.putImage(id, img.buf, img.mime);
  imgCache.set(id, img); return '/puzzle-img/' + id;
}
async function delPuzzleImage(url) { const id = String(url).split('/').pop(); imgCache.delete(id); if (store && store.delImage && /^img[0-9a-f]{16}$/.test(id)) await store.delImage(id); }
async function puzzleImage(id, res) {
  if (!/^img[0-9a-f]{16}$/.test(id)) { res.writeHead(404); return res.end(); }
  let img = imgCache.get(id);
  if (!img && store && store.getImage) { img = await store.getImage(id).catch(() => null); if (img) imgCache.set(id, img); }
  if (!img) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': img.mime, 'Cache-Control': 'public, max-age=86400, immutable' }); res.end(img.buf);
}
// 배경음악: 관리자가 고르는 곡 (만들어 둔 곡 peace·village·mystic, 올린 파일 f:<id>, off) — 타이틀 화면은 아무 곡이나
const BGM_BUILTIN = ['peace', 'village', 'mystic'];
const bgmMsg = () => ({ t: 'bgm', cur: state.settings.bgm || 'peace', files: state.bgmFiles || [] });
const AUDIO_TYPES = { 'audio/mpeg': 1, 'audio/mp3': 1, 'audio/ogg': 1, 'audio/wav': 1, 'audio/x-wav': 1, 'audio/mp4': 1, 'audio/aac': 1 };
async function bgmFile(id, res) {
  if (!/^snd[0-9a-f]{16}$/.test(id)) { res.writeHead(404); return res.end(); }
  let f = imgCache.get(id);
  if (!f && store && store.getImage) { f = await store.getImage(id).catch(() => null); if (f) imgCache.set(id, f); }
  if (!f) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': f.mime, 'Cache-Control': 'public, max-age=604800, immutable', 'Content-Length': f.buf.length }); res.end(f.buf);
}
async function adminOp(m) {
  switch (m.op) {
    case 'status': return adminStatus();
    case 'notice': { // 전체 공지 (빈 글이면 공지 내리기)
      const text = clean(m.text, 200);
      state.notice = text ? { text, ts: Date.now() } : null; dirty = true;
      const msg = JSON.stringify({ t: 'notice', notice: state.notice });
      for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg);
      console.log(`[관리자] 공지 ${text ? '올림: ' + text : '내림'}`);
      return { ok: true, sent: online.size };
    }
    case 'groundSave': { // 맵 고치기: 땅 지도. 바뀐 칸만 받는다 (set: 칸→타일 또는 null, walls: 칸→1 또는 0, reset: 전부 지우기)
      const G = state.groundEdits, okKey = (k) => /^\d{1,3},\d{1,3}$/.test(k) && k.split(',').every((v) => +v < 720);
      if (m.reset) { state.groundEdits = { floor: {}, walls: {}, clear: {}, props: {} }; rebuildClear(); dirty = true; const msg = JSON.stringify({ t: 'groundEdit', reset: true }); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg); return { ok: true, floor: 0, walls: 0 }; }
      const set = {}, walls = {}, clear = {}, props = {}; G.clear = G.clear || {}; G.props = G.props || {};
      for (const [k, v] of Object.entries(m.props || {}).slice(0, 3000)) { if (!okKey(k)) continue; const pv = cleanProp(v); if (pv) G.props[k] = pv; else delete G.props[k]; props[k] = pv; }
      for (const [k, v] of Object.entries(m.clear || {}).slice(0, 5000)) { if (!okKey(k)) continue; if (v) { G.clear[k] = 1; clear[k] = 1; } else { delete G.clear[k]; clear[k] = 0; } }
      if (Object.keys(clear).length) rebuildClear();
      for (const [k, v] of Object.entries(m.set || {}).slice(0, 5000)) { if (!okKey(k)) continue; if (v === null) { delete G.floor[k]; set[k] = null; } else if (/^(town|dungeon|onebit|ninja|winter|water|base):\d{1,4}$/.test(String(v))) { G.floor[k] = String(v); set[k] = String(v); } }
      for (const [k, v] of Object.entries(m.walls || {}).slice(0, 5000)) { if (!okKey(k)) continue; if (v) { G.walls[k] = 1; walls[k] = 1; } else { delete G.walls[k]; walls[k] = 0; } }
      if (Object.keys(G.floor).length + Object.keys(G.walls).length > 80000) return { ok: false, err: '땅 지도에 너무 많이 칠했어요' };
      dirty = true;
      const msg = JSON.stringify({ t: 'groundEdit', set, walls, clear, props }); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg);
      return { ok: true, floor: Object.keys(G.floor).length, walls: Object.keys(G.walls).length, clear: Object.keys(G.clear).length, props: Object.keys(G.props).length };
    }
    case 'roomSave': { // 맵 고치기: 하늘 방 하나의 바닥 타일·장벽 저장 → 모두에게 바로 반영
      const id = String(m.id || ''); if (!/^[a-z0-9]{2,16}$/.test(id)) return { ok: false, err: '방 이름이 이상해요' };
      // 관리자 여러 명이 같이 고쳐도 덮어쓰지 않게: 바뀐 칸만 받아서 합친다 (set: 칸→타일|null, walls: 칸→1|0, hideProps, reset)
      const okKey = (k) => /^\d{1,3},\d{1,3}$/.test(k), okRef = (v) => /^(town|dungeon|onebit|ninja|winter|water|base):\d{1,4}$/.test(String(v));
      if (m.reset) state.roomEdits[id] = { floor: {}, walls: {}, props: {}, hideProps: false };
      const R = state.roomEdits[id] = state.roomEdits[id] || { floor: {}, walls: {}, hideProps: false }; R.floor = R.floor || {}; R.walls = R.walls || {};
      const set = {}, walls = {}, props = {}; R.props = R.props || {};
      for (const [k, v] of Object.entries(m.props || {}).slice(0, 3000)) { if (!okKey(k)) continue; const pv = cleanProp(v); if (pv) R.props[k] = pv; else delete R.props[k]; props[k] = pv; }
      for (const [k, v] of Object.entries(m.set || {}).slice(0, 5000)) { if (!okKey(k)) continue; if (v === null) { delete R.floor[k]; set[k] = null; } else if (okRef(v)) { R.floor[k] = String(v); set[k] = String(v); } }
      for (const [k, v] of Object.entries(m.walls || {}).slice(0, 5000)) { if (!okKey(k)) continue; if (v) R.walls[k] = 1; else delete R.walls[k]; walls[k] = v ? 1 : 0; }
      if ('hideProps' in m) R.hideProps = !!m.hideProps;
      if (Object.keys(R.floor).length + Object.keys(R.walls).length > 12000) return { ok: false, err: '너무 많아요' };
      dirty = true;
      const msg = JSON.stringify({ t: 'roomEdit', id, diff: { set, walls, props, hideProps: R.hideProps, reset: !!m.reset } }); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg);
      return { ok: true, floor: Object.keys(R.floor).length, walls: Object.keys(R.walls).length, props: Object.keys(R.props).length };
    }
    case 'textList': return { ok: true, texts: state.texts };
    case 'textSet': case 'textDel': { const from = String(m.from || '').slice(0, 300); if (!from.trim()) return { ok: false, err: '원래 문장을 적어요' };
      if (m.op === 'textDel') delete state.texts[from]; else state.texts[from] = String(m.to ?? '').slice(0, 300);
      dirty = true; const msg = JSON.stringify({ t: 'texts', texts: state.texts }); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg); return { ok: true, texts: state.texts }; }
    case 'statsView': { // 관리자: 통계 1~10등 · 나라별 기여도 · 영역 변화 기록 요약
      const accs = Object.entries(state.accounts).filter(([, a]) => a && a.name), natOf = (tok) => { const n = world.nationOfPlayer(tok); return n ? n.name : ''; }, keys = new Set();
      for (const [, a] of accs) for (const k of Object.keys(a.stats || {})) keys.add(k);
      const top = {}; for (const k of keys) top[k] = accs.filter(([, a]) => (a.stats || {})[k] > 0).sort((p, q) => q[1].stats[k] - p[1].stats[k]).slice(0, 10).map(([tok, a]) => [a.name, natOf(tok), Math.round(a.stats[k] * 10) / 10]);
      const names = natNamesNow(), cont = {};
      for (const [tok, a] of accs) for (const [nid, v] of Object.entries(a.contrib || {})) { if (!(v > 0)) continue; const N = world.nation(nid); (cont[nid] = cont[nid] || { nid, name: (N && N.name) || (names[nid] || {}).name || nid, color: (N && N.color) || (names[nid] || {}).color || '#888', alive: !!N, rows: [] }).rows.push([a.name, v, !!(N && N.members.includes(tok))]); }
      for (const c of Object.values(cont)) { c.rows.sort((p, q) => q[1] - p[1]); c.total = Math.round(c.rows.reduce((s2, r) => s2 + r[1], 0) * 10) / 10; }
      const log = state.terrLog || [], tn = (id) => (world.t[id] && world.t[id].name) || ('#' + id), nn = (id) => (id ? ((world.nation(id) || {}).name || (names[id] || {}).name || id) : '(없음)');
      return { ok: true, top, contrib: Object.values(cont).sort((p, q) => q.total - p.total), log: { n: log.length, last: log.slice(-30).reverse().map((e) => [e.at, e.d, tn(e.t), nn(e.from), nn(e.to)]) }, days: Object.entries(state.landDaily || {}).sort().map(([k, v]) => [k, v.d, Object.entries(v.count).map(([nid, c]) => [nn(nid), c]).sort((p, q) => q[1] - p[1])]) };
    }
    case 'statsExport': { // 관리자: 결산용 전체 기록 (JSON 내려받기)
      return { ok: true, at: Date.now(), terrLog: state.terrLog || [], landDaily: state.landDaily || {}, natNames: natNamesNow(), territories: MAP.territories.map((t) => ({ id: t.id, name: (world.t[t.id] || {}).name || t.name })),
        people: Object.entries(state.accounts).filter(([, a]) => a && a.name).map(([tok, a]) => ({ name: a.name, nation: (world.nationOfPlayer(tok) || {}).name || '', stats: a.stats || {}, contrib: a.contrib || {} })) };
    }
    case 'recipeList': return { ok: true, keys: MPRules.GRID_KEY, list: MPRules.RECIPES.filter((r) => r.grid).map((r) => ({ id: r.id, cat: r.cat, name: r.name, grid: r.grid, give: r.give || 1, def: r.grid0, give0: r.give0, changed: !!state.recipes[r.id] })) };
    case 'recipeSet': case 'recipeReset': { // 조합법 고치기 / 원래대로
      const R = MPRules.RECIPE_BY[String(m.id || '')]; if (!R || !R.grid0) return { ok: false, err: '없는 조합법이에요' };
      if (m.op === 'recipeReset') delete state.recipes[R.id]; else { const g = MPRules.normGrid(m.grid); if (!g) return { ok: false, err: '칸에 재료를 하나 이상 놓아요' }; state.recipes[R.id] = { grid: g, give: Math.max(1, Math.min(20, m.give | 0 || 1)) }; }
      const bad = MPRules.applyRecipes(state.recipes); const mine = bad.find(([a]) => a === R.id); if (mine) { delete state.recipes[R.id]; MPRules.applyRecipes(state.recipes); return { ok: false, err: `같은 모양 조합법이 이미 있어요 (${(MPRules.RECIPE_BY[mine[1]] || {}).name || mine[1]})` }; }
      dirty = true; const msg = JSON.stringify({ t: 'recipes', recipes: state.recipes }); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg);
      return { ok: true, grid: R.grid, give: R.give }; }
    case 'resetMap': { resetMap(); return adminStatus(); }
    case 'clock': { // 게임 시계: auto(실제 시간) / manual(일차·시간대). 앞으로 가면 그 사이 전투·균열이 차례로 일어남
      if (m.mode === 'auto') state.clock = { mode: 'auto' };
      else { const day = Math.max(1, Math.min(LAST_DAY, m.day | 0)); const slot = SLOTS.includes(m.slot) ? m.slot : 'morning'; state.clock = { mode: 'manual', day, slot }; if (day === 1) resetMap(); } // 1일차로 돌리면 맵 초기화
      dirty = true; tickClock(); console.log('[관리자] 시계:', JSON.stringify(state.clock));
      return adminStatus();
    }
    case 'tuneGet': return { ok: true, tune: state.tune, num: MPRules.TUNE_NUM.map((d) => ({ k: d.k, name: d.name, unit: d.unit, pct: !!d.pct, min: d.min, max: d.max, def: d.def })), fish: Object.entries(MPRules.FISH).map(([k, f]) => ({ k, name: f.name, rare: !!f.rare, w: f.w, w0: MPRules.FISH_W0[k], sell: f.sell })), odds: [MPRules.fishOdds(0, 0), MPRules.fishOdds(1, 0), MPRules.fishOdds(1, 1)],
      magic: Object.values(MPRules.MAGIC).map((M) => { const T = MPRules.MAGIC_TIER[M.tier], c = MPRules.magicCost(M.key); return { key: M.key, name: M.name, el: M.el, elName: (MPRules.magicEl(M.el) || {}).name || M.el, hex: M.hex || '#b57bff', tier: M.tier, cd0: T.cd, mp0: T.mp, cd: c.cd, mp: c.mp }; }) };
    case 'tuneSet': { const t = m.tune || {}, out = { fish: {}, magic: {}, num: {} };
      for (const d of MPRules.TUNE_NUM) { const v = (t.num || {})[d.k]; if (v !== '' && v != null && isFinite(v)) out.num[d.k] = Math.max(d.min, Math.min(d.max, +v)); }
      for (const [k, v] of Object.entries(t.fish || {})) if (MPRules.FISH[k] && v !== '' && v != null && isFinite(v)) out.fish[k] = Math.max(0, Math.min(1000, +v));
      for (const [k, o] of Object.entries(t.magic || {})) if (MPRules.MAGIC[k] && o) { const e = {}; if (o.cd !== '' && o.cd != null && isFinite(o.cd)) e.cd = Math.max(0, Math.min(3600, +o.cd)); if (o.mp !== '' && o.mp != null && isFinite(o.mp)) e.mp = Math.max(0, Math.min(100, +o.mp)); if (Object.keys(e).length) out.magic[k] = e; }
      state.tune = out; MPRules.applyTune(out); dirty = true; const msg = JSON.stringify({ t: 'tune', tune: out }); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg); return { ok: true }; }
    case 'skyGet': return { ok: true, sky: skyNow() };
    case 'mood': { if (m.lv != null) { state.mood = Math.max(0, Math.min(3, m.lv | 0)); dirty = true; const msg = JSON.stringify(clockMsg()); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg); } return { ok: true, mood: state.mood == null ? 2 : state.mood }; } // 화면 분위기 0~3
    case 'dgSet': { // 던전 수정 체력 정하기 (선생님 · 시험용) · 비석 목록
      if (m.terr != null) { const tid = m.terr | 0; if (!world.ownerOf(tid)) return { ok: false, err: '주인 없는 땅' }; world.s.dgh = world.s.dgh || {}; const hp = Math.max(1, Math.min(dgMax(tid), +m.hp || 1)); if (hp >= dgMax(tid)) delete world.s.dgh[tid]; else world.s.dgh[tid] = hp; dirty = true; dgSend(tid, { t: 'dgHp', hp: Math.round(dgHp(tid)), max: dgMax(tid) }); }
      return { ok: true, steles: world.alive().map((n) => ({ nation: n.name, steles: stelesOf(n.id).map((t) => ({ terr: t, name: world.t[t].name, hp: Math.round(dgHp(t)), max: dgMax(t), cap: n.capital === t })) })) }; }
    case 'sky': { if (m.off) state.sky = null; else { const h = Math.max(0, Math.min(23.99, +m.h || 0)), sp = Math.max(0, Math.min(3600, +m.speed || 0)); state.sky = { h, speed: sp, at: Date.now() }; } dirty = true; const msg = JSON.stringify(clockMsg()); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg); return { ok: true, sky: skyNow() }; }
    case 'weather': { state.weather = ['rain', 'clear'].includes(m.w) ? m.w : 'auto'; dirty = true; const msg = JSON.stringify(clockMsg()); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg); return adminStatus(); }
    case 'doomDay': { state.doomDay = Math.max(1, Math.min(LAST_DAY - 1, m.day | 0)); dirty = true; tickClock(); return adminStatus(); }
    case 'setAdmin': { // 관리자 계정 켜기/끄기 (시험용: 마법 전부·도구 전부·재료 넉넉, 마나·쿨타임·재료 제한 없음)
      const ent = Object.entries(state.accounts).find(([, a]) => a && a.name === String(m.name || '')); if (!ent) return { ok: false, err: '그 이름의 사람이 없어요' };
      const acc = ent[1]; acc.admin = !!m.on;
      if (acc.admin) { acc.skills = acc.skills || {}; for (const [k, M] of Object.entries(MPRules.MAGIC)) acc.skills[k] = MPRules.MAGIC_TIER[M.tier].max;
        const inv = ensureInv(acc); for (const id of ['t_axe2', 't_pick2', 't_shovel2', 't_hoe2', 't_rod2', 't_staff']) if (!MPRules.invCount(inv, id)) MPRules.invAdd(inv, id, 1); for (const k of Object.keys(MPRules.MATS)) { if (MPRules.MATS[k].mob || MPRules.MATS[k].potion || MPRules.MATS[k].turret) continue; const c = MPRules.invCount(inv, k); if (c < 30) MPRules.invAdd(inv, k, 30 - c); } acc.mana = MPRules.MANA.max; }
      dirty = true;
      for (const o of online.values()) if (o.token === ent[0]) { send(o.ws, { t: 'skills', skills: acc.skills || {}, slots: acc.slots || [null, null], text: acc.admin ? '🛠 관리자 계정이 켜졌어요 · 마법·도구 전부, 마나·쿨타임·재료 제한 없음' : '관리자 계정이 꺼졌어요' }); send(o.ws, invMsg(acc)); send(o.ws, { t: 'admin', on: acc.admin }); }
      return { ok: true, name: acc.name, admin: acc.admin }; }
    case 'bundleAt': { // 관리자: 그 사람 발밑에 보물 보자기 떨어뜨리기 (행사 선물 · 시험용). items = [{ k, n }]
      const ent = Object.entries(state.accounts).find(([, a]) => a && a.name === String(m.name || '')); if (!ent) return { ok: false, err: '그 이름의 사람이 없어요' };
      const o = [...online.values()].find((x) => x.token === ent[0]); if (!o || o.scene !== 'ground' || o.x == null) return { ok: false, err: '그 사람이 땅에 접속해 있어야 해요' };
      const slots = Array(18).fill(null); for (const q of (Array.isArray(m.items) ? m.items : []).slice(0, 18)) { const k = String(q.k || ''); if (!/^(m_|ms_|fi_|f_|t_)\w+$/.test(k)) continue; MPRules.slotsAdd([slots], k, Math.max(1, Math.min(999, q.n | 0))); }
      const L = dropLoot(o.x, o.y + 20, { k: 'bundle', slots, who: '보물' }, 'ground'); return { ok: true, id: L && L.id }; }
    case 'mobs': { // 관리자: 몬스터 자리 목록 (x·y 칸을 주면 가까운 순 20곳)
      const L = MOB_SLOTS.map((sl) => ({ slot: sl.id, z: sl.z, x: Math.floor(sl.hx / 32), y: Math.floor(sl.hy / 32), boss: sl.boss || null, k: sl.mob ? sl.mob.k : null, id: sl.mob ? sl.mob.id : null, hp: sl.mob ? Math.round(sl.mob.hp) : 0, max: sl.mob ? sl.mob.max : 0, mx: sl.mob ? Math.round(sl.mob.x) : null, my: sl.mob ? Math.round(sl.mob.y) : null, respawnIn: sl.mob ? 0 : Math.max(0, Math.round((sl.respawnAt - now()) / 1000)) }));
      if (m.x != null) L.sort((a, b) => Math.hypot(a.x - m.x, a.y - m.y) - Math.hypot(b.x - m.x, b.y - m.y));
      const cnt = {}; for (const q of L) if (q.k) cnt[q.k] = (cnt[q.k] || 0) + 1; return { ok: true, total: MOB_SLOTS.length, alive: MOBS.size, count: cnt, list: m.x != null ? L.slice(0, 20) : L }; }
    case 'mobPut': { // 관리자·시험: 그 자리 몬스터를 k 종류로 바꿔 다시 생기게 (k 없으면 같은 종류로 · all = 모든 자리 지금 다시)
      if (m.all) { for (const sl of MOB_SLOTS) { if (sl.mob) MOBS.delete(sl.mob.id); sl.mob = null; sl.respawnAt = 0; } world.s.bossAt = {}; dirty = true; return { ok: true }; }
      const sl = MOB_SLOTS[m.slot | 0]; if (!sl) return { ok: false, err: '그런 자리가 없어요' }; const k = m.k ? String(m.k) : null; if (k && !MPRules.MOBS[k]) return { ok: false, err: '그런 몬스터가 없어요' };
      if (sl.mob) MOBS.delete(sl.mob.id); const keep = sl.boss; if (k) sl.boss = k; const M = mobSpawn(sl); sl.boss = keep; M.ch = 1; M.fresh = 1; if (m.hp && testMode()) M.hp = Math.max(1, Math.min(M.max, +m.hp)); if (world.s.bossAt && k) delete world.s.bossAt[k]; if (keep) bossSend(); return { ok: true, id: M.id, k: M.k, x: Math.floor(sl.hx / 32), y: Math.floor(sl.hy / 32) }; }
    case 'giveBag': { // 관리자: 이름으로 찾은 사람 가방에 물건 넣기 (재료·마법석 시험용)
      const name = String(m.name || ''), k = String(m.k || ''), n = Math.max(1, Math.min(999, m.n | 0)); if (!/^(m_|ms_|fi_|f_|t_|p_|mo_|tu_)\w+$/.test(k)) return { ok: false, err: '물건 이름이 이상해요' };
      const ent = Object.entries(state.accounts).find(([, a]) => a && a.name === name); if (!ent) return { ok: false, err: '그 이름의 사람이 없어요' };
      const acc = ent[1], left = MPRules.invAdd(ensureInv(acc), k, n); dirty = true;
      for (const o of online.values()) if (o.token === ent[0]) send(o.ws, invMsg(acc)); return { ok: true, bag: MPRules.invCounts(acc.inv), left }; }
    case 'fogSet': { // 12/10 지도 안개: name 이 비면 모두 · mode 'clear' = 다시 가리기, 'open' = 전부 밝히기
      const name = String(m.name || '').trim(), open = m.mode === 'open'; let n = 0;
      for (const [tok, a] of Object.entries(state.accounts)) { if (!a || (name && a.name !== name)) continue; n++;
        if (open) { const b = Buffer.alloc(FOG_BYTES, 0xff); FOG_BUF.set(a, b); a.fog = b.toString('base64'); } else { delete a.fog; FOG_BUF.delete(a); } void tok; }
      if (name && !n) return { ok: false, err: '그 이름의 사람이 없어요' };
      dirty = true; for (const o of online.values()) if (o.token) send(o.ws, { t: 'fogAll', fog: nationFog(o.token) });
      return { ok: true, n }; }
    case 'fogStats': { // 사람마다 밝힌 비율 (위 20명)
      const full = FOG_W * FOG_H, list = Object.values(state.accounts).filter((a) => a && a.name && typeof a.fog === 'string').map((a) => { const b = fogOf(a); let c = 0; for (let i = 0; i < FOG_BYTES; i++) { let v = b[i]; while (v) { c += v & 1; v >>= 1; } } return { name: a.name, pct: Math.round(Math.min(c, full) / full * 1000) / 10 }; }).sort((x, y) => y.pct - x.pct);
      return { ok: true, top: list.slice(0, 20), count: list.length }; }
    case 'startPcoin': state.settings.startPcoin = Math.max(0, Math.min(100000, m.n | 0)); dirty = true; return { ok: true, n: state.settings.startPcoin };
    case 'rosterMode': state.settings.rosterLogin = !!m.on; dirty = true; return { ok: true, on: rosterOn() };
    case 'rosterImport': { // 명단 붙여 넣기: 한 줄에 학번 이름 메일 (탭·쉼표·띄어쓰기)
      state.roster = state.roster || {}; const seen = new Set(); let add = 0, upd = 0, bad = [];
      for (const line of String(m.text || '').split(/\r?\n/)) {
        const words = line.trim().split(/[\t,;\s]+/).filter(Boolean); if (!words.length) continue;
        const sid = words.find((w) => /^\d{3,10}$/.test(w)), email = words.find((w) => /@/.test(w)), name = words.filter((w) => w !== sid && w !== email).join(' ').trim();
        if (!sid && email && name) { const k = 't:' + email.toLowerCase(), r = state.roster[k]; seen.add(k); if (r) { r.name = name.slice(0, 20); upd++; } else { state.roster[k] = { sid: k, role: 'teacher', name: name.slice(0, 20), email: email.toLowerCase().slice(0, 80), token: null, lv: 1 }; add++; } continue; } // 학번 없이 이름 + 메일 = 선생님
        if (!sid || !name) { if (line.trim()) bad.push(line.trim().slice(0, 40)); continue; }
        seen.add(sid); const r = state.roster[sid]; if (r) { r.name = name.slice(0, 20); if (email) r.email = email.toLowerCase().slice(0, 80); upd++; } else { state.roster[sid] = { sid, name: name.slice(0, 20), email: email ? email.toLowerCase().slice(0, 80) : '', token: null, lv: 1 }; add++; }
      }
      let removed = 0; if (m.replace) for (const [k, r] of Object.entries(state.roster)) if (!seen.has(k) && !r.token) { delete state.roster[k]; removed++; }
      dirty = true; return { ok: true, add, upd, removed, bad: bad.slice(0, 10) };
    }
    case 'rosterList': return { ok: true, list: Object.values(state.roster || {}).map((r) => { const a = r.token && state.accounts[r.token], n = r.token && world.nationOfPlayer(r.token); return { sid: r.sid, teacher: r.role === 'teacher', name: r.name, email: r.email, linked: !!a, nick: a && a.nameSet ? a.name : '', nation: n ? n.name : '', online: !!r.token && [...online.values()].some((o) => o.token === r.token), last: r.last || 0, banned: !!r.banned }; }).sort((a, b) => a.sid.localeCompare(b.sid)) };
    case 'rosterCode': { // 입장 코드 만들기 → 메일로 보내고, 관리자 화면에도 보여 줌 (메일이 안 되면 직접 알려 주기)
      const r = (state.roster || {})[String(m.sid)]; if (!r) return { ok: false, err: '명단에 없어요' };
      const code = newCode(r); const mail = r.email && mailOn() ? await codeMail(r, code) : { ok: false, err: r.email ? '메일 설정 없음' : '메일 주소 없음' };
      return { ok: true, code, mailed: mail.ok, mailErr: mail.ok ? '' : mail.err };
    }
    case 'rosterReset': { const r = (state.roster || {})[String(m.sid)]; if (!r) return { ok: false, err: '명단에 없어요' }; r.lv = (r.lv | 0) + 1; r.code = null; r.sends = []; dirty = true; rosterKick(r, '선생님이 로그인을 초기화했어요. 다시 로그인해 주세요'); return { ok: true }; }
    case 'rosterBan': { const r = (state.roster || {})[String(m.sid)]; if (!r) return { ok: false, err: '명단에 없어요' }; r.banned = !!m.ban; dirty = true; if (r.banned) rosterKick(r, '이 계정은 쓸 수 없어요'); return { ok: true }; }
    case 'rosterWipe': { // 진행 초기화: 개인 물건·직업·조각·위치 (나라 소속은 그대로)
      const r = (state.roster || {})[String(m.sid)]; const a = r && r.token && state.accounts[r.token]; if (!a) return { ok: false, err: '아직 로그인한 적이 없어요' };
      Object.assign(a, { pcoin: 0, inv: null, hats: {}, job: null, jobStage: 0, title: null, firsts: [], dex: {}, xp: 0, xpDay: null, frags: {}, side: null, hp: NUM.pvp.hp, notoriety: 0, arrestStack: 0, carry: null, jailUntil: 0, solved: [], x: null, y: null, scene: 'ground', room: null });
      dirty = true; rosterKick(r, '선생님이 진행 상황을 초기화했어요. 다시 로그인해 주세요'); r.lv = (r.lv | 0) + 1; return { ok: true };
    }
    case 'rosterDel': { const r = (state.roster || {})[String(m.sid)]; if (!r) return { ok: false }; rosterKick(r, '명단에서 빠졌어요'); delete state.roster[r.sid]; dirty = true; return { ok: true }; }
    case 'mailTest': { const to = String(m.to || '').trim(); if (!/@/.test(to)) return { ok: false, err: '메일 주소를 적어 주세요' }; const r = await sendMail(to, '[MP 2026] 메일 시험', '<p>MP 2026 메일 보내기가 잘 돼요 ✓</p>'); return r.ok ? { ok: true } : r; }
    case 'boardList': return { ok: true, posts: (state.board || []).map(({ tok, ...r }) => ({ ...r, real: (state.accounts[tok] || {}).realName || '' })) };
    case 'boardDel': { state.board = (state.board || []).filter((q) => q.id !== (m.id | 0)); dirty = true; broadcastBoard(); return { ok: true }; }
    case 'players': { // 학생 목록 (직업 정하기용)
      const list = Object.entries(state.accounts).filter(([, a]) => a.nameSet && a.name).map(([k, a]) => { const n = world.nationOfPlayer(k); return { name: a.name, real: a.realName || '', email: a.email || '', nation: n ? n.name : '', king: !!n && n.king === k, job: MPRules.jobKey(a.job) || '', js: MPRules.jobStage(a), title: a.title || '', lv: MPRules.levelOf(a.xp | 0), xp: a.xp | 0, online: [...online.values()].some((o) => o.token === k), pcoin: a.pcoin || 0 }; }).sort((x, y) => (x.nation || '힣').localeCompare(y.nation || '힣') || x.name.localeCompare(y.name));
      return { ok: true, players: list };
    }
    case 'renamePlayer': { // 12/10 선생님이 학생 닉네임 바꾸기 (나쁜 이름 고치기 · 바꾸기 횟수와 상관없음)
      const ent = Object.entries(state.accounts).find(([, a]) => a.name === String(m.name || '')); if (!ent) return { ok: false, err: '그 학생이 없어요' };
      const [tok, acc] = ent, to = clean(m.to, 10);
      if (to.replace(/\s/g, '').length < 2) return { ok: false, err: '이름은 2글자 이상이에요' };
      if (nameTaken(to, tok)) return { ok: false, err: `'${to}'은(는) 이미 누가 쓰고 있어요` };
      const from = acc.name; acc.name = to; acc.nameSet = true; dirty = true;
      const n = world.nationOfPlayer(tok); if (n) { if (n.memberNames) n.memberNames[tok] = to; if (n.king === tok) n.kingName = to; sendViews([n.id]); broadcastOwners(); }
      const o = [...online.values()].find((x) => x.token === tok);
      if (o) { sendMeta(o); send(o.ws, { t: 'name', ok: true, name: to, left: NAME_CHANGES - (acc.renames || 0), why: `✏ 선생님이 이름을 '${to}'(으)로 바꿨어요` }); }
      console.log(`[관리자] 이름 바꿈: ${from} → ${to}`);
      return { ok: true, name: to, online: !!o };
    }
    case 'renameNation': { // 12/10 선생님이 나라 이름 바꾸기
      const n = world.nation(String(m.nid || '')); if (!n || n.dead) return { ok: false, err: '없는 나라예요' };
      const to = String(m.to || '').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 10);
      if (to.length < 2) return { ok: false, err: '나라 이름은 2글자 이상이에요' };
      if (world.alive().some((x) => x !== n && x.name === to)) return { ok: false, err: '같은 이름의 나라가 있어요' };
      const from = n.name; n.name = to; dirty = true; natNamesNow(); sendViews([n.id]); broadcastOwners();
      notifyNation(n.id, `✏ 선생님이 나라 이름을 '${to}'(으)로 바꿨어요`);
      console.log(`[관리자] 나라 이름 바꿈: ${from} → ${to}`);
      return { ok: true, name: to };
    }
    case 'chatLog': return { ok: true, list: CHAT_LOG.slice(-200), banned: state.banned || [], fixed: BANNED.length, bans: Object.values(state.accounts).filter((a) => (a.chatBan || 0) > Date.now()).map((a) => ({ name: a.name, left: Math.ceil((a.chatBan - Date.now()) / 60000) })) };
    case 'chatBan': { // 12/10 채팅 막기 (분, 0 = 풀기). 계정에 저장 → 다시 들어와도 그대로
      const acc = Object.values(state.accounts).find((a) => a.name === String(m.name || '').trim()); if (!acc) return { ok: false, err: '그 학생이 없어요' };
      const min = Math.max(0, Math.min(7 * 24 * 60, Math.trunc(+m.min || 0))); acc.chatBan = min ? Date.now() + min * 60000 : 0; dirty = true;
      const o = [...online.values()].find((x) => x.acc === acc); if (o) send(o.ws, { t: 'chatErr', text: min ? `🔇 선생님이 채팅을 ${min}분 동안 막았어요` : '🔈 채팅을 다시 쓸 수 있어요' });
      console.log(`[관리자] 채팅 막기: ${acc.name} ${min}분`);
      return { ok: true, name: acc.name, min };
    }
    case 'bannedSet': { // 12/10 금지어 더하기 (쉼표·줄바꿈으로 나눔, 기본 금지어는 그대로)
      state.banned = [...new Set(String(m.words || '').split(/[,\n]/).map((w) => w.trim()).filter((w) => w.length >= 1 && w.length <= 20))].slice(0, 200); dirty = true;
      return { ok: true, banned: state.banned };
    }
    case 'nationMember': { // 12/10 선생님: 나라에서 빼기(act 'out', 가입 금지 없음) · 왕으로(act 'king')
      const ent = Object.entries(state.accounts).find(([, a]) => a.name === String(m.name || '')); if (!ent) return { ok: false, err: '그 학생이 없어요' };
      const [tok, acc] = ent, n = world.nationOfPlayer(tok); if (!n) return { ok: false, err: '나라에 속해 있지 않아요' };
      const o = [...online.values()].find((x) => x.token === tok);
      if (m.act === 'king') { if (n.king === tok) return { ok: false, err: '이미 왕이에요' }; n.king = tok; n.kingName = acc.name; dirty = true; broadcastOwners(); sendViews([n.id]); notifyNation(n.id, `👑 선생님이 정한 새 왕: ${acc.name}`); return { ok: true, text: `${acc.name} → ${n.name}의 왕` }; }
      if (m.act !== 'out') return { ok: false, err: '할 일을 골라 주세요' };
      if (n.king === tok && n.members.length > 1) { const nk = n.members.find((k) => k !== tok); n.king = nk; n.kingName = (n.memberNames || {})[nk] || (state.accounts[nk] || {}).name || n.kingName; }
      const r = world.leaveNation(tok); if (!r.ok) return { ok: false, err: r.err };
      acc.joinBanUntil = 0; dirty = true; broadcastOwners();
      if (!r.disbanded) { sendViews([n.id]); notifyNation(n.id, `선생님이 ${acc.name}님을 나라에서 뺐어요${n.king !== tok ? ` · 왕: ${n.kingName}` : ''}`); }
      if (o) { send(o.ws, { t: 'left', text: `선생님이 ${n.name}에서 뺐어요 · 이제 유랑민이에요 (바로 다른 나라에 들어갈 수 있어요)` }); sendMeta(o); send(o.ws, { t: 'natB', b: {} }); }
      if (!r.disbanded) natBSend(n.id);
      console.log(`[관리자] ${acc.name} 나라에서 뺌 (${n.name}${r.disbanded ? ', 해체' : ''})`);
      return { ok: true, text: `${acc.name} → 유랑민${r.disbanded ? ` (${n.name} 해체: 남은 국민 없음)` : ''}` };
    }
    case 'rescue': { // 12/10 구조: 막힌 곳·감옥에 갇힌 학생을 수도(나라 없으면 광장) 앞으로
      const ent = Object.entries(state.accounts).find(([, a]) => a.name === String(m.name || '')); if (!ent) return { ok: false, err: '그 학생이 없어요' };
      const [tok, acc] = ent, cap = capitalPos(acc, tok), pos = cap || spawnPos(tok); acc.jailUntil = 0;
      const o = [...online.values()].find((x) => x.token === tok);
      if (o) { placeAt(o, pos); send(o.ws, { t: 'released', text: '🛟 선생님이 ' + (cap ? '우리 수도로' : '광장으로') + ' 데려다줬어요' }); } else { Object.assign(acc, { x: pos.x, y: pos.y, scene: pos.scene, room: pos.room }); dirty = true; }
      console.log(`[관리자] 구조: ${acc.name} → ${cap ? '수도' : '광장'}`);
      return { ok: true, where: cap ? '수도로 보냄' : '광장으로 보냄', online: !!o };
    }
    case 'xpGive': { // 12/10 경험치 더하기·빼기 (n) 또는 레벨 정하기 (lv)
      const ent = Object.entries(state.accounts).find(([, a]) => a.name === String(m.name || '')); if (!ent) return { ok: false, err: '그 학생이 없어요' };
      const a = ent[1]; if (m.lv != null) a.xp = MPRules.xpTotal(Math.max(1, Math.min(MPRules.LEVEL.max, m.lv | 0))); else a.xp = Math.max(0, (a.xp | 0) + (m.n | 0));
      dirty = true; return { ok: true, xp: a.xp, lv: MPRules.levelOf(a.xp) };
    }
    case 'palSet': { // 12/10 왕궁 놓기 (관리자 · 시험용): nation(번호·이름), x·y 없으면 수도 비석 가까이 자동
      const n = world.alive().find((q) => q.id === String(m.nation) || q.name === String(m.nation || '')); if (!n) return { ok: false, err: '그 나라가 없어요' };
      let x = m.x, y = m.y; const lv = Math.max(1, Math.min(3, (m.lv | 0) || (palOf(n.id) || {}).lv || 1)), G = PAL.of(lv); // lv 1~3 (20·24·28칸)
      if (x == null || y == null) { const q = palAuto(n, !!m.force, lv); if (!q) return { ok: false, err: `우리 땅에 ${G.w}×${G.h} 빈자리가 없어요`, why: palAuto.why }; [x, y] = q; }
      else { x |= 0; y |= 0; const why = palFits(n, x, y, !!m.force, lv); if (why) return { ok: false, err: why }; }
      palPlace(n, x, y, lv); return { ok: true, nation: n.name, x, y, lv, door: palDoor(n.id) };
    }
    case 'palDel': { const n = world.alive().find((q) => q.id === String(m.nation) || q.name === String(m.nation || '')); if (!n || !palOf(n.id)) return { ok: false, err: '왕궁이 없어요' };
      for (const o of online.values()) if (o.scene === 'inside' && o.room === 'pal' + n.id) placeAt(o, palDoor(n.id));
      delete world.s.pal[n.id]; dirty = true; palBroadcast(); return { ok: true }; }
    case 'palList': return { ok: true, list: palList() };
    case 'accPatch': { // 시험 모드 전용: 통계·전리품·도감·마법 고치기/보기 (직업 조건 시험)
      if (!testMode()) return { ok: false, err: '시험 모드에서만' }; const ent = Object.entries(state.accounts).find(([, a]) => a.name === String(m.name || '')); if (!ent) return { ok: false, err: '그 학생이 없어요' };
      const a = ent[1], S = m.set || {}; for (const k of ['stats', 'tro', 'dex', 'skills']) if (S[k] && typeof S[k] === 'object') a[k] = Object.assign({}, a[k], S[k]); if (Array.isArray(S.slots)) a.slots = S.slots.slice(0, 2); if (S.hp != null) a.hp = +S.hp; dirty = true;
      const o = [...online.values()].find((x) => x.token === ent[0]); if (o && S.skills) send(o.ws, { t: 'skills', skills: a.skills, slots: a.slots || [null, null] });
      return { ok: true, stats: a.stats || {}, tro: a.tro || {}, dex: a.dex || {}, job: a.job, jobStage: a.jobStage, hp: a.hp, buffMul: a.buffMul || {} }; }
    case 'setJob': { // 전직 (관리자)
      const ent = Object.entries(state.accounts).find(([, a]) => a.name === String(m.name || '')); if (!ent) return { ok: false, err: '그 학생이 없어요' };
      const [jk, sk] = String(m.job || '').split(':'), job = MPRules.isJob(jk) ? jk : null, st = job ? Math.max(1, Math.min(3, (sk | 0) || 1)) : 0;
      jobSet(ent[0], ent[1], job, st, job ? `🎓 선생님이 정해 줌: ${MPRules.jobLabel(job, st)} (${MPRules.JOBS[job].stage[st - 1]})` : '직업이 없어졌어요', { first: false });
      return { ok: true, job, stage: st };
    }
    case 'giveP': { // 학생에게 내 코인 주기 (이벤트 보상) — 닉네임으로 찾음
      const name = String(m.name || '').trim(), amt = Math.trunc(+m.n || 0);
      if (!name || !amt || Math.abs(amt) > 100000) return { ok: false, err: '닉네임과 숫자를 확인해 주세요' };
      const ent = Object.entries(state.accounts).find(([, a]) => a.name === name); if (!ent) return { ok: false, err: `'${name}' 학생을 찾지 못했어요` };
      const acc = ent[1]; acc.pcoin = Math.max(0, (acc.pcoin || 0) + amt); dirty = true;
      const o = [...online.values()].find((x) => x.token === ent[0]);
      if (o) send(o.ws, { t: 'pcoin', v: acc.pcoin, add: amt, why: String(m.why || '신의 선물').slice(0, 30) });
      console.log(`[관리자] ${name} 내 코인 ${amt}`);
      return { ok: true, name, pcoin: acc.pcoin, online: !!o };
    }
    case 'nationAdjust': { // 나라 병력·코인 더하기/빼기
      const n = world.nation(String(m.nid || '')); if (!n || n.dead) return { ok: false, err: '없는 나라예요' };
      const da = Math.trunc(+m.army || 0), dc = Math.trunc(+m.coin || 0), dw = Math.trunc(+m.wood || 0), ds = Math.trunc(+m.stone || 0), dor = Math.trunc(+m.ore || 0); // 12/10: 관리자 화면은 저장소 자재(목재·돌·철)만
      if (Math.abs(da) > 100000 || Math.abs(dc) > 10000000 || [dw, ds, dor].some((v) => Math.abs(v) > 100000)) return { ok: false, err: '숫자가 너무 커요' };
      n.army = Math.max(0, n.army + da); n.coin = Math.max(0, n.coin + dc); n.wood = Math.max(0, (n.wood || 0) + dw); n.stone = Math.max(0, (n.stone || 0) + ds); n.ore = Math.max(0, (n.ore || 0) + dor); dirty = true;
      sendViews([n.id]);
      const sg = (v) => (v > 0 ? '+' : '') + v;
      if (m.say !== false && (da || dc || dw || ds || dor)) notifyNation(n.id, `✨ 신의 선물: ${[da && `병력 ${sg(da)}`, dc && `코인 ${sg(dc)}`, dw && `목재 ${sg(dw)}`, ds && `돌 ${sg(ds)}`, dor && `철 ${sg(dor)}`].filter(Boolean).join(', ')}`);
      console.log(`[관리자] ${n.name}: 목재 ${dw}, 돌 ${ds}, 철 ${dor}${da || dc ? `, 병력 ${da}, 코인 ${dc}` : ''}`);
      return { ok: true, wood: n.wood, stone: n.stone, ore: n.ore };
    }
    case 'couponCreate': {
      const count = Math.max(1, Math.min(300, m.count | 0));
      const kind = m.kind === 'item' ? 'item' : 'pcoin', item = String(m.item || ''); // 12/10: 내 돈 · 물건 (나라 코인·병력·첩보 쿠폰은 없앰)
      if (kind === 'item' && !/^(m_|ms_|fi_|f_|t_)\w+$/.test(item)) return { ok: false, err: '물건을 골라 주세요' };
      const amount = Math.max(1, Math.min(kind === 'item' ? 99 : 100000, m.amount | 0));
      const memo = clean(m.memo, 30);
      const codes = [];
      for (let i = 0; i < count; i++) { const c = newCouponCode(); state.coupons[c] = { r: kind === 'item' ? { item, n: amount } : { pcoin: amount }, memo, at: Date.now(), used: null }; codes.push(c); }
      dirty = true; console.log(`[관리자] 쿠폰 ${count}장 (${kind === 'item' ? item : '내 돈'} ${amount}, ${memo || '메모 없음'})`);
      return { ok: true, codes };
    }
    case 'couponDelete': { // 아직 안 쓴 코드만 지운다
      let n = 0;
      for (const c of Array.isArray(m.codes) ? m.codes : []) if (state.coupons[c] && !state.coupons[c].used) { delete state.coupons[c]; n++; }
      dirty = true; return { ok: true, deleted: n };
    }
    case 'settings': {
      if ('testMode' in m) state.settings.testMode = m.testMode === null ? undefined : !!m.testMode;
      if ('founding' in m) state.settings.founding = ['open', 'closed'].includes(m.founding) ? m.founding : 'auto';
      dirty = true;
      const msg = JSON.stringify({ t: 'settings', testMode: testMode(), foundingOpen: foundingOpen() });
      for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg);
      console.log(`[관리자] 설정: 테스트 모드 ${testMode()}, 건국 ${foundingOpen() ? '가능' : '마감'}`);
      return adminStatus();
    }
    case 'bgmSet': { // 게임 안 배경음악 바꾸기
      const v = String(m.bgm || '');
      if (!(BGM_BUILTIN.includes(v) || v === 'off' || (v.startsWith('f:') && (state.bgmFiles || []).some((f) => 'f:' + f.id === v)))) return { ok: false, err: '그런 곡이 없어요' };
      state.settings.bgm = v; dirty = true;
      const msg = JSON.stringify(bgmMsg()); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg);
      console.log(`[관리자] 배경음악: ${v}`); return Object.assign(adminStatus(), { say: '배경음악을 바꿨어요' });
    }
    case 'bgmUpload': { // 음악 파일 올리기 (mp3·ogg·wav, 8MB까지)
      const mm = /^data:([a-z0-9/+-]+);base64,(.+)$/.exec(String(m.data || ''));
      if (!mm || !AUDIO_TYPES[mm[1]]) return { ok: false, err: 'mp3·ogg·wav 파일만 올릴 수 있어요' };
      const buf = Buffer.from(mm[2], 'base64'); if (buf.length > 8e6) return { ok: false, err: '음악 파일이 너무 커요 (8MB 이하)' };
      const id = 'snd' + crypto.randomBytes(8).toString('hex');
      if (store && store.putImage) await store.putImage(id, buf, mm[1] === 'audio/mp3' ? 'audio/mpeg' : mm[1]);
      imgCache.set(id, { buf, mime: mm[1] });
      state.bgmFiles = (state.bgmFiles || []).concat({ id, name: clean(m.name, 40) || '음악' }); dirty = true;
      const msg = JSON.stringify(bgmMsg()); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg);
      return Object.assign(adminStatus(), { say: '음악을 올렸어요' });
    }
    case 'bgmDelete': {
      const id = String(m.id || ''); state.bgmFiles = (state.bgmFiles || []).filter((f) => f.id !== id);
      if (state.settings.bgm === 'f:' + id) state.settings.bgm = 'peace';
      imgCache.delete(id); if (store && store.delImage && /^snd[0-9a-f]{16}$/.test(id)) await store.delImage(id).catch(() => {});
      dirty = true; const msg = JSON.stringify(bgmMsg()); for (const o of online.values()) if (o.ws.readyState === 1) o.ws.send(msg);
      return adminStatus();
    }
    case 'puzzleList': {
      const solvedBy = {};
      for (const a of Object.values(state.accounts)) for (const id of a.solved || []) solvedBy[id] = (solvedBy[id] || 0) + 1;
      return { ok: true, puzzles: state.puzzles.map((q) => Object.assign({}, q, { solved: solvedBy[q.id] || 0 })), types: PUZZLE_TYPES, sampleFile: SAMPLE_FILE ? FILE_PUZZLES.length : 0 };
    }
    case 'puzzleSave': {
      const q = cleanPuzzle(m);
      if (q.err) return { ok: false, err: q.err };
      let old = m.id ? state.puzzles.find((x) => x.id === m.id) : null;
      if (m.id && !old) return { ok: false, err: '없는 문제예요' };
      let image = old ? old.image : null;
      if (m.image === null && image) { await delPuzzleImage(image); image = null; }
      else if (typeof m.image === 'string' && m.image.startsWith('data:')) {
        const img = parseImage(m.image); if (img.err) return { ok: false, err: img.err };
        if (image) await delPuzzleImage(image);
        image = await savePuzzleImage(img);
      }
      if (!q.question && !image) return { ok: false, err: '문제 글이나 그림 중 하나는 있어야 해요' };
      if (old) Object.assign(old, q, { image });
      else { old = Object.assign({ id: newPuzzleId(), at: Date.now(), on: true }, q, { image }); state.puzzles.push(old); }
      dirty = true; console.log(`[관리자] 문제 저장 ${old.id} (${old.type})`);
      return { ok: true, id: old.id };
    }
    case 'puzzleBulk': { // 구글 시트에서 복사한 [유형, 문제, 정답] 줄들
      const rows = Array.isArray(m.rows) ? m.rows.slice(0, 500) : [];
      const added = [], errors = [];
      rows.forEach((r, i) => { const q = cleanPuzzle(r); if (q.err || !q.question) errors.push(`${i + 1}번째 줄: ${q.err || '문제 글이 비었어요'}`); else { const x = Object.assign({ id: newPuzzleId(), at: Date.now(), on: true, image: null }, q); state.puzzles.push(x); added.push(x.id); } });
      if (added.length) dirty = true;
      console.log(`[관리자] 문제 한꺼번에 ${added.length}개 추가`);
      return { ok: true, added: added.length, errors };
    }
    case 'puzzleToggle': { const q = state.puzzles.find((x) => x.id === m.id); if (!q) return { ok: false, err: '없는 문제예요' }; q.on = !!m.on; dirty = true; return { ok: true }; }
    case 'puzzleDelete': {
      const i = state.puzzles.findIndex((x) => x.id === m.id); if (i < 0) return { ok: false, err: '없는 문제예요' };
      const [q] = state.puzzles.splice(i, 1); if (q.image) await delPuzzleImage(q.image);
      dirty = true; console.log(`[관리자] 문제 삭제 ${q.id}`); return { ok: true };
    }
    case 'reset': { // 행사 시작 전 테스트 기록 지우기
      if (m.confirm !== '초기화') return { ok: false, err: "확인 칸에 '초기화'라고 써 주세요" };
      if (store && store.backup) await store.backup(state, 'before-reset-' + new Date().toISOString().replace(/[:.]/g, '-'));
      world.s = require('../client/rules.js').emptyState(); state.world = world.s;
      state.chats = {}; state.wander = []; state.board = []; state.lastResolved = null; state.notice = null; state.lastClockKey = null;
      if (m.coupons) state.coupons = {};
      for (const a of Object.values(state.accounts)) { a.solved = []; a.carry = null; a.arrests = null; a.jailUntil = 0; a.stunUntil = 0; a.mined = null; a.stoleAt = null; if (m.positions) { a.x = null; a.y = null; a.scene = 'ground'; a.room = null; } }
      for (const a of Object.values(state.accounts)) { a.hp = NUM.pvp.hp; a.frags = {}; a.side = null; a.notoriety = 0; a.arrestStack = 0; if (m.personal) { a.pcoin = 0; a.inv = MPRules.newInv(); INV_OK.add(a.inv); delete a.bag; delete a.tools; a.hats = {}; a.job = null; a.jobStage = 0; a.title = null; a.firsts = []; a.dex = {}; a.xp = 0; a.xpDay = null; } }
      if (m.personal) state.jobFirst = {};
      state.story = { frags: {} }; LOOT.clear(); trades.clear(); contracts.clear(); state.weather = null;
      state.terrLog = []; state.landDaily = {}; state.natNames = {}; OWN_SNAP = null; for (const a of Object.values(state.accounts)) { a.stats = {}; a.contrib = {}; a.daysSeen = {}; a.cday = null; delete a.fog; FOG_BUF.delete(a); a.chatBan = 0; } CHAT_LOG.length = 0; for (const o of online.values()) o.fogT = null; // 통계·기여도·영역 기록·지도 안개도 새로 (1일차부터)
      if (m.accounts) { for (const k of Object.keys(state.accounts)) delete state.accounts[k]; state.emails = {}; for (const r of Object.values(state.roster || {})) { r.token = null; r.code = null; r.lv = (r.lv | 0) + 1; } }
      dirty = true; await saveState();
      console.log(`[관리자] 초기화 (계정 ${m.accounts ? '삭제' : '유지'}, 쿠폰 ${m.coupons ? '삭제' : '유지'})`);
      for (const o of online.values()) { send(o.ws, { t: 'wiped', full: !!m.accounts }); setTimeout(() => o.ws.close(4001, 'reset'), 300); } // 모두 새로고침 (본 장면 기록도 지움)
      return { ok: true };
    }
  }
  return { ok: false, err: '모르는 명령: ' + m.op };
}

server.listen(PORT, () => console.log(`MP 2026 서버: http://localhost:${PORT}  (저장: ${store ? store.kind : '없음'})`));

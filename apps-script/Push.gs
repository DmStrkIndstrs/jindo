/**
 * 과제 문의 푸시 알림
 *
 * Inquiry.gs 와 같은 Apps Script 프로젝트에 'Push' 라는 파일로 함께 넣는다.
 * 과제 문의 메일을 받는 사람(팀장님과 관리자)이 알림 페이지(jindo/alert/)에서 폰을 등록하면 메일과 함께 푸시 알림도 간다.
 * '선생님' 탭이나 '관리자' 탭에 적힌 이메일로 보낸 인증번호를 맞게 적은 폰만 등록된다. 탭에서 이메일을 지우면 알림도 가지 않는다.
 * 등록한 폰은 '알림' 탭에 적힌다 (첫 등록 때 저절로 생긴다). 한 줄을 지우면 그 폰은 알림이 꺼진다.
 *
 * 따로 가입하는 발송 업체 없이 웹 푸시 표준(RFC 8291, 8292)대로 브라우저 회사의 알림 서버에 바로 보낸다. 요금은 없다.
 * 서명 열쇠는 처음 쓸 때 만들어 이 프로젝트의 스크립트 속성에만 둔다. 바꾸면 모든 폰을 다시 등록해야 한다.
 */
const ALERTS = '알림', ALERT_PAGE = 'https://dmstrkindstrs.github.io/jindo/alert/';
/** '알림' 탭의 칸 순서 */
const A_EMAIL = 0, A_ENDPOINT = 3, A_KEY = 4, A_AUTH = 5, A_COLS = 6;
const CODE_MINUTES = 10, CODE_TRIES = 5, CODES_PER_HOUR = 5, CODES_AT_ONCE = 30, PHONES = 5;
/** 브라우저 회사의 알림 서버. 이 밖의 주소로는 보내지 않는다 */
const PUSH_HOSTS = /^https:\/\/(fcm\.googleapis\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com)\/[\x21-\x7e]+$/;

/** 구글 로그인 없이 받는 요청. 홈 화면에 추가한 아이폰 앱에서는 구글 로그인이 막힐 수 있어 메일 인증번호로 확인한다 */
function pushAction(body) {
  const endpoint = String(body.endpoint || '');
  if (body.action === 'pushCode') return sendCode(plain(body.email));
  if (body.action === 'pushOn') return pushOn(plain(body.email), String(body.code || '').trim(), body);
  if (body.action === 'pushState') return { ok: true, on: !!phoneOf(endpoint) };
  if (body.action === 'pushTest') return pushTest(endpoint);
  if (body.action === 'pushOff') { dropPhones([endpoint]); return { ok: true }; }
  return { ok: false, error: '알 수 없는 요청입니다' };
}

/** 알림을 받을 수 있는 이메일. 과제 문의 메일을 받는 사람과 같다 */
function alertEmails() {
  return teacherRows().map(function (r) { return plain(r[1]); }).filter(Boolean).concat(admins());
}

/** 등록된 주소인지는 답으로 알려 주지 않는다. 아무나 선생님 이메일을 알아낼 수 있기 때문이다 */
function sendCode(email) {
  if (!/^[^\s@,;]{1,64}@[^\s@,;]{1,190}$/.test(email)) return { ok: false, error: '이메일 주소를 확인해 주세요' };
  if (alertEmails().indexOf(email) === -1) return { ok: true };
  const code = locked(function () {
    const cache = CacheService.getScriptCache(), mine = 'pn:' + email, all = 'pn';
    const sent = Number(cache.get(mine)) || 0, total = Number(cache.get(all)) || 0;
    if (sent >= CODES_PER_HOUR || total >= CODES_AT_ONCE) return '';
    cache.put(mine, String(sent + 1), 3600);
    cache.put(all, String(total + 1), 3600);
    const made = ('00000' + bytesToBig(randomBytes()) % BigInt(1000000)).slice(-6);
    cache.put('pc:' + email, JSON.stringify({ code: made, left: CODE_TRIES }), CODE_MINUTES * 60);
    return made;
  });
  if (!code) return { ok: false, error: '인증번호를 너무 많이 보냈습니다. 한 시간 뒤에 다시 해 주세요' };
  MailApp.sendEmail(email, '[과제 알림장] 인증번호 ' + code,
    '과제 문의 알림을 켜는 인증번호는 ' + code + ' 입니다.\n알림 페이지에 ' + CODE_MINUTES + '분 안에 적어 주세요.\n\n직접 요청하지 않으셨다면 이 메일은 무시하셔도 됩니다.');
  return { ok: true };
}

/** 맞으면 true. 한 번 맞힌 번호와 다섯 번 틀린 번호는 더 쓸 수 없다 */
function codeOk(email, code) {
  return locked(function () {
    const cache = CacheService.getScriptCache(), key = 'pc:' + email, kept = JSON.parse(cache.get(key) || 'null');
    if (!kept) return false;
    if (kept.code === code) { cache.remove(key); return true; }
    kept.left--;
    if (kept.left > 0) cache.put(key, JSON.stringify(kept), CODE_MINUTES * 60); else cache.remove(key);
    return false;
  });
}

function pushOn(email, code, body) {
  const endpoint = String(body.endpoint || ''), key = String(body.key || ''), auth = String(body.auth || '');
  const device = ['아이폰', '아이패드', '안드로이드', '컴퓨터'].indexOf(body.device) !== -1 ? body.device : '기기';
  if (endpoint.length > 1000 || !PUSH_HOSTS.test(endpoint) || !onCurve(fromB64(key)) || fromB64(auth).length !== 16) return { ok: false, error: '이 브라우저에서는 알림을 켤 수 없습니다' };
  if (!codeOk(email, code)) return { ok: false, error: '인증번호가 맞지 않거나 시간이 지났습니다' };
  if (alertEmails().indexOf(email) === -1) return { ok: false, error: '인증번호가 맞지 않거나 시간이 지났습니다' };
  const row = [email, device, now(), endpoint, key, auth];
  dropPhones([endpoint]);
  locked(function () { alertTab().appendRow(row.map(literal)); SpreadsheetApp.flush(); });
  // 한 사람이 다섯 대까지. 넘으면 먼저 등록한 것부터 지운다
  dropPhones(phones().filter(function (r) { return plain(r[A_EMAIL]) === email; }).slice(0, -PHONES).map(function (r) { return r[A_ENDPOINT]; }));
  return { ok: true, sent: testTo(row) };
}

/** 등록한 폰이 스스로 부르는 시험 알림. 한 폰에 한 시간 다섯 번까지 */
function pushTest(endpoint) {
  const row = phoneOf(endpoint);
  if (!row) return { ok: false, off: true, error: '등록되지 않은 폰입니다' };
  const cache = CacheService.getScriptCache(), key = 'pt:' + toB64(sha256(textBytes(endpoint))), sent = Number(cache.get(key)) || 0;
  if (sent >= 5) return { ok: false, error: '시험 알림을 너무 많이 보냈습니다. 한 시간 뒤에 다시 해 주세요' };
  cache.put(key, String(sent + 1), 3600);
  return { ok: true, sent: testTo(row) };
}

const testTo = function (row) {
  return pushTo([row], { title: '시험 알림입니다', body: '과제 문의가 오면 이렇게 알려 드립니다.', url: ALERT_PAGE }) === 1;
};

/** 편집기에서 직접 실행하면 등록된 모든 폰에 시험 알림을 한 번씩 보낸다 */
function testPushAll() {
  const rows = livePhones(alertEmails());
  console.log('등록된 폰 ' + rows.length + '대, 보낸 폰 ' + pushTo(rows, { title: '시험 알림입니다', body: '과제 문의가 오면 이렇게 알려 드립니다.', url: ALERT_PAGE }) + '대');
}

/** 이 이메일들로 등록한 폰에 보낸다. 받아들여진 수를 준다. 알림을 못 보내도 메일은 가야 하므로 오류를 밖으로 내지 않는다 */
function pushToEmails(emails, message) {
  try { return pushTo(livePhones(emails), message); } catch (err) { console.error(err); return 0; }
}

function pushTo(rows, message) {
  if (!rows.length) return 0;
  const keys = vapidKeys(), text = textBytes(JSON.stringify(message));
  const answers = UrlFetchApp.fetchAll(rows.map(function (r) { return pushRequest(r[A_ENDPOINT], r[A_KEY], r[A_AUTH], text, keys); }));
  const codes = answers.map(function (a) { return a.getResponseCode(); });
  codes.forEach(function (c, i) { if (c < 200 || c > 299) console.warn('알림 실패 ' + c + ' ' + answers[i].getContentText().slice(0, 200)); });
  // 404, 410 은 폰에서 알림을 껐거나 앱을 지웠다는 답이다
  const gone = rows.filter(function (r, i) { return codes[i] === 404 || codes[i] === 410; }).map(function (r) { return r[A_ENDPOINT]; });
  if (gone.length) dropPhones(gone);
  return codes.filter(function (c) { return c >= 200 && c <= 299; }).length;
}

/* '알림' 탭 */

function alertTab() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = book.getSheetByName(ALERTS);
  if (!sheet) {
    sheet = book.insertSheet(ALERTS, book.getNumSheets());
    sheet.appendRow(['이메일', '기기', '등록 시각', '알림 주소 (고치지 마세요)', '열쇠', '확인 값']);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function phones() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ALERTS), last = sheet ? sheet.getLastRow() : 0;
  return last < 2 ? [] : sheet.getRange(2, 1, last - 1, A_COLS).getDisplayValues();
}

const livePhones = function (emails) {
  return phones().filter(function (r) { return emails.indexOf(plain(r[A_EMAIL])) !== -1 && PUSH_HOSTS.test(r[A_ENDPOINT]); });
};

/** 그 알림 주소로 등록된 줄. 이메일이 탭에서 빠졌으면 등록되지 않은 것으로 본다 */
function phoneOf(endpoint) {
  return endpoint && livePhones(alertEmails()).filter(function (r) { return r[A_ENDPOINT] === endpoint; })[0] || null;
}

function dropPhones(endpoints) {
  if (!endpoints.length) return;
  locked(function () {
    const rows = phones();
    for (let i = rows.length - 1; i >= 0; i--) if (endpoints.indexOf(rows[i][A_ENDPOINT]) !== -1) alertTab().deleteRow(i + 2);
    SpreadsheetApp.flush();
  });
}

function locked(work) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try { return work(); } finally { lock.releaseLock(); }
}

/* 웹 푸시 표준. 바이트는 모두 0~255 배열로 다루고, 구글 함수에 넘길 때만 부호 있는 바이트로 바꾼다 */

/** 이 학원의 서명 열쇠 { secret, open }. 없으면 만든다. 공개 열쇠(open)만 밖으로 나간다 */
function vapidKeys() {
  const props = PropertiesService.getScriptProperties();
  let secret = props.getProperty('PUSH_SECRET');
  if (!secret) {
    secret = locked(function () {
      const other = props.getProperty('PUSH_SECRET'); // 그 사이 다른 요청이 만들었을 수 있다
      if (other) return other;
      const made = toB64(bigToBytes(randomScalar()));
      props.setProperty('PUSH_SECRET', made);
      return made;
    });
  }
  const d = bytesToBig(fromB64(secret));
  return { secret: d, open: publicBytes(d) };
}

function pushRequest(endpoint, key, auth, text, keys) {
  const token = [{ typ: 'JWT', alg: 'ES256' }, { aud: endpoint.match(/^https:\/\/[^\/]+/)[0], exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: ALERT_PAGE }]
    .map(function (part) { return toB64(textBytes(JSON.stringify(part))); }).join('.');
  return {
    url: endpoint, method: 'post', muteHttpExceptions: true, contentType: 'application/octet-stream',
    headers: { TTL: '86400', Urgency: 'high', 'Content-Encoding': 'aes128gcm', Authorization: 'vapid t=' + token + '.' + toB64(sign(textBytes(token), keys.secret)) + ', k=' + toB64(keys.open) },
    payload: signed(encrypt(text, fromB64(key), fromB64(auth), randomScalar(), randomBytes().slice(0, 16)))
  };
}

/** RFC 8291. 그 폰의 브라우저만 풀 수 있게 잠근다. 알림 서버를 운영하는 회사도 내용을 볼 수 없다 */
function encrypt(text, theirs, auth, secret, salt) {
  const mine = publicBytes(secret), shared = bigToBytes(multiply(secret, pointOf(theirs))[0]);
  const ikm = expand(hmac(auth, shared), textBytes('WebPush: info\0').concat(theirs, mine), 32), prk = hmac(salt, ikm);
  const key = expand(prk, textBytes('Content-Encoding: aes128gcm\0'), 16), nonce = expand(prk, textBytes('Content-Encoding: nonce\0'), 12);
  return salt.concat([0, 0, 16, 0, mine.length], mine, gcm(key, nonce, text.concat([2])));
}

const expand = function (key, info, size) { return hmac(key, info.concat([1])).slice(0, size); };
const signed = function (bytes) { return bytes.map(function (b) { return b > 127 ? b - 256 : b; }); };
const unsigned = function (bytes) { return Array.prototype.map.call(bytes, function (b) { return b & 255; }); };
const hmac = function (key, bytes) { return unsigned(Utilities.computeHmacSha256Signature(signed(bytes), signed(key))); };
const sha256 = function (bytes) { return unsigned(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, signed(bytes))); };
const textBytes = function (text) { return unsigned(Utilities.newBlob(text).getBytes()); };
const toB64 = function (bytes) { return Utilities.base64EncodeWebSafe(signed(bytes)).replace(/=+$/, ''); };
function fromB64(text) {
  if (!/^[\w-]{1,200}$/.test(text)) return [];
  try { return unsigned(Utilities.base64DecodeWebSafe(text + '==='.slice((text.length + 3) % 4))); } catch (err) { return []; }
}
/** Apps Script 편집기는 1n 같은 큰 수 표기를 저장하지 못해 이름을 붙여 쓴다 */
const B0 = BigInt(0), B1 = BigInt(1), B2 = BigInt(2), B3 = BigInt(3), B8 = BigInt(8), B255 = BigInt(255);
const bytesToBig = function (bytes) { return bytes.reduce(function (n, b) { return n << B8 | BigInt(b); }, B0); };
const bigToBytes = function (n) { const out = []; for (let i = 0; i < 32; i++) { out.unshift(Number(n & B255)); n >>= B8; } return out; };
/** Apps Script 에는 난수 함수가 따로 없어, 안전한 난수로 만드는 UUID 여러 개를 섞어 32바이트를 만든다 */
const randomBytes = function () { return sha256(textBytes([1, 2, 3, 4].map(function () { return Utilities.getUuid(); }).join())); };
const randomScalar = function () { return bytesToBig(randomBytes()) % (EC_N - B1) + B1; };

/* P-256 타원 곡선 */
const EC_P = BigInt('0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff'), EC_N = BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');
const EC_B = BigInt('0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b');
const EC_G = [BigInt('0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'), BigInt('0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5')];
const mod = function (a, m) { const r = a % m; return r < B0 ? r + m : r; };
function inverse(a, m) {
  let r = mod(a, m), old = m, s = B1, was = B0;
  while (r) { const q = old / r; [old, r] = [r, old - q * r]; [was, s] = [s, was - q * s]; }
  return mod(was, m);
}
/** 점 더하기. null 은 0 이다 */
function add(p, q) {
  if (!p) return q;
  if (!q) return p;
  if (p[0] === q[0] && p[1] !== q[1]) return null;
  const slope = p[0] === q[0] ? mod((B3 * p[0] * p[0] - B3) * inverse(B2 * p[1], EC_P), EC_P) : mod((q[1] - p[1]) * inverse(q[0] - p[0], EC_P), EC_P);
  const x = mod(slope * slope - p[0] - q[0], EC_P);
  return [x, mod(slope * (p[0] - x) - p[1], EC_P)];
}
function multiply(k, p) {
  let out = null;
  for (; k; k >>= B1) { if (k & B1) out = add(out, p); p = add(p, p); }
  return out;
}
const publicBytes = function (secret) { const p = multiply(secret, EC_G); return [4].concat(bigToBytes(p[0]), bigToBytes(p[1])); };
const pointOf = function (bytes) { return [bytesToBig(bytes.slice(1, 33)), bytesToBig(bytes.slice(33))]; };
function onCurve(bytes) {
  if (bytes.length !== 65 || bytes[0] !== 4) return false;
  const x = pointOf(bytes)[0], y = pointOf(bytes)[1];
  return x < EC_P && y < EC_P && mod(y * y - x * x * x + B3 * x - EC_B, EC_P) === B0;
}
function sign(bytes, secret) {
  const hash = bytesToBig(sha256(bytes));
  for (;;) {
    const k = randomScalar(), r = mod(multiply(k, EC_G)[0], EC_N), s = mod(inverse(k, EC_N) * (hash + r * secret), EC_N);
    if (r && s) return bigToBytes(r).concat(bigToBytes(s));
  }
}

/* AES-128-GCM */
function gcm(key, nonce, text) {
  const box = aes(key), h = bytesToBig16(box(new Array(16).fill(0))), out = [];
  const counter = function (n) { return box(nonce.concat([n >> 24 & 255, n >> 16 & 255, n >> 8 & 255, n & 255])); };
  for (let i = 0; i < text.length; i += 16) {
    const pad = counter(i / 16 + 2);
    text.slice(i, i + 16).forEach(function (b, j) { out.push(b ^ pad[j]); });
  }
  let tag = B0;
  const mix = function (block) {
    let v = h, x = tag ^ block;
    tag = B0;
    for (let i = BigInt(127); i >= B0; i--) { if (x >> i & B1) tag ^= v; v = v & B1 ? v >> B1 ^ BigInt(0xe1) << BigInt(120) : v >> B1; }
  };
  for (let i = 0; i < out.length; i += 16) mix(bytesToBig16(out.slice(i, i + 16)));
  mix(BigInt(out.length * 8));
  const last = counter(1), end = bigToBytes(tag).slice(16);
  return out.concat(end.map(function (b, i) { return b ^ last[i]; }));
}
const bytesToBig16 = function (bytes) { return bytesToBig(bytes.concat(new Array(16 - bytes.length).fill(0))); };

function aes(key) {
  const twice = function (b) { return (b << 1 ^ (b & 128 ? 27 : 0)) & 255; };
  // 바꿈표를 계산으로 만든다
  const box = [99];
  for (let p = 1, q = 1, first = true; first || p !== 1; first = false) {
    p ^= twice(p);
    q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 255; if (q & 128) q ^= 9;
    const turn = function (n) { return (q << n | q >> 8 - n) & 255; };
    box[p] = q ^ turn(1) ^ turn(2) ^ turn(3) ^ turn(4) ^ 99;
  }
  const w = key.slice();
  for (let i = 16, round = 1; i < 176; i += 4) {
    let t = w.slice(i - 4, i);
    if (i % 16 === 0) { t = [box[t[1]] ^ round, box[t[2]], box[t[3]], box[t[0]]]; round = twice(round); }
    for (let j = 0; j < 4; j++) w.push(w[i - 16 + j] ^ t[j]);
  }
  return function (block) {
    let s = block.map(function (b, i) { return b ^ w[i]; });
    for (let r = 1; r <= 10; r++) {
      s = s.map(function (b, i) { return box[s[(i + 4 * (i % 4)) % 16]]; });
      if (r < 10) for (let c = 0; c < 16; c += 4) {
        const a = s.slice(c, c + 4), all = a[0] ^ a[1] ^ a[2] ^ a[3];
        for (let j = 0; j < 4; j++) s[c + j] = a[j] ^ all ^ twice(a[j] ^ a[(j + 1) % 4]);
      }
      s = s.map(function (b, i) { return b ^ w[r * 16 + i]; });
    }
    return s;
  };
}

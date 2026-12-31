/**
 * 학부모 문의함
 *
 * '학부모 문의함 (삭제금지)' 시트에 붙은 스크립트다. 시트는 누구에게도 공유하지 않는다 (링크 공유도 끈다).
 * 글을 보내는 것은 구글 로그인을 한 사람만 할 수 있다. 모든 글을 읽고 답하는 것은 '관리자' 탭에 이메일이 적힌 사람만,
 * 그 밖의 사람은 자기 이메일로 보낸 글과 그 답변만 볼 수 있다. 답변은 시트의 '답변' 칸에 직접 적어도 된다.
 * 과제가 하나도 없는 반에서 '과제 문의하기'를 누르면 그 반 담당 선생님께 메일이 간다. '선생님' 탭의 A열에 진도표의 담당 글자(예: 강),
 * B열에 이메일을 적는다. 같은 글자를 중등과 고등에서 다른 분이 쓰면 '중등 강', '고등 강' 으로 나눠 적는다. 적히지 않은 담당은 관리자에게 간다.
 * 알림을 켠 폰에는 메일과 함께 푸시 알림도 간다 (같은 프로젝트의 Push.gs). 매일 아침 진도 미입력도 알린다 (Morning.gs).
 * 학원 공지도 여기에 둔다. 쓰고 고치고 지우는 것은 관리자만 할 수 있고, 읽는 것은 로그인하지 않은 사람도 할 수 있다.
 * '공지' 탭은 첫 공지를 올릴 때 저절로 생긴다.
 * 관리자와 선생님 이메일은 이 파일이 아니라 시트에만 적는다. 이 파일은 누구나 볼 수 있는 저장소에 있다.
 *
 * 배포: 시트 > 확장 프로그램 > Apps Script 에 이 내용과 Push.gs, Morning.gs 를 각각 붙여넣기 → 저장 → 배포 > 새 배포 > 웹 앱
 *       실행: 나 / 액세스 권한: 모든 사용자
 *       고친 뒤에는 배포 관리 > 연필 > 새 버전 (주소가 그대로 남는다)
 *
 * 아래 줄은 이 시트 하나에만 권한을 받게 하는 표시이므로 지우지 않는다.
 * @OnlyCurrentDoc
 */
const CLIENT_ID = '41955355879-m5rgdtkmqm0834rg5u274601pict7glc.apps.googleusercontent.com';
const POSTS = '문의', ADMINS = '관리자', TEACHERS = '선생님', NOTICES = '공지';
/** 담당 글자를 읽어 올 진도 시트. ParentView.gs 와 같은 시트다 */
const PROGRESS = {
  mid:  { name: '중등', id: '1lMg29yBF5H1npC0afxubHsfnjxdjA6jl_IBK39eLp6s' },
  high: { name: '고등', id: '1Mqldv3QQZ1c5CaR6n9onFKTE8iTbyuyHlgKEBAzsBqo' }
};
const ENTRY_PAGE = 'https://dmstrkindstrs.github.io/jeilaca/';
const ASK_AGAIN = 6 * 3600; // 같은 반은 여섯 시간에 한 번만 메일을 보낸다 (구글이 기억해 주는 가장 긴 시간)
const PAGE = 'https://dmstrkindstrs.github.io/jindo/#me';
const MAX_NAME = 20, MAX_TEXT = 1000, MAX_PER_HOUR = 10, LIST_ROWS = 200, OWN_ROWS = 30;
/** '문의' 탭의 칸 순서 */
const AT = 0, FROM = 1, TEXT = 2, EMAIL = 3, REPLY = 4, REPLY_AT = 5, ID = 6, COLS = 7;
/** '공지' 탭의 칸 순서. 아래쪽 줄이 나중에 올린 공지다 */
const N_TEXT = 0, N_UNTIL = 1, N_AT = 2, N_ID = 3, N_COLS = 4;

/** ?notices=1 이면 지금 보여 줄 공지를 누구에게나 준다. 그냥 열었을 때는 작동 여부만 알려 준다 */
function doGet(e) {
  if (e && e.parameter && e.parameter.notices) {
    try { return json({ ok: true, notices: publicNotices() }); }
    catch (err) { console.error(err); return json({ ok: false, error: '지금은 공지를 불러올 수 없습니다' }); }
  }
  if (e && e.parameter && e.parameter.pushKey) {
    try { return json({ ok: true, key: toB64(vapidKeys().open) }); }
    catch (err) { console.error(err); return json({ ok: false, error: '지금은 알림을 켤 수 없습니다' }); }
  }
  return json({ ok: true, message: '학부모 문의함 작동 중' });
}

function doPost(e) {
  let out;
  try {
    const body = JSON.parse(e.postData.contents);
    if (/^push/.test(body.action)) return json(pushAction(body)); // 선생님 폰 알림. 구글 로그인 대신 메일 인증번호로 확인한다
    const email = signedInEmail(String(body.token || ''));
    if (!email) out = { ok: false, login: true, error: '로그인이 필요합니다' };
    else if (body.action === 'send') out = send(email, body);
    else if (body.action === 'list') out = list(email);
    else if (body.action === 'homework') out = askHomework(email, String(body.c || ''));
    else if (body.action === 'reply') out = reply(email, body);
    else if (body.action === 'notice') out = saveNotice(email, body);
    else if (body.action === 'removeNotice') out = removeNotice(email, body);
    else out = { ok: false, error: '알 수 없는 요청입니다' };
  } catch (err) {
    console.error(err);
    out = { ok: false, error: '지금은 문의를 처리할 수 없습니다' }; // 내부 오류 내용은 밖으로 내보내지 않는다
  }
  return json(out);
}

function json(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}

/** 구글이 이 페이지 앞으로 발급한 로그인 증표가 맞으면 그 이메일을, 아니면 빈 값을 준다 */
function signedInEmail(token) {
  if (!token || token.length > 4000) return '';
  const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo', { method: 'post', payload: { id_token: token }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) return '';
  const info = JSON.parse(res.getContentText());
  const ok = info.aud === CLIENT_ID && /^(https:\/\/)?accounts\.google\.com$/.test(info.iss)
    && Number(info.exp) > Date.now() / 1000 && String(info.email_verified) === 'true';
  return ok ? plain(info.email) : '';
}

const plain = function (v) { return String(v || '').trim().toLowerCase(); };

function send(email, body) {
  const student = String(body.student || '').replace(/\s+/g, ' ').trim(), text = String(body.text || '').trim();
  if (!student || student.length > MAX_NAME || !/^[가-힣A-Za-z ,·]+$/.test(student)) return { ok: false, error: '학생 이름을 확인해 주세요' };
  if (!text || text.length > MAX_TEXT) return { ok: false, error: '문의 내용은 ' + MAX_TEXT + '자까지 쓸 수 있습니다' };

  if (tooMany(email)) return { ok: false, error: '문의를 너무 많이 보냈습니다. 한 시간 뒤에 다시 보내 주세요' };

  tab(POSTS).appendRow([now(), student + ' 학생 학부모', text, email, '', '', Utilities.getUuid()].map(literal));
  try { mailAdmins(); } catch (err) { console.error(err); } // 메일을 못 보내도 문의는 이미 저장되었다
  return { ok: true };
}

/** 한 사람이 한 시간에 보낼 수 있는 수를 넘었는지 보고, 넘지 않았으면 하나 센다 */
function tooMany(email) {
  const cache = CacheService.getScriptCache(), key = 'n:' + email, sent = Number(cache.get(key)) || 0;
  if (sent >= MAX_PER_HOUR) return true;
  cache.put(key, String(sent + 1), 3600);
  return false;
}

/** 과제가 없는 반의 담당 선생님께 알린다. 누가 물었는지는 메일에도 시트에도 남기지 않는다. id 는 'mid|학년|반' 꼴이다 */
function askHomework(email, id) {
  const parts = id.split('|'), sheet = PROGRESS.hasOwnProperty(parts[0]) ? PROGRESS[parts[0]] : null;
  if (!sheet || parts.length !== 3 || id.length > 100) return { ok: false, error: '반을 찾지 못했습니다' };
  if (tooMany(email)) return { ok: false, error: '문의를 너무 많이 보냈습니다. 한 시간 뒤에 다시 보내 주세요' };
  const cache = CacheService.getScriptCache(), key = 'h:' + Utilities.base64EncodeWebSafe(id, Utilities.Charset.UTF_8);
  if (cache.get(key)) return { ok: true }; // 조금 전에 다른 학부모님이 이미 알렸다
  const codes = classTeachers(progressRows(sheet.id), parts[1], parts[2]);
  if (!codes) return { ok: false, error: '반을 찾지 못했습니다' };
  const to = teacherMails(codes, sheet.name, teacherRows(), admins());
  if (!to.length) throw new Error('메일을 받을 사람이 없습니다');
  const name = parts[2].indexOf(parts[1]) === 0 ? parts[2] : parts[1] + ' ' + parts[2];
  const pushed = pushToEmails(to, { title: name + ' 과제 문의', body: '알림장에 과제가 없어 학부모님이 문의했습니다. 눌러서 과제를 입력해 주세요.', url: ENTRY_PAGE });
  try {
    MailApp.sendEmail(to.join(','), '[과제 알림장] ' + name + ' 과제 문의가 왔습니다',
      name + ' 반의 과제가 알림장에 하나도 없어 학부모님이 문의했습니다.\n아래 진도기록에서 과제를 입력하면 약 10분 안에 학부모님께 보입니다.\n\n' + ENTRY_PAGE);
  } catch (err) {
    if (!pushed) throw err; // 푸시 알림이라도 갔으면 전해진 것이다
    console.error(err);
  }
  cache.put(key, '1', ASK_AGAIN);
  return { ok: true };
}

function progressRows(id) {
  const res = UrlFetchApp.fetch('https://docs.google.com/spreadsheets/d/' + id + '/gviz/tq?tqx=out:csv&headers=0&sheet=' + encodeURIComponent('입력'));
  return Utilities.parseCsv(res.getContentText('UTF-8'));
}

/** 그 반이 마지막으로 나온 주차의 담당 글자들. 반이 없으면 null. 합쳐진 칸은 첫 줄에만 값이 있다 */
function classTeachers(rows, grade, cls) {
  let g = '', c = '', codes = null;
  rows.forEach(function (row, i) {
    if (!i) return;
    const r = row.map(function (v) { return String(v || '').trim(); });
    if (r[1]) g = r[1];
    if (r[2]) c = r[2];
    if (g !== grade || c !== cls) return;
    if (r[0] || r[1] || r[2] || !codes) codes = [];
    if (r[3] && codes.indexOf(r[3]) === -1) codes.push(r[3]);
  });
  return codes;
}

function teacherRows() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(TEACHERS), last = sheet ? sheet.getLastRow() : 0;
  return last < 2 ? [] : sheet.getRange(2, 1, last - 1, 2).getDisplayValues();
}

/** 담당 글자를 이메일로 바꾼다. 하나라도 이메일이 없으면 관리자도 함께 받는다 */
function teacherMails(codes, part, rows, fallback) {
  const book = {}, to = [];
  rows.forEach(function (r) { if (plain(r[1])) book[String(r[0]).replace(/\s/g, '')] = plain(r[1]); });
  const add = function (m) { if (to.indexOf(m) === -1) to.push(m); };
  codes.forEach(function (code) {
    const mail = book[part + code] || book[code];
    if (mail) add(mail); else fallback.forEach(add);
  });
  if (!to.length) fallback.forEach(add);
  return to;
}

/** 메일은 폰 알림 화면에도 뜨므로 학생 이름과 문의 내용은 넣지 않는다 */
function mailAdmins() {
  const to = admins();
  if (to.length) MailApp.sendEmail(to.join(','), '[과제 알림장] 새 문의가 왔습니다',
    '학부모님이 새 문의를 보냈습니다.\n아래 주소에서 관리자 계정으로 로그인하면 내용을 보고 답변할 수 있습니다.\n\n' + PAGE);
}

/** 편집기에서 직접 실행해 메일 권한을 허용하고, 알림 메일이 오는지 시험한다 */
function testMail() {
  mailAdmins();
}

const now = function () { return Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm'); };
/** 앞에 ' 를 붙여야 '=' 로 시작하는 글이 수식으로 실행되지 않고 글자 그대로 들어간다 */
const literal = function (v) { return v ? "'" + v : ''; };

function readPosts() {
  const sheet = tab(POSTS), last = sheet.getLastRow();
  return last < 2 ? [] : sheet.getRange(2, 1, last - 1, COLS).getDisplayValues();
}

/** 관리자에게는 모든 글을, 그 밖의 사람에게는 자기 글만 최신순으로 준다. 이메일과 번호는 관리자에게만 보낸다 */
function list(email) {
  const admin = isAdmin(email);
  const rows = readPosts().filter(function (r) { return r[TEXT] && (admin || plain(r[EMAIL]) === email); });
  const out = {
    ok: true, admin: admin,
    posts: rows.reverse().slice(0, admin ? LIST_ROWS : OWN_ROWS).map(function (r) {
      const post = { at: r[AT], from: r[FROM], text: r[TEXT], reply: r[REPLY], replyAt: r[REPLY_AT] };
      if (admin) { post.email = r[EMAIL]; post.id = r[ID]; }
      return post;
    })
  };
  if (admin) out.notices = readNotices();
  return out;
}

/** 답변을 적거나 고친다. 줄 번호는 시트에서 줄을 지우면 바뀌므로 글마다 붙인 번호로 찾는다 */
function reply(email, body) {
  if (!isAdmin(email)) return { ok: false, error: '관리자만 답변할 수 있습니다' };
  const id = String(body.id || ''), text = String(body.text || '').trim();
  if (!text || text.length > MAX_TEXT) return { ok: false, error: '답변은 ' + MAX_TEXT + '자까지 쓸 수 있습니다' };
  const at = id ? readPosts().findIndex(function (r) { return r[ID] === id; }) : -1;
  if (at < 0) return { ok: false, error: '문의를 찾지 못했습니다. 마이페이지를 다시 열어 주세요' };
  const when = now();
  tab(POSTS).getRange(at + 2, REPLY + 1, 1, 2).setValues([[text, when].map(literal)]);
  return { ok: true, replyAt: when };
}

/** 모든 공지를 최신순으로. 시트에서 날짜 모양이 바뀌었어도 2027-01-05 꼴로 맞춘다 */
function readNotices() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(NOTICES), last = sheet ? sheet.getLastRow() : 0;
  if (last < 2) return [];
  return sheet.getRange(2, 1, last - 1, N_COLS).getDisplayValues().map(function (r) {
    return { text: r[N_TEXT].trim(), until: dateOnly(r[N_UNTIL]), at: r[N_AT], id: r[N_ID] };
  }).filter(function (n) { return n.text; }).reverse();
}

function dateOnly(v) {
  const m = String(v || '').match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/);
  return m ? m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2) : '';
}

/** 기간이 지나지 않은 공지의 글과 날짜만. 열 때마다 시트를 읽지 않도록 10분 동안 기억하고, 공지를 고치면 바로 잊는다 */
function publicNotices() {
  const cache = CacheService.getScriptCache(), kept = cache.get(NOTICES), today = now().slice(0, 10);
  const all = kept ? JSON.parse(kept) : readNotices().map(function (n) { return { text: n.text, until: n.until }; });
  const live = all.filter(function (n) { return !n.until || n.until >= today; });
  if (!kept) {
    try { cache.put(NOTICES, JSON.stringify(live), 600); } catch (err) { console.error(err); } // 공지가 너무 길면 기억하지 않고 매번 읽는다
  }
  return live;
}

/** 번호가 있으면 그 공지를 고치고, 없으면 새로 올린다 */
function saveNotice(email, body) {
  if (!isAdmin(email)) return { ok: false, error: '관리자만 공지를 쓸 수 있습니다' };
  const id = String(body.id || ''), text = String(body.text || '').trim(), until = String(body.until || '');
  if (!text || text.length > MAX_TEXT) return { ok: false, error: '공지는 ' + MAX_TEXT + '자까지 쓸 수 있습니다' };
  if (until && !/^\d{4}-\d{2}-\d{2}$/.test(until)) return { ok: false, error: '날짜를 확인해 주세요' };
  return changeNotices(function () {
    if (!id) {
      noticeTab().appendRow([text, until, now(), Utilities.getUuid()].map(literal));
      return true;
    }
    const row = noticeRow(id);
    if (row) noticeTab().getRange(row, N_TEXT + 1, 1, 2).setValues([[text, until].map(literal)]);
    return row;
  });
}

function removeNotice(email, body) {
  if (!isAdmin(email)) return { ok: false, error: '관리자만 공지를 지울 수 있습니다' };
  return changeNotices(function () {
    const row = noticeRow(String(body.id || ''));
    if (row) noticeTab().deleteRow(row);
    return row;
  });
}

/** 두 사람이 한꺼번에 고쳐도 다른 줄을 건드리지 않도록 한 번에 하나씩 한다. 끝나면 바뀐 목록을 돌려준다 */
function changeNotices(change) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (!change()) return { ok: false, error: '공지를 찾지 못했습니다. 마이페이지를 다시 열어 주세요' };
    SpreadsheetApp.flush();
    CacheService.getScriptCache().remove(NOTICES);
    return { ok: true, notices: readNotices() };
  } finally { lock.releaseLock(); }
}

/** 그 번호의 공지가 있는 줄. 없으면 0 */
function noticeRow(id) {
  const sheet = noticeTab(), last = sheet.getLastRow();
  if (!id || last < 2) return 0;
  const at = sheet.getRange(2, N_ID + 1, last - 1, 1).getDisplayValues().findIndex(function (r) { return r[0] === id; });
  return at < 0 ? 0 : at + 2;
}

function noticeTab() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = book.getSheetByName(NOTICES);
  if (!sheet) {
    sheet = book.insertSheet(NOTICES, book.getNumSheets());
    sheet.appendRow(['공지 내용', '이 날까지 보이기', '올린 시각', '번호 (지우지 마세요)']);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function admins() {
  const sheet = tab(ADMINS), last = sheet.getLastRow();
  return last < 2 ? [] : sheet.getRange(2, 1, last - 1, 1).getDisplayValues().map(function (r) { return plain(r[0]); }).filter(Boolean);
}

function isAdmin(email) {
  return admins().indexOf(email) !== -1;
}

function tab(name) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet) throw new Error(name + ' 탭이 없습니다');
  return sheet;
}

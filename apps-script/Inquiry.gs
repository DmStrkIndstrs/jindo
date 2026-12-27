/**
 * 학부모 문의함
 *
 * '학부모 문의함 (삭제금지)' 시트에 붙은 스크립트다. 시트는 누구에게도 공유하지 않는다 (링크 공유도 끈다).
 * 글을 보내는 것은 구글 로그인을 한 사람만, 읽는 것은 '관리자' 탭에 이메일이 적힌 사람만 할 수 있다.
 * 관리자 이메일은 이 파일이 아니라 시트에만 적는다. 이 파일은 누구나 볼 수 있는 저장소에 있다.
 *
 * 배포: 시트 > 확장 프로그램 > Apps Script 에 이 내용을 붙여넣기 → 저장 → 배포 > 새 배포 > 웹 앱
 *       실행: 나 / 액세스 권한: 모든 사용자
 *       고친 뒤에는 배포 관리 > 연필 > 새 버전 (주소가 그대로 남는다)
 *
 * 아래 줄은 이 시트 하나에만 권한을 받게 하는 표시이므로 지우지 않는다.
 * @OnlyCurrentDoc
 */
const CLIENT_ID = '41955355879-m5rgdtkmqm0834rg5u274601pict7glc.apps.googleusercontent.com';
const POSTS = '문의', ADMINS = '관리자';
const MAX_NAME = 20, MAX_TEXT = 1000, MAX_PER_HOUR = 10, LIST_ROWS = 200;

/** 주소를 직접 열었을 때는 작동 여부만 알려 준다 */
function doGet() {
  return json({ ok: true, message: '학부모 문의함 작동 중' });
}

function doPost(e) {
  let out;
  try {
    const body = JSON.parse(e.postData.contents);
    const email = signedInEmail(String(body.token || ''));
    if (!email) out = { ok: false, login: true, error: '로그인이 필요합니다' };
    else if (body.action === 'send') out = send(email, body);
    else if (body.action === 'list') out = list(email);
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

  const cache = CacheService.getScriptCache(), key = 'n:' + email, sent = Number(cache.get(key)) || 0;
  if (sent >= MAX_PER_HOUR) return { ok: false, error: '문의를 너무 많이 보냈습니다. 한 시간 뒤에 다시 보내 주세요' };

  // 앞에 ' 를 붙여야 '=' 로 시작하는 글이 수식으로 실행되지 않고 글자 그대로 들어간다
  const now = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm');
  tab(POSTS).appendRow([now, student + ' 학생 학부모', text, email].map(function (v) { return "'" + v; }));
  cache.put(key, String(sent + 1), 3600);
  return { ok: true };
}

/** 관리자가 아니면 글이 있는지조차 알려 주지 않는다 */
function list(email) {
  if (!isAdmin(email)) return { ok: true, admin: false };
  const sheet = tab(POSTS), last = sheet.getLastRow(), first = Math.max(2, last - LIST_ROWS + 1);
  const rows = last < 2 ? [] : sheet.getRange(first, 1, last - first + 1, 4).getDisplayValues();
  return {
    ok: true, admin: true,
    posts: rows.filter(function (r) { return r[2]; }).reverse().map(function (r) { return { at: r[0], from: r[1], text: r[2], email: r[3] }; })
  };
}

function isAdmin(email) {
  const sheet = tab(ADMINS), last = sheet.getLastRow();
  if (last < 2) return false;
  return sheet.getRange(2, 1, last - 1, 1).getDisplayValues().some(function (r) { return plain(r[0]) === email; });
}

function tab(name) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet) throw new Error(name + ' 탭이 없습니다');
  return sheet;
}

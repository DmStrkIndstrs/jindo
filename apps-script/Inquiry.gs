/**
 * 학부모 문의함
 *
 * '학부모 문의함 (삭제금지)' 시트에 붙은 스크립트다. 시트는 누구에게도 공유하지 않는다 (링크 공유도 끈다).
 * 글을 보내는 것은 구글 로그인을 한 사람만 할 수 있다. 모든 글을 읽고 답하는 것은 '관리자' 탭에 이메일이 적힌 사람만,
 * 그 밖의 사람은 자기 이메일로 보낸 글과 그 답변만 볼 수 있다. 답변은 시트의 '답변' 칸에 직접 적어도 된다.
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
const PAGE = 'https://dmstrkindstrs.github.io/jindo/#me';
const MAX_NAME = 20, MAX_TEXT = 1000, MAX_PER_HOUR = 10, LIST_ROWS = 200, OWN_ROWS = 30;
/** '문의' 탭의 칸 순서 */
const AT = 0, FROM = 1, TEXT = 2, EMAIL = 3, REPLY = 4, REPLY_AT = 5, ID = 6, COLS = 7;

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
    else if (body.action === 'reply') out = reply(email, body);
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

  tab(POSTS).appendRow([now(), student + ' 학생 학부모', text, email, '', '', Utilities.getUuid()].map(literal));
  cache.put(key, String(sent + 1), 3600);
  try { mailAdmins(); } catch (err) { console.error(err); } // 메일을 못 보내도 문의는 이미 저장되었다
  return { ok: true };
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
  return {
    ok: true, admin: admin,
    posts: rows.reverse().slice(0, admin ? LIST_ROWS : OWN_ROWS).map(function (r) {
      const post = { at: r[AT], from: r[FROM], text: r[TEXT], reply: r[REPLY], replyAt: r[REPLY_AT] };
      if (admin) { post.email = r[EMAIL]; post.id = r[ID]; }
      return post;
    })
  };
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

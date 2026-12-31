/**
 * 매일 아침 진도 미입력 알림
 *
 * Inquiry.gs, Push.gs 와 같은 Apps Script 프로젝트에 'Morning' 이라는 파일로 함께 넣는다.
 * 매일 아침 9시에 어제까지의 수업 가운데 비어 있는 기록을 찾아 담당 과목의 팀장님 폰으로 알린다. 빠진 것이 없으면 보내지 않는다.
 * 받는 사람은 과제 문의와 같다 ('선생님' 탭에 담당 글자의 이메일이 없거나 담당이 비어 있으면 관리자).
 *
 * 켜는 방법: 트리거 > 트리거 추가 > 함수 morningCheck / 시간 기반 / 분 단위 타이머 / 5분마다.
 * 구글의 하루 한 번 타이머는 시각이 한 시간 안에서 흔들리므로, 5분마다 깨워 9시인지 보고 하루 한 번만 보낸다.
 * 프로젝트의 시간대는 서울이어야 한다. 읽다가 실패하면 9시 30분 전까지 5분마다 다시 한다.
 */
const MISSING_PAGE = 'https://dmstrkindstrs.github.io/jeilaca/?tab=missing';

function morningCheck() {
  const time = Utilities.formatDate(new Date(), 'Asia/Seoul', 'HH:mm');
  if (time < '09:00' || time >= '09:30') return;
  const props = PropertiesService.getScriptProperties(), today = now().slice(0, 10);
  if (props.getProperty('MORNING_DONE') === today) return;
  const messages = morningMessages();
  props.setProperty('MORNING_DONE', today); // 보내다 멈춰도 같은 알림이 두 번 가지 않게 먼저 적는다
  messages.forEach(function (m) { pushToEmails([m.email], m.message); });
}

/** 편집기에서 직접 실행하면 보내지 않고, 지금 보낸다면 어떤 알림이 될지만 실행 로그에 보여 준다. 이메일은 적지 않는다 */
function previewMorning() {
  morningMessages().forEach(function (m, i) { console.log((i + 1) + '번째 분 (등록한 폰 ' + livePhones([m.email]).length + '대): ' + m.message.title + ' / ' + m.message.body); });
}

/** 받는 사람마다 [{ email, message }] */
function morningMessages() {
  const teachers = teacherRows(), fallback = admins(), byEmail = {};
  findAllMissing().forEach(function (r) {
    const code = /[\p{L}\p{N}]/u.test(r.teacher || '') ? r.teacher : ''; // '-' 처럼 자리만 채운 담당은 미정으로 본다
    teacherMails(code ? [code] : [], PROGRESS[r.target].name, teachers, fallback).forEach(function (email) {
      const counts = byEmail[email] || (byEmail[email] = {}), name = code || '담당 미정';
      counts[name] = (counts[name] || 0) + 1;
    });
  });
  return Object.keys(byEmail).map(function (email) {
    const counts = byEmail[email], names = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] || a.localeCompare(b, 'ko'); });
    const all = names.reduce(function (n, name) { return n + counts[name]; }, 0), shown = names.slice(0, 8);
    return { email: email, message: {
      title: '진도·과제 미입력 ' + all + '건',
      body: shown.map(function (name) { return name + ' ' + counts[name] + '건'; }).join(', ') + (names.length > shown.length ? ' 외 ' + (names.length - shown.length) + '명' : '') + '\n어제까지의 수업 기준입니다. 눌러서 확인해 주세요.',
      url: MISSING_PAGE
    } };
  });
}

/** 진도기록의 '미기록 현황' 과 같은 목록 */
function findAllMissing() {
  if (new Date().getHours() !== Number(Utilities.formatDate(new Date(), 'Asia/Seoul', 'H'))) throw new Error('프로젝트 시간대가 서울이 아닙니다');
  loadMonitor();
  return ['mid', 'high'].flatMap(function (target) {
    return findMissing(parseProgressRows(sheetRows(PROGRESS[target].id, PROGRESS_GIDS[target])), target).results;
  });
}

function sheetRows(id, gid) {
  const res = UrlFetchApp.fetch('https://docs.google.com/spreadsheets/d/' + id + '/export?format=csv&gid=' + gid + '&t=' + Date.now());
  const text = res.getContentText('UTF-8');
  if (/^\s*</.test(text)) throw new Error('시트를 읽지 못했습니다: ' + gid); // 권한이 없으면 표 대신 로그인 화면이 온다
  return Utilities.parseCsv(text);
}

/** 모니터 시트를 못 읽으면 진도기록과 같이 시간표로 직접 계산한다. 시간표와 휴일까지 못 읽으면 틀린 알림을 보내지 않고 멈춘다 */
function loadMonitor() {
  try { MONITOR_ROWS = parseMonitor(sheetRows(MONITOR_SHEET.sheetId, MONITOR_SHEET.gid)); return; }
  catch (err) { MONITOR_ROWS = null; console.warn('모니터 대신 시간표로 직접 계산합니다: ' + err); }
  HOLIDAYS = parseHolidays(sheetRows(MONITOR_SHEET.sheetId, MONITOR_SHEET.flowGid));
  ['mid', 'high'].forEach(function (target) {
    SHEET_TT[target] = {};
    sheetRows(PROGRESS[target].id, SHEET_TIMETABLES[target]).slice(1).forEach(function (r) { // 학년 | 반 | 담당 | 과목 | 월~일(O)
      const days = DAY_NAMES.filter(function (d, i) { return (r[4 + i] || '').trim(); });
      if (days.length) SHEET_TT[target][lessonKey(r[0], r[1], r[2], r[3])] = days;
    });
  });
}

/** 진도기록과 달리, '시간표' 탭에 없는 반을 홈페이지에 적어 둔 옛 시간표에서 한 번 더 찾지는 않는다 */
function timetableDays(target, grade, className, entry) {
  return SHEET_TT[target][lessonKey(grade, className, entry.teacher, entry.subject)] || null;
}

/* ── 아래는 진도기록(jeilaca/index.html)의 '미기록 현황' 계산을 글자 그대로 옮긴 것이다.
   두 곳의 숫자가 어긋나지 않도록, 그쪽 기준을 고치면 여기에도 똑같이 옮긴다. ── */
const PROGRESS_GIDS = { mid: '836088315', high: '71261527' };

const DAY_NAMES = ['월', '화', '수', '목', '금', '토', '일'];

const DAY_COL_START = 6; // column index of '월' in the sheet

function parseProgressRows(rows) {
    // weeks: ordered object { weekLabel: { grades: { gradeLabel: { classLabel: [subjectEntry, ...] } } } }
    const weeks = {};
    let curWeek = '', curGrade = '', curClass = '';
    let currentEntry = null;

    for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        if (!r || r.every(c => !c || !c.trim())) continue;

        const rawWeek = (r[0] || '').trim();
        const rawGrade = (r[1] || '').trim();
        const rawClass = (r[2] || '').trim();
        const rawTeacher = (r[3] || '').trim();
        const rawSubject = (r[4] || '').trim();
        const rowType = (r[5] || '').trim();
        if (!rowType) continue;

        if (rawWeek) curWeek = rawWeek;
        if (rawGrade) curGrade = rawGrade;
        if (rawClass) curClass = rawClass;

        if (!curWeek || !curGrade || !curClass) continue;

        if (!weeks[curWeek]) weeks[curWeek] = {};
        if (!weeks[curWeek][curGrade]) weeks[curWeek][curGrade] = {};
        if (!weeks[curWeek][curGrade][curClass]) weeks[curWeek][curGrade][curClass] = [];
        const classArr = weeks[curWeek][curGrade][curClass];

        if (rawTeacher || rawSubject) {
            currentEntry = { teacher: rawTeacher, subject: rawSubject, data: {} };
            classArr.push(currentEntry);
        }
        if (!currentEntry) continue;

        if (!currentEntry.data[rowType]) currentEntry.data[rowType] = {};
        for (let d = 0; d < DAY_NAMES.length; d++) {
            const val = (r[DAY_COL_START + d] || '').trim();
            if (val) currentEntry.data[rowType][DAY_NAMES[d]] = val;
        }
    }
    return weeks;
}

const ROW_TYPE_LABEL = { '진도': '진도', '과제': '과제', 'eps': 'EPS' };

const WEEK_LOOKAHEAD_MONTHS = 3;

function parseWeekRange(label) {
    const m = label.match(/(\d+)\s*\/\s*(\d+)\s*[~\-]\s*(\d+)\s*\/\s*(\d+)/);
    if (!m) return null;
    const startMonth = parseInt(m[1], 10), startDay = parseInt(m[2], 10);
    const endMonth = parseInt(m[3], 10), endDay = parseInt(m[4], 10);
    // 라벨에 연도가 없으므로 오늘과 가장 가까운 해를 고른다.
    // 시트에는 지난 주차가 쌓이고 앞날 주차는 몇 주치만 있으므로, 석 달 안에 시작하는 주차만 다가올 주차로 보고
    // 그 밖에는 가장 최근에 지나간 해로 본다. (1월에 본 '11/9~11/15'는 작년, 12월 말에 본 '1/4~1/10'은 내년)
    const now = new Date();
    const latestStart = new Date(now.getFullYear(), now.getMonth() + WEEK_LOOKAHEAD_MONTHS, now.getDate(), 23, 59, 59);
    const crossesYear = endMonth < startMonth; // e.g. 12/28~1/3
    let year = now.getFullYear() + 1;
    while (year > now.getFullYear() - 1 && new Date(year, startMonth - 1, startDay) > latestStart) year--;
    const start = new Date(year, startMonth - 1, startDay, 0, 0, 0);
    const end = new Date(crossesYear ? year + 1 : year, endMonth - 1, endDay, 23, 59, 59);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) return null;
    return { start, end };
}

function findCurrentWeek(weeks) {
    const now = new Date();
    return Object.keys(weeks).find(w => {
        const r = parseWeekRange(w);
        return r && r.start <= now && now <= r.end;
    }) || null;
}

function weeksToCheck(weeks) {
    const current = findCurrentWeek(weeks);
    if (!current) return [];
    const { start } = parseWeekRange(current);
    const lastWeekDay = new Date(start.getFullYear(), start.getMonth(), start.getDate() - 7);
    const last = Object.keys(weeks).find(w => {
        const r = parseWeekRange(w);
        return r && r.start <= lastWeekDay && lastWeekDay <= r.end;
    });
    return last ? [last, current] : [current];
}

function dateOfDay(week, day) {
    const { start } = parseWeekRange(week);
    return new Date(start.getFullYear(), start.getMonth(), start.getDate() + DAY_NAMES.indexOf(day));
}

const isBeforeToday = (date) => date < new Date(new Date().setHours(0, 0, 0, 0));

const dayWithDate = (week, day) => { const d = dateOfDay(week, day); return `${d.getMonth() + 1}/${d.getDate()}(${day})`; };

const normKey = s => String(s || '').replace(/\s+/g, '').toLowerCase();

const dayHistoryKey = (grade, className, entry) =>
    [normKey(grade), normKey(className), entry.teacher, normKey(entry.subject)].join('|');

function buildDayHistory(weeks, currentWeek) {
    const labels = Object.keys(weeks);
    const history = {};
    labels.slice(0, labels.indexOf(currentWeek)).forEach(week => {
        const grades = weeks[week];
        Object.keys(grades).forEach(grade => Object.keys(grades[grade]).forEach(className => {
            grades[grade][className].forEach(entry => {
                const used = DAY_NAMES.filter(d => Object.values(entry.data).some(row => row[d]));
                if (!used.length) return; // 기록을 아예 안 한 주는 근거가 못 된다
                const key = dayHistoryKey(grade, className, entry);
                (history[key] || (history[key] = [])).push(used);
            });
        }));
    });
    return history;
}

function usualDaysFromHistory(recordedWeeks) {
    if (!recordedWeeks || !recordedWeeks.length) return null;
    const recent = recordedWeeks.slice(-3);
    const need = recent.length >= 2 ? 2 : 1;
    const days = DAY_NAMES.filter(d => recent.filter(used => used.includes(d)).length >= need);
    return days.length ? days : null;
}

const UNKNOWN_DAYS_FLAG_FROM = 6;

function computeMissing(weeks, target) {
    const checked = weeksToCheck(weeks);
    return { weeks: checked, results: checked.flatMap(week => computeWeekMissing(weeks, week, target)) };
}

function computeWeekMissing(weeks, week, target) {
    const todayIdx = (new Date().getDay() + 6) % 7; // 0=월 ... 6=일
    const isCurrentWeek = week === findCurrentWeek(weeks);
    // 오늘 수업은 아직 안 끝났을 수 있어 내일부터 확인하고, 휴일은 뺀다
    const isPast = d => { const date = dateOfDay(week, d); return isBeforeToday(date) && !HOLIDAYS.has(dateKey(date)); };
    const history = buildDayHistory(weeks, week);

    const results = [];
    const grades = weeks[week];
    Object.keys(grades).forEach(grade => {
        Object.keys(grades[grade]).forEach(className => {
            grades[grade][className].forEach(entry => {
                const rowTypes = Object.keys(entry.data);
                if (!rowTypes.length) return;
                const usedDays = DAY_NAMES.filter(d => rowTypes.some(t => entry.data[t][d]));

                const ttDays = timetableDays(target, grade, className, entry);
                const classDays = ttDays || usualDaysFromHistory(history[dayHistoryKey(grade, className, entry)]);

                const gapTexts = [];
                const cells = [];
                const missedDays = (classDays || []).filter(d => isPast(d) && !usedDays.includes(d));
                if (missedDays.length) {
                    gapTexts.push(`${missedDays.map(d => dayWithDate(week, d)).join('·')} 기록 없음`);
                    missedDays.forEach(d => cells.push({ day: d }));
                }
                usedDays.filter(isPast).forEach(d => {
                    rowTypes.forEach(t => {
                        if (!entry.data[t][d]) { gapTexts.push(`${dayWithDate(week, d)} ${ROW_TYPE_LABEL[t] || t} 누락`); cells.push({ day: d, rowType: t }); }
                    });
                });
                if (isCurrentWeek && !classDays && !usedDays.length && todayIdx >= UNKNOWN_DAYS_FLAG_FROM) {
                    gapTexts.push('이번 주 기록이 아직 하나도 없습니다');
                }
                if (!gapTexts.length) return;

                results.push({
                    target, week, grade, className, teacher: entry.teacher, subject: entry.subject,
                    severity: usedDays.length ? 'partial' : 'none',
                    detail: gapTexts.join(', '),
                    daysHint: classDays ? `수업일 ${classDays.join('·')} (${ttDays ? '시간표' : '최근 기록'} 기준)` : '수업 요일 정보 없음',
                    cells
                });
            });
        });
    });

    return results;
}

const MONITOR_SHEET = { sheetId: '12jR_6ywz3OSxG53txtbq9iFg9ovETYhvud_F5lwX10E', gid: '2122043085', flowGid: '1247687066' }; // flowGid: 휴일 목록이 있는 '진도흐름' 탭

const SHEET_TIMETABLES = { mid: '1595351987', high: '88231015' }; // 중등·고등 기록표 안의 '시간표' 탭

let MONITOR_ROWS = null;   // [{ target, grade, className, teacher, subject, rowType, gaps: ['12/24(목)'] }] · null 이면 직접 계산

let HOLIDAYS = new Set();  // 'YYYY-M-D' · 직접 계산할 때 뺄 휴일 (모니터는 스스로 뺀다)

let SHEET_TT = { mid: null, high: null }; // 수업 key -> [요일]

const dateKey = (d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

const lessonKey = (grade, className, teacher, subject) => [grade, className, teacher, subject].map(normKey).join('|');

function parseMonitor(rows) {
    const setting = label => {
        for (const r of rows) {
            const i = r.findIndex(c => c.trim() === label);
            if (i !== -1) return (r[i + 1] || '').trim();
        }
        return '';
    };
    const headAt = rows.findIndex(r => ['담당', '구분', '학년', '반', '과목', '항목', '빠진 날짜'].every(n => r.some(c => c.trim() === n)));
    if (headAt === -1) throw new Error('모니터 시트의 표 모양이 달라졌습니다');
    if (!setting('주차').startsWith('자동 (지난주') || !setting('요일').startsWith('자동 (어제까지')) throw new Error('모니터 시트가 다른 주차나 요일로 설정되어 있습니다');

    const head = rows[headAt].map(c => c.trim());
    const col = name => head.indexOf(name);
    const out = [];
    rows.slice(headAt + 1).forEach(r => {
        const cell = name => (r[col(name)] || '').trim();
        if (/^#|^loading/i.test(cell('담당')) || /^#|^loading/i.test(cell('구분'))) throw new Error('모니터 시트가 아직 계산 중입니다');
        const target = { '중등': 'mid', '고등': 'high' }[cell('구분')];
        if (!target) return;
        out.push({ target, grade: cell('학년'), className: cell('반'), teacher: cell('담당'), subject: cell('과목'),
            rowType: cell('항목'), gaps: cell('빠진 날짜').match(/\d+\/\d+\([월화수목금토일]\)/g) || [] });
    });
    return out;
}

function parseHolidays(rows) {
    const holidays = new Set();
    const col = (rows[0] || []).findIndex(c => c.trim().startsWith('휴일'));
    if (col === -1) throw new Error('모니터 시트에서 휴일 목록을 찾지 못했습니다');
    rows.slice(1).forEach(r => {
        const m = (r[col] || '').match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/);
        if (m) holidays.add(`${+m[1]}-${+m[2]}-${+m[3]}`);
    });
    return holidays;
}

function monitorMissing(weeks, target) {
    const checked = weeksToCheck(weeks);
    return { weeks: checked, results: checked.flatMap(week => monitorWeekMissing(weeks, week, target)) };
}

function monitorWeekMissing(weeks, week, target) {
    const lessons = {}; // key -> { grade, className, entry }
    Object.entries(weeks[week]).forEach(([grade, classes]) => Object.entries(classes).forEach(([className, entries]) =>
        entries.forEach(entry => { lessons[lessonKey(grade, className, entry.teacher, entry.subject)] = { grade, className, entry }; })));

    const groups = {};
    MONITOR_ROWS.filter(m => m.target === target).forEach(m => {
        const key = lessonKey(m.grade, m.className, m.teacher, m.subject);
        const lesson = lessons[key];
        const data = lesson ? lesson.entry.data : {};
        const rowType = Object.keys(data).find(t => normKey(t) === normKey(m.rowType)) || m.rowType;
        const days = DAY_NAMES.filter(d => m.gaps.includes(dayWithDate(week, d)) && isBeforeToday(dateOfDay(week, d)) && !(data[rowType] && data[rowType][d]));
        if (!days.length) return;
        const g = groups[key] || (groups[key] = { m, lesson, cells: [] });
        days.forEach(day => g.cells.push({ day, rowType }));
    });

    return Object.values(groups).map(({ m, lesson, cells }) => {
        const data = lesson ? lesson.entry.data : {};
        const rowTypes = Object.keys(data);
        const missingTypes = d => cells.filter(c => c.day === d).map(c => c.rowType);
        const days = DAY_NAMES.filter(d => missingTypes(d).length);
        const wholeDays = days.filter(d => rowTypes.length && rowTypes.every(t => missingTypes(d).includes(t)));
        const texts = wholeDays.length ? [`${wholeDays.map(d => dayWithDate(week, d)).join('·')} 기록 없음`] : [];
        days.filter(d => !wholeDays.includes(d)).forEach(d => missingTypes(d).forEach(t => texts.push(`${dayWithDate(week, d)} ${ROW_TYPE_LABEL[t] || t} 누락`)));
        const recorded = rowTypes.some(t => DAY_NAMES.some(d => data[t][d]));
        return {
            target, week, grade: lesson ? lesson.grade : m.grade, className: lesson ? lesson.className : m.className,
            teacher: m.teacher, subject: lesson ? lesson.entry.subject : m.subject,
            severity: recorded ? 'partial' : 'none', detail: texts.join(', '), daysHint: '', cells
        };
    });
}

function findMissing(weeks, target) {
    return MONITOR_ROWS ? monitorMissing(weeks, target) : computeMissing(weeks, target);
}

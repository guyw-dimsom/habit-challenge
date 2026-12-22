/**
 * 아주 작은 습관의 힘 챌린지 - 서버 (Google Apps Script + 구글 시트)
 * 설치·운영 방법은 SETUP.md를 본다. 동작 기준은 js/store.js의 모의 저장과 같다.
 *
 * 스크립트 속성: JOIN_CODE(참여 코드, 직접 입력), TOKEN_SECRET(setup이 자동 생성)
 * 비밀값은 이 파일에 적지 않는다.
 */

/* js/config.js와 같은 값을 유지한다. 날짜 판정의 최종 기준은 이 파일이다. */
var SETTINGS = {
  DECLARATION_DEADLINE: '2026-12-25',
  START_DATE: '2026-12-26',
  DAYS: 21,
  BACKFILL_DAYS: 1,
  NICKNAME_MAX: 12,
  DECLARATION_MAX: 100,
  BONUS_MAX: 50
};

var TIME_ZONE = 'Asia/Seoul';
var LOCK_WAIT_MS = 10000;
var PIN_LOCK_MS = 10 * 60 * 1000;
var PIN_MAX_FAIL = 5;
/* 사용자 입력 앞에 붙여 저장하는 보이지 않는 문자. 수식·숫자·날짜로 바뀌는 것을 막는다. */
var TEXT_MARK = '\u200B';

var SHEETS = {
  members: {
    headers: ['id', 'nickname', 'pinSalt', 'pinHash', 'declaration', 'bonusHabit', 'joinDate', 'failCount', 'lockUntil', 'updatedAt'],
    textColumns: ['id', 'nickname', 'pinSalt', 'pinHash', 'declaration', 'bonusHabit', 'joinDate', 'updatedAt']
  },
  checks: {
    headers: ['memberId', 'date', 'required', 'bonus', 'updatedAt'],
    textColumns: ['memberId', 'date', 'updatedAt']
  }
};

/* ================= 웹 요청 ================= */

var ACTIONS = {
  register: { run: registerAction, write: true },
  login: { run: loginAction, write: true },
  saveProfile: { run: saveProfileAction, write: true },
  setCheck: { run: setCheckAction, write: true },
  getBoard: { run: getBoardAction, write: false }
};

function doPost(e) {
  try {
    var params;
    try {
      params = JSON.parse(e.postData.contents);
    } catch (parseError) {
      throw apiError('BAD_REQUEST');
    }
    if (!params || !Object.prototype.hasOwnProperty.call(ACTIONS, params.action)) throw apiError('BAD_REQUEST');

    var action = ACTIONS[params.action];
    var data = action.write
      ? withLock(function () { return runAction(action, params); })
      : runAction(action, params);
    return json({ ok: true, data: data });
  } catch (error) {
    if (!error.apiCode) console.error(error && error.stack ? error.stack : error);
    var body = { code: error.apiCode || 'SERVER_ERROR' };
    if (error.apiMessage) body.message = error.apiMessage;
    return json({ ok: false, error: body });
  }
}

/* 배포 확인용: 웹 앱 URL을 브라우저로 열면 오늘 날짜가 보인다. 기록은 내보내지 않는다. */
function doGet() {
  return json({ ok: true, data: { today: todayKST() } });
}

function runAction(action, params) {
  var day = todayKST(); // 잠금을 얻은 뒤의 날짜를 쓴다
  var data = action.run(params, day);
  data.today = day;
  return data;
}

function withLock(task) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(LOCK_WAIT_MS)) throw apiError('BUSY');
  try {
    return task();
  } finally {
    // 오류로 끝나도(PIN 실패 횟수 등) 잠금을 풀기 전에 시트에 반영한다
    try {
      SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
    }
  }
}

function json(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}

function apiError(code, message) {
  var error = new Error(code);
  error.apiCode = code;
  error.apiMessage = message;
  return error;
}

/* ================= 기능 ================= */

function registerAction(p, day) {
  checkCode(p.code);
  if (day > endDate()) throw apiError('CHALLENGE_ENDED');
  var nickname = cleanText(p.nickname, SETTINGS.NICKNAME_MAX);
  var pin = cleanPin(p.pin);
  var declaration = cleanText(p.declaration, SETTINGS.DECLARATION_MAX);
  var bonusHabit = cleanText(p.bonusHabit, SETTINGS.BONUS_MAX);

  var table = readTable('members');
  var members = toMembers(table);
  if (findByName(members, nickname)) throw apiError('NICKNAME_TAKEN');

  var salt = 's' + randomHex();
  var member = {
    id: 'm' + randomHex().slice(0, 16),
    nickname: nickname,
    pinSalt: salt,
    pinHash: hashPin(salt, pin),
    declaration: declaration,
    bonusHabit: bonusHabit,
    joinDate: day,
    failCount: 0,
    lockUntil: 0
  };
  writeMember(table.sheet, table.lastRow + 1, member);
  return { token: tokenOf(member), me: publicMember(member, {}) };
}

function loginAction(p) {
  checkCode(p.code);
  var nickname = cleanText(p.nickname, SETTINGS.NICKNAME_MAX);
  var pin = cleanPin(p.pin);

  var table = readTable('members');
  var member = findByName(toMembers(table), nickname);
  if (!member) throw apiError('LOGIN_FAILED');
  if (member.lockUntil > Date.now()) throw apiError('LOCKED');

  // PIN 칸이 비어 있으면 어떤 PIN도 맞지 않는다 (진행자가 setTempPin으로 지정)
  if (!member.pinHash || hashPin(member.pinSalt, pin) !== member.pinHash) {
    member.failCount++;
    var locked = member.failCount >= PIN_MAX_FAIL;
    if (locked) {
      member.failCount = 0;
      member.lockUntil = Date.now() + PIN_LOCK_MS;
    }
    writeMember(table.sheet, member.row, member);
    throw apiError(locked ? 'LOCKED' : 'LOGIN_FAILED');
  }
  member.failCount = 0;
  member.lockUntil = 0;
  writeMember(table.sheet, member.row, member);
  return { token: tokenOf(member), me: publicMember(member, checksByMember()[member.id]) };
}

function saveProfileAction(p, day) {
  var table = readTable('members');
  var member = authenticate(toMembers(table), p.token);
  if (day > SETTINGS.DECLARATION_DEADLINE) throw apiError('PROFILE_LOCKED');
  var declaration = cleanText(p.declaration, SETTINGS.DECLARATION_MAX);
  var bonusHabit = cleanText(p.bonusHabit, SETTINGS.BONUS_MAX);
  member.declaration = declaration;
  member.bonusHabit = bonusHabit;
  writeMember(table.sheet, member.row, member);
  return { me: publicMember(member, checksByMember()[member.id]) };
}

function setCheckAction(p, day) {
  var member = authenticate(toMembers(readTable('members')), p.token);
  if (p.type !== 'required' && p.type !== 'bonus') throw apiError('BAD_REQUEST');
  if (p.value !== 0 && p.value !== 1) throw apiError('BAD_REQUEST');
  if (editableDates(member.joinDate, day).indexOf(p.date) < 0) throw apiError('DATE_NOT_ALLOWED');

  var table = readTable('checks');
  var rowNumber = table.lastRow + 1;
  var values = { required: 0, bonus: 0 };
  table.rows.forEach(function (row) {
    if (String(row.values.memberId) === member.id && dateText(row.values.date, table.timeZone) === p.date) {
      rowNumber = row.row;
      values = { required: flag(row.values.required), bonus: flag(row.values.bonus) };
    }
  });
  values[p.type] = p.value;
  writeRow(table.sheet, 'checks', rowNumber, {
    memberId: member.id,
    date: p.date,
    required: values.required,
    bonus: values.bonus,
    updatedAt: nowText()
  });
  return { me: publicMember(member, checksByMember()[member.id]) };
}

function getBoardAction(p) {
  var members = toMembers(readTable('members'));
  var me = authenticate(members, p.token);
  var checks = checksByMember();
  return {
    meId: me.id,
    members: members.map(function (m) { return publicMember(m, checks[m.id]); })
  };
}

/* ================= 검증 ================= */

function checkCode(code) {
  var expected = String(PropertiesService.getScriptProperties().getProperty('JOIN_CODE') || '').trim();
  if (!expected) throw new Error('스크립트 속성 JOIN_CODE가 없습니다.');
  if (String(code || '').trim() !== expected) throw apiError('INVALID_CODE');
}

function cleanText(value, max) {
  if (typeof value !== 'string') throw apiError('BAD_REQUEST');
  var s = value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  if (!s || s.length > max) throw apiError('BAD_REQUEST');
  return s;
}

function cleanPin(value) {
  if (typeof value !== 'string' || !/^\d{4}$/.test(value)) throw apiError('BAD_REQUEST', 'PIN은 숫자 4자리입니다.');
  return value;
}

/* ================= 날짜 (js/rate.js와 같은 규칙) ================= */

function todayKST() {
  return Utilities.formatDate(new Date(), TIME_ZONE, 'yyyy-MM-dd');
}

function addDays(date, n) {
  var part = date.split('-');
  return new Date(Date.UTC(+part[0], +part[1] - 1, +part[2] + n)).toISOString().slice(0, 10);
}

function endDate() {
  return addDays(SETTINGS.START_DATE, SETTINGS.DAYS - 1);
}

/* 챌린지 기간 중에만 오늘·어제, 개인 시작일 이후 */
function editableDates(joinDate, today) {
  if (today < SETTINGS.START_DATE || today > endDate()) return [];
  var start = joinDate > SETTINGS.START_DATE ? joinDate : SETTINGS.START_DATE;
  var list = [];
  for (var i = SETTINGS.BACKFILL_DAYS; i >= 0; i--) {
    var d = addDays(today, -i);
    if (d >= start) list.push(d);
  }
  return list;
}

/* ================= PIN·토큰 ================= */

function randomHex() {
  return Utilities.getUuid().replace(/-/g, '');
}

function hashPin(salt, pin) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + pin, Utilities.Charset.UTF_8);
  return 'h' + bytes.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}

/* PIN이 바뀌면 pinHash가 바뀌므로 이전 토큰은 자동으로 무효가 된다 */
function tokenOf(member) {
  var secret = PropertiesService.getScriptProperties().getProperty('TOKEN_SECRET');
  if (!secret) throw new Error('TOKEN_SECRET이 없습니다. setup 함수를 실행하세요.');
  var signature = Utilities.computeHmacSha256Signature(member.id + '.' + member.pinHash, secret, Utilities.Charset.UTF_8);
  return member.id + '.' + Utilities.base64EncodeWebSafe(signature).replace(/=+$/, '');
}

function authenticate(members, token) {
  if (typeof token === 'string') {
    var id = token.split('.')[0];
    for (var i = 0; i < members.length; i++) {
      if (members[i].id === id && members[i].pinHash && tokenOf(members[i]) === token) return members[i];
    }
  }
  throw apiError('AUTH_REQUIRED');
}

/* ================= 시트 읽기·쓰기 ================= */

function getSheet(name) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet) throw new Error(name + ' 시트가 없습니다. setup 함수를 실행하세요.');
  return sheet;
}

/* 열은 SHEETS에 적힌 순서다. 시트에서 열을 옮기거나 끼워 넣지 않는다. */
function readTable(name) {
  var sheet = getSheet(name);
  var headers = SHEETS[name].headers;
  var lastRow = Math.max(sheet.getLastRow(), 1);
  var rows = [];
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, headers.length).getValues().forEach(function (line, index) {
      var values = {};
      headers.forEach(function (header, column) { values[header] = line[column]; });
      rows.push({ row: index + 2, values: values });
    });
  }
  return {
    sheet: sheet,
    lastRow: lastRow,
    rows: rows,
    timeZone: SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone()
  };
}

function writeRow(sheet, name, rowNumber, values) {
  var spec = SHEETS[name];
  if (rowNumber > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), 100);
  var range = sheet.getRange(rowNumber, 1, 1, spec.headers.length);
  // 값을 넣기 전에 글자 서식을 지정해야 날짜·숫자로 바뀌지 않는다
  range.setNumberFormats([spec.headers.map(function (header) {
    return spec.textColumns.indexOf(header) >= 0 ? '@' : '0';
  })]);
  range.setValues([spec.headers.map(function (header) { return values[header]; })]);
}

function writeMember(sheet, rowNumber, member) {
  writeRow(sheet, 'members', rowNumber, {
    id: member.id,
    nickname: TEXT_MARK + member.nickname,
    pinSalt: member.pinSalt,
    pinHash: member.pinHash,
    declaration: TEXT_MARK + member.declaration,
    bonusHabit: TEXT_MARK + member.bonusHabit,
    joinDate: member.joinDate,
    failCount: member.failCount,
    lockUntil: member.lockUntil,
    updatedAt: nowText()
  });
}

function toMembers(table) {
  return table.rows.filter(function (row) { return String(row.values.id) !== ''; }).map(function (row) {
    var v = row.values;
    return {
      row: row.row,
      id: String(v.id),
      nickname: plainText(v.nickname),
      pinSalt: String(v.pinSalt),
      pinHash: String(v.pinHash),
      declaration: plainText(v.declaration),
      bonusHabit: plainText(v.bonusHabit),
      joinDate: dateText(v.joinDate, table.timeZone),
      failCount: Number(v.failCount) || 0,
      lockUntil: Number(v.lockUntil) || 0
    };
  });
}

function checksByMember() {
  var table = readTable('checks');
  var result = {};
  table.rows.forEach(function (row) {
    var v = row.values;
    var id = String(v.memberId);
    if (!id) return;
    if (!result[id]) result[id] = {};
    result[id][dateText(v.date, table.timeZone)] = { required: flag(v.required), bonus: flag(v.bonus) };
  });
  return result;
}

/* 응답에 넣는 6개 항목만 고른다 (PIN 관련 값은 내보내지 않음) */
function publicMember(member, checks) {
  return {
    id: member.id,
    nickname: member.nickname,
    declaration: member.declaration,
    bonusHabit: member.bonusHabit,
    joinDate: member.joinDate,
    checks: checks || {}
  };
}

function findByName(members, nickname) {
  var key = nickname.toLowerCase();
  return members.filter(function (m) { return m.nickname.toLowerCase() === key; })[0];
}

function plainText(value) {
  var s = String(value);
  return s.charAt(0) === TEXT_MARK ? s.slice(1) : s;
}

/* 진행자가 손으로 입력해 날짜 형식이 된 칸도 YYYY-MM-DD로 읽는다 */
function dateText(value, timeZone) {
  if (Object.prototype.toString.call(value) === '[object Date]') {
    return Utilities.formatDate(value, timeZone, 'yyyy-MM-dd');
  }
  return String(value).trim();
}

function flag(value) {
  return Number(value) === 1 ? 1 : 0;
}

function nowText() {
  return Utilities.formatDate(new Date(), TIME_ZONE, 'yyyy-MM-dd HH:mm:ss');
}

/* ================= 진행자가 편집기에서 실행하는 함수 ================= */

/** 최초 1회 실행: 시트 탭을 만들고 토큰 비밀값을 생성한다. 다시 실행해도 기록은 지워지지 않는다. */
function setup() {
  var spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SHEETS).forEach(function (name) {
    var spec = SHEETS[name];
    var sheet = spreadsheet.getSheetByName(name) || spreadsheet.insertSheet(name);
    spec.textColumns.forEach(function (header) {
      sheet.getRange(1, spec.headers.indexOf(header) + 1, sheet.getMaxRows(), 1).setNumberFormat('@');
    });
    sheet.getRange(1, 1, 1, spec.headers.length).setValues([spec.headers]);
    sheet.setFrozenRows(1);
  });

  var properties = PropertiesService.getScriptProperties();
  if (!properties.getProperty('TOKEN_SECRET')) {
    properties.setProperty('TOKEN_SECRET', randomHex() + randomHex());
  }
  if (!String(properties.getProperty('JOIN_CODE') || '').trim()) {
    throw new Error('시트는 만들었습니다. 스크립트 속성에 JOIN_CODE(참여 코드)를 추가한 뒤 setup을 다시 실행하세요.');
  }
  console.log('설정 완료');
}

/**
 * PIN 초기화: 스크립트 속성 RESET_NICKNAME(닉네임), RESET_PIN(임시 PIN 4자리)을 넣고 실행한다.
 * 실행에 성공하면 두 속성은 자동으로 삭제되고, 잠금이 풀리며, 이전 로그인은 무효가 된다.
 */
function setTempPin() {
  var properties = PropertiesService.getScriptProperties();
  var nickname = String(properties.getProperty('RESET_NICKNAME') || '').trim();
  var pin = String(properties.getProperty('RESET_PIN') || '').trim();
  if (!nickname) throw new Error('스크립트 속성 RESET_NICKNAME에 닉네임을 입력하세요.');
  if (!/^\d{4}$/.test(pin)) throw new Error('스크립트 속성 RESET_PIN에 숫자 4자리를 입력하세요.');

  withLock(function () {
    var table = readTable('members');
    var member = findByName(toMembers(table), nickname);
    if (!member) throw new Error('닉네임을 찾을 수 없습니다: ' + nickname);
    member.pinSalt = 's' + randomHex();
    member.pinHash = hashPin(member.pinSalt, pin);
    member.failCount = 0;
    member.lockUntil = 0;
    writeMember(table.sheet, member.row, member);
  });
  properties.deleteProperty('RESET_NICKNAME');
  properties.deleteProperty('RESET_PIN');
  console.log(nickname + ' 님의 임시 PIN을 지정했습니다.');
}

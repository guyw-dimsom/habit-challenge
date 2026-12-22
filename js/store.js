/* 저장소. CONFIG.API_URL이 비면 localStorage 모의 저장, 있으면 Apps Script 서버 호출.
 * 모든 요청은 Promise<data>를 돌려주고, 실패 시 StoreError {code, message, retryable}로 거부한다. */
(function (root) {
  'use strict';

  var CONFIG = root.CONFIG, Rate = root.Rate;
  var isMock = !CONFIG.API_URL;
  var SESSION_KEY = isMock ? 'hc.session.mock' : 'hc.session';
  var DB_KEY = 'hc.mockdb';
  var TIMEOUT_MS = 20000;
  var LOCK_MS = 10 * 60 * 1000;

  var MESSAGES = {
    BAD_REQUEST: '입력값을 확인해 주세요.',
    INVALID_CODE: '참여 코드가 맞지 않습니다.',
    NICKNAME_TAKEN: '이미 있는 닉네임입니다. 본인이라면 "다시 로그인"을 이용하세요.',
    LOGIN_FAILED: '닉네임 또는 PIN이 맞지 않습니다.',
    LOCKED: 'PIN을 여러 번 틀려 잠겼습니다. 10분 뒤에 다시 시도하세요.',
    AUTH_REQUIRED: '다시 로그인해 주세요.',
    PROFILE_LOCKED: '선언 수정 기간이 지났습니다.',
    DATE_NOT_ALLOWED: '체크할 수 없는 날짜입니다.',
    CHALLENGE_ENDED: '챌린지가 종료되었습니다.',
    BUSY: '접속이 몰려 저장하지 못했습니다. 잠시 후 다시 시도하세요.',
    SERVER_ERROR: '서버 오류가 발생했습니다. 잠시 후 다시 시도하세요.',
    NETWORK: '연결에 실패했습니다. 인터넷 상태를 확인하세요.'
  };
  var RETRYABLE = { BUSY: true, SERVER_ERROR: true, NETWORK: true };

  function StoreError(code, message) {
    var e = new Error(message || MESSAGES[code] || MESSAGES.SERVER_ERROR);
    e.name = 'StoreError';
    e.code = code;
    e.retryable = !!RETRYABLE[code];
    return e;
  }

  /* localStorage를 못 쓰는 환경(일부 인앱·비공개 모드)에서는 메모리에 보관 */
  var memory = {};
  function read(key) {
    try {
      var v = root.localStorage.getItem(key);
      if (v !== null) return JSON.parse(v);
    } catch (e) { /* 아래 메모리 값 사용 */ }
    return key in memory ? JSON.parse(memory[key]) : null;
  }
  function write(key, value) {
    var s = JSON.stringify(value);
    memory[key] = s;
    try { root.localStorage.setItem(key, s); return true; } catch (e) { return false; }
  }
  function remove(key) {
    delete memory[key];
    try { root.localStorage.removeItem(key); } catch (e) { /* 무시 */ }
  }

  /* ---- 날짜 ---- */
  var serverToday = null;
  var todayListeners = [];
  var override = null;
  if (isMock && root.location) {
    var m = /[?&]today=(\d{4}-\d{2}-\d{2})(?:&|$)/.exec(root.location.search);
    if (m && Rate.isDate(m[1])) override = m[1];
  }
  function today() {
    if (isMock) return override || Rate.todayKST();
    // 화면을 켜 둔 채 자정이 지난 경우를 위해 두 값 중 늦은 날짜를 쓴다
    var local = Rate.todayKST();
    return serverToday && serverToday > local ? serverToday : local;
  }

  /* ---- 모의 서버 ---- */
  function hash(s) { // 시험 모드 전용 (보안용 아님)
    var h = 5381;
    for (var i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
    return h.toString(16);
  }
  function text(v, max) {
    if (typeof v !== 'string') throw StoreError('BAD_REQUEST');
    var s = v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
    if (!s || s.length > max) throw StoreError('BAD_REQUEST');
    return s;
  }
  function pinOf(v) {
    if (typeof v !== 'string' || !/^\d{4}$/.test(v)) throw StoreError('BAD_REQUEST', 'PIN은 숫자 4자리입니다.');
    return v;
  }
  function publicMember(r) {
    return {
      id: r.id, nickname: r.nickname, declaration: r.declaration,
      bonusHabit: r.bonusHabit, joinDate: r.joinDate, checks: r.checks
    };
  }
  function tokenOf(r) { return r.id + '.' + hash(r.id + '.' + r.pinHash); }
  function auth(db, token) {
    for (var i = 0; i < db.members.length; i++) {
      if (tokenOf(db.members[i]) === token) return db.members[i];
    }
    throw StoreError('AUTH_REQUIRED');
  }
  function findByName(db, nickname) {
    var key = nickname.toLowerCase();
    return db.members.filter(function (r) { return r.nickname.toLowerCase() === key; })[0];
  }
  function checkCode(code) {
    if (String(code || '').trim() !== CONFIG.MOCK_JOIN_CODE) throw StoreError('INVALID_CODE');
  }
  function save(db) {
    if (!write(DB_KEY, db)) throw StoreError('SERVER_ERROR', '이 브라우저에는 저장할 수 없습니다. 비공개 모드를 해제해 주세요.');
  }

  var MOCK = {
    register: function (db, p, day) {
      checkCode(p.code);
      if (Rate.phase(day, CONFIG) === 'ended') throw StoreError('CHALLENGE_ENDED');
      var nickname = text(p.nickname, CONFIG.NICKNAME_MAX);
      var pin = pinOf(p.pin);
      var declaration = text(p.declaration, CONFIG.DECLARATION_MAX);
      var bonusHabit = text(p.bonusHabit, CONFIG.BONUS_MAX);
      if (findByName(db, nickname)) throw StoreError('NICKNAME_TAKEN');
      var salt = Math.random().toString(36).slice(2);
      var r = {
        id: 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        nickname: nickname, pinSalt: salt, pinHash: hash(salt + pin),
        declaration: declaration, bonusHabit: bonusHabit, joinDate: day,
        failCount: 0, lockUntil: 0, checks: {}
      };
      db.members.push(r);
      save(db);
      return { token: tokenOf(r), me: publicMember(r) };
    },
    login: function (db, p) {
      checkCode(p.code);
      var nickname = text(p.nickname, CONFIG.NICKNAME_MAX);
      var pin = pinOf(p.pin);
      var r = findByName(db, nickname);
      if (!r) throw StoreError('LOGIN_FAILED');
      if (r.lockUntil > Date.now()) throw StoreError('LOCKED');
      if (hash(r.pinSalt + pin) !== r.pinHash) {
        r.failCount++;
        var locked = r.failCount >= 5;
        if (locked) { r.failCount = 0; r.lockUntil = Date.now() + LOCK_MS; }
        save(db);
        throw StoreError(locked ? 'LOCKED' : 'LOGIN_FAILED');
      }
      r.failCount = 0;
      r.lockUntil = 0;
      save(db);
      return { token: tokenOf(r), me: publicMember(r) };
    },
    saveProfile: function (db, p, day) {
      var r = auth(db, p.token);
      if (day > CONFIG.DECLARATION_DEADLINE) throw StoreError('PROFILE_LOCKED');
      var declaration = text(p.declaration, CONFIG.DECLARATION_MAX);
      var bonusHabit = text(p.bonusHabit, CONFIG.BONUS_MAX);
      r.declaration = declaration;
      r.bonusHabit = bonusHabit;
      save(db);
      return { me: publicMember(r) };
    },
    setCheck: function (db, p, day) {
      var r = auth(db, p.token);
      if (p.type !== 'required' && p.type !== 'bonus') throw StoreError('BAD_REQUEST');
      if (p.value !== 0 && p.value !== 1) throw StoreError('BAD_REQUEST');
      if (Rate.editableDates(r.joinDate, day, CONFIG).indexOf(p.date) < 0) throw StoreError('DATE_NOT_ALLOWED');
      var row = r.checks[p.date] || { required: 0, bonus: 0 };
      row[p.type] = p.value;
      r.checks[p.date] = row;
      save(db);
      return { me: publicMember(r) };
    },
    getBoard: function (db, p) {
      var r = auth(db, p.token);
      return { meId: r.id, members: db.members.map(publicMember) };
    }
  };

  function callMock(action, params) {
    return new Promise(function (resolve, reject) {
      setTimeout(function () {
        try {
          var day = today();
          var data = MOCK[action](read(DB_KEY) || { members: [] }, params, day);
          data.today = day;
          resolve(JSON.parse(JSON.stringify(data)));
        } catch (e) {
          reject(e.name === 'StoreError' ? e : StoreError('SERVER_ERROR'));
        }
      }, 250);
    });
  }

  /* ---- 실제 서버 ---- */
  function callServer(action, params) {
    var body = { action: action };
    Object.keys(params).forEach(function (k) { body[k] = params[k]; });
    var controller = root.AbortController ? new root.AbortController() : null;
    var timer = controller && setTimeout(function () { controller.abort(); }, TIMEOUT_MS);
    return root.fetch(CONFIG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      signal: controller ? controller.signal : undefined
    }).then(function (res) {
      if (!res.ok) throw StoreError('SERVER_ERROR');
      return res.text();
    }).then(function (raw) {
      var json;
      try { json = JSON.parse(raw); } catch (e) { throw StoreError('SERVER_ERROR'); }
      if (json && json.ok === true && json.data) return json.data;
      var err = (json && json.error) || {};
      throw StoreError(MESSAGES[err.code] ? err.code : 'SERVER_ERROR', err.message);
    }).catch(function (e) {
      throw e && e.name === 'StoreError' ? e : StoreError('NETWORK');
    }).finally(function () {
      if (timer) clearTimeout(timer);
    });
  }

  /* ---- 공개 함수 ---- */
  function session() { return read(SESSION_KEY); }
  function logout() { remove(SESSION_KEY); }

  function call(action, params) {
    var sentToken = params.token;
    return (isMock ? callMock : callServer)(action, params).then(function (data) {
      if (data.today) {
        serverToday = data.today;
        todayListeners.forEach(function (fn) { fn(today()); });
      }
      if (data.token) write(SESSION_KEY, { token: data.token, id: data.me.id, nickname: data.me.nickname });
      return data;
    }, function (e) {
      var s = session();
      if (e.code === 'AUTH_REQUIRED' && s && s.token === sentToken) logout();
      throw e;
    });
  }
  function authed(action, params) {
    var s = session();
    if (!s) return Promise.reject(StoreError('AUTH_REQUIRED'));
    params.token = s.token;
    return call(action, params);
  }

  root.Store = {
    isMock: isMock,
    today: today,
    onToday: function (fn) { todayListeners.push(fn); },
    session: session,
    logout: logout,
    register: function (p) {
      return call('register', { code: p.code, nickname: p.nickname, pin: p.pin, declaration: p.declaration, bonusHabit: p.bonusHabit });
    },
    login: function (p) {
      return call('login', { code: p.code, nickname: p.nickname, pin: p.pin });
    },
    saveProfile: function (p) {
      return authed('saveProfile', { declaration: p.declaration, bonusHabit: p.bonusHabit });
    },
    setCheck: function (p) {
      return authed('setCheck', { date: p.date, type: p.type, value: p.value ? 1 : 0 });
    },
    getBoard: function () { return authed('getBoard', {}); },
    getMe: function () {
      return authed('getBoard', {}).then(function (data) {
        var me = data.members.filter(function (m) { return m.id === data.meId; })[0];
        if (!me) { logout(); throw StoreError('AUTH_REQUIRED'); }
        return { me: me, today: data.today };
      });
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);

/* 화면 등록·이동, 하단 탭, 저장 상태 표시, 공통 도구. 화면 파일은 App.registerScreen으로 등록한다. */
(function (root) {
  'use strict';

  var CONFIG = root.CONFIG, Rate = root.Rate, Store = root.Store;
  var screens = {};
  var TABS = [
    { id: 'today', label: '오늘', icon: '✅' },
    { id: 'board', label: '현황', icon: '📊' },
    { id: 'declaration', label: '내 목표', icon: '📝' }
  ];
  var current = null; // { id, seq }
  var seq = 0;
  var started = false;
  var shownDay = null;

  function $(id) { return document.getElementById(id); }

  function esc(v) {
    return String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  var WEEK = ['일', '월', '화', '수', '목', '금', '토'];
  function formatDate(date) {
    var p = date.split('-');
    var day = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay();
    return +p[1] + '월 ' + +p[2] + '일(' + WEEK[day] + ')';
  }

  function dday(today) {
    var phase = Rate.phase(today, CONFIG);
    if (phase === 'before') return '시작까지 D-' + Rate.diffDays(today, CONFIG.START_DATE);
    if (phase === 'ended') return '챌린지 종료';
    return (Rate.diffDays(CONFIG.START_DATE, today) + 1) + '일차 / ' + CONFIG.DAYS + '일';
  }

  function renderHeader() {
    var today = Store.today();
    $('app-period').textContent = formatDate(CONFIG.START_DATE) + ' ~ ' + formatDate(Rate.endDate(CONFIG));
    $('app-dday').textContent = dday(today);
    if (Store.isMock) {
      $('app-mock').hidden = false;
      $('app-mock').textContent = '시험 모드: 이 기기에만 저장됩니다 (오늘 ' + today +
        ', 참여 코드 ' + CONFIG.MOCK_JOIN_CODE + ')';
    }
  }

  /* ---- 화면 ---- */
  function registerScreen(id, screen) {
    screens[id] = screen;
    if (started && current && current.id === id) show(id);
  }

  function requested() { return location.hash.replace(/^#\/?/, ''); }

  function resolve(id) {
    if (!Store.session()) return 'join';
    return TABS.some(function (t) { return t.id === id; }) ? id : 'today';
  }

  function show(id) {
    if (current && screens[current.id] && screens[current.id].onLeave) screens[current.id].onLeave();
    var mine = ++seq;
    current = { id: id, seq: mine };
    shownDay = Store.today();

    // 화면마다 새 요소를 써서 이전 화면의 이벤트·늦은 응답이 섞이지 않게 한다
    var container = document.createElement('div');
    container.className = 'screen screen-' + id;
    $('app-main').textContent = '';
    $('app-main').appendChild(container);

    var tabs = $('app-tabs');
    tabs.hidden = id === 'join';
    Array.prototype.forEach.call(tabs.querySelectorAll('a'), function (a) {
      if (a.getAttribute('data-tab') === id) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    renderHeader();

    var screen = screens[id];
    if (!screen) {
      container.innerHTML = '<div class="card center muted">화면을 준비 중입니다.</div>';
      return;
    }
    screen.render(container, { isCurrent: function () { return mine === seq; } });
    root.scrollTo(0, 0);
  }

  function route() {
    var id = resolve(requested());
    if (requested() !== id) history.replaceState(null, '', location.pathname + location.search + '#/' + id);
    show(id);
  }

  function go(id) {
    if (requested() === id) route();
    else location.hash = '#/' + id;
  }

  function refresh() { route(); }

  function logout() {
    Store.logout();
    failures = {};
    renderStatus();
    go('join');
  }

  /* ---- 저장 상태 표시 ---- */
  var pending = {};   // key -> 진행 중인 Promise
  var failures = {};  // key -> { message, retry }
  var doneText = '';
  var doneTimer = null;

  function renderStatus() {
    var bar = $('app-status');
    var saving = Object.keys(pending);
    var failed = Object.keys(failures);
    bar.textContent = '';
    bar.className = 'status';
    bar.hidden = false;
    var span = document.createElement('span');
    bar.appendChild(span);

    if (saving.length) {
      span.textContent = pending[saving[0]].text;
      bar.classList.add('is-saving');
    } else if (failed.length) {
      var last = failures[failed[failed.length - 1]];
      span.textContent = last.message;
      bar.classList.add('is-error');
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-small';
      btn.textContent = last.retry ? '다시 시도' : '닫기';
      btn.addEventListener('click', function () {
        var list = failed.map(function (k) { return failures[k]; });
        failures = {};
        renderStatus();
        list.forEach(function (f) { if (f.retry) f.retry(); });
      });
      bar.appendChild(btn);
    } else if (doneText) {
      span.textContent = '✓ ' + doneText;
      bar.classList.add('is-done');
    } else {
      bar.hidden = true;
    }
  }

  /* 저장 작업 실행. 항상 { ok, data } 또는 { ok:false, error }로 이행한다(거부하지 않음).
   * 후속 화면 처리는 반드시 onSuccess에 둔다. '다시 시도' 때도 onSuccess가 호출되기 때문이다. */
  function run(task, opts) {
    opts = opts || {};
    var key = opts.key || 'save';
    if (pending[key]) return pending[key].promise;
    var entry = { text: opts.savingText || '저장 중…' };
    pending[key] = entry;
    delete failures[key];
    clearTimeout(doneTimer);
    doneText = '';
    if (opts.button) opts.button.disabled = true;
    renderStatus();

    function finish() {
      delete pending[key];
      if (opts.button) opts.button.disabled = false;
    }

    entry.promise = new Promise(function (res) { res(task()); }).then(function (data) {
      finish();
      doneText = opts.successText === undefined ? '저장했습니다.' : opts.successText;
      renderStatus();
      doneTimer = setTimeout(function () { doneText = ''; renderStatus(); }, 2000);
      if (opts.onSuccess) opts.onSuccess(data);
      return { ok: true, data: data };
    }, function (error) {
      finish();
      if (error.code === 'AUTH_REQUIRED') {
        failures[key] = { message: error.message };
        renderStatus();
        go('join');
      } else {
        failures[key] = {
          message: '저장하지 못했습니다. ' + error.message,
          retry: error.retryable ? function () { run(task, opts); } : null
        };
        renderStatus();
      }
      if (opts.onError) opts.onError(error);
      return { ok: false, error: error };
    });
    return entry.promise;
  }

  /* 불러오기: container에 '불러오는 중'을 표시하고 성공하면 render(data), 실패하면 다시 시도 버튼 */
  function load(container, task, render) {
    var mine = seq;
    container.innerHTML = '<div class="card center muted" role="status">불러오는 중…</div>';
    return new Promise(function (res) { res(task()); }).then(function (data) {
      if (mine !== seq) return;
      container.textContent = '';
      render(data);
      renderHeader();
    }, function (error) {
      if (mine !== seq) return;
      if (error.code === 'AUTH_REQUIRED') { go('join'); return; }
      container.innerHTML = '<div class="card center" role="alert"><p class="error-text">' +
        esc(error.message || '불러오지 못했습니다.') +
        '</p><button type="button" class="btn btn-primary">다시 시도</button></div>';
      container.querySelector('button').addEventListener('click', function () {
        load(container, task, render);
      });
    }).catch(function (e) {
      console.error(e);
      if (mine === seq) container.innerHTML = '<div class="card center error-text">화면을 표시하지 못했습니다. 새로고침해 주세요.</div>';
    });
  }

  function start() {
    $('app-tabs').innerHTML = TABS.map(function (t) {
      return '<a href="#/' + t.id + '" data-tab="' + t.id + '"><span aria-hidden="true">' +
        t.icon + '</span>' + t.label + '</a>';
    }).join('');
    started = true;
    Store.onToday(renderHeader);
    root.addEventListener('hashchange', route);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible' || !current) return;
      var screen = screens[current.id];
      renderHeader();
      // 입력 중인 화면이 지워지지 않도록 refreshOnShow 화면만 다시 그린다
      if (screen && (screen.refreshOnShow || shownDay !== Store.today()) && current.id !== 'join' &&
          !Object.keys(pending).length) refresh();
    });
    route();
  }

  root.App = {
    registerScreen: registerScreen,
    go: go,
    refresh: refresh,
    logout: logout,
    run: run,
    load: load,
    esc: esc,
    formatDate: formatDate
  };

  document.addEventListener('DOMContentLoaded', start);
})(window);

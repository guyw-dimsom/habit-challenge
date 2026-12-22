/* 화면 2. 오늘 체크: 선언, 체크 버튼, 어제 보완, 도장판, 내 달성률.
 * 화면의 체크 표시는 서버가 저장에 성공했다고 답한 값만 사용한다. */
(function (root) {
  'use strict';

  var App = root.App, Store = root.Store, Rate = root.Rate, CONFIG = root.CONFIG;
  var TYPES = { required: '운동 인증', bonus: '보너스 챌린지' };
  var ICONS = { required: '👟', bonus: '🌱' };
  var WEEK = ['일', '월', '화', '수', '목', '금', '토'];
  var COOLDOWN_MS = 600; // 저장 직후 두 번 눌려 바로 해제되는 것 방지

  // 화면을 다시 그려도 유지해야 하므로 화면 밖에 둔다
  var busy = {};  // key -> 저장 중
  var cool = {};  // key -> 이 시각까지 탭 무시

  function keyOf(date, type) { return 'check:' + date + ':' + type; }

  function isChecked(me, date, type) {
    var row = (me.checks || {})[date];
    return !!(row && row[type]);
  }

  function checkButton(view, date, type, big) {
    var me = view.me;
    var on = isChecked(me, date, type);
    var saving = !!busy[keyOf(date, type)];
    var editable = view.editable.indexOf(date) >= 0;
    var state = saving ? '저장 중…' : on ? '✓ 완료' : editable ? '눌러서 체크' : '체크 불가';
    var sub = big && type === 'bonus'
      ? '<span class="today-check-sub">' + App.esc(me.bonusHabit) + '</span>' : '';
    return '<button type="button" class="today-check' + (big ? ' today-check-big' : '') +
      (on ? ' is-on' : '') + (saving ? ' is-saving' : '') + '"' +
      ' data-date="' + date + '" data-type="' + type + '"' +
      ' aria-pressed="' + on + '"' +
      (saving ? ' aria-disabled="true" aria-busy="true"' : '') +
      (editable ? '' : ' disabled') + '>' +
      '<span class="today-check-icon" aria-hidden="true">' + (on ? '✓' : ICONS[type]) + '</span>' +
      '<span class="today-check-text"><span class="today-check-name">' + TYPES[type] + '</span>' + sub + '</span>' +
      '<span class="today-check-state">' + state + '</span>' +
      '</button>';
  }

  function declarationCard(me) {
    return '<section class="card"><h2>나의 선언</h2>' +
      '<p class="quote today-quote">' + App.esc(me.declaration) + '</p></section>';
  }

  function checkCard(view) {
    var title = '오늘 체크 · ' + App.formatDate(view.today);
    var note = '';
    if (view.phase === 'before') {
      note = '<p class="today-countdown">시작까지 D-' + Rate.diffDays(view.today, CONFIG.START_DATE) + '</p>' +
        '<p class="hint center">' + App.formatDate(CONFIG.START_DATE) + '부터 체크할 수 있습니다.</p>';
    } else if (view.phase === 'ended') {
      title = '챌린지 종료';
      note = '<p class="hint">챌린지가 끝나 체크할 수 없습니다. 수고하셨습니다!</p>';
    }
    return '<section class="card"><h2>' + title + '</h2>' + note +
      checkButton(view, view.today, 'required', true) +
      checkButton(view, view.today, 'bonus', true) +
      (view.phase === 'active' ? '<p class="hint">다시 누르면 해제됩니다.</p>' : '') +
      '</section>';
  }

  function yesterdayCard(view) {
    var date = Rate.addDays(view.today, -1);
    if (view.editable.indexOf(date) < 0) return '';
    return '<section class="card"><h2>어제 기록 보완</h2>' +
      '<p class="hint">' + App.formatDate(date) + ' · 어제 기록까지만 고칠 수 있습니다.</p>' +
      '<div class="today-yesterday">' +
      checkButton(view, date, 'required', false) +
      checkButton(view, date, 'bonus', false) +
      '</div></section>';
  }

  function calendarCard(view) {
    var html = WEEK.map(function (w) {
      return '<span class="today-weekday" aria-hidden="true">' + w + '</span>';
    }).join('');
    var p = CONFIG.START_DATE.split('-');
    var offset = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay();
    for (var b = 0; b < offset; b++) html += '<span aria-hidden="true"></span>';

    var start = Rate.personalStart(view.me.joinDate);
    var month = '';
    for (var i = 0; i < CONFIG.DAYS; i++) {
      var date = Rate.addDays(CONFIG.START_DATE, i);
      var parts = date.split('-');
      var label = parts[1] !== month ? +parts[1] + '/' + +parts[2] : String(+parts[2]);
      month = parts[1];

      var req = isChecked(view.me, date, 'required');
      var bon = isChecked(view.me, date, 'bonus');
      var cls = 'today-day';
      var desc;
      if (date < start) {
        cls += ' is-out';
        desc = '참여 전';
        req = bon = false;
      } else if (date > view.today) {
        cls += ' is-future';
        desc = '예정';
      } else {
        desc = '운동 ' + (req ? '완료' : '미체크') + ', 보너스 ' + (bon ? '완료' : '미체크');
      }
      if (date === view.today) cls += ' is-today';
      if (req) cls += ' is-required';

      html += '<span class="' + cls + '" role="img" aria-label="' + App.formatDate(date) + ' ' + desc + '">' +
        '<span class="today-day-num">' + label + '</span>' +
        '<span class="today-day-stamp">' + (req ? '✓' : '') + '</span>' +
        '<span class="today-day-bonus">' + (bon ? '🌱' : '') + '</span>' +
        '</span>';
    }
    return '<section class="card"><h2>내 도장판</h2>' +
      '<div class="today-calendar">' + html + '</div>' +
      '<p class="hint today-legend">✓ 운동 인증 · 🌱 보너스</p></section>';
  }

  function rateRow(name, r, text) {
    return '<div class="today-rate"><div class="row"><span>' + name + '</span><strong>' + text + '</strong></div>' +
      '<div class="progress" aria-hidden="true"><span style="width:' + (r.percent || 0) + '%"></span></div></div>';
  }

  function rateCard(view) {
    var s = Rate.calcMember(view.me, view.today);
    return '<section class="card"><div class="row today-rate-head"><h2>' +
      (view.phase === 'ended' ? '최종 결과' : '내 달성률') + '</h2>' +
      (s.joinDayNo ? '<span class="badge badge-light">' + s.joinDayNo + '일차 참여</span>' : '') + '</div>' +
      rateRow('필수 (운동)', s.required, Rate.formatRate(s.required)) +
      rateRow('보너스', s.bonus, Rate.formatRate(s.bonus)) +
      '<p class="hint">전체 진행률 ' + s.progress.done + '/' + s.progress.total + '일 (' +
      Rate.formatPercent(s.progress) + ')</p></section>';
  }

  function paint(view) {
    var focused = document.activeElement;
    var focusKey = focused && view.el.contains(focused) && focused.getAttribute('data-date')
      ? '[data-date="' + focused.getAttribute('data-date') + '"][data-type="' + focused.getAttribute('data-type') + '"]'
      : null;

    view.phase = Rate.phase(view.today);
    view.editable = Rate.editableDates(view.me.joinDate, view.today);
    var checks = checkCard(view), rates = rateCard(view);
    view.el.innerHTML = declarationCard(view.me) +
      (view.phase === 'ended' ? rates + checks : checks) +
      yesterdayCard(view) +
      calendarCard(view) +
      (view.phase === 'ended' ? '' : rates);

    var next = focusKey && view.el.querySelector(focusKey);
    if (next) next.focus({ preventScroll: true });
  }

  /* 저장이 끝났을 때: 이 화면이면 갱신, 그 사이 새로 열린 오늘 화면이면 다시 불러온다 */
  function settle(view, update) {
    if (view.ctx.isCurrent()) {
      if (update) update();
      paint(view);
    } else if (location.hash === '#/today') {
      App.refresh();
    }
  }

  function toggle(view, date, type) {
    var key = keyOf(date, type);
    if (busy[key] || Date.now() < (cool[key] || 0)) return;
    // 화면을 켜 둔 채 날짜가 바뀌었으면 저장하지 않고 새 날짜로 다시 그린다
    if (Store.today() !== view.openedOn) { App.refresh(); return; }

    var value = isChecked(view.me, date, type) ? 0 : 1; // 클릭 시점 값으로 고정
    function done() {
      delete busy[key];
      cool[key] = Date.now() + COOLDOWN_MS;
    }

    App.run(function () {
      busy[key] = true;
      if (view.ctx.isCurrent()) paint(view);
      return Store.setCheck({ date: date, type: type, value: value }).then(
        function (data) { done(); return data; },
        function (error) { done(); throw error; });
    }, {
      key: key,
      successText: TYPES[type] + (value ? ' 저장했습니다.' : ' 해제했습니다.'),
      onSuccess: function (data) {
        settle(view, function () {
          // 동시에 보낸 다른 항목의 결과를 덮어쓰지 않도록 저장한 항목만 반영한다
          var saved = (data.me.checks || {})[date];
          if (!view.me.checks) view.me.checks = {};
          if (!view.me.checks[date]) view.me.checks[date] = { required: 0, bonus: 0 };
          view.me.checks[date][type] = saved && saved[type] ? 1 : 0;
          if (data.today > view.today) view.today = data.today;
        });
      },
      onError: function () { settle(view); }
    });
  }

  App.registerScreen('today', {
    refreshOnShow: true,
    render: function (container, ctx) {
      App.load(container, function () { return Store.getMe(); }, function (data) {
        var el = document.createElement('div');
        container.appendChild(el);
        var view = { el: el, ctx: ctx, me: data.me, today: data.today, openedOn: Store.today() };
        el.addEventListener('click', function (event) {
          var button = event.target.closest('button[data-date]');
          if (button && !button.disabled) toggle(view, button.getAttribute('data-date'), button.getAttribute('data-type'));
        });
        paint(view);
      });
    }
  });
})(window);

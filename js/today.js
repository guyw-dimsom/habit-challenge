/* 화면 2. 오늘 체크: 성탄 장면(트리), 체크 버튼, 선언, 어제 보완, 도장판, 내 달성률.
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

  /* ---- 성탄 장면 (모두 직접 그린 인라인 SVG) ----
   * 장면은 화면을 열 때 한 번만 만들고, 저장 후에는 장식 단계만 바꾼다(눈·움직임이 끊기지 않게). */
  var STAGE_FROM = [1, 5, 9, 13, 17, 21]; // 누적 일수가 이 값 이상이면 1~6단계
  var STAGE_NAMES = ['눈 덮인 빈 트리', '반짝 전구', '방울', '리본 띠', '지팡이 사탕과 종', '선물 상자', '꼭대기 별(완성)'];
  var BULB_COLORS = ['#FFE27A', '#FF8A7A', '#8FD8FF', '#FFFFFF'];
  var BULBS = [
    [180, 50], [170, 68], [191, 72], [180, 84], [163, 96], [197, 93], [174, 107],
    [191, 112], [153, 112], [207, 110], [168, 124], [188, 128], [144, 143], [216, 140],
    [160, 138], [180, 144], [201, 150], [149, 151], [170, 151], [229, 152], [131, 153]
  ];

  function flakes(count, cls, sizeBase, duration) {
    var html = '';
    for (var i = 0; i < count; i++) {
      var size = sizeBase + (i * 3) % 5;
      var time = duration + (i * 5) % 7;
      html += '<span class="' + cls + '" style="left:' + ((i * 37 + 5) % 97) + '%;width:' + size + 'px;height:' + size +
        'px;--y:' + ((i * 53 + 7) % 96) + '%;--dx:' + (((i * 11) % 9) - 4) * 6 + 'px;animation-duration:' + time +
        's;animation-delay:-' + ((i * 2.3) % time).toFixed(1) + 's"></span>';
    }
    return html;
  }

  function circles(points, r, colors) {
    return points.map(function (p, i) {
      return '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="' + r + '" fill="' + colors[i % colors.length] + '"/>';
    }).join('');
  }

  function deco(stage, body) { return '<g class="today-deco" data-stage="' + stage + '">' + body + '</g>'; }

  function gift(x, y, w, h, box, ribbon) {
    return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="2" fill="' + box + '"/>' +
      '<path d="M' + (x + w / 2) + ' ' + y + 'v' + h + 'M' + x + ' ' + (y + 6) + 'h' + w + '" stroke="' + ribbon +
      '" stroke-width="3" fill="none"/>' +
      '<path d="M' + (x + w / 2) + ' ' + y + 'q-9 -9 -8 -1zq9 -9 8 -1z" fill="' + ribbon + '"/>';
  }

  function cane(x, y) {
    var d = 'M' + x + ' ' + (y + 16) + 'V' + (y + 4) + 'a4.5 4.5 0 0 1 9 0';
    return '<path d="' + d + '" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round"/>' +
      '<path d="' + d + '" fill="none" stroke="#D63A3A" stroke-width="3.5" stroke-dasharray="3 4"/>';
  }

  function bell(x, y) {
    return '<path d="M' + (x - 6) + ' ' + (y + 9) + 'q2 -2 2 -6a4 4 0 0 1 8 0q0 4 2 6z" fill="#F4C542" stroke="#8A6410"/>' +
      '<circle cx="' + x + '" cy="' + (y + 11) + '" r="1.8" fill="#8A6410"/>';
  }

  function treeSvg() {
    var bulbs = BULBS.map(function (p, i) {
      return '<g class="today-bulb"><circle class="today-twinkle' + (i % 2 ? ' today-twinkle-late' : '') +
        '" cx="' + p[0] + '" cy="' + p[1] + '" r="5.5" fill="' + BULB_COLORS[i % 4] + '" fill-opacity="0.35"/>' +
        '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="2.4" fill="' + BULB_COLORS[i % 4] + '"/></g>';
    }).join('');

    return deco(6, '<circle cx="180" cy="100" r="82" fill="#FFE9A0" fill-opacity="0.1"/>' +
        '<circle cx="180" cy="100" r="66" fill="#FFE9A0" fill-opacity="0.12"/>') +
      '<rect x="171" y="154" width="18" height="17" fill="#7A4F2E"/>' +
      '<g fill="#2F7A4A" stroke="#1D5433" stroke-width="2" stroke-linejoin="round">' +
      '<path d="M180 88L236 156H124Z"/><path d="M180 56L222 118H138Z"/><path d="M180 32L208 78H152Z"/></g>' +
      '<g fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round">' +
      '<path d="M129 154q9 -5 17 -1M214 153q9 -4 17 1M142 116q8 -4 15 -1M203 115q8 -3 15 1"/>' +
      '<path d="M155 76q7 -4 13 -1M192 75q7 -3 13 1M173 41l7 -9l7 9"/></g>' +
      deco(3, '<g fill="none" stroke-width="4" stroke-linecap="round">' +
        '<path d="M166 58q14 12 30 8M153 100q28 22 60 4M138 138q40 26 88 2" stroke="#F4C542"/>' +
        '<path d="M166 58q14 12 30 8M153 100q28 22 60 4M138 138q40 26 88 2" stroke="#D63A3A" stroke-dasharray="4 8"/></g>') +
      deco(2, circles([[171, 58], [192, 82], [160, 108], [200, 104], [181, 118], [142, 150], [194, 143], [218, 150]],
        5, ['#D63A3A', '#F4C542'])) +
      deco(4, cane(154, 122) + cane(198, 118) + cane(176, 62) + bell(186, 94) + bell(163, 144) + bell(212, 122)) +
      bulbs +
      deco(5, gift(126, 160, 26, 20, '#D63A3A', '#F4C542') + gift(154, 166, 20, 15, '#3E6FB0', '#fff') +
        gift(190, 163, 24, 18, '#F4C542', '#D63A3A') + gift(216, 159, 22, 21, '#7B4FA0', '#B5D16A')) +
      deco(6, '<circle class="today-twinkle" cx="180" cy="30" r="17" fill="#FFE27A" fill-opacity="0.4"/>' +
        '<path d="M180 16l4 9.5l10 .8l-7.6 6.6l2.4 9.9l-8.8 -5.4l-8.8 5.4l2.4 -9.9l-7.6 -6.6l10 -.8z" ' +
        'fill="#FFD84A" stroke="#B8860B" stroke-width="1.5" stroke-linejoin="round"/>');
  }

  function santaSvg() {
    return '<g>' +
      '<path d="M48 168v10M70 168v10" stroke="#2B2B2B" stroke-width="12" stroke-linecap="round"/>' +
      '<path d="M37 172q-4 -52 22 -52t22 52z" fill="#C93434"/>' +
      '<path d="M39 150h40" stroke="#2B2B2B" stroke-width="7"/>' +
      '<rect x="53" y="146" width="11" height="9" fill="none" stroke="#F4C542" stroke-width="2.5"/>' +
      '<path d="M42 132q-12 12 -8 24" fill="none" stroke="#C93434" stroke-width="10" stroke-linecap="round"/>' +
      '<circle cx="34" cy="158" r="5.5" fill="#2F6B45"/>' +
      '<g class="today-wave"><path d="M74 132q16 -4 18 -22" fill="none" stroke="#C93434" stroke-width="10" stroke-linecap="round"/>' +
      '<circle cx="92" cy="106" r="6.5" fill="#2F6B45"/></g>' +
      '<circle cx="59" cy="108" r="15" fill="#F6CBA8"/>' +
      '<path d="M44 110q0 26 15 26t15 -26q-7 8 -15 4q-8 4 -15 -4z" fill="#fff"/>' +
      '<circle cx="53" cy="105" r="1.8" fill="#2B2B2B"/><circle cx="65" cy="105" r="1.8" fill="#2B2B2B"/>' +
      '<circle cx="59" cy="111" r="3" fill="#E89C84"/>' +
      '<path d="M44 98q4 -26 30 -18q8 4 9 16q-10 -8 -9 2z" fill="#C93434"/>' +
      '<rect x="42" y="94" width="34" height="8" rx="4" fill="#fff"/><circle cx="83" cy="97" r="5" fill="#fff"/>' +
      '</g>';
  }

  function rudolphSvg() {
    return '<g>' +
      '<g stroke="#8A5A34" stroke-width="7" stroke-linecap="round"><path d="M290 156v22M302 158v20M322 158v20M332 154v22"/></g>' +
      '<ellipse cx="311" cy="148" rx="28" ry="18" fill="#A8713F"/><circle cx="338" cy="141" r="5" fill="#F3E3CC"/>' +
      '<path d="M283 110q-14 -10 -10 -28M276 96l-11 -5M275 88l8 -7M298 108q12 -12 8 -28M307 94l11 -6M308 87l-7 -8" ' +
      'fill="none" stroke="#D9B27C" stroke-width="4" stroke-linecap="round"/>' +
      '<path d="M280 122l12 28h18l-10 -34z" fill="#A8713F"/>' +
      '<ellipse cx="274" cy="112" rx="9" ry="4.5" transform="rotate(25 274 112)" fill="#8A5A34"/>' +
      '<ellipse cx="306" cy="110" rx="9" ry="4.5" transform="rotate(-25 306 110)" fill="#8A5A34"/>' +
      '<ellipse cx="290" cy="122" rx="15" ry="17" fill="#B57D49"/>' +
      '<ellipse cx="282" cy="132" rx="12" ry="9" fill="#E7CBA3"/>' +
      '<circle cx="285" cy="118" r="2.3" fill="#2B2B2B"/><circle cx="297" cy="118" r="2.3" fill="#2B2B2B"/>' +
      '<circle class="today-nose-glow" cx="272" cy="130" r="11" fill="#FF5A4A" fill-opacity="0.45"/>' +
      '<circle cx="272" cy="130" r="5.5" fill="#E5322D"/><circle cx="270" cy="128" r="1.6" fill="#fff"/>' +
      '<path d="M293 143q9 5 17 -1" fill="none" stroke="#C93434" stroke-width="5" stroke-linecap="round"/>' +
      '</g>';
  }

  function sceneHtml() {
    return '<div class="today-scene-sky">' +
      '<svg class="today-scene-svg" viewBox="0 0 360 190" preserveAspectRatio="xMidYMax meet" role="img" focusable="false">' +
      circles([[20, 24], [64, 46], [112, 18], [250, 22], [300, 50], [342, 20], [120, 62], [240, 66]], 1.5, ['#FFF3B8']) +
      '<path d="M-200 170Q-20 154 90 167T270 164T560 166V200H-200Z" fill="#F4F8FC"/>' +
      treeSvg() + santaSvg() + rudolphSvg() +
      '</svg>' +
      '<div class="today-scene-snow" aria-hidden="true">' + flakes(15, 'today-scene-flake', 3, 5) + '</div>' +
      '</div>' +
      '<p class="today-scene-caption"></p>';
  }

  function updateScene(view) {
    var total = CONFIG.DAYS;
    var days = Rate.calcMember(view.me, view.today).progress.done;
    var stage = STAGE_FROM.filter(function (from) { return days >= from; }).length;

    Array.prototype.forEach.call(view.scene.querySelectorAll('.today-deco'), function (g) {
      g.classList.toggle('is-shown', +g.getAttribute('data-stage') <= stage);
    });
    Array.prototype.forEach.call(view.scene.querySelectorAll('.today-bulb'), function (g, i) {
      g.classList.toggle('is-shown', i < days);
    });

    var text;
    if (view.phase === 'before') {
      var p = CONFIG.START_DATE.split('-');
      text = +p[1] + '월 ' + +p[2] + '일부터 트리를 꾸며요';
    } else if (view.phase === 'ended') {
      text = '최종 트리 ' + days + '/' + total + '일' + (days >= total ? ' · 완성!' : '');
    } else {
      // 남은 날을 모두 채워도 닿지 않는 단계는 안내하지 않는다
      var reachable = days + Rate.diffDays(view.today, Rate.endDate()) +
        view.editable.filter(function (d) { return !isChecked(view.me, d, 'required'); }).length;
      var next = '';
      if (stage >= STAGE_FROM.length) next = ' · 완성!';
      else if (STAGE_FROM[stage] <= reachable) next = ' · 다음 장식까지 ' + (STAGE_FROM[stage] - days) + '일';
      text = '트리 ' + days + '/' + total + '일' + next;
    }
    view.scene.querySelector('.today-scene-caption').textContent = text;
    view.scene.querySelector('.today-scene-svg').setAttribute('aria-label',
      '산타와 루돌프가 있는 크리스마스 트리. ' + days + '/' + total + '일, 장식 ' + stage + '/' +
      STAGE_FROM.length + '단계: ' + STAGE_NAMES[stage]);
  }

  function paint(view) {
    var focused = document.activeElement;
    var focusKey = focused && view.body.contains(focused) && focused.getAttribute('data-date')
      ? '[data-date="' + focused.getAttribute('data-date') + '"][data-type="' + focused.getAttribute('data-type') + '"]'
      : null;

    view.phase = Rate.phase(view.today);
    view.editable = Rate.editableDates(view.me.joinDate, view.today);
    var checks = checkCard(view), rates = rateCard(view);
    updateScene(view);
    view.body.innerHTML = (view.phase === 'ended' ? rates + checks : checks) +
      declarationCard(view.me) +
      yesterdayCard(view) +
      calendarCard(view) +
      (view.phase === 'ended' ? '' : rates);

    var next = focusKey && view.body.querySelector(focusKey);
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
        // 눈 배경은 이 화면 안에 두어 다른 탭으로 가면 함께 사라진다
        var snow = document.createElement('div');
        snow.className = 'today-snow';
        snow.setAttribute('aria-hidden', 'true');
        snow.innerHTML = flakes(30, 'today-flake', 6, 11);
        var scene = document.createElement('section');
        scene.className = 'card today-scene';
        scene.innerHTML = sceneHtml();
        var el = document.createElement('div');
        container.appendChild(snow);
        container.appendChild(scene);
        container.appendChild(el);
        var view = { body: el, scene: scene, ctx: ctx, me: data.me, today: data.today, openedOn: Store.today() };
        el.addEventListener('click', function (event) {
          var button = event.target.closest('button[data-date]');
          if (button && !button.disabled) toggle(view, button.getAttribute('data-date'), button.getAttribute('data-type'));
        });
        paint(view);
      });
    }
  });
})(window);

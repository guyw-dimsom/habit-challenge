/* 화면 1. 시작·선언(join)과 "내 선언" 탭(declaration). */
(function () {
  'use strict';

  var CONFIG = window.CONFIG, Rate = window.Rate, Store = window.Store, App = window.App;
  var PRIVACY = '실명·연락처·회사 기밀은 입력하지 마세요. 선언은 참여자 모두에게 보입니다.';

  /* 저장소와 같은 규칙: 제어문자(줄바꿈 포함)는 공백으로 바꾸고 trim */
  function clean(v) { return v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim(); }

  function declarationFields(declaration, bonusHabit) {
    return '<label class="field"><span class="label">루틴 챌린지 선언</span>' +
      '<textarea class="input" name="declaration" maxlength="' + CONFIG.DECLARATION_MAX + '" ' +
      'placeholder="예: 나는 퇴근 후, 10분 이상 헬스장에서 매일 운동 한다.">' + App.esc(declaration) + '</textarea>' +
      '<span class="hint">필수, ' + CONFIG.DECLARATION_MAX + '자 이내</span></label>' +
      '<label class="field"><span class="label">보너스 챌린지 (작은 습관 1개)</span>' +
      '<input class="input" type="text" name="bonusHabit" autocomplete="off" maxlength="' + CONFIG.BONUS_MAX + '" ' +
      'placeholder="예: 물 한 잔 마시기" value="' + App.esc(bonusHabit) + '">' +
      '<span class="hint">필수, ' + CONFIG.BONUS_MAX + '자 이내</span></label>';
  }

  /* 입력란 이름과 오류 문구를 받아, 처음 틀린 칸에 안내하고 false를 돌려준다 */
  function validate(form, rules, errorBox) {
    for (var i = 0; i < rules.length; i++) {
      var input = form.elements[rules[i][0]];
      if (!rules[i][1](clean(input.value))) {
        errorBox.textContent = rules[i][2];
        errorBox.hidden = false;
        input.focus();
        return false;
      }
    }
    errorBox.hidden = true;
    return true;
  }

  function filled(v) { return v.length > 0; }

  var PROFILE_RULES = [
    ['declaration', filled, '루틴 챌린지 선언을 입력해 주세요.'],
    ['bonusHabit', filled, '보너스 챌린지를 입력해 주세요.']
  ];

  /* ---- 시작·선언 ---- */
  App.registerScreen('join', {
    render: function (container, ctx) {
      var today = Store.today();
      var ended = Rate.phase(today, CONFIG) === 'ended';
      var late = today > CONFIG.DECLARATION_DEADLINE;
      var mode = ended ? 'login' : 'register';

      container.innerHTML =
        '<div class="card">' +
          '<div class="join-modes" role="group" aria-label="참여 방법">' +
            '<button type="button" class="btn join-mode" data-mode="register"' + (ended ? ' disabled' : '') + '>처음 등록</button>' +
            '<button type="button" class="btn join-mode" data-mode="login">다시 로그인</button>' +
          '</div>' +
          (ended ? '<p class="hint">챌린지가 종료되어 새로 등록할 수 없습니다. 참여했던 분은 로그인해 결과를 확인하세요.</p>' : '') +
          '<form class="join-form" novalidate>' +
            '<label class="field"><span class="label">참여 코드</span>' +
              '<input class="input" type="text" name="code" autocomplete="off" autocapitalize="none" spellcheck="false">' +
              '<span class="hint">진행자에게 받은 코드</span></label>' +
            '<label class="field"><span class="label">닉네임</span>' +
              '<input class="input" type="text" name="nickname" autocomplete="username" autocapitalize="none" maxlength="' + CONFIG.NICKNAME_MAX + '">' +
              '<span class="hint">' + CONFIG.NICKNAME_MAX + '자 이내</span></label>' +
            '<label class="field"><span class="label">PIN 4자리</span>' +
              '<input class="input" type="password" name="pin" inputmode="numeric" autocomplete="off" maxlength="4">' +
              '<span class="hint join-pin-hint"></span></label>' +
            '<div class="join-profile">' +
              declarationFields('', '') +
              '<p class="hint">' + (late
                ? '선언 수정 기간이 지나, 지금 입력한 내용은 등록 후 바꿀 수 없습니다.'
                : '선언은 ' + App.formatDate(CONFIG.DECLARATION_DEADLINE) + '까지 "내 선언"에서 고칠 수 있습니다.') + '</p>' +
              '<p class="join-notice">' + PRIVACY + '</p>' +
            '</div>' +
            '<p class="error-text join-error" role="alert" hidden></p>' +
            '<button type="submit" class="btn btn-primary btn-block join-submit"></button>' +
          '</form>' +
        '</div>';

      var form = container.querySelector('form');
      var errorBox = container.querySelector('.join-error');
      var submit = container.querySelector('.join-submit');
      var modeButtons = container.querySelectorAll('.join-mode');

      function setMode(next) {
        mode = next;
        Array.prototype.forEach.call(modeButtons, function (b) {
          b.setAttribute('aria-pressed', String(b.getAttribute('data-mode') === mode));
        });
        container.querySelector('.join-profile').hidden = mode !== 'register';
        container.querySelector('.join-pin-hint').textContent = mode === 'register'
          ? '다시 로그인할 때 필요합니다. 잊지 마세요.'
          : 'PIN을 잊었으면 진행자에게 초기화를 요청하세요.';
        submit.textContent = mode === 'register' ? '등록하고 시작하기' : '로그인';
        errorBox.hidden = true;
      }

      /* 요청 중에 화면이 다시 그려졌더라도 아직 join이면 이동한다 */
      function enter() {
        if (ctx.isCurrent() || location.hash === '#/join') App.go('today');
      }

      Array.prototype.forEach.call(modeButtons, function (b) {
        b.addEventListener('click', function () { setMode(b.getAttribute('data-mode')); });
      });

      form.elements.pin.addEventListener('input', function () {
        var digits = this.value.replace(/\D/g, '');
        if (digits !== this.value) this.value = digits;
      });

      form.addEventListener('submit', function (event) {
        event.preventDefault();
        if (submit.disabled) return;
        var rules = [
          ['code', filled, '참여 코드를 입력해 주세요.'],
          ['nickname', filled, '닉네임을 입력해 주세요.'],
          ['pin', function (v) { return /^\d{4}$/.test(v); }, 'PIN은 숫자 4자리입니다.']
        ];
        if (mode === 'register') rules = rules.concat(PROFILE_RULES);
        if (!validate(form, rules, errorBox)) return;

        var params = {
          code: clean(form.elements.code.value),
          nickname: clean(form.elements.nickname.value),
          pin: form.elements.pin.value
        };

        if (mode === 'register') {
          params.declaration = clean(form.elements.declaration.value);
          params.bonusHabit = clean(form.elements.bonusHabit.value);
          App.run(function () { return Store.register(params); }, {
            key: 'auth',
            button: submit,
            savingText: '등록 중…',
            successText: '등록했습니다.',
            onSuccess: enter
          });
          return;
        }

        // 로그인은 저장이 아니므로 실패 문구를 상태 띠 대신 입력란 아래에 보여준다
        App.run(function () {
          return Store.login(params).then(
            function () { return null; },
            function (error) { return error; });
        }, {
          key: 'auth',
          button: submit,
          savingText: '로그인 중…',
          successText: '',
          onSuccess: function (error) {
            if (!error) { enter(); return; }
            errorBox.textContent = error.message;
            errorBox.hidden = false;
          }
        });
      });

      setMode(mode);
    }
  });

  /* ---- 내 선언 ---- */
  function renderDeclaration(container, ctx, data) {
    var me = data.me;
    var editable = data.today <= CONFIG.DECLARATION_DEADLINE;

    container.innerHTML =
      '<div class="card">' +
        '<h2>' + App.esc(me.nickname) + '님의 선언</h2>' +
        '<p class="quote join-view-declaration">' + App.esc(me.declaration) + '</p>' +
        '<h3>보너스 챌린지</h3>' +
        '<p class="join-view-bonus">' + App.esc(me.bonusHabit) + '</p>' +
        '<p class="hint">' + (editable
          ? App.formatDate(CONFIG.DECLARATION_DEADLINE) + '까지 고칠 수 있습니다.'
          : '선언 수정 기간이 지났습니다.') + '</p>' +
      '</div>' +
      (editable
        ? '<form class="card join-edit" novalidate>' +
            '<h2>선언 고치기</h2>' +
            declarationFields(me.declaration, me.bonusHabit) +
            '<p class="join-notice">' + PRIVACY + '</p>' +
            '<p class="error-text join-error" role="alert" hidden></p>' +
            '<button type="submit" class="btn btn-primary btn-block">저장</button>' +
          '</form>'
        : '') +
      '<button type="button" class="btn btn-block join-logout">로그아웃 (다른 사람으로 로그인)</button>';

    container.querySelector('.join-logout').addEventListener('click', function () {
      if (window.confirm('로그아웃할까요? 다시 로그인하려면 참여 코드, 닉네임, PIN이 필요합니다.')) App.logout();
    });

    var form = container.querySelector('.join-edit');
    if (!form) return;
    var errorBox = form.querySelector('.join-error');
    var submit = form.querySelector('button[type="submit"]');

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      if (submit.disabled || !validate(form, PROFILE_RULES, errorBox)) return;
      var params = {
        declaration: clean(form.elements.declaration.value),
        bonusHabit: clean(form.elements.bonusHabit.value)
      };
      App.run(function () { return Store.saveProfile(params); }, {
        key: 'profile',
        button: submit,
        onSuccess: function (saved) {
          if (!ctx.isCurrent()) return;
          // 입력란은 그대로 두고(저장 중 추가 입력 보존) 위의 표시만 갱신한다
          container.querySelector('.join-view-declaration').textContent = saved.me.declaration;
          container.querySelector('.join-view-bonus').textContent = saved.me.bonusHabit;
        },
        onError: function (error) {
          if (error.code === 'PROFILE_LOCKED' && ctx.isCurrent()) App.refresh();
        }
      });
    });
  }

  App.registerScreen('declaration', {
    render: function (container, ctx) {
      App.load(container, function () { return Store.getMe(); }, function (data) {
        renderDeclaration(container, ctx, data);
      });
    }
  });
})();

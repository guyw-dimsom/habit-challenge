/* 화면 3. 함께 현황: 전체 달성률, 오늘 인증 인원, 참여자 카드(닉네임순). */
(function () {
  'use strict';

  var App = window.App, Rate = window.Rate, Store = window.Store;

  function bar(rate) {
    return '<div class="progress" aria-hidden="true"><span style="width:' +
      (rate.percent || 0) + '%"></span></div>';
  }

  function teamHtml(team, phase) {
    var count = phase === 'active'
      ? '<p class="board-count">오늘 운동 인증 <strong>' + team.todayRequired + '/' + team.memberCount + '명</strong></p>' +
        '<p class="board-count muted">오늘 보너스 ' + team.todayBonus + '/' + team.memberCount + '명</p>'
      : '<p class="board-count">참여자 <strong>' + team.memberCount + '명</strong></p>';

    return '<section class="card center">' +
      '<h2>' + (phase === 'ended' ? '최종 전체 달성률' : '전체 달성률') + '</h2>' +
      '<p class="hint">운동(필수)</p>' +
      '<p class="board-big">' + Rate.formatPercent(team.required) + '</p>' +
      bar(team.required) +
      (team.required.total ? '<p class="hint">' + team.required.done + '/' + team.required.total + '일</p>' : '') +
      '<p class="board-bonus">보너스 <strong>' + Rate.formatRate(team.bonus) + '</strong></p>' +
      bar(team.bonus) +
      '<div class="board-today">' + count + '</div>' +
      (phase === 'before' ? '<p class="hint">달성률은 챌린지가 시작되면 표시됩니다.</p>' : '') +
      '</section>';
  }

  function checkHtml(label, done) {
    return '<span class="board-check' + (done ? ' board-done' : '') + '">' +
      (done ? '✓ ' + label + ' 완료' : label + ' 미체크') + '</span>';
  }

  function memberHtml(member, meId, today, phase) {
    var stat = Rate.calcMember(member, today);
    var row = (member.checks || {})[today] || {};
    var isMe = member.id === meId;

    return '<li class="card' + (isMe ? ' board-me' : '') + '">' +
      '<div class="board-head">' +
        '<h3 class="board-name">' + App.esc(member.nickname) + '</h3>' +
        (isMe ? '<span class="badge">나</span>' : '') +
        (stat.joinDayNo ? '<span class="badge badge-light">' + stat.joinDayNo + '일차 참여</span>' : '') +
      '</div>' +
      '<p class="quote">' + App.esc(member.declaration) + '</p>' +
      '<p class="board-habit"><span class="muted">보너스 습관</span> ' + App.esc(member.bonusHabit) + '</p>' +
      (phase === 'active'
        ? '<p class="board-checks"><span class="muted">오늘</span>' +
          checkHtml('운동', row.required) + checkHtml('보너스', row.bonus) + '</p>'
        : '') +
      '<p class="board-rate">달성률 <strong>' + Rate.formatRate(stat.required) + '</strong></p>' +
      bar(stat.required) +
      '<p class="hint board-sub">보너스 ' + Rate.formatRate(stat.bonus) +
        ' · 전체 진행률 ' + Rate.formatPercent(stat.progress) + '</p>' +
      '</li>';
  }

  function byNickname(a, b) {
    return String(a.nickname).localeCompare(String(b.nickname), 'ko');
  }

  App.registerScreen('board', {
    refreshOnShow: true,
    render: function (container) {
      App.load(container, function () { return Store.getBoard(); }, function (data) {
        var today = data.today;
        var phase = Rate.phase(today);
        var members = data.members.slice().sort(byNickname);

        container.innerHTML =
          teamHtml(Rate.calcTeam(members, today), phase) +
          '<button type="button" class="btn btn-block board-refresh">새로고침</button>' +
          '<ul class="board-list">' +
          members.map(function (m) { return memberHtml(m, data.meId, today, phase); }).join('') +
          '</ul>';

        container.querySelector('.board-refresh').addEventListener('click', function () {
          App.refresh();
        });
      });
    }
  });
})();

/* 날짜·달성률 계산 (spec 3장). DOM에 의존하지 않으며 Node에서 require 가능.
 * 날짜는 모두 'YYYY-MM-DD' 문자열. config를 생략하면 전역 CONFIG를 쓴다. */
(function (root) {
  'use strict';

  var DAY = 86400000;

  function cfg(config) { return config || root.CONFIG; }

  function toTime(date) {
    var p = date.split('-');
    return Date.UTC(+p[0], +p[1] - 1, +p[2]);
  }
  function fromTime(t) { return new Date(t).toISOString().slice(0, 10); }
  function addDays(date, n) { return fromTime(toTime(date) + n * DAY); }
  function diffDays(from, to) { return Math.round((toTime(to) - toTime(from)) / DAY); }
  function isDate(s) {
    return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && fromTime(toTime(s)) === s;
  }
  function todayKST(now) {
    return fromTime((now || new Date()).getTime() + 9 * 3600000);
  }
  function maxDate(a, b) { return a > b ? a : b; }
  function minDate(a, b) { return a < b ? a : b; }

  function endDate(config) {
    var c = cfg(config);
    return addDays(c.START_DATE, c.DAYS - 1);
  }
  /* 'before' | 'active' | 'ended' */
  function phase(today, config) {
    if (today < cfg(config).START_DATE) return 'before';
    return today > endDate(config) ? 'ended' : 'active';
  }
  function personalStart(joinDate, config) {
    return maxDate(cfg(config).START_DATE, joinDate);
  }
  /* 체크를 바꿀 수 있는 날짜 목록 (오래된 날 먼저). 기간 밖이면 빈 배열 */
  function editableDates(joinDate, today, config) {
    if (phase(today, config) !== 'active') return [];
    var start = personalStart(joinDate, config);
    var list = [];
    for (var i = cfg(config).BACKFILL_DAYS; i >= 0; i--) {
      var d = addDays(today, -i);
      if (d >= start) list.push(d);
    }
    return list;
  }

  function rate(done, total) {
    return { done: done, total: total, percent: total > 0 ? Math.round(done / total * 100) : null };
  }

  /* member: { joinDate, checks: { 'YYYY-MM-DD': { required: 0|1, bonus: 0|1 } } } */
  function calcMember(member, today, config) {
    var c = cfg(config);
    var checks = member.checks || {};
    var start = personalStart(member.joinDate, c);
    var last = minDate(addDays(today, -1), endDate(c));
    var past = Math.max(0, diffDays(start, last) + 1);
    var todayIn = today >= start && today <= endDate(c);

    function item(key) {
      var done = 0;
      for (var i = 0; i < past; i++) {
        var row = checks[addDays(start, i)];
        if (row && row[key]) done++;
      }
      var checkedToday = todayIn && !!(checks[today] && checks[today][key]);
      return rate(done + (checkedToday ? 1 : 0), past + (checkedToday ? 1 : 0));
    }

    var required = item('required');
    return {
      personalStart: start,
      required: required,
      bonus: item('bonus'),
      progress: rate(required.done, c.DAYS),
      // 중도 참여자만 챌린지 몇 일차에 참여했는지, 아니면 null
      joinDayNo: member.joinDate > c.START_DATE ? diffDays(c.START_DATE, member.joinDate) + 1 : null
    };
  }

  /* 전체 달성률: 전원의 체크 일수 합 ÷ 전원의 대상 일수 합 */
  function calcTeam(members, today, config) {
    var sum = { required: [0, 0], bonus: [0, 0] };
    var todayRequired = 0, todayBonus = 0;
    members.forEach(function (m) {
      var s = calcMember(m, today, config);
      ['required', 'bonus'].forEach(function (k) {
        sum[k][0] += s[k].done;
        sum[k][1] += s[k].total;
      });
      var row = (m.checks || {})[today];
      if (row && row.required) todayRequired++;
      if (row && row.bonus) todayBonus++;
    });
    return {
      required: rate(sum.required[0], sum.required[1]),
      bonus: rate(sum.bonus[0], sum.bonus[1]),
      todayRequired: todayRequired,
      todayBonus: todayBonus,
      memberCount: members.length
    };
  }

  function formatPercent(r) { return r.percent === null ? '-' : r.percent + '%'; }
  function formatRate(r) {
    return r.percent === null ? '-' : r.percent + '% (' + r.done + '/' + r.total + '일)';
  }

  var Rate = {
    addDays: addDays, diffDays: diffDays, isDate: isDate, todayKST: todayKST,
    endDate: endDate, phase: phase, personalStart: personalStart, editableDates: editableDates,
    calcMember: calcMember, calcTeam: calcTeam,
    formatPercent: formatPercent, formatRate: formatRate
  };
  root.Rate = Rate;
  if (typeof module !== 'undefined' && module.exports) module.exports = Rate;
})(typeof window !== 'undefined' ? window : globalThis);

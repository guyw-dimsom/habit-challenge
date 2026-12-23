/* 설정값. 날짜·기간·입력 길이는 apps-script/Code.gs에도 같은 값을 둔다. 최종 기준은 서버. */
(function (root) {
  'use strict';
  var CONFIG = Object.freeze({
    TITLE: '아주 작은 습관의 힘 챌린지',
    DECLARATION_DEADLINE: '2026-12-25', // 이 날까지 선언 수정 가능
    START_DATE: '2026-12-26',
    DAYS: 21,                           // 종료일 2027-01-15
    BACKFILL_DAYS: 1,                   // 소급 입력 (어제까지)
    NICKNAME_MAX: 12,
    DECLARATION_MAX: 100,
    BONUS_MAX: 50,
    API_URL: 'https://script.google.com/macros/s/AKfycbyy6UL5ql2z-vnIs7ZwkKH-BvqbAIBlz-Axchk6KmsSCwy9fzaeCMuE8ngtxgLtfY-C/exec', // Apps Script 웹 앱 URL. 비우면 시험(모의) 모드
    MOCK_JOIN_CODE: 'test'              // 시험 모드 전용 참여 코드 (실제 코드를 적지 말 것)
  });
  root.CONFIG = CONFIG;
  if (typeof module !== 'undefined' && module.exports) module.exports = CONFIG;
})(typeof window !== 'undefined' ? window : globalThis);

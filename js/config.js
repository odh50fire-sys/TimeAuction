/**
 * 데블스 플랜 2 <시간 경매> 기본 설정 및 상수 정의
 */

export const DEFAULT_CONFIG = {
  maxPlayers: 4,              // 참가 플레이어 수 (2 ~ 10, 기본 4)
  totalRounds: 19,            // 총 경매 라운드 수 (10 ~ 19, 기본 19)
  initialTimeSec: 600,        // 초기 지급 시간 (초) (기본 600초 = 10분)
  countdownSec: 5,            // 포기 가능 카운트다운 (3 ~ 10초, 기본 5초)
  timePrecision: 0.1,         // 시간 기록 및 동점 판정 단위 (0.1 | 0.5 | 1.0)
  showMyRemainingTime: false, // 본인 잔여 시간 표시 여부 (방송 기준: false)
  showElapsedDuringBid: true, // 입찰 진행 중 경과 시간 표시 여부
  showMyRoundHistory: true,   // 결과 화면 내 라운드별 소모 시간 표시 여부
  revealLevel: 'standard',    // 라운드 종료 후 공개 범위 ('minimal' | 'standard')
  tieRule: 'burn',            // 동점 시 처리 ('burn': 유찰 소멸 | 'rollover': 이월)
  cooldownMs: 250             // 버튼 연타 방지 쿨타임 (200 ~ 300ms)
};

export const CONFIG_LIMITS = {
  maxPlayers: { min: 2, max: 10 },
  totalRounds: { min: 1, max: 19 },
  initialTimeOptions: [180, 300, 600, 900],
  countdownSec: { min: 3, max: 10 },
  timePrecisionOptions: [0.1, 0.5, 1.0],
  revealLevelOptions: ['standard', 'minimal'],
  tieRuleOptions: ['burn', 'rollover']
};

export const ROOM_STATUS = {
  WAITING: 'waiting',
  COUNTDOWN: 'countdown',
  BIDDING: 'bidding',
  RESULT: 'result',
  FINISHED: 'finished'
};

export const PLAYER_ACTION = {
  IDLE: 'idle',
  READY: 'ready',
  FOLDED: 'folded',
  RELEASED: 'released',
  ELIMINATED: 'eliminated'
};

/**
 * requestAnimationFrame 기반 타이머 및 시간 정밀도(timePrecision) 유틸리티
 */
import { getSyncedNow } from './firebase-config.js';

let rafId = null;

/**
 * timePrecision 단위로 시간을 내림(floor) 처리하여 일관된 기준 유지
 * 부동소수점 오차 방지를 위해 정수 연산 후 나눗셈
 */
export function quantizeTime(seconds, precision = 0.1) {
  const safeSec = Math.max(0, seconds);
  const factor = Math.round(1 / precision);
  return Math.floor(safeSec * factor + 1e-9) / factor;
}

/**
 * 소수점 자릿수에 맞춰 문자열 포맷팅 (예: 12.4s)
 */
export function formatSeconds(seconds, precision = 0.1) {
  const q = quantizeTime(seconds, precision);
  const decimals = precision < 1 ? 1 : 0;
  return q.toFixed(decimals);
}

/**
 * 초 단위를 MM:SS.d 형태로 포맷팅 (최종 결과/잔여 시간 표시용)
 */
export function formatMinutesSeconds(totalSec, precision = 0.1) {
  const q = quantizeTime(totalSec, precision);
  const mins = Math.floor(q / 60);
  const secs = q % 60;
  const decimals = precision < 1 ? 1 : 0;
  const secStr = secs.toFixed(decimals).padStart(decimals ? 4 : 2, '0');
  return `${String(mins).padStart(2, '0')}:${secStr}`;
}

/**
 * requestAnimationFrame 루프 시작
 * @param {Function} onTick - 매 프레임 (syncedNow) => void 콜백
 */
export function startTimerLoop(onTick) {
  stopTimerLoop();
  function loop() {
    onTick(getSyncedNow());
    rafId = requestAnimationFrame(loop);
  }
  rafId = requestAnimationFrame(loop);
}

/**
 * requestAnimationFrame 루프 중지
 */
export function stopTimerLoop() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

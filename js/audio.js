/**
 * Web Audio API 코드 합성음, 진동(Haptics), Screen Wake Lock 관리
 */

let audioCtx = null;
let wakeLock = null;
let isMuted = false;

export function unlockAudio() {
  if (!audioCtx) {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (AudioContext) {
      audioCtx = new AudioContext();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
}

export function setMuted(muted) {
  isMuted = muted;
}

export function getMuted() {
  return isMuted;
}

function playTone({ freq = 440, type = 'sine', duration = 0.1, gain = 0.15, slideTo = null }) {
  if (isMuted) return;
  unlockAudio();
  if (!audioCtx) return;

  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const gainNode = audioCtx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (slideTo) {
    osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
  }

  gainNode.gain.setValueAtTime(gain, now);
  gainNode.gain.exponentialRampToValueAtTime(0.001, now + duration);

  osc.connect(gainNode);
  gainNode.connect(audioCtx.destination);

  osc.start(now);
  osc.stop(now + duration);
}

// [누르기] 묵직한 클릭음
export function playReadySound() {
  playTone({ freq: 180, slideTo: 90, type: 'triangle', duration: 0.12, gain: 0.25 });
  vibrate(30);
}

// 카운트다운 틱 소리
export function playCountdownTickSound(isFinal = false) {
  if (isFinal) {
    playTone({ freq: 880, type: 'square', duration: 0.18, gain: 0.15 });
    vibrate(40);
  } else {
    playTone({ freq: 520, type: 'sine', duration: 0.08, gain: 0.12 });
    vibrate(20);
  }
}

// [포기] 하강 톤
export function playFoldSound() {
  playTone({ freq: 320, slideTo: 140, type: 'sine', duration: 0.16, gain: 0.18 });
  vibrate(25);
}

// [떼기] 기계식 차단음
export function playReleaseSound() {
  playTone({ freq: 640, slideTo: 120, type: 'sawtooth', duration: 0.14, gain: 0.2 });
  vibrate(80);
}

// 낙찰/유찰 결과 저음 임팩트
export function playResultSound(isDraw = false) {
  if (isDraw) {
    playTone({ freq: 150, slideTo: 110, type: 'sawtooth', duration: 0.35, gain: 0.2 });
  } else {
    playTone({ freq: 220, slideTo: 440, type: 'triangle', duration: 0.28, gain: 0.22 });
  }
}

export function vibrate(ms) {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(ms);
    } catch (_) {
      // iOS 등 미지원 환경 무시
    }
  }
}

// Screen Wake Lock 요청 (경매 중 화면 꺼짐 방지)
export async function requestWakeLock() {
  if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
  try {
    if (!wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => {
        wakeLock = null;
      });
    }
  } catch (_) {
    // 권한 거부 또는 배터리 절약 모드 등 무시
  }
}

export async function releaseWakeLock() {
  if (wakeLock) {
    try {
      await wakeLock.release();
    } catch (_) {}
    wakeLock = null;
  }
}

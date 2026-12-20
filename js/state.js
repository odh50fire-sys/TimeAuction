/**
 * 방 생성/입장, Firebase 실시간 구독, 상태 전이 및 승자 판정 엔진
 */
import {
  getDb,
  getSyncedNow,
  ref,
  onValue,
  set,
  get,
  update,
  onDisconnect,
  remove
} from './firebase-config.js';
import { DEFAULT_CONFIG, ROOM_STATUS, PLAYER_ACTION } from './config.js';
import { quantizeTime } from './timer.js';

let currentRoomId = null;
let currentPlayerId = null;
let unsubscribeRoom = null;
let roomDataCache = null;
let isTransitioning = false;

function generateId(prefix = 'p_') {
  return prefix + Math.random().toString(36).substring(2, 8);
}

function generateRoomCode() {
  return '123456';
}

export function getCurrentRoomId() {
  return currentRoomId;
}

export function getCurrentPlayerId() {
  return currentPlayerId;
}

export function getRoomData() {
  return roomDataCache;
}

export function getRemainingTimeSec(player, config) {
  if (!player || !config) return 0;
  return Math.max(0, config.initialTimeSec - (player.totalUsedSec || 0));
}

/**
 * 방 생성 (호스트)
 */
export async function createRoom(nickname) {
  const db = getDb();
  if (!db) throw new Error('Firebase가 설정되지 않았습니다.');

  const roomId = generateRoomCode();
  const playerId = generateId('p_');
  const now = getSyncedNow();

  const initialRoom = {
    meta: {
      hostId: playerId,
      createdAt: now,
      status: ROOM_STATUS.WAITING,
      isLobby: true
    },
    config: { ...DEFAULT_CONFIG },
    state: {
      currentRound: 1,
      carryOverTokens: 1,
      roundStartTime: null,
      resultReadyAt: null
    },
    players: {
      [playerId]: {
        name: nickname.trim() || '호스트',
        joinedAt: now,
        isHost: true,
        tokens: 0,
        totalUsedSec: 0.0,
        action: PLAYER_ACTION.IDLE,
        lastBidSec: 0.0,
        releasedAt: null
      }
    },
    history: {}
  };

  await set(ref(db, `rooms/${roomId}`), initialRoom);
  onDisconnect(ref(db, `rooms/${roomId}/players/${playerId}`)).remove();
  currentRoomId = roomId;
  currentPlayerId = playerId;
  saveSession(roomId, playerId);
  return { roomId, playerId };
}

/**
 * 방 입장 (참가자)
 */
export async function joinRoom(roomIdInput, nickname) {
  const db = getDb();
  if (!db) throw new Error('Firebase가 설정되지 않았습니다.');

  const roomId = roomIdInput.trim().toUpperCase();
  const roomRef = ref(db, `rooms/${roomId}`);
  const snap = await get(roomRef);

  if (!snap.exists()) {
    throw new Error('존재하지 않는 방 코드입니다.');
  }

  const room = snap.val();
  const players = room.players || {};
  const playerCount = Object.keys(players).length;
  const maxPlayers = room.config?.maxPlayers || DEFAULT_CONFIG.maxPlayers;

  if (!room.meta?.isLobby) {
    throw new Error('이미 게임이 시작된 방입니다.');
  }
  if (playerCount >= maxPlayers) {
    throw new Error(`방 정원(${maxPlayers}명)이 가득 찼습니다.`);
  }

  const playerId = generateId('p_');
  const now = getSyncedNow();

  await set(ref(db, `rooms/${roomId}/players/${playerId}`), {
    name: nickname.trim() || `플레이어${playerCount + 1}`,
    joinedAt: now,
    isHost: false,
    tokens: 0,
    totalUsedSec: 0.0,
    action: PLAYER_ACTION.IDLE,
    lastBidSec: 0.0,
    releasedAt: null
  });
  onDisconnect(ref(db, `rooms/${roomId}/players/${playerId}`)).remove();

  currentRoomId = roomId;
  currentPlayerId = playerId;
  saveSession(roomId, playerId);
  return { roomId, playerId };
}

/**
 * 세션 저장/복원 (새로고침 대응)
 */
function saveSession(roomId, playerId) {
  try {
    sessionStorage.setItem('ta_roomId', roomId);
    sessionStorage.setItem('ta_playerId', playerId);
  } catch (_) {}
}

export function loadSavedSession() {
  try {
    return {
      roomId: sessionStorage.getItem('ta_roomId'),
      playerId: sessionStorage.getItem('ta_playerId')
    };
  } catch (_) {
    return { roomId: null, playerId: null };
  }
}

export function clearSession() {
  currentRoomId = null;
  currentPlayerId = null;
  roomDataCache = null;
  if (unsubscribeRoom) {
    unsubscribeRoom();
    unsubscribeRoom = null;
  }
  try {
    sessionStorage.removeItem('ta_roomId');
    sessionStorage.removeItem('ta_playerId');
  } catch (_) {}
}

export function restoreSessionIds(roomId, playerId) {
  currentRoomId = roomId;
  currentPlayerId = playerId;
}

/**
 * 방 나가기: Firebase 참가자 목록에서 삭제 및 호스트 위임 후 세션 초기화
 */
/**
 * 호스트: 특정 플레이어 내보내기
 */
export async function kickPlayer(targetPlayerId) {
  if (!currentRoomId || !targetPlayerId) return;
  const db = getDb();
  if (!db) return;
  await remove(ref(db, `rooms/${currentRoomId}/players/${targetPlayerId}`));
}

export async function leaveRoomAndCleanup() {
  const roomId = currentRoomId;
  const playerId = currentPlayerId;
  const db = getDb();

  if (db && roomId && playerId) {
    try {
      await remove(ref(db, `rooms/${roomId}/players/${playerId}`));
      const snap = await get(ref(db, `rooms/${roomId}`));
      if (snap.exists()) {
        const roomData = snap.val();
        const remainingIds = Object.keys(roomData.players || {});
        if (remainingIds.length === 0) {
          await remove(ref(db, `rooms/${roomId}`));
        } else if (roomData.meta?.hostId === playerId) {
          const nextHostId = remainingIds[0];
          await update(ref(db, `rooms/${roomId}`), {
            'meta/hostId': nextHostId,
            [`players/${nextHostId}/isHost`]: true
          });
        }
      }
    } catch (err) {
      console.error('[leaveRoomAndCleanup]', err);
    }
  }

  clearSession();
}

/**
 * 방 실시간 구독
 */
export function subscribeRoom(roomId, onUpdate) {
  const db = getDb();
  if (!db) return;

  if (unsubscribeRoom) {
    unsubscribeRoom();
  }

  const roomRef = ref(db, `rooms/${roomId}`);
  if (currentPlayerId) {
    onDisconnect(ref(db, `rooms/${roomId}/players/${currentPlayerId}`)).remove();
  }
  unsubscribeRoom = onValue(roomRef, (snap) => {
    if (!snap.exists()) {
      roomDataCache = null;
      onUpdate(null);
      return;
    }
    const data = snap.val();
    roomDataCache = data;
    onUpdate(data);

    // 호스트 클라이언트인 경우 상태 전이 검사
    if (currentPlayerId && data.meta?.hostId === currentPlayerId && !data.meta?.isLobby) {
      evaluateHostTransitions(roomId, data);
    }
  });
}

/**
 * 호스트: 로비 설정(config) 업데이트
 */
export async function updateRoomConfig(partialConfig) {
  if (!currentRoomId) return;
  const db = getDb();
  await update(ref(db, `rooms/${currentRoomId}/config`), partialConfig);
}

/**
 * 호스트: 로비에서 게임 시작
 */
export async function startGameFromLobby() {
  if (!currentRoomId) return;
  const db = getDb();
  await update(ref(db, `rooms/${currentRoomId}/meta`), {
    isLobby: false,
    status: ROOM_STATUS.WAITING
  });
}

/**
 * 플레이어 액션: [누르기] (준비 완료)
 */
export async function setPlayerReady() {
  if (!currentRoomId || !currentPlayerId) return;
  const db = getDb();
  await update(ref(db, `rooms/${currentRoomId}/players/${currentPlayerId}`), {
    action: PLAYER_ACTION.READY,
    lastBidSec: 0.0,
    releasedAt: null
  });
}

/**
 * 플레이어 액션: [포기] (카운트다운 중)
 */
export async function setPlayerFolded() {
  if (!currentRoomId || !currentPlayerId) return;
  const db = getDb();
  await update(ref(db, `rooms/${currentRoomId}/players/${currentPlayerId}`), {
    action: PLAYER_ACTION.FOLDED,
    lastBidSec: 0.0,
    releasedAt: null
  });
}

/**
 * 플레이어 액션: [떼기] (입찰 종료)
 */
export async function setPlayerReleased(releasedAtMs) {
  if (!currentRoomId || !currentPlayerId || !roomDataCache) return;
  const db = getDb();
  const config = roomDataCache.config || DEFAULT_CONFIG;
  const player = roomDataCache.players?.[currentPlayerId];
  const roundStartTime = roomDataCache.state?.roundStartTime;

  if (!player || !roundStartTime) return;
  if (player.action === PLAYER_ACTION.RELEASED || player.action === PLAYER_ACTION.FOLDED) return;

  const remaining = getRemainingTimeSec(player, config);
  const rawElapsedSec = Math.max(0, (releasedAtMs - roundStartTime) / 1000);
  const clampedSec = Math.min(rawElapsedSec, remaining);
  const bidSec = quantizeTime(clampedSec, config.timePrecision);

  await update(ref(db, `rooms/${currentRoomId}/players/${currentPlayerId}`), {
    action: PLAYER_ACTION.RELEASED,
    releasedAt: releasedAtMs,
    lastBidSec: bidSec
  });
}

/**
 * 호스트 전용: 상태 전이 및 승자 판정
 */
async function evaluateHostTransitions(roomId, data) {
  if (isTransitioning) return;
  const db = getDb();
  const status = data.meta?.status;
  const players = data.players || {};
  const config = data.config || DEFAULT_CONFIG;
  const state = data.state || {};

  const activePlayers = Object.entries(players).filter(
    ([, p]) => p.action !== PLAYER_ACTION.ELIMINATED
  );

  if (activePlayers.length === 0) return;

  // 1. WAITING -> COUNTDOWN (모든 생존 플레이어가 READY)
  if (status === ROOM_STATUS.WAITING) {
    const allReady = activePlayers.every(([, p]) => p.action === PLAYER_ACTION.READY);
    if (allReady) {
      isTransitioning = true;
      try {
        const roundStartTime = getSyncedNow() + config.countdownSec * 1000;
        await update(ref(db, `rooms/${roomId}`), {
          'meta/status': ROOM_STATUS.COUNTDOWN,
          'state/roundStartTime': roundStartTime,
          'state/resultReadyAt': null
        });
      } finally {
        isTransitioning = false;
      }
    }
    return;
  }

  // 2. BIDDING -> RESULT (모든 생존 플레이어가 FOLDED 또는 RELEASED)
  if (status === ROOM_STATUS.BIDDING || status === ROOM_STATUS.COUNTDOWN) {
    const allDone = activePlayers.every(
      ([, p]) => p.action === PLAYER_ACTION.FOLDED || p.action === PLAYER_ACTION.RELEASED
    );

    if (allDone && (status === ROOM_STATUS.BIDDING || status === ROOM_STATUS.COUNTDOWN)) {
      isTransitioning = true;
      const anyZeroExhausted = activePlayers.some(
        ([, p]) => p.action === PLAYER_ACTION.RELEASED && getRemainingTimeSec(p, config) <= (p.lastBidSec || 0)
      );
      const delayMs = status === ROOM_STATUS.BIDDING && anyZeroExhausted ? 2000 : 0;

      const runFinalize = async () => {
        try {
          await finalizeRound(roomId, roomDataCache || data);
        } finally {
          isTransitioning = false;
        }
      };

      if (delayMs > 0) {
        setTimeout(runFinalize, delayMs);
      } else {
        await runFinalize();
      }
    }
    return;
  }

  // 3. RESULT -> WAITING / FINISHED (모든 생존 플레이어가 다음 라운드 준비 완료)
  if (status === ROOM_STATUS.RESULT) {
    const allNextReady = activePlayers.every(([, p]) => p.action === PLAYER_ACTION.READY);
    if (allNextReady) {
      isTransitioning = true;
      try {
        await proceedToNextRound();
      } finally {
        isTransitioning = false;
      }
    }
  }
}

/**
 * 플레이어 액션: RESULT 화면에서 [다음 라운드 준비]
 */
export async function setPlayerNextRoundReady() {
  if (!currentRoomId || !currentPlayerId) return;
  const db = getDb();
  await update(ref(db, `rooms/${currentRoomId}/players/${currentPlayerId}`), {
    action: PLAYER_ACTION.READY
  });
}

/**
 * 호스트: 카운트다운 종료 시 BIDDING 상태로 전환
 */
export async function transitionToBiddingIfHost() {
  if (!currentRoomId || !roomDataCache || isTransitioning) return;
  if (roomDataCache.meta?.hostId !== currentPlayerId) return;
  if (roomDataCache.meta?.status !== ROOM_STATUS.COUNTDOWN) return;

  isTransitioning = true;
  try {
    const db = getDb();
    await update(ref(db, `rooms/${currentRoomId}/meta`), {
      status: ROOM_STATUS.BIDDING
    });
  } finally {
    isTransitioning = false;
  }
}

/**
 * 라운드 결과 정산 및 DB 기록 (올페이 차감 + 동점 유찰/이월)
 */
async function finalizeRound(roomId, data) {
  const db = getDb();
  const players = data.players || {};
  const config = data.config || DEFAULT_CONFIG;
  const state = data.state || {};
  const currentRound = state.currentRound || 1;
  const carryOverTokens = state.carryOverTokens || 1;

  const bids = {};
  let maxBid = -1;
  let topPlayers = [];

  const updates = {};

  Object.entries(players).forEach(([pid, p]) => {
    if (p.action === PLAYER_ACTION.ELIMINATED) return;

    const bidSec = p.action === PLAYER_ACTION.RELEASED ? (p.lastBidSec || 0) : 0;
    bids[pid] = {
      name: p.name,
      status: p.action === PLAYER_ACTION.FOLDED ? 'folded' : 'released',
      bidSec
    };

    // 올페이(All-pay): 사용한 시간만큼 누적 사용 시간에 합산
    if (p.action === PLAYER_ACTION.RELEASED && bidSec > 0) {
      const newTotalUsed = quantizeTime((p.totalUsedSec || 0) + bidSec, config.timePrecision);
      updates[`players/${pid}/totalUsedSec`] = newTotalUsed;
    }

    if (p.action === PLAYER_ACTION.RELEASED) {
      if (bidSec > maxBid) {
        maxBid = bidSec;
        topPlayers = [pid];
      } else if (bidSec === maxBid) {
        topPlayers.push(pid);
      }
    }
  });

  // 승자/유찰 판정
  let isDraw = false;
  let winnerId = null;
  let winnerName = null;
  let tokensAwarded = 0;
  let nextCarryOver = 1;

  if (topPlayers.length === 0 || maxBid <= 0) {
    // 전원 포기 또는 전원 0초 -> 유찰
    isDraw = true;
    if (config.tieRule === 'rollover') {
      nextCarryOver = carryOverTokens + 1;
    }
  } else if (topPlayers.length > 1) {
    // 동점 -> 유찰
    isDraw = true;
    if (config.tieRule === 'rollover') {
      nextCarryOver = carryOverTokens + 1;
    }
  } else {
    // 단독 최고 입찰자 낙찰
    winnerId = topPlayers[0];
    winnerName = players[winnerId].name;
    tokensAwarded = carryOverTokens;
    updates[`players/${winnerId}/tokens`] = (players[winnerId].tokens || 0) + tokensAwarded;
    nextCarryOver = 1;
  }

  updates[`history/round_${currentRound}`] = {
    round: currentRound,
    winnerId,
    winnerName,
    isDraw,
    allFolded: topPlayers.length === 0,
    tokensAwarded,
    bids
  };

  updates['state/carryOverTokens'] = nextCarryOver;
  updates['state/resultReadyAt'] = getSyncedNow() + 1500; // 1.5초 암전 연출
  updates['meta/status'] = ROOM_STATUS.RESULT;

  await update(ref(db, `rooms/${roomId}`), updates);
}

/**
 * 호스트 또는 강제 진행: 다음 라운드 진행 또는 게임 종료
 */
export async function proceedToNextRound(force = false) {
  if (!currentRoomId || !roomDataCache) return;
  if (!force && roomDataCache.meta?.hostId !== currentPlayerId) return;

  const db = getDb();
  const config = roomDataCache.config || DEFAULT_CONFIG;
  const currentRound = roomDataCache.state?.currentRound || 1;
  const nextRound = currentRound + 1;

  if (nextRound > config.totalRounds) {
    await update(ref(db, `rooms/${currentRoomId}/meta`), {
      status: ROOM_STATUS.FINISHED
    });
    return;
  }

  const updates = {
    'meta/status': ROOM_STATUS.WAITING,
    'state/currentRound': nextRound,
    'state/roundStartTime': null,
    'state/resultReadyAt': null
  };

  const players = roomDataCache.players || {};
  Object.entries(players).forEach(([pid]) => {
    updates[`players/${pid}/action`] = PLAYER_ACTION.IDLE;
    updates[`players/${pid}/lastBidSec`] = 0.0;
    updates[`players/${pid}/releasedAt`] = null;
  });

  await update(ref(db, `rooms/${currentRoomId}`), updates);
}

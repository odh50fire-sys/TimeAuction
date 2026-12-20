/**
 * DOM 렌더링, pointerdown + 250ms 쿨타임 이벤트 바인딩, 모달 및 전광판(?view=board)
 */
import { initFirebase, isFirebaseConfigured, getSyncedNow } from './firebase-config.js?v=20261220';
import { DEFAULT_CONFIG, ROOM_STATUS, PLAYER_ACTION } from './config.js?v=20261220';
import {
  createRoom,
  joinRoom,
  subscribeRoom,
  updateRoomConfig,
  startGameFromLobby,
  setPlayerReady,
  setPlayerFolded,
  setPlayerReleased,
  transitionToBiddingIfHost,
  setPlayerNextRoundReady,
  proceedToNextRound,
  getCurrentRoomId,
  getCurrentPlayerId,
  getRoomData,
  getRemainingTimeSec,
  loadSavedSession,
  restoreSessionIds,
  clearSession,
  leaveRoomAndCleanup,
  kickPlayer
} from './state.js?v=20261220';
import {
  formatSeconds,
  formatMinutesSeconds,
  startTimerLoop,
  stopTimerLoop
} from './timer.js?v=20261220';
import {
  unlockAudio,
  playReadySound,
  playCountdownTickSound,
  playFoldSound,
  playReleaseSound,
  playResultSound,
  requestWakeLock,
  releaseWakeLock
} from './audio.js?v=20261220';

// DOM 요소
const elWarning = document.getElementById('firebase-warning');
const viewLanding = document.getElementById('view-landing');
const viewLobby = document.getElementById('view-lobby');
const viewPlay = document.getElementById('view-play');
const viewBoard = document.getElementById('view-board');

const inputNickname = document.getElementById('input-nickname');
const inputRoomCode = document.getElementById('input-room-code');
const btnCreateRoom = document.getElementById('btn-create-room');
const btnJoinRoom = document.getElementById('btn-join-room');
const landingError = document.getElementById('landing-error');

const lobbyRoomCode = document.getElementById('lobby-room-code');
const lobbyPlayerCount = document.getElementById('lobby-player-count');
const lobbyPlayerList = document.getElementById('lobby-player-list');
const lobbyConfigSummary = document.getElementById('lobby-config-summary');
const lobbySummaryCard = document.getElementById('lobby-summary-card');
const lobbyConfigPanel = document.getElementById('lobby-config-panel');
const btnStartGame = document.getElementById('btn-start-game');
const lobbyWaitMsg = document.getElementById('lobby-wait-msg');
const btnCopyCode = document.getElementById('btn-copy-code');
const btnOpenBoard = document.getElementById('btn-open-board');
const btnLeaveRoom = document.getElementById('btn-leave-room');

const playRoundBadge = document.getElementById('play-round-badge');
const playMyTokens = document.getElementById('play-my-tokens');
const playMainFocus = document.getElementById('play-main-focus');
const playZeroNotice = document.getElementById('play-zero-notice');
const playMyRemaining = document.getElementById('play-my-remaining');
const btnActionMain = document.getElementById('btn-action-main');
const btnNextRound = document.getElementById('btn-next-round');
const btnForceNext = document.getElementById('btn-force-next');
const btnOpenHistory = document.getElementById('btn-open-history');
const btnExitPlay = document.getElementById('btn-exit-play');

const modalHistory = document.getElementById('modal-history');
const btnCloseHistory = document.getElementById('btn-close-history');
const historyModalBody = document.getElementById('history-modal-body');

const boardRoundTitle = document.getElementById('board-round-title');
const boardStatusBadge = document.getElementById('board-status-badge');
const boardPlayersGrid = document.getElementById('board-players-grid');
const boardHistoryTable = document.getElementById('board-history-table');

let lastActionClickTime = 0;
let lastCountdownInt = null;
let lastResultRoundPlayed = null;
let isBoardMode = false;

function showView(target) {
  [viewLanding, viewLobby, viewPlay, viewBoard].forEach((v) => v.classList.add('hidden'));
  target.classList.remove('hidden');
}

function init() {
  if (!isFirebaseConfigured()) {
    elWarning.classList.remove('hidden');
  } else {
    initFirebase();
  }

  const params = new URLSearchParams(window.location.search);
  const viewParam = params.get('view');
  const roomParam = params.get('room');

  if (viewParam === 'board' && roomParam) {
    isBoardMode = true;
    showView(viewBoard);
    subscribeRoom(roomParam.toUpperCase(), renderBoardMode);
    return;
  }

  if (roomParam) {
    inputRoomCode.value = roomParam.toUpperCase();
  } else {
    try {
      const savedNick = localStorage.getItem('ta_last_nickname');
      const savedCode = localStorage.getItem('ta_last_room_code');
      if (savedNick) inputNickname.value = savedNick;
      inputRoomCode.value = savedCode || '123456';
    } catch (_) {
      inputRoomCode.value = '123456';
    }
  }

  bindEvents();

  // 새로고침 세션 복원
  const saved = loadSavedSession();
  if (saved.roomId && saved.playerId && isFirebaseConfigured()) {
    restoreSessionIds(saved.roomId, saved.playerId);
    subscribeRoom(saved.roomId, handleRoomUpdate);
  }
}

function bindEvents() {
  btnCreateRoom.addEventListener('click', async () => {
    unlockAudio();
    landingError.textContent = '';
    btnCreateRoom.disabled = true;
    btnCreateRoom.textContent = '방 생성 중...';
    try {
      localStorage.setItem('ta_last_nickname', inputNickname.value.trim());
    } catch (_) {}
    try {
      const { roomId } = await createRoom(inputNickname.value);
      try {
        localStorage.setItem('ta_last_room_code', roomId);
      } catch (_) {}
      subscribeRoom(roomId, handleRoomUpdate);
    } catch (err) {
      landingError.textContent = err.message || '방 생성 중 오류가 발생했습니다.';
    } finally {
      btnCreateRoom.disabled = false;
      btnCreateRoom.textContent = '방 만들기 (호스트)';
    }
  });

  btnJoinRoom.addEventListener('click', async () => {
    unlockAudio();
    landingError.textContent = '';
    try {
      localStorage.setItem('ta_last_nickname', inputNickname.value.trim());
      localStorage.setItem('ta_last_room_code', inputRoomCode.value.trim().toUpperCase());
    } catch (_) {}
    try {
      const { roomId } = await joinRoom(inputRoomCode.value, inputNickname.value);
      subscribeRoom(roomId, handleRoomUpdate);
    } catch (err) {
      landingError.textContent = err.message;
    }
  });

  btnCopyCode.addEventListener('click', () => {
    const code = getCurrentRoomId();
    if (code && navigator.clipboard) {
      navigator.clipboard.writeText(code);
      btnCopyCode.textContent = '복사됨!';
      setTimeout(() => (btnCopyCode.textContent = '코드 복사'), 1500);
    }
  });

  btnOpenBoard.addEventListener('click', () => {
    const code = getCurrentRoomId();
    if (code) {
      window.open(`?view=board&room=${code}`, '_blank');
    }
  });

  async function exitToLanding() {
    try {
      stopTimerLoop();
      releaseWakeLock();
      document.body.classList.remove('state-countdown', 'state-bidding');
      await leaveRoomAndCleanup();
    } catch (e) {
      console.error('[Exit error]', e);
      clearSession();
    }
    showView(viewLanding);
  }

  btnLeaveRoom?.addEventListener('click', exitToLanding);
  btnExitPlay?.addEventListener('click', exitToLanding);

  // 호스트 설정 변경 바인딩
  const cfgFields = [
    'maxPlayers',
    'totalRounds',
    'initialTimeSec',
    'countdownSec',
    'timePrecision',
    'tieRule',
    'showMyRemainingTime',
    'showElapsedDuringBid',
    'showMyRoundHistory',
    'revealLevel'
  ];

  cfgFields.forEach((field) => {
    const el = document.getElementById(`cfg-${field}`);
    if (!el) return;
    el.addEventListener('change', () => {
      let val = el.value;
      if (['maxPlayers', 'totalRounds', 'initialTimeSec', 'countdownSec'].includes(field)) {
        val = parseInt(val, 10);
      } else if (field === 'timePrecision') {
        val = parseFloat(val);
      } else if (['showMyRemainingTime', 'showElapsedDuringBid', 'showMyRoundHistory'].includes(field)) {
        val = val === 'true';
      }
      updateRoomConfig({ [field]: val });
    });
  });

  btnStartGame.addEventListener('click', async () => {
    unlockAudio();
    await startGameFromLobby();
  });

  // 핵심: 지연 없는 pointerdown 입력 + 250ms 쿨타임
  btnActionMain.addEventListener('pointerdown', async (e) => {
    e.preventDefault();
    unlockAudio();

    const room = getRoomData();
    const myId = getCurrentPlayerId();
    if (!room || !myId) return;

    const config = room.config || DEFAULT_CONFIG;
    const now = performance.now();
    if (now - lastActionClickTime < (config.cooldownMs || 250)) {
      return; // 연타 방지
    }
    lastActionClickTime = now;

    const status = room.meta?.status;
    const me = room.players?.[myId];
    if (!me || me.action === PLAYER_ACTION.ELIMINATED) return;

    if (status === ROOM_STATUS.WAITING && me.action === PLAYER_ACTION.IDLE) {
      playReadySound();
      await setPlayerReady();
    } else if (status === ROOM_STATUS.COUNTDOWN && me.action === PLAYER_ACTION.READY) {
      playFoldSound();
      await setPlayerFolded();
    } else if (status === ROOM_STATUS.BIDDING && me.action === PLAYER_ACTION.READY) {
      const releasedAt = getSyncedNow();
      playReleaseSound();
      await setPlayerReleased(releasedAt);
    }
  });

  btnNextRound.addEventListener('click', async () => {
    await setPlayerNextRoundReady();
  });

  btnForceNext?.addEventListener('click', async () => {
    await proceedToNextRound(true);
  });

  btnOpenHistory.addEventListener('click', () => {
    renderHistoryModal();
    modalHistory.classList.remove('hidden');
  });

  btnCloseHistory.addEventListener('click', () => {
    modalHistory.classList.add('hidden');
  });
}

function handleRoomUpdate(room) {
  if (!room) {
    clearSession();
    stopTimerLoop();
    showView(viewLanding);
    return;
  }

  if (room.meta?.isLobby) {
    stopTimerLoop();
    renderLobby(room);
    showView(viewLobby);
  } else {
    requestWakeLock();
    renderPlayView(room);
    showView(viewPlay);
  }
}

function renderLobby(room) {
  const myId = getCurrentPlayerId();
  const isHost = room.meta?.hostId === myId;
  const players = room.players || {};
  const config = room.config || DEFAULT_CONFIG;

  lobbyRoomCode.textContent = getCurrentRoomId();
  lobbyPlayerCount.textContent = `${Object.keys(players).length}/${config.maxPlayers}`;

  lobbyPlayerList.innerHTML = Object.entries(players)
    .map(([pid, p]) => {
      const hostTag = p.isHost ? '<span class="gold-text" style="font-size:0.78rem;">HOST</span>' : '';
      const kickBtn =
        isHost && pid !== myId
          ? `<button class="btn btn-sm btn-ghost btn-kick" data-pid="${pid}" style="padding:2px 8px; font-size:0.72rem;">내보내기</button>`
          : '';
      const meTag = pid === myId ? ' (나)' : '';
      return `<div class="player-item">
        <span>${p.name}${meTag}</span>
        <div style="display:flex; align-items:center; gap:6px;">${hostTag}${kickBtn}</div>
      </div>`;
    })
    .join('');

  lobbyPlayerList.querySelectorAll('.btn-kick').forEach((btn) => {
    btn.addEventListener('click', () => kickPlayer(btn.dataset.pid));
  });

  // 모두에게 보이는 방 설정 요약
  if (lobbyConfigSummary) {
    const initMin = Math.round((config.initialTimeSec || 600) / 60);
    const tieLabel = config.tieRule === 'rollover' ? '이월' : '유찰 소멸';
    lobbyConfigSummary.innerHTML = `
      <div class="summary-chip"><span>인원</span><strong>${config.maxPlayers}명</strong></div>
      <div class="summary-chip"><span>라운드</span><strong>${config.totalRounds}R</strong></div>
      <div class="summary-chip"><span>초기 시간</span><strong>${initMin}분</strong></div>
      <div class="summary-chip"><span>카운트다운</span><strong>${config.countdownSec}초</strong></div>
      <div class="summary-chip"><span>판정 단위</span><strong>${config.timePrecision}초</strong></div>
      <div class="summary-chip"><span>동점 규칙</span><strong>${tieLabel}</strong></div>
    `;
  }

  // 설정값 동기화
  Object.keys(DEFAULT_CONFIG).forEach((key) => {
    const el = document.getElementById(`cfg-${key}`);
    if (el && config[key] !== undefined) {
      el.value = String(config[key]);
      el.disabled = !isHost;
    }
  });

  if (isHost) {
    lobbySummaryCard?.classList.add('hidden');
    lobbyConfigPanel.classList.remove('hidden');
    btnStartGame.classList.remove('hidden');
    lobbyWaitMsg.classList.add('hidden');
  } else {
    lobbySummaryCard?.classList.remove('hidden');
    lobbyConfigPanel.classList.add('hidden');
    btnStartGame.classList.add('hidden');
    lobbyWaitMsg.classList.remove('hidden');
  }
}

function renderPlayView(room) {
  const myId = getCurrentPlayerId();
  const me = room.players?.[myId];
  const players = room.players || {};
  const config = room.config || DEFAULT_CONFIG;
  const state = room.state || {};
  const status = room.meta?.status;
  const isHost = room.meta?.hostId === myId;

  // 비네트 상태 클래스
  document.body.classList.remove('state-countdown', 'state-bidding');
  if (status === ROOM_STATUS.COUNTDOWN) document.body.classList.add('state-countdown');
  if (status === ROOM_STATUS.BIDDING) document.body.classList.add('state-bidding');

  // 상단 바
  const curRound = String(state.currentRound || 1).padStart(2, '0');
  const totRounds = String(config.totalRounds || 19).padStart(2, '0');
  playRoundBadge.textContent = `ROUND ${curRound} / ${totRounds}`;
  playMyTokens.textContent = me?.tokens || 0;
  if (btnOpenHistory) {
    btnOpenHistory.disabled = status !== ROOM_STATUS.FINISHED;
  }

  // 내 잔여 시간 표시 (설정 허용 시)
  if (config.showMyRemainingTime && me) {
    const rem = getRemainingTimeSec(me, config);
    playMyRemaining.textContent = `내 잔여 시간: ${formatMinutesSeconds(rem, config.timePrecision)}`;
    playMyRemaining.classList.remove('hidden');
  } else {
    playMyRemaining.classList.add('hidden');
  }

  // 하단 버튼 상태
  btnActionMain.classList.remove('hidden');
  btnNextRound.classList.add('hidden');
  btnForceNext?.classList.add('hidden');
  btnActionMain.className = 'action-main-btn no-touch-select';
  btnActionMain.disabled = false;

  const myRemSec = me ? getRemainingTimeSec(me, config) : 0;

  // 0초 안내 문구 (시간과 버튼 사이 빨간색 2배 크기 하이라이트)
  if (playZeroNotice) {
    if (myRemSec <= 0 && (status === ROOM_STATUS.WAITING || status === ROOM_STATUS.COUNTDOWN)) {
      playZeroNotice.textContent = '남은 시간이 0초입니다. (참가 시 자동 0초 처리)';
      playZeroNotice.classList.remove('hidden');
    } else if (
      status === ROOM_STATUS.BIDDING &&
      me?.action === PLAYER_ACTION.RELEASED &&
      (myRemSec <= 0 || (me?.lastBidSec || 0) >= myRemSec)
    ) {
      playZeroNotice.textContent = '남은 시간이 0초가 되어 강제 입찰 종료되었습니다.';
      playZeroNotice.classList.remove('hidden');
    } else {
      playZeroNotice.classList.add('hidden');
    }
  }

  if (me?.action === PLAYER_ACTION.ELIMINATED) {
    btnActionMain.disabled = true;
    btnActionMain.innerHTML = `<span>시간 소진</span><span class="btn-sub">관전 중</span>`;
  } else if (status === ROOM_STATUS.WAITING) {
    if (me?.action === PLAYER_ACTION.READY) {
      btnActionMain.disabled = true;
      btnActionMain.classList.add('mode-ready');
      btnActionMain.innerHTML = `<span>준비 완료</span><span class="btn-sub">다른 플레이어 대기 중...</span>`;
    } else {
      btnActionMain.classList.add('mode-ready');
      btnActionMain.innerHTML = `<span>누르기 · 참가</span><span class="btn-sub">터치하여 라운드 준비</span>`;
    }
  } else if (status === ROOM_STATUS.COUNTDOWN) {
    if (me?.action === PLAYER_ACTION.FOLDED) {
      btnActionMain.disabled = true;
      btnActionMain.innerHTML = `<span>포기 완료</span><span class="btn-sub">시간이 차감되지 않습니다</span>`;
    } else {
      btnActionMain.classList.add('mode-fold');
      btnActionMain.innerHTML = `<span>포기 · 시간 보존</span><span class="btn-sub">카운트다운 중 터치 시 불참</span>`;
    }
  } else if (status === ROOM_STATUS.BIDDING) {
    if (me?.action === PLAYER_ACTION.READY) {
      btnActionMain.classList.add('mode-release');
      btnActionMain.innerHTML = `<span>떼기 · 입찰 종료</span><span class="btn-sub">터치 즉시 시간 기록</span>`;
    } else {
      btnActionMain.disabled = true;
      btnActionMain.innerHTML = `<span>입찰 종료됨</span><span class="btn-sub">다른 플레이어 종료 대기 중...</span>`;
    }
  } else if (status === ROOM_STATUS.RESULT) {
    const active = Object.values(players).filter((p) => p.action !== PLAYER_ACTION.ELIMINATED);
    const nextReadyCount = active.filter((p) => p.action === PLAYER_ACTION.READY).length;
    const isMeReady = me?.action === PLAYER_ACTION.READY;

    btnActionMain.classList.add('hidden');
    btnNextRound.classList.remove('hidden');
    btnForceNext?.classList.remove('hidden');

    const mainLabel = isMeReady
      ? '다음 라운드 준비 완료'
      : state.currentRound >= config.totalRounds
      ? '최종 결과 보기'
      : '다음 라운드 준비';

    btnNextRound.disabled = isMeReady;
    btnNextRound.innerHTML = `<div style="display:flex; flex-direction:column; align-items:center; gap:4px;">
      <span style="font-size:1.05rem; font-weight:800;">${mainLabel}</span>
      <span style="font-size:0.8rem; opacity:0.85;">준비 완료 유저 (${nextReadyCount} / ${active.length}명)</span>
    </div>`;
  } else if (status === ROOM_STATUS.FINISHED) {
    btnActionMain.disabled = true;
    btnActionMain.innerHTML = `<span>게임 종료</span><span class="btn-sub">수고하셨습니다</span>`;
  }

  // 중앙 영역 & 타이머 루프
  if (status === ROOM_STATUS.COUNTDOWN || status === ROOM_STATUS.BIDDING) {
    startTimerLoop((syncedNow) => updateLiveTimerFocus(syncedNow));
  } else {
    stopTimerLoop();
    lastCountdownInt = null;
    renderStaticFocus(room);
  }
}

function updateLiveTimerFocus(syncedNow) {
  const room = getRoomData();
  if (!room) {
    stopTimerLoop();
    return;
  }
  const myId = getCurrentPlayerId();
  const me = room.players?.[myId];
  const config = room.config || DEFAULT_CONFIG;
  const state = room.state || {};
  const status = room.meta?.status;
  const roundStartTime = state.roundStartTime;

  if (status !== ROOM_STATUS.COUNTDOWN && status !== ROOM_STATUS.BIDDING) {
    stopTimerLoop();
    return;
  }
  if (!roundStartTime) return;

  if (status === ROOM_STATUS.COUNTDOWN) {
    const remainMs = roundStartTime - syncedNow;
    if (remainMs <= 0) {
      transitionToBiddingIfHost();
      return;
    }
    const secCeil = Math.ceil(remainMs / 1000);
    if (secCeil !== lastCountdownInt) {
      lastCountdownInt = secCeil;
      playCountdownTickSound(secCeil === 1);
    }
    playMainFocus.innerHTML = `
      <div class="focus-label crimson-text">입찰 시작까지 (포기 가능)</div>
      <div class="focus-big-number tabular-nums crimson-text">${secCeil}</div>
      <div class="focus-sub">표식 ${state.carryOverTokens || 1}개</div>
    `;
  } else if (status === ROOM_STATUS.BIDDING) {
    const elapsedSec = Math.max(0, (syncedNow - roundStartTime) / 1000);

    // 잔여 시간 소진 자동 종료 체크
    let forceStoppedNotice = '';
    if (me) {
      const rem = getRemainingTimeSec(me, config);
      if (me.action === PLAYER_ACTION.READY && elapsedSec >= rem) {
        playReleaseSound();
        setPlayerReleased(syncedNow);
        forceStoppedNotice = `<div class="crimson-text" style="font-size:1.25rem; font-weight:800; margin-top:14px;">남은시간이 없어 강제 종료됨</div>`;
      } else if (me.action === PLAYER_ACTION.RELEASED && (rem <= 0 || (me.lastBidSec || 0) >= rem)) {
        forceStoppedNotice = `<div class="crimson-text" style="font-size:1.25rem; font-weight:800; margin-top:14px;">남은시간이 없어 강제 종료됨</div>`;
      }
    }

    if (config.showElapsedDuringBid) {
      const formatted = formatSeconds(elapsedSec, config.timePrecision);
      playMainFocus.innerHTML = `
        <div class="focus-label crimson-text">BIDDING IN PROGRESS</div>
        <div class="focus-big-number tabular-nums">${formatted}<span style="font-size:2rem;">s</span></div>
        ${forceStoppedNotice || '<div class="focus-sub">원하는 시점에 [떼기]를 누르세요</div>'}
      `;
    } else {
      playMainFocus.innerHTML = `
        <div class="bidding-wave"><span class="crimson-text" style="font-weight:800;">BIDDING</span></div>
        ${forceStoppedNotice || '<div class="focus-sub">경과 시간 비공개 모드</div>'}
      `;
    }
  }
}

function renderStaticFocus(room) {
  const players = room.players || {};
  const config = room.config || DEFAULT_CONFIG;
  const state = room.state || {};
  const status = room.meta?.status;

  if (status === ROOM_STATUS.WAITING) {
    const active = Object.values(players).filter((p) => p.action !== PLAYER_ACTION.ELIMINATED);
    const readyCount = active.filter((p) => p.action === PLAYER_ACTION.READY).length;
    playMainFocus.innerHTML = `
      <div class="focus-label">ROUND ${state.currentRound || 1}</div>
      <div class="focus-big-number tabular-nums" style="font-size:2.4rem;">대기 중 (${readyCount}/${active.length})</div>
      <div class="focus-sub">이번 라운드 표식: <span class="gold-text">${state.carryOverTokens || 1}개</span></div>
    `;
  } else if (status === ROOM_STATUS.RESULT || status === ROOM_STATUS.FINISHED) {
    const myId = getCurrentPlayerId();
    const roundKey = `round_${state.currentRound}`;
    const roundResult = room.history?.[roundKey];

    if (status === ROOM_STATUS.RESULT && roundResult && lastResultRoundPlayed !== roundKey) {
      lastResultRoundPlayed = roundKey;
      playResultSound(roundResult.isDraw);
    }

    const headerLabel =
      status === ROOM_STATUS.FINISHED
        ? `<div class="focus-label gold-text">FINAL RESULT · 최종 결과</div>
           <div class="focus-big-number gold-text" style="font-size:2.2rem; margin-bottom:10px;">게임 종료</div>`
        : roundResult?.allFolded
        ? `<div class="focus-label">ROUND ${state.currentRound} 결과</div>
           <div class="focus-big-number crimson-text" style="font-size:1.65rem; margin-bottom:10px;">모든 유저가 낙찰을 포기했습니다.</div>`
        : roundResult?.isDraw
        ? `<div class="focus-label">ROUND ${state.currentRound} 결과</div>
           <div class="focus-big-number crimson-text" style="font-size:2rem; margin-bottom:10px;">유찰 (동점)</div>`
        : `<div class="focus-label">ROUND ${state.currentRound} 결과</div>
           <div class="focus-big-number gold-text" style="font-size:1.9rem; margin-bottom:10px;">${roundResult?.winnerName || ''} 낙찰 (${formatSeconds(
            roundResult?.bids?.[roundResult?.winnerId]?.bidSec || 0,
            config.timePrecision
          )}s)</div>`;

    // 상단: 전체 유저 현황 (남은 시간은 비공개 - 닉네임과 우승 횟수만 표시)
    const standingsHtml = Object.entries(players)
      .sort(([, a], [, b]) => (b.tokens || 0) - (a.tokens || 0))
      .map(([pid, p]) => {
        const isWinner = roundResult && roundResult.winnerId === pid;
        const meMark = pid === myId ? ' (나)' : '';
        return `<div class="standing-card ${isWinner ? 'is-winner' : ''}">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <strong>${p.name}${meMark}</strong>
            <span class="gold-text tabular-nums">◆ ${p.tokens || 0}</span>
          </div>
        </div>`;
      })
      .join('');

    // 하단: 내 라운드별 소모 시간 (설정 허용 시에만 표시, 포기 시 '-' 표시, 최신 라운드 내림차순)
    let myHistorySection = '';
    if (config.showMyRoundHistory !== false) {
      const historyEntries = Object.values(room.history || {}).sort((a, b) => b.round - a.round);
      const myHistoryHtml = historyEntries
        .map((r) => {
          const myBid = r.bids?.[myId];
          let valStr = '-';
          if (myBid && myBid.status !== 'folded') {
            const totalSec = myBid.bidSec || 0;
            const mins = Math.floor(totalSec / 60);
            const secs = formatSeconds(totalSec % 60, config.timePrecision);
            valStr = mins > 0 ? `${mins}분 ${secs}초` : `${secs}초`;
          }
          return `<div class="my-round-row">
            <span class="muted-text">${r.round}R</span>
            <span class="tabular-nums">${valStr}</span>
          </div>`;
        })
        .join('');
      const compactCls = (config.totalRounds || 19) >= 10 ? 'compact-3col' : '';
      myHistorySection = `
        <div class="section-title" style="margin-top:6px; margin-bottom:2px; text-align:left;">내 라운드별 소모 시간</div>
        <div class="my-round-history-list ${compactCls}">${myHistoryHtml}</div>
      `;
    }

    // 최종 결과 화면 전용: 전체 유저 현황과 내 라운드별 소모 시간 사이에 각 유저의 남은 시간 표시
    let finalRemainingSection = '';
    if (status === ROOM_STATUS.FINISHED) {
      const remRows = Object.entries(players)
        .sort(([, a], [, b]) => (b.tokens || 0) - (a.tokens || 0))
        .map(([pid, p]) => {
          const rem = getRemainingTimeSec(p, config);
          const mins = Math.floor(rem / 60);
          const secs = formatSeconds(rem % 60, config.timePrecision);
          const remStr = mins > 0 ? `${mins}분 ${secs}초` : `${secs}초`;
          const meMark = pid === myId ? ' (나)' : '';
          return `<div class="my-round-row">
            <span>${p.name}${meMark}</span>
            <span class="tabular-nums gold-text">${remStr}</span>
          </div>`;
        })
        .join('');
      finalRemainingSection = `
        <div class="section-title" style="margin-top:6px; margin-bottom:2px; text-align:left;">유저별 남은 시간</div>
        <div class="result-standings-grid">${remRows}</div>
      `;
    }

    const myMe = players[myId];
    const myRemInResult = myMe ? getRemainingTimeSec(myMe, config) : 0;
    const zeroResultBanner =
      status === ROOM_STATUS.RESULT && myRemInResult <= 0
        ? `<div class="crimson-text" style="font-size:1.4rem; font-weight:800; margin-bottom:8px;">남은시간이 0초여서 다음 라운드 경매 불가</div>`
        : '';

    playMainFocus.innerHTML = `
      ${zeroResultBanner}
      ${headerLabel}
      <div class="result-panel-wrap">
        <div class="section-title" style="margin-bottom:2px; text-align:left;">전체 유저 현황</div>
        <div class="result-standings-grid">${standingsHtml}</div>
        ${finalRemainingSection}
        ${myHistorySection}
      </div>
    `;
  }
}

function renderHistoryModal() {
  const room = getRoomData();
  if (!room) return;
  const history = room.history || {};
  const players = room.players || {};
  const config = room.config || DEFAULT_CONFIG;

  const formatKorTime = (sec) => {
    const mins = Math.floor(sec / 60);
    const secs = formatSeconds(sec % 60, config.timePrecision);
    return mins > 0 ? `${mins}분 ${secs}초` : `${secs}초`;
  };

  const entries = Object.values(history).sort((a, b) => a.round - b.round);
  if (entries.length === 0) {
    historyModalBody.innerHTML = '<p class="muted-text" style="text-align:center;">아직 완료된 라운드가 없습니다.</p>';
    return;
  }

  const roundsHtml = entries
    .map((r) => {
      const playerCols = Object.entries(players)
        .map(([pid, p]) => {
          const bid = r.bids?.[pid];
          const isWin = !r.isDraw && r.winnerId === pid;
          const timeStr = !bid || bid.status === 'folded' ? '-' : formatKorTime(bid.bidSec || 0);
          const style = isWin ? 'color: var(--gold-bright); font-weight: 800;' : 'color: var(--text-secondary);';
          return `<span style="${style} font-size:0.82rem;">${p.name} <span class="tabular-nums">${timeStr}</span></span>`;
        })
        .join('');

      return `<div class="history-card">
        <div style="font-weight:700; margin-bottom:6px; color: var(--gold);">${r.round}라운드</div>
        <div style="display:grid; grid-template-columns: repeat(2, 1fr); gap:6px 10px;">${playerCols}</div>
      </div>`;
    })
    .join('');

  const summaryHtml = Object.values(players)
    .sort((a, b) => (b.tokens || 0) - (a.tokens || 0))
    .map((p) => {
      const rem = getRemainingTimeSec(p, config);
      return `<div class="my-round-row">
        <strong>${p.name}</strong>
        <span class="tabular-nums"><span class="gold-text">◆ ${p.tokens || 0}승</span> · 남은 시간 ${formatKorTime(rem)}</span>
      </div>`;
    })
    .join('');

  historyModalBody.innerHTML = `
    ${roundsHtml}
    <div style="margin-top:8px; padding-top:10px; border-top:1px solid var(--border-subtle); display:flex; flex-direction:column; gap:6px;">
      <div class="section-title" style="margin-bottom:2px;">최종 유저별 현황</div>
      ${summaryHtml}
    </div>
  `;
}

function renderBoardMode(room) {
  if (!room) return;
  const config = room.config || DEFAULT_CONFIG;
  const state = room.state || {};
  const status = room.meta?.status || 'waiting';
  const players = room.players || {};

  boardRoundTitle.textContent = `ROUND ${String(state.currentRound || 1).padStart(2, '0')} / ${config.totalRounds}`;
  boardStatusBadge.textContent = status.toUpperCase();

  boardPlayersGrid.innerHTML = Object.values(players)
    .map((p) => {
      let cardCls = 'board-player-card';
      if (p.action === PLAYER_ACTION.READY && status === ROOM_STATUS.WAITING) cardCls += ' is-ready';
      if (p.action === PLAYER_ACTION.READY && (status === ROOM_STATUS.COUNTDOWN || status === ROOM_STATUS.BIDDING)) {
        cardCls += ' is-bidding';
      }

      const usedStr =
        status === ROOM_STATUS.FINISHED
          ? `누적 사용: ${formatMinutesSeconds(p.totalUsedSec || 0, config.timePrecision)}`
          : `상태: ${p.action.toUpperCase()}`;

      return `<div class="${cardCls}">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <strong style="font-size:1.15rem;">${p.name}</strong>
          <span class="gold-text tabular-nums" style="font-weight:800;">◆ ${p.tokens || 0}</span>
        </div>
        <div class="muted-text tabular-nums" style="font-size:0.88rem;">${usedStr}</div>
      </div>`;
    })
    .join('');

  const playerEntries = Object.entries(players);
  const history = Object.values(room.history || {}).sort((a, b) => a.round - b.round);

  if (boardHistoryTable) {
    const headerCols = playerEntries.map(([, p]) => `<th>${p.name}</th>`).join('');
    const bodyRows = history
      .map((r) => {
        const cols = playerEntries
          .map(([pid]) => {
            const bid = r.bids?.[pid];
            const isWin = !r.isDraw && r.winnerId === pid;
            let text = '-';
            if (bid && bid.status !== 'folded') {
              text = `${formatSeconds(bid.bidSec, config.timePrecision)}s`;
            }
            return `<td class="tabular-nums ${isWin ? 'cell-winner' : ''}">${text}</td>`;
          })
          .join('');
        return `<tr><td class="muted-text tabular-nums"><strong>${r.round}R</strong></td>${cols}</tr>`;
      })
      .join('');

    const winRowCols = playerEntries
      .map(([, p]) => `<td class="gold-text tabular-nums">◆ ${p.tokens || 0}</td>`)
      .join('');

    const remRowCols = playerEntries
      .map(([, p]) => {
        const rem = getRemainingTimeSec(p, config);
        const mins = Math.floor(rem / 60);
        const secs = formatSeconds(rem % 60, config.timePrecision);
        const remStr = mins > 0 ? `${mins}분 ${secs}초` : `${secs}초`;
        return `<td class="tabular-nums">${remStr}</td>`;
      })
      .join('');

    boardHistoryTable.innerHTML = `
      <thead>
        <tr><th>라운드</th>${headerCols}</tr>
      </thead>
      <tbody>
        ${bodyRows}
        <tr class="row-summary"><td>총 승리</td>${winRowCols}</tr>
        <tr class="row-summary"><td>남은 시간</td>${remRowCols}</tr>
      </tbody>
    `;
  }
}

init();

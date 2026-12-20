/**
 * Firebase 초기화 및 서버 시간 오프셋(/.info/serverTimeOffset) 동기화
 *
 * [중요] 아래 firebaseConfig 객체를 본인의 Firebase 프로젝트 설정값으로 교체하세요.
 * Firebase 콘솔 > 프로젝트 설정 > 일반 > 내 앱(웹)에서 확인할 수 있습니다.
 */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getDatabase,
  ref,
  onValue,
  set,
  get,
  update,
  onDisconnect,
  remove
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js';

export const firebaseConfig = {
  apiKey: "AIzaSyAhrGEOlymJntf0lp0oK1HALY_cuZDKfHg",
  authDomain: "timeauction-d6776.firebaseapp.com",
  databaseURL: "https://timeauction-d6776-default-rtdb.firebaseio.com",
  projectId: "timeauction-d6776",
  storageBucket: "timeauction-d6776.firebasestorage.app",
  messagingSenderId: "236599445051",
  appId: "1:236599445051:web:06b5e7998e55dfef677e1e"
};

// Placeholder 여부 확인
export function isFirebaseConfigured() {
  return (
    firebaseConfig.apiKey !== "YOUR_API_KEY" &&
    firebaseConfig.databaseURL &&
    !firebaseConfig.databaseURL.includes("YOUR_PROJECT_ID")
  );
}

let app = null;
let db = null;
let serverOffset = 0;
let isOffsetSynced = false;

export function initFirebase() {
  if (!isFirebaseConfigured()) {
    console.warn('[Firebase] 설정값이 입력되지 않았습니다. js/firebase-config.js를 확인하세요.');
    return null;
  }
  if (!app) {
    app = initializeApp(firebaseConfig);
    db = getDatabase(app);

    // 서버 시간 오프셋 구독
    const offsetRef = ref(db, '.info/serverTimeOffset');
    onValue(offsetRef, (snap) => {
      serverOffset = snap.val() || 0;
      isOffsetSynced = true;
    });
  }
  return db;
}

export function getDb() {
  if (!db) {
    initFirebase();
  }
  return db;
}

/**
 * 서버 시간과 동기화된 현재 타임스탬프(ms) 반환
 */
export function getSyncedNow() {
  return Date.now() + serverOffset;
}

export function getServerOffset() {
  return serverOffset;
}

export function getIsOffsetSynced() {
  return isOffsetSynced;
}

export { ref, onValue, set, get, update, onDisconnect, remove };

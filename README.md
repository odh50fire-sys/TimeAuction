# 《데블스 플랜 2》 〈시간 경매 (Time Auction)〉

모바일 브라우저 환경에서 실시간 동기화로 즐기는 **〈시간 경매〉** 웹 애플리케이션입니다.

## 주요 기능
- **실시간 시간 동기화:** Firebase `/.info/serverTimeOffset` 기반 `getSyncedNow()` 및 `requestAnimationFrame` 타이머
- **지연 없는 입력:** `pointerdown` 이벤트 + `250ms` 연타 방지 쿨타임
- **게임 규칙 커스터마이징:** 인원(2~10명, 기본 4명), 라운드(10~19, 기본 19), 초기 시간, 카운트다운, 정밀도(0.1/0.5/1.0s), 동점 처리(유찰/이월) 등
- **사운드 & 햅틱:** Web Audio API 코드 합성음, 진동 피드백, Screen Wake Lock(화면 꺼짐 방지)
- **전광판 모드:** `?view=board&room=방코드` 접속 시 TV·태블릿용 관전 현황판 제공

---

## Firebase Realtime Database 설정 가이드

1. [Firebase Console](https://console.firebase.google.com/)에 접속하여 **프로젝트 추가**를 클릭합니다.
2. 좌측 메뉴 **빌드 > Realtime Database**로 이동하여 **데이터베이스 만들기**를 클릭합니다.
   - 위치: 가까운 리전(예: `asia-southeast1` 또는 `us-central1`) 선택
   - 보안 규칙: **테스트 모드에서 시작** 선택
3. 프로젝트 개요(톱니바퀴) > **프로젝트 설정 > 일반 > 내 앱**에서 **웹(`</>`) 앱**을 등록합니다.
4. 발급된 `firebaseConfig` 값을 복사하여 `js/firebase-config.js` 파일의 `firebaseConfig` 객체에 붙여넣습니다.

### Realtime Database 보안 규칙 예시 (테스트용)
```json
{
  "rules": {
    "rooms": {
      ".read": true,
      ".write": true
    }
  }
}
```

---

## GitHub Pages 배포 방법
1. 이 저장소(`https://github.com/odh50fire-sys/TimeAuction`)에 코드를 푸시합니다.
2. GitHub 저장소 **Settings > Pages**에서 Source를 `main` 브랜치 `/ (root)`로 설정합니다.
3. 생성된 URL로 스마트폰에서 접속하여 플레이합니다.

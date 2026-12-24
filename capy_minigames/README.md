# 🍊 Capy minigames

`sud-sud-entp/capy-apps`의 하위 사이트로 제작된 **카피바라 멀티 미니게임 아케이드**입니다.  
별도 빌드 도구나 백엔드 서버 없이 GitHub Pages 정적 호스팅만으로 바로 실행되며, 새 미니게임을 플러그인처럼 쉽게 추가할 수 있는 모듈형 구조로 설계되었습니다.

---

## 🎮 포함된 미니게임

1. **카피바라 오목 (`js/games/omok.js`)**
   - 15×15 오목판, 흑/백 교대 재대결, 무르기(AI 모드), 기권 기능
   - **AI 대전**: 난이도 **하 / 중 / 상** (상 난이도는 알파-베타 수읽기 AI)
   - **랜덤 매칭** & **대기실 1:1 대결 신청**
2. **카피바라 배구 (`js/games/volleyball.js`)**
   - 피카츄 배구 룰 기반: 카피바라 몸체 접촉 각도 반사, 점프, 공중 파워 스파이크, 지상 다이빙 리시브, 15점 선취
   - **AI 대전**: 난이도 **하 / 중 / 상** (공 낙하지점 궤적 예측 AI)
   - **랜덤 매칭** & **대기실 1:1 대결 신청** (호스트 물리 동기화 + 게스트 보간 렌더링)

---

## 📁 폴더 구조

```text
capy-apps/
├── index.html                  ← Capy Apps 홈 (Capy minigames 카드 연결됨)
└── capy_minigames/
    ├── index.html              ← Capy minigames 메인 화면
    ├── css/
    │   └── style.css           ← 카피바라 유자 공방 디자인 스타일
    ├── js/
    │   ├── config.js           ← Firebase 온라인 멀티 설정 파일
    │   ├── core/
    │   │   ├── registry.js     ← 미니게임 플러그인 레지스트리 & 사운드
    │   │   ├── network.js      ← Firebase + 로컬 2탭 멀티플레이 엔진
    │   │   └── app.js          ← 허브/로비/대기실/초대 모달 컨트롤러
    │   └── games/
    │       ├── omok.js         ← 미니게임 1: 오목
    │       ├── volleyball.js   ← 미니게임 2: 카피바라 배구
    │       └── _template.js    ← 새 미니게임 추가용 템플릿
    └── README.md
```

---

## 🌐 온라인 멀티플레이 켜기 (Firebase 무료 3분 설정)

기본 상태에서는 **로컬 테스트 모드**로 동작합니다. (같은 브라우저에서 탭을 2개 열면 대기실·랜덤매칭·1:1 대결 신청을 바로 테스트할 수 있어요!)

다른 컴퓨터·스마트폰에 있는 친구들과 전 세계 실시간 대전을 하려면 아래 순서로 **Firebase Realtime Database(무료)**를 연결하세요:

1. [Firebase 콘솔](https://console.firebase.google.com)에서 새 프로젝트 생성 (무료 Spark 요금제).
2. 왼쪽 메뉴 **빌드 → Realtime Database → 데이터베이스 만들기** 선택 (위치는 싱가포르 등 가까운 곳, **테스트 모드로 시작**).
3. 생성된 데이터베이스 상단의 URL(예: `https://my-capy-default-rtdb.asia-southeast1.firebasedatabase.app`)을 복사합니다.
4. `capy_minigames/js/config.js` 파일의 `firebase.databaseURL`에 붙여넣고 GitHub에 커밋하면 모든 접속자가 자동으로 온라인 멀티플레이에 연결됩니다!
5. Firebase 콘솔의 **규칙(Rules)** 탭에 아래 규칙을 넣으면 `capy_minigames` 경로만 안전하게 열 수 있습니다:

```json
{
  "rules": {
    "capy_minigames": {
      ".read": true,
      ".write": true
    }
  }
}
```

---

## ➕ 새 미니게임 추가하는 방법

1. `js/games/_template.js`를 복사해 `js/games/새게임.js`를 만들고 `window.CapyHub.registerGame({ ... })`를 작성합니다.
2. `capy_minigames/index.html` 하단의 게임 스크립트 목록에 한 줄만 추가합니다:
   ```html
   <script src="./js/games/새게임.js"></script>
   ```
3. 끝! 허브 카드, AI 난이도 선택, 랜덤매칭, 대기실 1:1 대결 신청, 감정표현이 자동으로 연결됩니다.

---

## 🚀 GitHub (`sud-sud-entp/capy-apps`)에 반영하기

1. `capy_minigames/` 폴더 전체를 `sud-sud-entp/capy-apps` 저장소에 업로드합니다.
2. 최상위 `index.html`을 이 폴더의 `index.html`로 업데이트하면 홈 화면에 **Capy minigames** 카드가 표시됩니다.

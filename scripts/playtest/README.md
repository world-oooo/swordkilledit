# 자동 플레이 측정

개발 서버(`npm run dev`)의 `window.__sk` 훅으로 봇이 게임을 빠르게 돌려 보스·방 난이도를 잽니다.
화면 렌더와 상관없이 1/60초 단위로 시뮬레이션하므로 헤드리스에서도 실제보다 빨리 끝납니다.

```bash
npm run dev &                                   # http://127.0.0.1:5740
npm i --no-save playwright-core
# 봇 성향(novice|average|skilled), 방 종류, 지역(0~4), 반복 횟수
CHROME=/path/to/chrome OUT=/tmp/r.json node scripts/playtest/run.mjs enc average combat,boss 0,1,2,3,4 8
node scripts/playtest/an.js /tmp/r.json         # 승률, 소요 시간, 받은 피해와 출처
CHROME=/path/to/chrome OUT=/tmp/f.json node scripts/playtest/run.mjs full novice 3   # 마을부터 엔딩까지
```

- 매 전투는 새 런(장비·영혼석 강화 없음, 지역에 맞는 검 단계)에서 시작합니다. 실제 플레이보다 불리한 조건입니다.
- novice: 예고의 55%만 반응, 반응 0.45초 / average: 80%, 0.28초 / skilled: 95%, 0.15초.

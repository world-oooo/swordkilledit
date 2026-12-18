# 스워드킬 (웹판)

게임 엔진 없이 TypeScript와 WebGL2로 다시 만든 스워드킬입니다. 탑다운 로그라이크 액션이에요.

- 플레이: https://swordkill.vercel.app
- 원본 Godot 판: https://github.com/world-oooo/swordkill

## 실행

```bash
npm install
npm run dev      # http://127.0.0.1:5740
npm run build    # dist/ 에 정적 파일 생성
```

## 조작

공격은 적이 검 사거리에 들어오면 자동으로 나갑니다.

| 키 | 동작 |
| --- | --- |
| WASD | 이동 |
| SHIFT / J / 마우스 오른쪽 | 대시 |
| SPACE / K | 불씨 해방 |
| E | 대화·상호작용 |
| Q | 물약 |
| TAB | 소지품 |
| ESC | 일시 멈춤 |

## 구조

- `src/core` 렌더러(WebGL2, 저해상도 렌더 타깃과 2D 조명·블룸), 입력, 사운드 합성, 에셋 로더
- `src/game` 월드, 던전 생성, 적·보스 패턴, 데이터 테이블, 스토리
- `src/ui` DOM 기반 픽셀 UI
- `art/` 원화와 생성 프롬프트, `scripts/build_assets.py`로 `public/assets` 아틀라스를 만듭니다

## 배포

```bash
npm run build
cd dist && vercel deploy --prod
```

글꼴은 갈무리(SIL OFL 1.1)를 씁니다.

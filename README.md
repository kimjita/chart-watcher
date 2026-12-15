# 국내 주식 차트 모니터

코스피·코스닥 종목의 시세와 차트를 한 화면에서 확인하는 개인용 웹사이트입니다.

> **현재 시세는 모두 가상 데이터입니다.** 실제 시세가 아니므로 투자 판단에 사용할 수 없습니다.

## 목차

1. [주요 기능](#주요-기능)
2. [시작하기](#시작하기)
   - [설치와 실행](#설치와-실행)
   - [개발 명령](#개발-명령)
3. [프로젝트 구조](#프로젝트-구조)
4. [시세 서버 API](#시세-서버-api)
5. [알려진 제한](#알려진-제한)
6. [앞으로 할 일](#앞으로-할-일)

---

## 주요 기능

- **시세 차트**: 캔들·라인 차트와 거래량을 보여 주고 1분·5분·30분·일·주·월봉을 전환합니다. 마지막 봉은 실시간으로 갱신됩니다.
- **종목 검색과 상세 정보**: 종목명, 종목 코드, 초성(예: `ㅅㅅㅈㅈ`)으로 찾고 현재가, 등락률, 시가총액, 상·하한가 등을 확인합니다.
- **관심 종목**: 종목을 그룹으로 묶어 현재가와 미니 차트를 함께 봅니다.
- **기술적 지표**: 이동평균, 볼린저 밴드, RSI, MACD를 켜고 끄며 기간을 바꿀 수 있습니다.
- **가격 알림**: 목표가나 등락률 조건에 도달하면 브라우저 알림과 화면 메시지로 알려 줍니다.

관심 종목, 지표 설정, 알림은 서버가 아니라 사용 중인 브라우저(`localStorage`)에 저장됩니다.

## 시작하기

### 설치와 실행

Node.js 22.12 이상이 필요합니다(홀수 버전 23, 25 제외).

```sh
git clone git@github.com:kimjita/chart-watcher.git
cd chart-watcher
npm install
npm run dev
```

브라우저에서 <http://localhost:3000>을 엽니다. 시세 서버는 4000번 포트에서 함께 실행됩니다. API 키나 환경 변수는 필요하지 않습니다.

### 개발 명령

| 명령 | 설명 |
|---|---|
| `npm run dev` | 웹과 시세 서버를 개발 모드로 실행 |
| `npm test` | 전체 테스트 |
| `npm run typecheck` | 전체 타입 검사 |
| `npm run lint` | 웹 코드 린트 |
| `npm run build` | 웹 배포용 빌드 |

## 프로젝트 구조

TypeScript로 작성했고 npm workspaces로 나누어 관리합니다.

```text
apps/
  web/                 Next.js 웹 화면
    src/features/
      chart/           차트와 기술적 지표
      stocks/          종목 검색, 상세 정보, 관심 종목
      alerts/          가격 알림
    src/lib/           시세 서버 호출과 실시간 구독
  server/              Node.js 시세 서버 (REST, WebSocket)
packages/
  shared/              웹과 서버가 함께 쓰는 타입과 API 계약
```

차트는 [Lightweight Charts](https://github.com/tradingview/lightweight-charts)로 그립니다.

## 시세 서버 API

| 주소 | 설명 |
|---|---|
| `GET /api/health` | 장 상태와 데이터 출처 |
| `GET /api/stocks?query=삼성` | 종목 검색 |
| `GET /api/stocks/:code` | 종목 상세 정보 |
| `GET /api/quotes?codes=005930,000660` | 여러 종목의 현재 시세 |
| `GET /api/candles/:code?interval=1d&limit=300` | 봉 데이터 |
| `ws://localhost:4000/ws` | 실시간 시세 구독 |

요청과 응답 형식은 [`packages/shared/src/index.ts`](packages/shared/src/index.ts)에 정의되어 있습니다. 서버는 이 컴퓨터 안에서만 접속할 수 있고, 브라우저 요청은 `http://localhost:3000`에서 온 것만 허용합니다.

## 알려진 제한

- 가상 시세는 화면을 확인하기 쉽도록 장이 끝난 뒤에도 움직입니다.
- 휴장일은 2020~2027년만 반영되어 있습니다. 새해 일정과 임시공휴일은 `apps/server/src/holidays.ts`에 직접 추가해야 합니다.
- 새해 첫 거래일이나 수능일처럼 거래 시간이 바뀌는 날은 반영하지 않습니다.
- 분봉은 당일 데이터만 제공합니다.
- 가격 알림은 페이지를 열어 둔 동안에만 동작합니다.

## 앞으로 할 일

- [ ] 한국투자증권 Open API로 실제 시세 연결
- [ ] 거래량 급증 알림
- [ ] 페이지를 닫아도 받을 수 있는 알림

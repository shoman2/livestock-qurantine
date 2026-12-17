# 🐄 AegisFarm KR — 제로베이스 구축 · 배포 완전 정복 비법서

> **초보자용 완벽 가이드:** 코딩을 전혀 몰라도 **AI 코딩 에이전트(Antigravity / Cursor / Claude Code 등)**에게 아래 프롬프트만 순서대로 복사해서 붙여넣고, 발급받은 **공공데이터 API Key**만 넣으면 **백엔드 + DB + 지도/히트맵 BI + 어드민 + GitHub 푸시 + Cloudflare 전 세계 무료 배포**까지 100% 똑같이 만들 수 있습니다.

---

## 0단계: 사전 준비물 (딱 4가지만 설치 & 가입)

1. **Node.js (v20 이상)** — [nodejs.org](https://nodejs.org)에서 LTS 버전 설치
2. **Git & GitHub CLI (`gh`)**
   - macOS: `brew install git gh`
   - 로그인: 터미널에서 `gh auth login` 실행 후 브라우저로 GitHub 로그인
3. **Cloudflare 계정 (무료)** — [dash.cloudflare.com](https://dash.cloudflare.com) 회원가입
4. **농림축산식품 공공데이터포털 API Key 발급 (무료, 자동승인)**
   - [data.mafra.go.kr](https://data.mafra.go.kr) 로그인 → **"전국 시군별 한우·육우 사육규모 현황"** 검색 → OpenAPI 활용신청(자동승인) → **API Key**와 **Grid ID**(`Grid_...`) 복사해두기

---

## 1단계: AI에게 주는 "원샷 마스터 프롬프트" (복사용)

빈 폴더를 하나 만들고 AI 에이전트에게 아래 프롬프트를 그대로 붙여넣으세요.

```text
지금 이 빈 폴더에 "가축위생방역지원본부 전국 시군별 한우·육우 사육규모 현황" 기반의
구제역·럼피스킨병 살처분·백신 소요량 자동 계산기 웹 앱을 Cloudflare Workers + D1 + 정적 에셋(HTML/CSS/JS) 구조로 구축해줘.

[요구사항]
1. 데이터베이스 (Cloudflare D1 - schema.sql, seed.sql)
   - cattle_stats 테이블: 시도, 시군, 한우 농가수/두수, 육우 농가수/두수, 합계, 기준년월, 출처, 갱신시각
   - simulation_logs 테이블: 질병유형(FMD/LSD), 대상 시군, 발생농가수, 살처분 두수, 백신 도즈, 바이알 수, 일시
   - ingestion_logs 테이블: 수집유형(SEED/CSV/MAFRA/WEATHER), 출처상세, 원본행수, 반영시군수, 상태, 메시지, 일시
   - API 키가 없어도 바로 동작하도록 전국 주요 42개 시군 초기 데이터(seed.sql) 적재

2. 백엔드 API (Cloudflare Worker - src/index.js)
   - GET /api/regions : 시도/검색어 필터 + 시군별 위경도 좌표 포함 반환
   - POST /api/calculate : 살처분·백신 도즈·바이알 산출 + 반경 40km 인접 시군 자동 탐지(Haversine) + Open-Meteo 실시간 기상/7일 예보/대기질(PM10/PM2.5) 기반 전파위험도·최적 접종일 추천 + 방역 인력/소독약/추정예산 산출
   - POST /api/ingest/csv : 공공데이터포털 CSV(UTF-8/EUC-KR 자동 디코딩) 업로드 및 D1 적재
   - POST /api/ingest/mafra : data.mafra.go.kr Grid OpenAPI(자동 페이징, 한우/육우 모드) 연동 수집 및 D1 적재
   - GET /api/news : Google News RSS 프록시로 구제역·럼피스킨병 최신 뉴스 6건 반환
   - Admin API: POST /api/admin/login (비밀번호 ax_123, HMAC-SHA256 토큰 발급), GET /api/admin/overview, POST /api/admin/reseed, POST /api/admin/collect-weather

3. 프론트엔드 (public/index.html, style.css, app.js, admin.html, admin.js)
   - 디자인 시스템: Apple DESIGN.md 스타일(#f5f5f7 캔버스, #ffffff 글래스 카드, #0071e3 액션 블루, SF Pro 타이포그래피)
   - 모션/UX: 마우스 스포트라이트, 스크롤 패럴랙스 및 카드 리빌, 슬림 플로팅 상단 네비게이션, 선택 시군 칩 바, 원클릭 시나리오 프리셋
   - BI 시각화: 시도별 한우·육우 스택 바 차트, 축종 비중 도넛 차트, TOP 8 밀집 시군 바 차트
   - 지도: Leaflet + OpenStreetMap + leaflet.heat 히트맵(히트맵+마커/히트맵/마커 토글), 3km/10km 방역대 반경 원, 40km 인접 시군 점선 연결선, 내 위치(Geolocation) 기반 가장 가까운 시군 자동 점검
   - 하단: 가축위생방역지원본부 SVG 심볼 로고 공식 파트너 푸터 & 실시간 뉴스 피드
   - /admin 페이지: 비밀번호(ax_123) 잠금화면, 수집 이력/시뮬레이션 이력/전체 DB 뷰어, 주요 거점 기상 일괄 수집
```

---

## 2단계: 실제 공공데이터(MAFRA API Key) 연결하기

앱이 배포되면 브라우저에서 다음 순서로 실제 데이터를 적재합니다:

1. 상단 **`📥 데이터 수집/업로드`** 버튼 클릭
2. **방법 A (API Key 사용):**
   - `2. 농림축산식품부(data.mafra.go.kr) OpenAPI 실시간 수집` 입력란에
   - 발급받은 **API Key**와 **Grid ID** (예: `Grid_20240626000000000668_1`) 입력
   - 한우·육우가 별도 API로 나뉘어 있다면 `한우 데이터` / `육우 데이터`를 각각 선택해 순서대로 수집
3. **방법 B (API Key 없이 CSV 파일 사용):**
   - 공공데이터포털에서 내려받은 CSV 파일(EUC-KR/UTF-8 무관)을 선택해 **`CSV 적재`** 클릭

---

## 3단계: `gh` CLI로 GitHub에 코드 올리기 (명령어 치트시트)

프로젝트 폴더 안에서 아래 명령어를 실행하면 GitHub 저장소가 자동 생성되고 푸시됩니다.

```bash
# 1. Git 초기화 및 첫 커밋
git init -b main
git add .
git commit -m "feat: initial AegisFarm livestock quarantine platform"

# 2. GitHub 공개 저장소 생성 및 푸시 (원하는 레포 이름으로 변경 가능)
gh repo create livestock-quarantine --public --source=. --remote=origin --push
```

이후 코드를 수정했을 때는 아래 3줄만 반복하면 됩니다:
```bash
git add .
git commit -m "update: improve UI and data pipeline"
git push
```

---

## 4단계: `wrangler` CLI로 Cloudflare Workers + D1 배포하기

1. **Wrangler 설치 및 Cloudflare 로그인**
   ```bash
   npm install -D wrangler
   npx wrangler login
   ```
2. **D1 데이터베이스 생성**
   ```bash
   npx wrangler d1 create livestock-db
   ```
   > 출력되는 `database_id` 값을 `wrangler.jsonc`의 `"database_id"` 항목에 붙여넣습니다.
3. **원격/로컬 D1 테이블 생성 및 초기 데이터 적재**
   ```bash
   npx wrangler d1 execute livestock-db --remote --yes --file=./schema.sql
   npx wrangler d1 execute livestock-db --remote --yes --file=./seed.sql
   ```
4. **전 세계 엣지 네트워크로 배포!**
   ```bash
   npx wrangler deploy
   ```
   완료되면 `https://<프로젝트명>.<계정명>.workers.dev` 주소가 즉시 발급됩니다.

---

## 5단계: 관리자(Admin) 보안 팁

- 기본 Admin 비밀번호는 `ax_123`으로 설정되어 있습니다.
- 실제 운영 환경에서는 소스코드에 비밀번호를 두지 말고 아래 Wrangler 시크릿 명령어로 안전하게 덮어쓰세요:
  ```bash
  npx wrangler secret put ADMIN_PASSWORD
  npx wrangler secret put MAFRA_API_KEY
  ```

# ATRC — 실시간 AI 시그널 · 특이점 관측소

<div align="center">

![Next.js 16](https://img.shields.io/badge/Next.js-16.4.6-black?style=for-the-badge&logo=next.js)
![React 19](https://img.shields.io/badge/React-19.3.1-blue?style=for-the-badge&logo=react)
![Tailwind CSS 4](https://img.shields.io/badge/Tailwind_CSS-v4-38B2AC?style=for-the-badge&logo=tailwind-css)
![daisyUI 5](https://img.shields.io/badge/daisyUI-v5.8.2-5A0EF8?style=for-the-badge&logo=daisyui)
![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=for-the-badge&logo=typescript)
![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg?style=for-the-badge)

**AI Technology Readiness & Singularity Research Observatory**  
실시간 글로벌 AI 시그널 자동 수집 · 온디바이스 LLM 요약 · 4단계 특이점 시계 · 프론티어 모델 경제성 · 거시 전환 관측소

</div>

---

## 1. 프로젝트 개요 (Overview)

**ATRC**는 급변하는 프론티어 AI 연구, 자율 과업 능력, 추론 단가, 전력·연산 인프라, 노동·거시경제 전환 지표를 **로그인 없이 브라우저 로컬 퍼스트(Local-First)**로 관측·기록하는 한국어 AI 인텔리전스 관측소입니다.

- **무인증 실시간 파이프라인**: OpenAI, Anthropic, Google DeepMind, Mistral AI, METR, Hugging Face Papers, arXiv, GitHub OSS, OpenRouter, Polymarket 공공 데이터를 실시간 수집·정규화합니다.
- **하이브리드 온디바이스 AI 요약**: Chrome 내장 AI(`Summarizer`), WebGPU 로컬 모델, 로컬 Ollama 또는 서버 자동 번역을 조합해 시그널과 소셜 포스트를 한국어 핵심 요약으로 정제합니다.
- **인간 중심 UI & Liquid Glass (`pstui`)**: Next.js 16 App Router, React 19, Tailwind CSS v4, DaisyUI 5 기반의 `pstui` 디자인 시스템을 적용해 데스크톱 사이드바와 모바일 하단 탭바 간 매끄러운 반응형 경험을 제공합니다.

---

## 2. 핵심 섹션 및 기능 (Observatory Modules)

### 1) 관측 요약 (`overview`)
- **4단계 특이점 앙상블 시계 (`HeroMultiClock`)**: `Seed RSI → AGI → Full RSI → ASI` 도달 시점을 실시간 카운트다운(임계 구간 진입 시 `D+N 경과` 자동 전환)으로 추적합니다.
- **시나리오 & What-If 시뮬레이터**: `가속 RSI` · `기준선` · `안전 완충` 시나리오 전환, R&D 가속 배수 및 인프라 지연 슬라이더, **내 예측 비교(URL 공유 지원)** 및 **Polymarket AI 예측 시장 합의 확률 + 로컬 이력 스파크라인**을 제공합니다.
- **4단계 임계 달성도 체크리스트 (`MilestoneReadinessSection`)**: 각 단계별 검증 가능한 대리 지표(METR 자율 지평, ARC-AGI-3, SWE-Bench, 인프라) 충족률과 가중 종합 진척도를 집계합니다.
- **방문 델타 감지 (`NEW`)**: 마지막 방문 이후 새로 들어온 시그널과 관심 키워드 일치 건수를 즉시 안내합니다.

### 2) 실시간 시그널 (`signals`)
- 공식 발표, 학술 프리프린트, 생태계 동향을 카테고리·주제 분포(추론/출시/안전/인프라/과학/정책)·관심 키워드·저장함 기준으로 필터링합니다.
- **과대선전(Hype) 격리 및 사건 케이스 파일 (`INC-2026-*`)**: 미검증 루머를 분리하고 교차 검증 타임라인을 제공합니다.
- 개별 시그널 재요약, 인용 복사, 북마크 저장, 일일 요약 다이제스트 생성을 지원합니다.

### 3) 인물 X 피드 (`x-feed`, `/x-feed`)
- **API 키 없는 멀티채널 자동 수집**: X 공개 신디케이션, Bluesky 공개 API, 1차 연구자 블로그 RSS를 조합해 직접 검증된 **S~D 등급 30인(1차 랩 수장, 프론티어 리서처, 독립 평가기관, 오픈웨이트 빌더, 비판·정책 큐레이터)** 타임라인을 수집합니다.
- 선택적 X API v2 Bearer Token(HttpOnly 쿠키 저장) 연동 및 **내 커스텀 피드(최대 10개, Bluesky · RSS · X)** 추가·관리 기능을 제공합니다.

### 4) 프론티어 지능 (`models`)
- **실시간 프론티어 모델 레지스트리**: OpenRouter API 기반 신규 모델의 컨텍스트 길이, 입력/출력 토큰 단가, 오픈웨이트 여부 추적 및 **최대 3개 모델 나란히 비교**($100 예산 5:1 처리량)를 지원합니다.
- **가격-컨텍스트 Pareto 차트 & 7대 AI 랩 스코어보드**: Anthropic, OpenAI, Google DeepMind, DeepSeek, Qwen, xAI, Mistral AI의 역량·안전 프레임워크·개방성을 비교합니다.
- **로컬 GPU vs 클라우드 API 손익분기 계산기 (`InferenceRoiCalculator`)**: `Mac Studio M4 Ultra`, `RTX 5090 × 2`, `H100 80GB × 2`, `Blackwell B200 × 8` 프로파일별 월간 토큰량·API 단가(실시간 중앙값 원클릭 적용)·전력 요금·감가 기간에 따른 투자 회수 기간과 실질 $/1M 단가를 시뮬레이션합니다.
- **AI 지능 발전 속도 그래프 & 미포화 추론 벤치마크**: 일반/로그/지수/백분율 4축 전환 그래프와 핵심 추론 벤치마크 현황을 시각화합니다.

### 5) 거시 · 미래 (`macro`)
- **거시경제 전환 12대 지표**: 설비투자·생산성·청년 지식고용 선행 지표·총고용 후행 지표의 조기경보 도달 상태를 추적합니다.
- **학습 컴퓨트 · 전력 · CAPEX 계산기 (`ComputeEnergyCalculator`)**: $10^{25}\text{–}10^{28}$ FLOPs 학습 런에 필요한 GPU 수량, 전력(MW/GW), 원전 환산, CAPEX 및 전력망 병목 구간을 계산합니다.
- **직군별 AI 노출 진단기 (`RoleExposureSimulator`)**, **바이오·월드모델·인프라 마일스톤**, **관측 감사 변경 이력(`AUDIT_CHANGELOG`)**을 제공합니다.

### 6) 전체보기 · 도구 및 보관함 (`more`)
- **통합 저장함 + 개인 연구 메모 · 태그 · 검색**: 저장한 시그널·X/소셜 포스트·프론티어 모델마다 개인 연구 메모(최대 280자)와 `#태그`(최대 6개, 추천 프리셋 포함)를 인라인으로 편집하고, 검색어·태그·메모 유무로 필터링하며 Markdown으로 내보낼 수 있습니다.
- **오늘의 브리핑 리포트 & 관측 이력 장부**: 기준선·내 예측·신규 시그널·Polymarket·저장함 메모/태그 발췌를 한 번에 Markdown 브리핑으로 복사·다운로드하고, 브라우저에 누적된 텔레메트리 이력을 확인합니다.
- **알림 · 관심 키워드**: 브라우저 `Notification API` 기반 관심 키워드 알림과 읽음 처리를 관리합니다.
- **JSON 백업 · 복원 & OPML 2.0 RSS 구독 내보내기**: 모든 로컬 개인화 데이터(저장함, 메모·태그, 커스텀 피드, 키워드, 관측 이력, 내 예측)를 `atrc-backup-v1` JSON으로 백업/복원하고, 공식 연구소·검증 연구자·커스텀 RSS 피드를 표준 **OPML 2.0 (`.opml`)** 파일로 내보낼 수 있습니다.

---

## 3. 키보드 단축키 (Keyboard Shortcuts)

| 단축키 | 동작 |
| :--- | :--- |
| `⌘K` / `Ctrl+K` / `/` | 전역 통합 검색 · 커맨드 팔레트 열기 (시그널 · 모델 · 랩 · 연구자 · 벤치마크) |
| `1` ~ `6` | 섹션 즉시 이동 (`1` 요약 · `2` 시그널 · `3` X 피드 · `4` 지능 · `5` 거시 · `6` 전체보기) |
| `R` | 실시간 관측 피드 강제 동기화 |
| `?` | 키보드 단축키 안내 모달 열기 |
| `Esc` | 열린 모달 · 커맨드 팔레트 닫기 |

---

## 4. 시작하기 (Quick Start)

### 요구 사항
- Node.js `>= 20.0.0`
- npm `>= 10.0.0`

### 설치 및 실행
```bash
# 의존성 설치
npm ci

# 개발 서버 실행 (http://localhost:3000)
npm run dev

# 린트 및 프로덕션 빌드 검증
npm run check

# 프로덕션 서버 실행
npm run start
```

### 주요 API 및 피드 엔드포인트
- `GET /api/live-intel` — 실시간 시그널, 프론티어 모델, Polymarket 합의 확률 집계 JSON
- `POST /api/summarize` — 원문 초록 한국어 요약 정제
- `GET /api/x-feed` — 키 없는 하이브리드(X 공개·Bluesky·RSS) 및 선택적 X API v2 타임라인
- `POST /api/x-feed/custom` — 사용자 커스텀 Bluesky · RSS · X 피드 수집
- `GET /feed.xml` · `GET /rss.xml` — 실시간 검증 시그널 한국어 RSS 2.0 피드

---

## 5. 기술 스택 및 라이선스 (Tech Stack & License)

- **Framework**: Next.js 16.4.6 (App Router, Turbopack, Cache Components & Partial Prerendering), React 19.3.1
- **Styling & UI**: Tailwind CSS v4, DaisyUI 5.8.2, `pstui` Human-Centric & Liquid Glass Design System
- **State & Persistence**: Local-First `localStorage` (`lib/storage/atrcStore.ts`), `nuqs`, `next-view-transitions`, PWA Service Worker
- **License**: Apache-2.0 (`LICENSE`, `NOTICE` 참조)

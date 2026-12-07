"use client";

import React, { useMemo, useState } from "react";
import { triggerHaptic } from "@/lib/haptics";

interface RoleArchetypeSpec {
  id: string;
  label: string;
  defaultDigitalRatio: number; // baseline % of repeatable digital outputs
  baseAutoFactor: number; // conversion from digital output ratio -> autonomous replacement ratio
  humanMoatFactor: number; // physical/tacit/accountability floor (%)
  metrSensitivityNote: string;
  strategies: [string, string, string];
}

type SeniorityTier = "junior" | "mid" | "senior";

const ROLE_ARCHETYPES: RoleArchetypeSpec[] = [
  {
    id: "swe",
    label: "소프트웨어 · 시스템 공학",
    defaultDigitalRatio: 75,
    baseAutoFactor: 0.72,
    humanMoatFactor: 14,
    metrSensitivityNote: "METR TH2 27h→40h 도달 시 모듈 구현·디버깅 자율화 급가속 (SWE-Bench 95%)",
    strategies: [
      "단위 코드 작성보다 문제 정의·시스템 경계 설계·보안 검증 권한으로 역할 상향",
      "멀티 에이전트 병렬 오케스트레이션(테스트 하네스·CI 검증 파이프라인) 숙련",
      "고객 도메인 맥락과 장애 복구 책임이 결합된 프로덕트 오너십 강화",
    ],
  },
  {
    id: "research",
    label: "AI · 기초과학 리서치",
    defaultDigitalRatio: 65,
    baseAutoFactor: 0.56,
    humanMoatFactor: 22,
    metrSensitivityNote: "Seed RSI 점화로 실험 코딩·문헌 종합 가속, 가설 독창성 비중 확대",
    strategies: [
      "문헌 요약·베이스라인 구현을 에이전트에 위임하고 미개척 문제 설정에 집중",
      "물리 실험(웨트랩)·실세계 데이터 수집 및 비표준 평가 하네스 구축 주도",
      "자동화 연구 루프에서 가짜 상관·벤치마크 오염을 가려내는 감사 역량 확보",
    ],
  },
  {
    id: "product",
    label: "제품 기획 · UX 디자인",
    defaultDigitalRatio: 55,
    baseAutoFactor: 0.50,
    humanMoatFactor: 26,
    metrSensitivityNote: "초안 프로토타입·문서 자동화 완료, 이해관계자 조율·취향 판단이 해자",
    strategies: [
      "PRD·와이어프레임 제작 속도를 AI 프로토타이핑으로 5배 단축해 검증 주기 압축",
      "사용자 현장 인터뷰·조직 내 상충 목표 조율 등 고신뢰 커뮤니케이션 전담",
      "에이전트 시대의 비결정적 UX 오류·권한 위임 인터페이스 설계 전문화",
    ],
  },
  {
    id: "finance",
    label: "재무 · 투자 · 회계 분석",
    defaultDigitalRatio: 75,
    baseAutoFactor: 0.68,
    humanMoatFactor: 16,
    metrSensitivityNote: "공시 파싱·재무 모델링 정형 과업 대체 선행, 최종 의사결정 서명권 잔존",
    strategies: [
      "1차 숫자 집계·밸류에이션 초안을 벗어나 비정형 1차 실사(채널 체크) 비중 확대",
      "AI 생성 분석의 환각·회계 기준 오류를 감사하는 최종 리스크 책임 포지션 확보",
      "실시간 다중 데이터 소스(대체 데이터·예측 시장) 결합 투자 논리 구축",
    ],
  },
  {
    id: "legal",
    label: "법률 · 규제 · 컴플라이언스",
    defaultDigitalRatio: 70,
    baseAutoFactor: 0.62,
    humanMoatFactor: 20,
    metrSensitivityNote: "계약서 검토·판례 검색 자동화 진전, 법정 변론·법적 책임 귀속이 핵심 방벽",
    strategies: [
      "정형 검토 과업 시간 단축분을 고난도 협상·규제 전략 자문 시간으로 전환",
      "AI 자율 에이전트 법적 책임, 저작권·데이터 거버넌스 신설 규제 분야 선점",
      "검증된 인용·판례 무결성 감사 프로세스를 표준 업무 프로토콜로 내재화",
    ],
  },
  {
    id: "content",
    label: "콘텐츠 · 마케팅 · 번역",
    defaultDigitalRatio: 85,
    baseAutoFactor: 0.78,
    humanMoatFactor: 10,
    metrSensitivityNote: "일반 초안·다국어 현지화 대체 이미 임계 돌파, 1차 취재·브랜드 서사만 생존",
    strategies: [
      "평균 품질 텍스트 양산 경쟁에서 이탈해 1차 독점 취재·실명 신뢰 네트워크 구축",
      "텍스트 단일 포맷을 넘어 영상·커뮤니티·오프라인 경험과 결합된 멀티채널 기획",
      "AI 제작 파이프라인의 편집국장 역할(기획·팩트체크·브랜드 일관성 총괄)로 전환",
    ],
  },
  {
    id: "bio",
    label: "임상의료 · 바이오 R&D",
    defaultDigitalRatio: 35,
    baseAutoFactor: 0.42,
    humanMoatFactor: 38,
    metrSensitivityNote: "BioBasicsBench 67% · 진단 보조 가속 중이나 대면 진료·면허 규제·실물 실험 방어력 높음",
    strategies: [
      "의무기록 요약·문헌 탐색 행정 부담을 AI 보조로 줄이고 환자 라포·고난도 시술 집중",
      "AI 후보물질·예측 결과를 실제 생체 모델·임상 프로토콜에서 재현 검증하는 역량 강화",
      "의료 안전 감사 및 환자 동의 설명 책임을 결합한 하이브리드 워크플로우 도입",
    ],
  },
  {
    id: "field",
    label: "현장 엔지니어링 · 로보틱스",
    defaultDigitalRatio: 25,
    baseAutoFactor: 0.35,
    humanMoatFactor: 52,
    metrSensitivityNote: "설계 시뮬레이션은 AI 가속, 비정형 물리 현장 시공·설비 보수는 장기 병목",
    strategies: [
      "디지털 설계·사양서·예지보전 진단을 AI 도구로 자동화해 현장 가동률 극대화",
      "데이터센터 전력·냉각·반도체 설비·로보틱스 현장 통합처럼 AI 확장이 늘리는 실물 수요 공략",
      "비정형 물리 환경 예외 대응 및 다공정 현장 안전 책임 노하우 축적",
    ],
  },
];

const SENIORITY_OPTIONS: Array<{
  id: SeniorityTier;
  label: string;
  autoMultiplier: number;
  augmentShift: number;
}> = [
  { id: "junior", label: "주니어 (0~3년)", autoMultiplier: 1.18, augmentShift: -4 },
  { id: "mid", label: "미들 (4~8년)", autoMultiplier: 1.0, augmentShift: 4 },
  { id: "senior", label: "시니어 · 리드 (9년+)", autoMultiplier: 0.78, augmentShift: 12 },
];

export function RoleExposureSimulator() {
  const [selectedRoleId, setSelectedRoleId] = useState<string>("swe");
  const [seniority, setSeniority] = useState<SeniorityTier>("mid");
  const [digitalRatio, setDigitalRatio] = useState<number>(75);

  const selectedRole =
    ROLE_ARCHETYPES.find((r) => r.id === selectedRoleId) ?? ROLE_ARCHETYPES[0]!;
  const senioritySpec =
    SENIORITY_OPTIONS.find((s) => s.id === seniority) ?? SENIORITY_OPTIONS[1]!;

  const analysis = useMemo(() => {
    const rawAuto = Math.round(
      digitalRatio * selectedRole.baseAutoFactor * senioritySpec.autoMultiplier
    );
    const minHuman = Math.max(
      selectedRole.humanMoatFactor,
      Math.round((100 - digitalRatio) * 0.48)
    );
    const automatablePct = Math.max(8, Math.min(82, rawAuto, 100 - minHuman - 12));

    const remaining = 100 - automatablePct;
    const rawHuman = Math.max(
      minHuman,
      Math.round(remaining * 0.42 + (seniority === "senior" ? 6 : 0))
    );
    const humanAnchoredPct = Math.min(remaining - 8, rawHuman);
    const augmentedPct = 100 - automatablePct - humanAnchoredPct;

    const pressureIndex = Math.min(
      96,
      Math.max(
        15,
        Math.round(automatablePct * 1.05 + (seniority === "junior" ? 10 : seniority === "senior" ? -6 : 2))
      )
    );

    const inflectionWindow =
      pressureIndex >= 62
        ? "2026 하반기 ~ 2027 상반기 (선행 전환)"
        : pressureIndex >= 42
        ? "2027 중반 ~ 2028 하반기 (단계 확산)"
        : "2029년 이후 (물리·규제 완충)";

    const pressureLabel =
      pressureIndex >= 62
        ? "빠른 재편 구간"
        : pressureIndex >= 42
        ? "증강 · 재구성 구간"
        : "장기 완충 구간";

    return {
      automatablePct,
      augmentedPct,
      humanAnchoredPct,
      pressureIndex,
      pressureLabel,
      inflectionWindow,
    };
  }, [digitalRatio, selectedRole, senioritySpec, seniority]);

  return (
    <section
      aria-labelledby="role-exposure-heading"
      className="pt-8 border-t border-base-content/10 space-y-6"
    >
      {/* Editorial Section Header + Seniority Underline Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h3
            id="role-exposure-heading"
            className="text-lg sm:text-xl font-extrabold tracking-tight text-base-content"
          >
            직군별 AI 자율 전환 · 역할 재구성 진단기
          </h3>
          <p
            className="text-xs sm:text-sm leading-relaxed"
            style={{ color: "var(--label-secondary)" }}
          >
            Anthropic Economic Index와 METR 자율 과업 곡선을 바탕으로, 내 직무의 에이전트 위임 비율과 시니어리티별 전환 압력을 추정합니다.
          </p>
        </div>

        <div
          role="group"
          aria-label="경력 연차 선택"
          className="flex items-center gap-4 border-b border-base-content/10 text-xs shrink-0 self-start sm:self-auto"
        >
          {SENIORITY_OPTIONS.map((opt) => {
            const active = seniority === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  triggerHaptic("selection");
                  setSeniority(opt.id);
                }}
                className={`min-h-11 -mb-px pb-1 border-b-2 font-semibold whitespace-nowrap transition-colors pst-press cursor-pointer ${
                  active
                    ? "border-primary text-base-content"
                    : "border-transparent text-base-content/60 hover:text-base-content"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Role Archetypes: 1-Row Horizontal Swipe on Mobile */}
      <div className="space-y-5">
        <div
          role="group"
          aria-label="직군 유형 선택"
          className="flex flex-nowrap overflow-x-auto sm:flex-wrap items-center gap-1.5 max-w-full [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {ROLE_ARCHETYPES.map((role) => {
            const active = role.id === selectedRoleId;
            return (
              <button
                key={role.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  triggerHaptic("selection");
                  setSelectedRoleId(role.id);
                  setDigitalRatio(role.defaultDigitalRatio);
                }}
                className={`shrink-0 whitespace-nowrap min-h-11 px-3.5 rounded-2xl text-xs font-semibold border transition-colors pst-press cursor-pointer ${
                  active
                    ? "border-primary/50 text-primary bg-primary/8"
                    : "border-base-content/12 text-base-content/75 hover:text-base-content"
                }`}
              >
                {role.label}
              </button>
            );
          })}
        </div>

        {/* Interactive Slider: Customizing Repeatable Digital Output Share */}
        <div className="space-y-2 max-w-xl">
          <div className="flex items-center justify-between gap-2 text-xs">
            <label
              htmlFor="role-digital-ratio"
              className="font-semibold text-base-content"
            >
              내 업무 중 정형 디지털 산출 비중
            </label>
            <div className="flex items-center gap-3 font-mono">
              {digitalRatio !== selectedRole.defaultDigitalRatio && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic("light");
                    setDigitalRatio(selectedRole.defaultDigitalRatio);
                  }}
                  className="min-h-11 px-1.5 text-[11px] font-semibold text-base-content/60 hover:text-primary pst-press cursor-pointer"
                >
                  기본값({selectedRole.defaultDigitalRatio}%)
                </button>
              )}
              <span className="font-bold tabular-nums text-primary">
                {digitalRatio}%
              </span>
            </div>
          </div>
          <input
            id="role-digital-ratio"
            type="range"
            min={10}
            max={90}
            step={5}
            value={digitalRatio}
            onChange={(e) =>
              setDigitalRatio(Number.parseInt(e.target.value, 10))
            }
            className="w-full h-11 min-h-11 accent-primary cursor-pointer"
          />
          <div
            className="flex justify-between text-[11px] font-mono -mt-2"
            style={{ color: "var(--label-secondary)" }}
          >
            <span>10% (물리·대면 위주)</span>
            <span>50% (혼합)</span>
            <span>90% (순수 디지털)</span>
          </div>
        </div>
      </div>

      {/* 3-Segment Editorial Composition Bar */}
      <div className="space-y-2.5">
        <div
          className="h-2.5 w-full rounded-full bg-base-content/10 overflow-hidden flex"
          role="img"
          aria-label={`에이전트 자율 대체 ${analysis.automatablePct}%, AI 증강 협업 ${analysis.augmentedPct}%, 인간 고유 책임 ${analysis.humanAnchoredPct}%`}
        >
          <div
            className="h-full bg-primary transition-all duration-300"
            style={{ width: `${analysis.automatablePct}%` }}
          />
          <div
            className="h-full bg-secondary transition-all duration-300"
            style={{ width: `${analysis.augmentedPct}%` }}
          />
          <div
            className="h-full bg-base-content/25 transition-all duration-300"
            style={{ width: `${analysis.humanAnchoredPct}%` }}
          />
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs font-mono tabular-nums">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-primary" aria-hidden="true" />
            <span className="font-bold text-primary">
              에이전트 자율 위임 {analysis.automatablePct}%
            </span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-secondary" aria-hidden="true" />
            <span className="font-bold text-base-content">
              인간-AI 증강 협업 {analysis.augmentedPct}%
            </span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-base-content/30" aria-hidden="true" />
            <span style={{ color: "var(--label-secondary)" }}>
              인간 고유 책임·물리 {analysis.humanAnchoredPct}%
            </span>
          </span>
        </div>
      </div>

      {/* Editorial Hairline 3-Column Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-base-content/10 border-y border-base-content/10">
        <div className="py-4 sm:pe-5 space-y-1">
          <p className="text-xs" style={{ color: "var(--label-secondary)" }}>
            직무 재편 압력 지수
          </p>
          <p className="text-2xl font-extrabold font-mono tabular-nums text-primary">
            {analysis.pressureIndex}
            <span className="text-xs font-semibold opacity-65 ms-1">/ 100</span>
          </p>
          <p className="text-xs text-base-content/80">{analysis.pressureLabel}</p>
        </div>

        <div className="py-4 sm:px-5 space-y-1">
          <p className="text-xs" style={{ color: "var(--label-secondary)" }}>
            구조적 변곡 예상 창
          </p>
          <p className="text-sm sm:text-base font-bold text-base-content leading-snug pt-0.5">
            {analysis.inflectionWindow}
          </p>
        </div>

        <div className="py-4 sm:ps-5 space-y-1">
          <p className="text-xs" style={{ color: "var(--label-secondary)" }}>
            벤치마크 민감도 (METR TH2)
          </p>
          <p
            className="text-xs leading-relaxed text-base-content/85"
          >
            {selectedRole.metrSensitivityNote}
          </p>
        </div>
      </div>

      {/* Actionable Leverage Strategies */}
      <div className="space-y-2.5">
        <p className="text-xs font-bold text-base-content">
          {selectedRole.label} · 실전 대응 레버리지 전략
        </p>
        <ul
          className="space-y-1.5 text-xs leading-relaxed list-disc ps-5"
          style={{ color: "var(--label-secondary)" }}
        >
          {selectedRole.strategies.map((tip) => (
            <li key={tip} className="text-base-content/85">
              {tip}
            </li>
          ))}
        </ul>
        <p
          className="text-[11px] leading-relaxed pt-1"
          style={{ color: "var(--label-secondary)" }}
        >
          참고: 기술적 자동화 가능성(Technical Exposure)과 실제 기업 내 고용 전환 속도는 규제·노조·도입 비용에 따라 1~3년의 시차가 발생할 수 있습니다.
        </p>
      </div>
    </section>
  );
}

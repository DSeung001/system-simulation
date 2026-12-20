import { historyReducer, type History } from "./history.ts";
import {
  architecture,
  stages,
  descriptions,
  MULTI_CENTER_REMOTE,
  MULTI_CENTER_STAGE,
} from "./architecture.ts";
import { createPortal } from "react-dom";
import { GroupEditor } from "./groups.tsx";
import { attachReplica, pairs } from "./topology.ts";
import {
  diagram,
  insert,
  remove,
  validateDiagram,
  configure,
  nodeRoles,
  supportsRole,
  type Diagram,
  type NodeRole,
} from "./topology.ts";
import { useState, useRef, useEffect, useReducer } from "react";
import { createRoot } from "react-dom/client";
import {
  ChevronDown,
  Ellipsis,
  Group,
  BookOpen,
  Route,
  Trash2,
  RotateCcw,
  Pause,
  Play,
  SlidersHorizontal,
  Activity,
  Timer,
  Gauge,
  TriangleAlert,
  Lightbulb,
  X,
  ArrowRight,
  Settings2,
  Download,
  Camera,
  Upload,
  Undo2,
  Redo2,
  ChartSpline,
  GitCompare,
  ChevronRight,
  Maximize2,
  Minimize2,
} from "lucide-react";
import {
  initial,
  presets,
  preset,
  roleName,
  names,
  labels,
  times,
  simulate,
  type Config,
  type Result,
  type Key,
} from "./model.ts";
import { Graph, icons, operationText } from "./graph.tsx";
import { downloadArchitecture } from "./capture.ts";
import { Chart } from "./chart.tsx";
import "@fontsource-variable/noto-sans-kr";
import "./style.css";
const fmt = (v: number, d = 1) =>
  v.toLocaleString("ko", { maximumFractionDigits: d });
const ns = (v: number) =>
  v >= 1e6
    ? fmt(v / 1e6, 4) + " ms"
    : v >= 1000
      ? fmt(v / 1000, 3) + " μs"
      : fmt(v, 3) + " ns";
const keys = Object.keys(initial.nodes) as Key[];
const settings = {
  users: ["동시 사용자", 1, 1e8, "명"],
  dau: ["일간 활성 사용자", 1, 1e8, "명"],
  requests: ["일일 요청 / 인", 1, 10000, "회"],
  peak: ["피크 배율", 1, 50, "배"],
  rate: ["초당 요청 / 인", 0.1, 20, "회"],
  read: ["읽기 비율", 0, 100, "%"],
  static: ["정적 파일 비율", 0, 100, "%"],
  size: ["응답 크기", 1, 4096, "KB"],
  hit: ["Redis 적중률", 0, 100, "%"],
  edge: ["CDN 적중률", 0, 100, "%"],
  skew: ["첫 샤드로 고정할 비율", 0, 100, "%"],
  lag: ["복제 지연 가정", 0, 5000, "ms"],
  remote: ["해외 요청 비율", 0, 100, "%"],
  cpu: ["CPU 작업량", 1, 1000, "%"],
  base: ["기본 왕복 시간", 0, 1000, "ms"],
} as const;
type Field = keyof typeof settings;
function validate(v: Config) {
  v = {
    ...v,
    nodes: {
      ...v.nodes,
      router: v.nodes.router ?? initial.nodes.router,
      geodns: v.nodes.geodns ?? initial.nodes.geodns,
    },
    slots: {
      ...v.slots,
      router: v.slots.router ?? initial.slots.router,
      geodns: v.slots.geodns ?? initial.slots.geodns,
    },
  };
  for (const k of Object.keys(settings) as Field[]) {
    const [, min, max] = settings[k];
    if (!Number.isFinite(v[k]) || v[k] < min || v[k] > max) throw Error();
  }
  for (const k of keys)
    for (const [x, a, b] of [
      [
        v.nodes[k],
        v.graph ? 0 : ["db", "web", "worker"].includes(k) ? 1 : 0,
        16,
      ],
      [v.slots[k], 1, 256],
    ])
      if (!Number.isInteger(x) || x < a || x > b) throw Error();
  if (
    !Array.isArray(v.lat) ||
    v.lat.length !== times.length ||
    v.lat.some((x) => !(x > 0 && x <= 1e10 && Number.isFinite(x))) ||
    ![v.daily, v.region, v.ssd].every((x) => [0, 1].includes(x)) ||
    (v.coupon !== undefined && v.coupon !== "normal" && v.coupon !== "event") ||
    (v.couponLoad !== undefined &&
      (!v.couponLoad ||
        !Number.isFinite(v.couponLoad.rps) ||
        v.couponLoad.rps < 0 ||
        v.couponLoad.rps > 1e8 ||
        !Number.isFinite(v.couponLoad.issuePercent) ||
        v.couponLoad.issuePercent < 0 ||
        v.couponLoad.issuePercent > 95))
  )
    throw Error();
  if (v.graph) {
    validateDiagram(v.graph);
    return configure(v, v.graph);
  }
  return v;
}
function load(): Config {
  try {
    return validate(JSON.parse(localStorage.getItem("scale-v1")!));
  } catch {
    return preset(0);
  }
}
function suggest(c: Config, r: Result) {
  const k = r.hot,
    n = c.nodes;
  if (!k || r.missing || (r.stats[k]?.load || 0) < 0.8) return null;
  if (k === "db" && !n.cache && c.read >= 50)
    return {
      k: "cache" as Key,
      title: "Redis 캐시 추가",
      why: "반복 조회를 메모리에서 처리해 DB 읽기 요청을 줄입니다. 데이터 변경 시 캐시 갱신이 필요합니다.",
    };
  if (k === "db" && !n.rep && c.read > 75)
    return {
      k: "rep" as Key,
      title: "읽기 복제본 추가",
      why: "조회 부하를 분리합니다. 복제 지연으로 최신 데이터가 늦게 보일 수 있습니다.",
    };
  if (k === "web" && !n.cdn && c.static >= 30)
    return {
      k: "cdn" as Key,
      title: "CDN 추가",
      why: "정적 파일을 가까운 서버에서 제공합니다. 캐시 만료 정책이 필요합니다.",
    };
  if (n[k] >= 16) return null;
  return {
    k,
    title: k === "db" ? "DB 샤딩 적용" : names[k] + " 증설",
    why:
      k === "db"
        ? "데이터를 분산합니다. 특정 키에 요청이 몰리면 효과가 줄어듭니다."
        : "처리 용량을 늘립니다. 서버 비용과 운영 부담이 증가합니다.",
  };
}
function Numeric({
  v,
  min,
  max,
  change,
}: {
  v: number;
  min: number;
  max: number;
  change: (n: number) => void;
}) {
  return (
    <input
      type="number"
      key={v}
      step="any"
      min={min}
      max={max}
      defaultValue={v}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
      onBlur={(e) => {
        let x = e.target.valueAsNumber;
        if (Number.isFinite(x) && x >= min && x <= max) change(x);
        else e.target.value = String(v);
      }}
    />
  );
}
const metrics = ["요청 처리량", "평균 응답 시간", "P95 응답 시간", "실패율"];
const values = (r: Result) => [
  r.rps * (1 - r.error / 100),
  r.avg,
  r.p95,
  r.error,
];
const units = ["RPS", "ms", "ms", "%"];
function App() {
  const [traffic, fold] = useState(false),
    [selected, pick] = useState(""),
    [page, show] = useState(""),
    [run, play] = useState(true),
    [large, expand] = useState(false),
    [more, setMore] = useState(false),
    [capturing, setCapturing] = useState(false),
    [captureError, setCaptureError] = useState("");
  const canvas = useRef<HTMLDivElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  function closeMore() {
    setMore(false);
    moreButton.current?.focus();
  }
  const [history, dispatch] = useReducer(
    historyReducer<{ config: Config; scenario: number }>,
    undefined,
    (): History<{ config: Config; scenario: number }> => ({
      past: [],
      present: {
        config: load(),
        scenario: Number(localStorage.getItem("scale-scenario")) || 0,
      },
      future: [],
    }),
  );
  const { config: c, scenario } = history.present;
  const gesture = useRef(0);
  function set(config: Config, group?: string, nextScenario = scenario) {
    dispatch({ type: "set", value: { config, scenario: nextScenario }, group });
  }
  function travel(type: "undo" | "redo") {
    dispatch({ type });
    pick("");
    show("");
  }
  useEffect(() => {
    localStorage.setItem("scale-scenario", String(scenario));
  }, [scenario]);
  useEffect(() => {
    const keydown = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.altKey ||
        !(e.ctrlKey || e.metaKey) ||
        e.key.toLowerCase() !== "z"
      )
        return;
      if (
        e.target instanceof HTMLElement &&
        e.target.closest(
          'input:not([type="range"]):not([type="checkbox"]):not([type="radio"]), textarea, [contenteditable]:not([contenteditable="false"])',
        )
      )
        return;
      e.preventDefault();
      travel(e.shiftKey ? "redo" : "undo");
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, []);
  useEffect(() => {
    pick((current) =>
      diagram(c).items.some((i) => i.id === current) ? current : "",
    );
  }, [c]);
  const [tip, tooltip] = useState<{ id: string; x: number; y: number } | null>(
    null,
  );
  const [state, update] = useState<{
    result: Result;
    curve: number[][];
    config: Config;
  }>(() => ({ result: simulate(c), curve: [], config: c }));
  const [old, save] = useState<typeof state | null>(null);
  const input = useRef<HTMLInputElement>(null),
    dlg = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    try {
      localStorage.setItem("scale-v1", JSON.stringify(c));
    } catch {}
    const worker = new Worker(new URL("./worker.ts", import.meta.url), {
      type: "module",
    });
    const timer = setTimeout(() => worker.postMessage(c), 70);
    worker.onmessage = (e) => update({ ...e.data, config: c });
    return () => {
      clearTimeout(timer);
      worker.terminate();
    };
  }, [c]);
  useEffect(() => {
    if (page) {
      dlg.current?.showModal();
      dlg.current?.scrollTo(0, 0);
    } else dlg.current?.close();
  }, [page]);
  const r = state.result,
    k = r.hot,
    busy = state.config !== c,
    rec = suggest(c, r),
    node = page as Key;
  function patch(p: Partial<Config>, group?: string) {
    set(
      {
        ...c,
        ...p,
        usersCustomized:
          p.users !== undefined && p.users !== c.users
            ? true
            : c.usersCustomized,
      },
      group,
    );
  }
  async function capture() {
    if (!canvas.current || capturing) return;
    setCapturing(true);
    setCaptureError("");
    try {
      await downloadArchitecture(
        canvas.current,
        g.stage === undefined
          ? "scalelab-architecture.png"
          : `scalelab-stage-${g.stage + 1}.png`,
      );
    } catch {
      setCaptureError("구성도 캡처에 실패했습니다. 다시 시도해 주세요.");
    } finally {
      setCapturing(false);
    }
  }
  useEffect(() => {
    const hide = () => tooltip(null);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    return () => {
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
    };
  }, []);
  useEffect(() => {
    tooltip(null);
  }, [page]);
  const g = diagram(c);
  const selectedNode = g.items.find((item) => item.id === selected);
  const previous = old
    ? configure(old.config, diagram(old.config)).nodes
    : null;
  const current = configure(c, g).nodes;
  function edit(next: Diagram, move = false) {
    if (!move) save(state);
    set(configure(c, move ? next : { ...next, stage: undefined }));
  }
  function change(id: Key, v: number) {
    let next = g;
    const peers = g.items
      .filter((i) => i.kind === id)
      .sort((a, b) => Number(b.id === selected) - Number(a.id === selected));
    for (let i = peers.length; i < v; i++)
      next = insert(next, id, true, selected);
    for (let i = peers.length; i > v; i--) next = remove(next, peers[i - 1].id);
    edit(next);
  }
  function range(id: Field, log = false) {
    const [name, min, max, unit] = settings[id],
      v = c[id];
    const value = log ? Math.log10(v) : v,
      end = log ? Math.log10(max) : max,
      start = log ? 0 : min;
    return (
      <div className="field" key={id}>
        <label>
          {name}
          <span className="amount">
            <Numeric
              v={v}
              min={min}
              max={max}
              change={(n) => patch({ [id]: id === "rate" ? n : Math.round(n) })}
            />
            {unit}
          </span>
        </label>
        <input
          aria-label={name}
          type="range"
          style={{
            background:
              "linear-gradient(to right,#3266ef " +
              ((value - start) / (end - start)) * 100 +
              "%,#e5eaf3 0)",
          }}
          min={start}
          max={end}
          step={log ? 0.01 : id === "rate" ? 0.1 : 1}
          value={value}
          onPointerDown={() => {
            gesture.current++;
          }}
          onBlur={() => {
            gesture.current++;
          }}
          onChange={(e) =>
            patch(
              {
                [id]: log ? Math.round(10 ** +e.target.value) : +e.target.value,
              },
              `range-${id}-${gesture.current}`,
            )
          }
        />
        {log && id !== "size" && (
          <small className="row">
            <span>1명</span>
            <span>1만</span>
            <span>1억</span>
          </small>
        )}
      </div>
    );
  }
  function toggle(id: "region" | "ssd" | "daily", a: string, b: string) {
    return (
      <div className="switch">
        {[a, b].map((v, i) => (
          <button
            key={i}
            className={c[id] === i ? "chosen" : ""}
            onClick={() =>
              patch(
                id === "region" && i === 1 && c.remote === 0
                  ? { region: i, remote: 50 }
                  : { [id]: i },
              )
            }
          >
            {v}
          </button>
        ))}
      </div>
    );
  }
  function options(id: Key) {
    return (
      <>
        <label>
          같은 종류의 전체 수량 {id === "db" ? "(샤드 수)" : ""}
          <Numeric
            min={1}
            max={16}
            v={c.nodes[id]}
            change={(v) => change(id, Math.round(v))}
          />
        </label>
        <label>
          동일 종류의 대당 처리 슬롯
          <Numeric
            min={1}
            max={256}
            v={c.slots[id]}
            change={(v) => {
              save(state);
              patch({ slots: { ...c.slots, [id]: Math.round(v) } });
            }}
          />
        </label>
      </>
    );
  }
  const comparison = old && (
    <div>
      {metrics.map((m, i) => (
        <label key={m}>
          {m}
          <span>
            {fmt(values(old.result)[i], 2)} →{" "}
            <b>
              {fmt(values(r)[i], 2)} {units[i]}
            </b>
          </span>
        </label>
      ))}
    </div>
  );
  const tabs = [
    ["trace", "요청 추적", Route],
    ["book", "지연 시간 사전", BookOpen],
  ] as const;
  const title: Record<string, string> = {
    ...names,
    groups: "클러스터 설정",
    user: "트래픽 상세 설정",
    book: "지연 시간 사전",
    trace: "요청 추적",
    add: "구성 비우기",
    advice: "개선사항 추천",
    compare: "확장 전후 비교",
    io: "설정 관리",
    reset: "초기화",
  };
  return (
    <>
      <header>
        <h1>시스템 시뮬레이터</h1>
        <nav>
          {tabs.map(([p, t, I]) => (
            <button
              key={p}

              onClick={() => show(p)}
            >
              <I />
              {t}
            </button>
          ))}
        </nav>
        <button
          className="icon"
          title="설정 가져오기 및 내보내기"
          onClick={() => show("io")}
        >
          <Settings2 />
        </button>
      </header>
      <main>
        <div className="layout">
          <article>
            <div className={"panel map " + (large ? "large" : "")}>
              <div className="map-heading">
                <h3>시스템 아키텍처</h3>
                <small className="live">
                  {busy
                    ? "계산 중"
                    : !run
                      ? "흐름 정지"
                      : r.weight > 1
                        ? "표본 시뮬레이션"
                        : "시뮬레이션 중"}
                </small>
                <small className="snapshot">
                  {c.daily ? "DAU" : "동시 사용자"}{" "}
                  <b>{fmt(c.daily ? c.dau : c.users)}</b> · {fmt(r.rps)} RPS ·
                  읽기 {c.read}% · {fmt(c.size)} KB
                </small>
              </div>
              <div
                className="simulator-toolbar"
                role="group"
                aria-label="시뮬레이터 메뉴"
                onKeyDown={(event) => {
                  if (more && event.key === "Escape") {
                    event.stopPropagation();
                    closeMore();
                  }
                }}
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget))
                    setMore(false);
                }}
              >
                <button
                  aria-expanded={traffic}
                  aria-controls="toolbar-traffic"
                  onClick={() => fold(!traffic)}
                >
                  <SlidersHorizontal />
                  트래픽 설정 <ChevronDown />
                </button>
                <select
                  aria-label="학습 시나리오"
                  value={scenario}
                  onChange={(e) => {
                    set(preset(+e.target.value), undefined, +e.target.value);
                    save(null);
                  }}
                >
                  {presets.map(([v], i) => (
                    <option key={v} value={i}>
                      {v} 시나리오
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  ref={moreButton}
                  className="toolbar-more"
                  aria-expanded={more}
                  aria-controls="simulator-actions"
                  onClick={() => setMore(!more)}
                >
                  <Ellipsis /> 더보기
                </button>
                <div
                  id="simulator-actions"
                  className={
                    more ? "toolbar-actions is-open" : "toolbar-actions"
                  }
                  onClick={(event) => {
                    if (
                      more &&
                      (event.target as Element).closest("button:enabled")
                    )
                      closeMore();
                  }}
                >
                  <button onClick={() => show("reset")}>
                    <RotateCcw />
                    초기화
                  </button>
                  <div
                    className="history-controls"
                    role="group"
                    aria-label="편집 기록"
                  >
                    <button
                      aria-label="실행 취소"
                      title="뒤로 · 실행 취소 (Ctrl/Cmd+Z)"
                      disabled={!history.past.length}
                      onClick={() => travel("undo")}
                    >
                      <Undo2 /> 실행 취소
                    </button>
                    <button
                      aria-label="다시 실행"
                      title="앞으로 · 다시 실행 (Ctrl/Cmd+Shift+Z)"
                      disabled={!history.future.length}
                      onClick={() => travel("redo")}
                    >
                      <Redo2 /> 다시 실행
                    </button>
                  </div>
                  <button
                    className="primary"
                    title="요청 흐름 애니메이션 제어"
                    onClick={() => play(!run)}
                  >
                    {run ? <Pause fill="currentColor" /> : <Play />}
                    {run ? "일시정지" : "흐름 재생"}
                  </button>
                  <button title="클러스터 설정" onClick={() => show("groups")}>
                    <Group />
                    클러스터{g.groups?.length ? " " + g.groups.length : ""}
                  </button>
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => show("advice")}
                  >
                    <Lightbulb />
                    개선사항 추천
                  </button>
                  <select
                    className="architecture-select"
                    disabled={busy}
                    aria-label="아키텍처 단계"
                    value={g.stage ?? ""}
                    onChange={(e) => {
                      if (!e.target.value) return;
                      save(state);
                      pick("");
                      const stage = Number(e.target.value);
                      const config =
                        stage === MULTI_CENTER_STAGE &&
                        !g.centers?.length &&
                        c.remote === 0
                          ? { ...c, remote: MULTI_CENTER_REMOTE }
                          : c;
                      set(
                        architecture(
                          {
                            ...config,
                            coupon: undefined,
                            couponLoad: undefined,
                          },
                          stage,
                        ),
                      );
                      if (more) closeMore();
                    }}
                  >
                    <option value="">
                      {c.graph ? "사용자 구성" : "단계 선택"}
                    </option>
                    {stages.map((name, i) => (
                      <option key={name} value={i}>
                        {i + 1}. {name}
                      </option>
                    ))}
                  </select>
                  {old && (
                    <button title="전후 비교" onClick={() => show("compare")}>
                      <GitCompare />
                      비교
                    </button>
                  )}
                  <button
                    title="구성도 PNG 다운로드"
                    onClick={() => void capture()}
                    disabled={capturing || busy}
                  >
                    <Camera />
                    {capturing ? "캡처 중" : "캡처"}
                  </button>
                  <button
                    className="icon"
                    title={large ? "구성도 확대 닫기" : "구성도 확대"}
                    aria-label={large ? "구성도 확대 닫기" : "구성도 확대"}
                    onClick={() => expand(!large)}
                  >
                    {large ? <Minimize2 /> : <Maximize2 />}
                  </button>
                </div>
              </div>
              <aside
                id="toolbar-traffic"
                className="panel traffic"
                hidden={!traffic}
              >
                {toggle("daily", "동시 사용자", "DAU")}
                {range(c.daily ? "dau" : "users", true)}
                {c.daily ? (
                  <>
                    {range("requests")}
                    {range("peak")}
                  </>
                ) : (
                  range("rate")
                )}
                <div className="summary">
                  <span>초당 요청 수</span>
                  <strong>
                    {fmt(r.rps)} <small>RPS</small>
                  </strong>
                </div>

                {range("read")}

                {range("static")}
                {range("size", true)}
                <button className="full" onClick={() => show("user")}>
                  상세 설정 <ChevronRight />
                </button>
              </aside>
              {captureError && <small role="alert">{captureError}</small>}
              <div className="canvas" ref={canvas}>
                <aside className="component-tools" aria-label="요소 추가">
                  {keys.map((id) => {
                    const Icon = icons[id];
                    const full = current[id] >= 16;
                    return (
                      <button
                        type="button"
                        key={id}
                        aria-label={names[id] + " 추가"}
                        aria-describedby={
                          tip?.id === id ? "component-tooltip" : undefined
                        }
                        onMouseEnter={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          tooltip({
                            id,
                            x: rect.right + 10,
                            y: Math.min(rect.top, window.innerHeight - 100),
                          });
                        }}
                        onMouseLeave={() => tooltip(null)}
                        onFocus={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          tooltip({
                            id,
                            x: rect.right + 10,
                            y: Math.min(rect.top, window.innerHeight - 100),
                          });
                        }}
                        onBlur={() => tooltip(null)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") tooltip(null);
                        }}
                        aria-disabled={full}
                        onClick={() => {
                          if (!full) edit(insert(g, id));
                        }}
                      >
                        <Icon />
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    className="clear-tools"
                    aria-label="구성 비우기"
                    aria-describedby={
                      tip?.id === "clear" ? "component-tooltip" : undefined
                    }
                    onMouseEnter={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      tooltip({
                        id: "clear",
                        x: rect.right + 10,
                        y: Math.min(rect.top, window.innerHeight - 100),
                      });
                    }}
                    onMouseLeave={() => tooltip(null)}
                    onFocus={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      tooltip({
                        id: "clear",
                        x: rect.right + 10,
                        y: Math.min(rect.top, window.innerHeight - 100),
                      });
                    }}
                    onBlur={() => tooltip(null)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") tooltip(null);
                    }}
                    onClick={() => show("add")}
                  >
                    <Trash2 />
                  </button>
                </aside>
                {tip &&
                  createPortal(
                    <div
                      id="component-tooltip"
                      role="tooltip"
                      className="component-tooltip"
                      style={{ left: tip.x, top: tip.y }}
                    >
                      <strong>
                        {tip.id === "clear"
                          ? "구성 비우기"
                          : names[tip.id] + " 추가"}
                        {current[tip.id as Key] >= 16 ? " · 최대 16대" : ""}
                      </strong>
                      <span>
                        {tip.id === "clear"
                          ? "사용자를 제외한 모든 요소와 연결을 비웁니다."
                          : descriptions[tip.id]}
                      </span>
                    </div>,
                    document.body,
                  )}
                <Graph
                  c={c}
                  r={r}
                  run={run}
                  edit={edit}
                  open={(item) => {
                    pick(item.id);
                    show(item.kind);
                  }}
                />
              </div>
              <div className="legend">
                <small className="guide">
                  {r.missing > 0
                    ? "경로 누락 " + fmt(r.missing) + "% · 연결을 확인하세요"
                    : "요소에 마우스를 올려 출력점을 표시한 뒤, 연결할 요소의 입력점으로 드래그하세요."}
                </small>
                <span>● 정상</span>
                <span>● 주의 ≥ 80%</span>
                <span>● 과부하 ≥ 100%</span>
                <button onClick={() => show("trace")}>
                  요청 추적 <ArrowRight />
                </button>
              </div>
            </div>
            <div className="analysis-row">
              <div className="panel metrics">
                {metrics.map((m, i) => {
                  const Icon = [Activity, Timer, Gauge, TriangleAlert][i];
                  return (
                    <div key={m}>
                      <span>
                        <Icon />
                        {m}
                      </span>
                      <strong>
                        {i === 1 || i === 2
                          ? r.error === 100
                            ? "—"
                            : fmt(values(r)[i], 2)
                          : fmt(values(r)[i], 2)}{" "}
                        <small>{units[i]}</small>
                      </strong>
                    </div>
                  );
                })}
              </div>

              <div className="panel plot">
                <h3>
                  <ChartSpline />
                  사용자 수별 응답 시간 <small>ms</small>
                </h3>
                <div className="row">
                  <small>
                    <b>● P95</b>　<span>● 평균</span>
                  </small>
                </div>
                <Chart data={state.curve} />
              </div>
            </div>
          </article>
        </div>
        <footer>
          학습용 추정치 · 가상 시간 6초 ·{" "}
          {r.weight > 1 ? "가중 표본" : "개별 요청"} · 설정은 이 브라우저에 자동
          저장됩니다.
        </footer>
      </main>
      <dialog
        ref={dlg}
        onCancel={() => show("")}
        onClick={(e) => {
          if (e.target === dlg.current) show("");
        }}
      >
        <div className="inside">
          <div className="bar">
            <h2>{title[page]}</h2>
            <button className="icon" aria-label="닫기" onClick={() => show("")}>
              <X />
            </button>
          </div>
          {page === "book" && (
            <>
              <p>
                알렉스 쉬의 대규모 시스템 설계 기초 2장에 나온 13가지
                참고값입니다. 숫자를 바꾸면 모든 요청을 다시 계산합니다. 입력
                단위는 ns입니다.
              </p>
              <a
                href="https://levendlee.com/2023/12/18/system-design-interview-by-alex-xu-chapter-2-back-of-the-envelope-estimation/"
                target="_blank"
                rel="noreferrer"
              >
                2장 참고 표 ↗
              </a>
              {labels.map((l, i) => (
                <div key={l}>
                  {i === 13 && (
                    <h3>
                      추가 항목 ·{" "}
                      <a
                        href="https://www.7-cpu.com/cpu/Skylake.html"
                        target="_blank"
                        rel="noreferrer"
                      >
                        Skylake L3 측정 사례
                      </a>{" "}
                      / SSD 실험 가정
                    </h3>
                  )}
                  <label>
                    {l}
                    <b>{ns(c.lat[i])}</b>
                    <Numeric
                      v={c.lat[i]}
                      min={0.001}
                      max={1e10}
                      change={(v) =>
                        patch({ lat: c.lat.map((a, j) => (i === j ? v : a)) })
                      }
                    />
                  </label>
                </div>
              ))}
              <button onClick={() => patch({ lat: times })}>참고값 복원</button>
            </>
          )}
          {page === "trace" && (
            <>
              <p>
                유입량 ={" "}
                {c.daily
                  ? "DAU × 일일 요청 × 피크 배율 ÷ 86,400"
                  : "동시 사용자 × 초당 요청"}{" "}
                = {fmt(r.rps)} RPS. 성공한 요청의 중앙값은 {fmt(r.p50, 3)} ms,
                P99는 {fmt(r.p99, 3)} ms입니다.
              </p>
              {Object.values(r.traces).map((tr, i) => (
                <details key={tr.kind + i} open={i === 0}>
                  <summary>
                    {tr.kind} ·{" "}
                    {tr.failed
                      ? tr.kind === "연결 누락"
                        ? "경로 없음"
                        : "대기 2초 초과"
                      : ns(tr.total * 1e6)}
                  </summary>
                  {tr.steps.map((s, j) => (
                    <div key={j}>
                      <label>
                        {s.async ? "비동기 · " : ""}
                        {s.name}
                        <b>{ns(s.ms * 1e6)}</b>
                      </label>
                      <small>
                        {s.formula} · 대기 {ns(s.wait * 1e6)}
                      </small>
                    </div>
                  ))}
                </details>
              ))}
              <p>
                경로별 표본 1건입니다. CPU 기준 작업은 L1 20만 회, L2 2만 회, L3
                2천 회, 분기 실패 1천 회, 잠금 100회, 메모리 1만 회로
                가정합니다. 현재 {ns(r.cpu * 1e6)}입니다.
              </p>
              <p>
                부하 = 초당 유입 × 처리 시간 ÷ 동시 처리 슬롯. 샤드는 최대
                부하를 표시합니다. 반복 조회와 정적 파일의 적중 여부는 설정한
                확률로 결정합니다. 대량 요청은 가중 표본으로 슬롯을 균등
                분배합니다. 그래프는 각 구간을 최대 2천 건으로 근사합니다.
              </p>
              {r.asyncTime > 0 && (
                <p>
                  백그라운드 작업 포함 평균 {fmt(r.asyncTime)} ms · 종료 시 남은
                  워커 작업 약 {fmt(r.stats.worker?.backlog || 0)}건
                </p>
              )}
              {r.replicaReads > 0 && (
                <p>
                  복제 지연 {c.lag} ms의 영향을 받을 수 있는 조회{" "}
                  {fmt(r.replicaReads)} RPS
                </p>
              )}
              <button onClick={() => show("book")}>지연 시간 사전</button>
            </>
          )}
          {page === "user" && (
            <>
              {range("remote")}
              {!g.centers?.length &&
                toggle("region", "단일 데이터센터", "해외 센터 추가")}
              {range("base")}
              {range("cpu")}
              {range("skew")}
              {range("lag")}
              {range("hit")}
              {range("edge")}
              {toggle("ssd", "HDD", "SSD")}
              <p>
                {g.centers?.length
                  ? "해외 요청 비율로 진입 센터를 선택합니다." +
                    (g.items.some((i) => i.shard !== undefined)
                      ? " 사용자 키로 소유 샤드에 전달합니다."
                      : " 쓰기는 국내 주 DB로, 조회는 진입 센터의 부 DB로 보냅니다.") +
                    " 센터 간 이동에는 해외 왕복 시간이 추가됩니다."
                  : "해외 센터는 장거리 왕복을 기본 왕복으로 대체합니다. 샤드 고정 비율을 제외한 요청은 균등 분배됩니다."}
              </p>
            </>
          )}
          {page === "advice" && (
            <div className="panel advice">
              <strong>
                {r.missing
                  ? "요청 경로를 완성하세요"
                  : rec
                    ? rec.title
                    : (r.stats[k]?.load || 0) >= 0.8
                      ? "처리 용량 확인"
                      : "현재 부하 안정적"}
              </strong>
              {r.missing ? (
                <p>
                  요청의 {fmt(r.missing)}%에 처리 경로가 없습니다. 사용자에서 웹
                  서버와 저장소까지 읽기와 쓰기 경로를 연결하세요. 캐시 미스에는
                  DB 연결이 필요합니다.
                </p>
              ) : (
                <p>
                  {names[k] || "유입 없음"} 부하가{" "}
                  {fmt((r.stats[k]?.load || 0) * 100)}%입니다.{" "}
                  {rec?.why ??
                    ((r.stats[k]?.load || 0) >= 0.8
                      ? "동시 처리 슬롯을 조정하세요."
                      : "사용자를 늘려 첫 병목을 찾아보세요.")}
                </p>
              )}
              <div className="row">
                {rec && (
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => {
                      save(state);
                      edit(
                        insert(
                          g,
                          rec.k,
                          true,
                          g.items
                            .filter((i) => i.kind === rec.k)
                            .sort(
                              (a, b) =>
                                (r.instances[b.id]?.load || 0) -
                                (r.instances[a.id]?.load || 0),
                            )[0]?.id,
                        ),
                      );
                      show("compare");
                    }}
                  >
                    적용하고 비교 <ArrowRight />
                  </button>
                )}
                {old && (
                  <button onClick={() => show("compare")}>
                    <GitCompare />
                    비교
                  </button>
                )}
              </div>
            </div>
          )}
          {page === "groups" && (
            <GroupEditor
              g={g}
              apply={(next) => {
                const memberships = (graph: Diagram) =>
                  (graph.groups ?? [])
                    .map((b) => [...b.ids].sort().join(","))
                    .sort()
                    .join("|");
                edit(
                  {
                    ...next,
                    stage:
                      memberships(g) === memberships(next)
                        ? g.stage
                        : undefined,
                  },
                  true,
                );
                show("");
              }}
            />
          )}
          {page === "add" && (
            <>
              <p>사용자를 제외한 모든 요소와 연결을 삭제합니다.</p>
              <button
                className="blank"
                onClick={() => {
                  edit({
                    items: g.items.filter(
                      (i) => i.kind === "user" && !i.center,
                    ),
                    links: [],
                  });
                  show("");
                }}
              >
                사용자만 남기고 새로 구성
              </button>
            </>
          )}
          {keys.includes(node) && (
            <>
              <p>
                유형별 유입 {fmt(r.stats[node]?.calls || 0)} RPS · 부하{" "}
                {fmt((r.stats[node]?.load || 0) * 100)}% · 평균 대기{" "}
                {fmt(r.stats[node]?.wait || 0, 3)} ms
              </p>
              <p>
                선택한 요소 · {names[node]}　
                {fmt(r.instances[selected]?.calls || 0)} RPS
              </p>
              {selectedNode && supportsRole(selectedNode.kind) && (
                <label>
                  노드 역할
                  <select
                    value={selectedNode.role ?? ""}
                    onChange={(event) => {
                      const role = (event.target.value || undefined) as
                        NodeRole | undefined;
                      edit({
                        ...g,
                        items: g.items.map((item) =>
                          item.id === selected ? { ...item, role } : item,
                        ),
                      });
                    }}
                  >
                    <option value="">공용</option>
                    {(Object.keys(nodeRoles) as NodeRole[]).map((role) => (
                      <option key={role} value={role}>
                        {roleName(
                          role,
                          selectedNode.service === "coupon" || !!c.coupon,
                        )}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {(node === "db" || node === "rep") && (
                <div className="db-info">
                  <strong>{operationText(r, [selected]) || "작업 0"} /s</strong>
                  {node === "db" ? (
                    <>
                      <p>
                        쓰기는 주 DB가 처리합니다. 같은 요청 경로에 연결된 부
                        DB가 있으면 조회를 분산하고, 없으면 주 DB에서 읽습니다.
                      </p>
                      <button
                        disabled={c.nodes.rep >= 16}
                        onClick={() => {
                          edit(attachReplica(g, selected));
                          show("");
                        }}
                      >
                        부 DB 추가 및 자동 연결
                      </button>
                    </>
                  ) : (
                    <p>
                      {g.links.some(
                        (l) =>
                          l.target === selected &&
                          g.items.find((v) => v.id === l.source)?.kind === "db",
                      )
                        ? "주 DB의 변경을 비동기로 복제합니다. 조회 서버에도 연결하면 읽기를 분담합니다."
                        : "주 DB의 출력점을 이 부 DB에 연결해 복제를 설정하세요."}
                    </p>
                  )}
                </div>
              )}
              {options(node)}
              <h3>연결 관리</h3>
              {g.routes?.map((l) => {
                const links = pairs(g, l).filter(
                  (v) => v.source === selected || v.target === selected,
                );
                return links.length ? (
                  <div className="row line" key={l.source + l.target}>
                    <span>
                      자동 분산 · {links.length}개 경로{" "}
                      <small>
                        {operationText(
                          r,
                          links.map((v) => v.source + "-" + v.target),
                        )}
                      </small>
                    </span>
                    <button onClick={() => show("groups")}>
                      클러스터 설정
                    </button>
                  </div>
                ) : null;
              })}
              {g.links
                .filter((l) => [l.source, l.target].includes(selected))
                .map((l) => (
                  <div className="row line" key={l.source + l.target}>
                    <span>
                      {[l.source, l.target]
                        .map(
                          (id) => names[g.items.find((i) => i.id === id)!.kind],
                        )
                        .join(" → ")}
                      <small>
                        {" "}
                        {operationText(r, [l.source + "-" + l.target])}
                      </small>
                    </span>
                    <button
                      onClick={() =>
                        edit({ ...g, links: g.links.filter((e) => e !== l) })
                      }
                    >
                      연결 삭제
                    </button>
                  </div>
                ))}
              <p>
                파란 점에서 연결을 시작하세요. 같은 계층에서는 요청을 분산하고
                읽기는 캐시, 쓰기는 메시지 큐를 우선합니다.
              </p>
              {node === "db" && (
                <>
                  {range("skew")}
                  {toggle("ssd", "HDD", "SSD")}
                </>
              )}
              {node === "cache" && range("hit")}
              {node === "cdn" && range("edge")}
              {node === "rep" && range("lag")}
              <div className="row">
                <button onClick={() => show("trace")}>요청 추적</button>
                <button
                  className="danger"
                  onClick={() => {
                    edit(remove(g, selected));
                    show("");
                  }}
                >
                  요소 삭제
                </button>
              </div>
            </>
          )}
          {page === "compare" && old && (
            <>
              {busy ? (
                "계산 중…"
              ) : (
                <>
                  <p>
                    {keys
                      .filter((id) => previous![id] !== current[id])
                      .map(
                        (id) =>
                          names[id] + " " + previous![id] + " → " + current[id],
                      )
                      .join(" · ") || "설정 비교"}{" "}
                    / 유입 {fmt(old.result.rps)} → {fmt(r.rps)} RPS
                  </p>
                  {comparison}
                  <p>
                    최대 부하 · {names[old.result.hot] || "유입 없음"}{" "}
                    {fmt((old.result.stats[old.result.hot]?.load || 0) * 100)}%
                    → {names[k] || "유입 없음"}{" "}
                    {fmt((r.stats[k]?.load || 0) * 100)}%
                  </p>
                </>
              )}
              <button
                onClick={() => {
                  set(old.config);
                  save(null);
                  show("");
                }}
              >
                <Undo2 />
                이전 구성 복원
              </button>
            </>
          )}
          {page === "reset" && (
            <>
              <p>
                현재 시나리오의 트래픽, 서버 구성과 지연 시간을 초기값으로
                되돌립니다.
              </p>
              <button
                onClick={() => {
                  set(preset(scenario));
                  save(null);
                  show("");
                }}
              >
                초기화
              </button>
            </>
          )}
          {page === "io" && (
            <>
              <p>
                트래픽과 시스템 구성, 연산별 지연 시간을 JSON 파일로 관리합니다.
              </p>
              <div className="row">
                <button
                  onClick={() => {
                    const a = document.createElement("a");
                    a.href = URL.createObjectURL(
                      new Blob([JSON.stringify(c, null, 2)]),
                    );
                    a.download = "scalelab.json";
                    a.click();
                    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
                  }}
                >
                  <Download />
                  내보내기
                </button>
                <button onClick={() => input.current?.click()}>
                  <Upload />
                  불러오기
                </button>
              </div>
              <input
                hidden
                ref={input}
                type="file"
                accept=".json"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  e.target.value = "";
                  try {
                    set(validate(JSON.parse(await f.text())));
                    save(state);
                    show("");
                  } catch {
                    alert("설정 형식이나 수치 범위를 확인하세요.");
                  }
                }}
              />
            </>
          )}
        </div>
      </dialog>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);

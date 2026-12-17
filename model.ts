import { diagram, router, type Diagram, type Kind } from "./topology.ts";
export const labels = [
  "L1 캐시 참조",
  "분기 예측 실패",
  "L2 캐시 참조",
  "뮤텍스 잠금과 해제",
  "주 메모리 참조",
  "Zippy 1 KB 압축",
  "1 Gbps로 2 KB 전송",
  "메모리 1 MB 순차 읽기",
  "데이터센터 내부 왕복",
  "디스크 탐색",
  "네트워크 1 MB 순차 읽기",
  "디스크 1 MB 순차 읽기",
  "미국 서부 ↔ 네덜란드 왕복",
  "L3 캐시 참조",
  "SSD 4 KB 랜덤 읽기",
];
export const times = [
  0.5, 5, 7, 100, 100, 1e4, 2e4, 25e4, 5e5, 1e7, 1e7, 3e7, 15e7, 10.5, 1e5,
];
export const names: Record<string, string> = {
  user: "사용자",
  geodns: "GeoDNS",
  router: "샤드 라우터",
  cdn: "CDN",
  lb: "로드 밸런서",
  web: "웹 서버",
  app: "앱 서버",
  cache: "Redis",
  db: "주 DB",
  rep: "부 DB",
  nosql: "NoSQL",
  store: "스토리지",
  mq: "메시지 큐",
  worker: "워커",
};
export const initial = {
  users: 10000,
  rate: 0.5,
  daily: 0,
  dau: 100000,
  requests: 100,
  peak: 3,
  read: 80,
  static: 20,
  size: 16,
  hit: 85,
  edge: 90,
  skew: 0,
  lag: 50,
  remote: 0,
  region: 0,
  ssd: 0,
  cpu: 100,
  base: 20,
  lat: [...times],
  nodes: {
    geodns: 0,
    cdn: 0,
    lb: 1,
    web: 2,
    app: 0,
    cache: 0,
    db: 1,
    rep: 0,
    nosql: 0,
    store: 0,
    mq: 0,
    worker: 2,
    router: 0,
  },
  slots: {
    geodns: 128,
    cdn: 128,
    lb: 32,
    web: 8,
    app: 8,
    cache: 8,
    db: 48,
    rep: 48,
    nosql: 32,
    store: 64,
    mq: 8,
    worker: 8,
    router: 32,
  },
};
export type Config = typeof initial & {
  graph?: Diagram;
  usersCustomized?: boolean;
};
export type Key = keyof Config["nodes"];
export const presets = [
  ["게시판", {}],

  ["단일 서버", { nodes: { lb: 0, web: 1 }, users: 1000 }],
  ["쇼핑몰", { nodes: { store: 1, cdn: 1 }, static: 55, size: 128, read: 75 }],
  [
    "SNS 피드",
    { nodes: { cache: 1, app: 2 }, read: 95, users: 50000, skew: 35 },
  ],
  ["주·부 DB", { nodes: { web: 3, rep: 1 }, static: 0 }],
] as const;
export function preset(i: number): Config {
  let p = presets[i][1];
  const config: Config = {
    ...initial,
    ...p,
    usersCustomized: false,
    nodes: { ...initial.nodes, ...("nodes" in p ? p.nodes : {}) },
  };
  return config;
}
export const traffic = (c: Config) =>
  c.daily ? (c.dau * c.requests * c.peak) / 86400 : c.users * c.rate;
type Stage = {
  instance?: string;
  id: string;
  name: string;
  ms: number;
  wait: number;
  async: boolean;
  formula: string;
};
export type Trace = {
  kind: string;
  steps: Stage[];
  total: number;
  failed: boolean;
};
export function simulate(c: Config, limit = 15000) {
  let seed = 42;
  const rand = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const rps = traffic(c),
    count = Math.max(1, Math.min(limit, Math.ceil(rps * 6))),
    weight = Math.max(1, (rps * 6) / count);
  const t = c.lat.map((v) => v / 1e6),
    mb = c.size / 1024,
    transfer = c.size <= 2 ? (t[6] * c.size) / 2 : t[10] * mb;
  const cpu =
    ((t[0] * 2e5 +
      t[1] * 1e3 +
      t[2] * 2e4 +
      t[3] * 100 +
      t[4] * 1e4 +
      t[13] * 2000) *
      c.cpu) /
    100;
  const disk = c.ssd ? t[14] * Math.ceil(c.size / 4) : t[9] + mb * t[11];
  const stats: Record<
    string,
    { calls: number; load: number; wait: number; backlog: number }
  > = {};
  const pools: Record<string, number[]> = {};
  const traces: Record<string, Trace> = {},
    results: number[] = [];
  const g = diagram(c),
    { out, root, entries } = router(g);
  const explicitCenters = !!g.centers?.length;
  const shardIds =
    g.shards ??
    [
      ...new Set(
        g.items.filter((v) => v.shard !== undefined).map((v) => v.shard!),
      ),
    ].sort((a, b) => a - b);
  const operations: Record<
    string,
    { read: number; write: number; copy: number }
  > = {};
  function record(id: string, op: "read" | "write" | "copy") {
    const bucket = (operations[id] ??= { read: 0, write: 0, copy: 0 });
    bucket[op] += rps / count;
  }
  const flows: Record<string, number> = {};
  const instances: typeof stats = {};
  let missing = 0;
  let failed = 0,
    stale = 0,
    completed = 0,
    asyncTotal = 0,
    asyncCount = 0;
  type Event = { at: number; i: number; tr: Trace };
  const heap: Event[] = [];
  function push(e: Event) {
    let i = heap.length;
    while (i) {
      let j = (i - 1) >> 1;
      if (heap[j].at <= e.at) break;
      heap[i] = heap[j];
      i = j;
    }
    heap[i] = e;
  }
  function pop() {
    let e = heap[0],
      last = heap.pop()!;
    if (heap.length) {
      let i = 0;
      while (2 * i + 1 < heap.length) {
        let j = 2 * i + 1;
        if (j + 1 < heap.length && heap[j + 1].at < heap[j].at) j++;
        if (heap[j].at >= last.at) break;
        heap[i] = heap[j];
        i = j;
      }
      heap[i] = last;
    }
    return e;
  }
  for (let i = 0; i < count; i++) {
    seed = Math.imul(i + 1, 2654435761) >>> 0;
    const tr: Trace = { kind: "", steps: [], total: 0, failed: false };

    let bg = false,
      at = root;
    const overseas = rand() * 100 < c.remote;
    const entryCenter = g.centers?.[overseas ? 1 : 0]?.id;
    at = entries.find((v) => v.center === entryCenter) ?? root;
    function add(ms: number, formula: string, unit = at, displayName?: string) {
      const id = unit.kind === "user" ? "" : unit.kind;
      const name = displayName ?? (id ? names[id] : "클라이언트 통신");
      tr.steps.push({
        id,
        instance: unit.id,
        ms,
        formula,
        name: unit.center
          ? `${name} · ${g.centers?.find((c) => c.id === unit.center)?.name}${unit.shard !== undefined ? " · 샤드 " + (unit.shard + 1) : ""}`
          : name,
        wait: 0,
        async: bg,
      });
    }
    const userKey = Math.imul(i + 1, 2654435761) >>> 0;
    const shard =
      userKey % 100 < c.skew
        ? shardIds[0]
        : shardIds[userKey % (shardIds.length || 1)];
    const far = overseas && !c.region && !explicitCenters,
      asset = rand() * 100 < c.static,
      read = rand() * 100 < c.read;
    const edgeHit = rand() * 100 < c.edge,
      cacheHit = rand() * 100 < c.hit;
    tr.kind = asset ? "정적 파일" : read ? "DB 읽기" : "쓰기";
    add((far ? t[12] : c.base) + transfer, "왕복 지연 + 응답 전송");
    let done = false;
    while (!done) {
      const paths = out[at.id];
      const storage: Kind[] =
        paths.nosql && i % 2 === 0 ? ["nosql", "db"] : ["db", "nosql"];
      const priorities: Kind[] = asset
        ? ["cdn", "store", "geodns", "lb", "web", "app"]
        : read
          ? [
              "geodns",
              "lb",
              "web",
              "app",
              "cache",
              "router",
              "rep",
              ...storage,
              "cdn",
            ]
          : [
              "geodns",
              "lb",
              "web",
              "app",
              "mq",
              "worker",
              "router",
              ...storage,
              "cdn",
              "store",
            ];
      let kind = priorities.find((k) => paths[k]?.length);
      if (!kind) {
        if (asset && (at.kind === "web" || at.kind === "app")) {
          add(disk, "로컬 파일 읽기");
          break;
        }
        missing++;
        failed++;
        tr.failed = true;
        tr.kind = "연결 누락";
        traces["연결 누락"] ??= tr;
        break;
      }
      let candidates = paths[kind]!;
      if (explicitCenters && kind === "lb")
        candidates = candidates.filter((v) => v.center === entryCenter);
      if (at.kind === "router" && (kind === "db" || kind === "rep")) {
        const primaries = (paths.db ?? []).filter((v) => v.shard === shard);
        candidates = candidates.filter(
          (v) =>
            v.shard === shard &&
            (kind !== "rep" ||
              primaries.some((p) => out[p.id].rep?.includes(v))),
        );
        if (!candidates.length && kind === "rep") {
          kind = "db";
          candidates = (paths.db ?? []).filter((v) => v.shard === shard);
        }
      }
      if (!candidates.length) {
        missing++;
        failed++;
        tr.failed = true;
        tr.kind = "연결 누락";
        traces[tr.kind] ??= tr;
        break;
      }
      if (kind === "rep" && paths.db && at.kind !== "router") {
        const primary =
          paths.db[
            rand() * 100 < c.skew ? 0 : Math.floor(rand() * paths.db.length)
          ];
        const synced = candidates.filter((v) =>
          out[primary.id].rep?.includes(v),
        );
        if (synced.length) candidates = synced;
        else {
          kind = "db";
          candidates = [primary];
        }
      }
      const source = at.id;
      const sourceCenter = at.center;
      at =
        candidates[
          kind === "db" && rand() * 100 < c.skew
            ? 0
            : Math.floor(rand() * candidates.length)
        ];
      const edge = source + "-" + at.id;
      flows[edge] = (flows[edge] || 0) + rps / count;
      if (sourceCenter && at.center && sourceCenter !== at.center)
        add(
          t[12],
          `${g.centers?.find((c) => c.id === sourceCenter)?.name} → ${g.centers?.find((c) => c.id === at.center)?.name} 왕복`,
          { ...at, kind: "user" },
          "센터 간 통신",
        );
      switch (kind) {
        case "cdn":
          add(mb * t[7] + t[6], "메모리 읽기 + 2 KB 전송");
          if (asset && edgeHit) {
            done = true;
            tr.kind = "CDN 적중";
            tr.steps[0].ms = c.base + transfer;
          }
          break;
        case "geodns":
          add(0, "사용자 지역의 데이터센터 주소 반환");
          break;
        case "router":
          add(
            t[6] + t[3] * 100,
            shard !== undefined
              ? `사용자 키 ${userKey} → 샤드 ${shard + 1} · 2 KB 전송 + 잠금 100회`
              : "2 KB 전송 + 잠금 100회",
          );
          break;
        case "lb":
          add(t[6] + t[3] * 100, "2 KB 전송 + 잠금 100회");
          break;
        case "web": {
          const split = !!out[at.id].app;
          add(
            (split ? 0.2 : 1) * cpu + c.size * t[5],
            (split ? "CPU 20%" : "CPU 100%") + " + 응답 압축",
          );
          break;
        }
        case "app":
          add(cpu * 0.8 + t[8], "CPU 80% + 내부 왕복");
          break;
        case "cache":
          add(
            t[8] + (cacheHit ? t[7] * mb + transfer : 0),
            "내부 왕복 + 적중 시 메모리 읽기와 전송",
          );
          if (cacheHit) {
            done = true;
            tr.kind = "Redis 적중";
          }
          break;
        case "mq":
          add(t[8] + t[6], "내부 왕복 + 2 KB 발행");
          bg = true;
          break;
        case "worker":
          add(cpu, "CPU 100%");
          break;
        case "store":
          add(disk + t[8] + transfer, "저장장치 읽기 + 내부 왕복 + 전송");
          done = true;
          break;
        case "nosql":
          add(
            t[8] + transfer + t[7] * mb + t[14],
            "내부 왕복 + 전송 + 메모리 + SSD 1회",
          );
          done = true;
          break;
        case "rep":
        case "db":
          if (kind === "rep" && c.lag > 0) stale++;
          const op = read ? "read" : "write";
          record(at.id, op);
          record(edge, op);
          if (read) tr.kind = names[kind] + " 읽기";
          if (at.shard !== undefined)
            tr.kind += ` · ${g.centers?.find((c) => c.id === at.center)?.name ?? ""} · 샤드 ${at.shard + 1}`;
          add(
            t[8] + disk + transfer,
            (read ? "읽기" : "쓰기") + " · 내부 왕복 + 저장장치 I/O + 전송",
          );
          if (!read) {
            bg = true;
            for (const rep of out[at.id].rep ?? []) {
              const link = at.id + "-" + rep.id;
              record(rep.id, "copy");
              record(link, "copy");
              flows[link] = (flows[link] || 0) + rps / count;
              add(t[8] + disk + transfer, "복제본 반영 비용", rep);
            }
          }
          done = true;
          break;
      }
    }
    if (tr.failed) continue;
    push({ at: ((i + rand()) * 6000) / count, i: 0, tr });
  }
  while (heap.length) {
    const e = pop(),
      { tr } = e,
      s = tr.steps[e.i],
      key = s.id as Key;
    if (key) {
      const pool = s.instance!;
      const lanes = c.slots[key];
      const a = (pools[pool] ??= Array(lanes).fill(0));
      let j = 0;
      for (let k = 1; k < a.length; k++) if (a[k] < a[j]) j = k;
      const st = (stats[key] ??= { calls: 0, load: 0, wait: 0, backlog: 0 });
      st.calls += rps / count;
      s.wait = Math.max(0, a[j] - e.at);
      st.wait += s.wait;
      const load = (instances[pool] ??= {
        calls: 0,
        load: 0,
        wait: 0,
        backlog: 0,
      });
      load.calls += rps / count;
      load.wait += s.wait;
      load.load += (s.ms * rps) / count / lanes / 1000;
      st.load = Math.max(st.load, load.load);
      if (s.wait > 2000 && !s.async) {
        tr.steps.length = e.i + 1;
        tr.failed = true;
        failed++;
        traces["시간 초과"] ??= tr;
        continue;
      }
      if (weight === 1) a[j] = e.at + s.wait + s.ms;
      else {
        // fluid batch: spread the work across lanes
        const end = Math.max(e.at, a[j]) + (s.ms * weight) / lanes;
        a.fill(end);
      }
      if (key === "worker" && s.wait + s.ms + e.at > 6000) st.backlog += weight;
    }
    e.at += s.wait + s.ms;
    if (!s.async) tr.total += s.wait + s.ms;
    const next = tr.steps[++e.i];
    if (!s.async && (!next || next.async)) {
      results.push(tr.total);
      traces[tr.kind] ??= tr;
      completed++;
    }
    if (next) push(e);
    else if (s.async) {
      asyncCount++;
      asyncTotal += tr.steps.reduce((v, x) => v + x.ms + x.wait, 0);
    }
  }
  for (const k of Object.keys(stats)) {
    stats[k].wait /= (stats[k].calls * count) / rps;
  }
  for (const x of Object.values(instances)) x.wait /= (x.calls * count) / rps;
  results.sort((a, b) => a - b);
  const pct = (p: number) =>
    results[Math.max(0, Math.ceil(results.length * p) - 1)] ?? 0;
  const hot = Object.keys(stats).sort(
    (a, b) => stats[b].load - stats[a].load,
  )[0] as Key;
  return {
    operations,
    flows,
    instances,
    missing: (missing / count) * 100,
    stats,
    traces,
    rps,
    hot,
    weight,
    cpu,
    avg: results.reduce((a, b) => a + b, 0) / (completed || 1),
    p50: pct(0.5),
    p95: pct(0.95),
    p99: pct(0.99),
    error: (failed / count) * 100,
    asyncTime: asyncTotal / (asyncCount || 1),
    replicaReads: (stale * rps) / count,
  };
}
export type Result = ReturnType<typeof simulate>;

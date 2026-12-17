import { initial, type Config } from "./model.ts";
import { configure, type Diagram, type Item, type Kind } from "./topology.ts";

export const stages = [
  "단일 서버",
  "수평 확장",
  "주·부 DB",
  "캐시·CDN·스토리지",
  "샤딩",
  "다중 데이터센터",
  "운영 블록",
];
export const MULTI_CENTER_STAGE = 5;
export const MULTI_CENTER_REMOTE = 33;
const stageUsers = [1_000, 5_000, 10_000, 25_000, 50_000, 75_000, 100_000];
const stageSlots: Record<number, Partial<Config["slots"]>> = {
  5: { db: 96, rep: 128 },
  6: { cache: 16, db: 64, rep: 80 },
};
const sizedServices = ["cache", "db", "rep"] as const;

export const descriptions: Record<string, string> = {
  geodns: "사용자 지역에 맞는 데이터센터 주소를 반환합니다.",
  cdn: "가까운 엣지에서 정적 파일을 제공합니다.",
  lb: "요청을 여러 서버로 분산합니다.",
  web: "웹 요청과 정적 파일을 처리합니다.",
  app: "애플리케이션 로직을 실행합니다.",
  cache: "반복 조회 결과를 메모리에 보관합니다.",
  db: "데이터를 저장하고 쓰기를 처리합니다.",
  rep: "주 DB를 복제하고 읽기를 분담합니다.",
  nosql: "비관계형 데이터를 저장합니다.",
  store: "정적 파일을 보관하는 객체 스토리지입니다.",
  mq: "작업을 큐에 쌓아 비동기로 전달합니다.",
  worker: "큐의 작업을 백그라운드에서 처리합니다.",
  router: "사용자 키에 맞는 데이터 샤드로 요청을 보냅니다.",
};
const slotDefault = (
  stage: number | undefined,
  service: (typeof sizedServices)[number],
) =>
  (stage === undefined ? undefined : stageSlots[stage]?.[service]) ??
  initial.slots[service];

// Card 158×112 (DB 168×124); cluster frames add 54 above and 20 below.
const column = 230;
const gap = 135;
const dbGap = 150;
const shardGap = 240;

export function architecture(c: Config, stage: number): Config {
  if (!Number.isInteger(stage) || stage < 0 || stage >= stages.length)
    throw Error("잘못된 단계");
  const usersCustomized = c.usersCustomized ?? c.users !== initial.users;
  const slots = { ...c.slots };
  for (const service of sizedServices)
    if (slots[service] === slotDefault(c.graph?.stage, service))
      slots[service] = slotDefault(stage, service);
  c = {
    ...c,
    slots,
    usersCustomized,
    users: usersCustomized ? c.users : stageUsers[stage],
  };
  const g: Diagram = {
    stage,
    items: [],
    links: [],
    groups: [],
    centers: [],
    decorations: [],
  };
  function add(
    kind: Kind,
    x: number,
    y: number,
    center?: string,
    shard?: number,
  ) {
    const v: Item = {
      id: "n" + g.items.length,
      kind,
      x,
      y,
      ...(center ? { center } : {}),
      ...(shard !== undefined ? { shard } : {}),
    };
    g.items.push(v);
    return v;
  }
  // Stack servers in one column, centered on `mid`.
  function stack(
    kind: Kind,
    count: number,
    x: number,
    mid: number,
    step = gap,
    center?: string,
  ) {
    return Array.from({ length: count }, (_, i) =>
      add(kind, x, mid + (i - (count - 1) / 2) * step, center),
    );
  }
  function link(a: Item[], b: Item[]) {
    for (const source of a)
      for (const target of b)
        g.links.push({ source: source.id, target: target.id });
  }
  function bundle(name: string, items: Item[]) {
    if (items.length < 2) return;
    g.groups!.push({
      name,
      ids: items.map((v) => v.id),
      folded: items.length >= 3,
    });
  }
  // CDN sits above the user and storage beside it, one row over the entry.
  function edge(users: Item[]) {
    const y = users[0].y - dbGap;
    const cdn = add("cdn", users[0].x, y),
      store = add("store", users[0].x + column, y);
    link(users, [cdn]);
    link([cdn], [store]);
  }

  if (stage === 4 || stage === 6) {
    const large = stage === 6;
    const size = large
      ? { web: 6, app: 10, cache: 3, shards: 4 }
      : { web: 4, app: 6, cache: 2, shards: 2 };
    g.shards = Array.from({ length: size.shards }, (_, i) => i);
    const mid = 0;
    const user = add("user", 0, mid);
    edge([user]);
    const lb = add("lb", column, mid);
    const web = stack("web", size.web, column * 2, mid);
    const app = stack("app", size.app, column * 3, mid);
    const cache = stack("cache", size.cache, column * 4, mid);
    const route = add("router", column * 5, mid);
    link([user], [lb]);
    link([lb], web);
    link(web, app);
    link(app, cache);
    link([...app, ...cache], [route]);
    bundle("웹 서버군", web);
    bundle("앱 서버군", app);
    bundle("Redis 클러스터", cache);
    for (const shard of g.shards) {
      const y = mid + (shard - (size.shards - 1) / 2) * shardGap;
      const db = add("db", column * 6, y, undefined, shard);
      const copies = [7, 8].map((i) =>
        add("rep", column * i, y, undefined, shard),
      );
      link([db], copies);
      link([route], [db, ...copies]);
      bundle("샤드 " + (shard + 1) + " DB", [db, ...copies]);
    }
    if (large) {
      // One row under the lowest shard, clear of its frame and the ops title.
      const y = mid + ((size.shards - 1) / 2) * shardGap + 124 + 20 + 54 + 50;
      g.operations = { folded: false };
      g.decorations = ["메시지 큐", "로그", "메트릭", "자동화"].map(
        (name, i) => ({
          id: "dec-" + i,
          name,
          x: column * (i + 2),
          y,
        }),
      );
    }
    return configure(c, g);
  }

  if (stage === MULTI_CENTER_STAGE) {
    const layout = [
      { web: 4, app: 6, cache: 2, rep: 2 },
      { web: 2, app: 3, cache: 1, rep: 2 },
    ];
    // Space centers by the default view: clusters of 3+ start folded into one card.
    const visible = (count: number, step: number) =>
      count < 3 ? ((count - 1) * step) / 2 : 0;
    const half = layout.map((size) =>
      Math.max(
        visible(size.web, gap),
        visible(size.app, gap),
        visible(size.cache, gap),
        visible(size.rep + (size === layout[0] ? 1 : 0), dbGap),
      ),
    );
    const mids = [0, half[0] + half[1] + 124 + 54 + 20 + 90 + 40];
    const users = mids.map((y, dc) =>
      add("user", 0, y, dc ? "dc-1" : undefined),
    );
    edge(users);
    const dns = add("geodns", column, (mids[0] + mids[1]) / 2);
    link(users, [dns]);
    let primary: Item | undefined;
    for (const [dc, size] of layout.entries()) {
      const center = "dc-" + dc;
      g.centers!.push({
        id: center,
        name: dc ? "해외 데이터센터" : "국내 데이터센터",
        folded: false,
      });
      const mid = mids[dc];
      const lb = add("lb", column * 2, mid, center);
      const web = stack("web", size.web, column * 3, mid, gap, center);
      const app = stack("app", size.app, column * 4, mid, gap, center);
      const cache = stack("cache", size.cache, column * 5, mid, gap, center);
      primary ??= add("db", column * 6, mid, center);
      const copies = stack("rep", size.rep, column * 7, mid, dbGap, center);
      link([dns], [lb]);
      link([lb], web);
      link(web, app);
      link(app, cache);
      link(app, [primary]);
      link(cache, [primary, ...copies]);
      link([primary], copies);
      bundle("웹 서버군", web);
      bundle("앱 서버군", app);
      bundle("Redis 클러스터", cache);
      bundle(
        dc ? "해외 부 DB" : "DB 클러스터",
        dc ? copies : [primary, ...copies],
      );
    }
    return configure(c, g);
  }

  const user = add("user", 0, 0);
  if (stage === 0) {
    const web = add("web", column, 0),
      db = add("db", column * 2, 0);
    link([user], [web]);
    link([web], [db]);
    return configure(c, g);
  }
  if (stage >= 3) edge([user]);
  const lb = add("lb", column, 0);
  const web = stack("web", 2, column * 2, 0);
  const app = stack("app", 3, column * 3, 0);
  const db = add("db", column * (stage >= 3 ? 5 : 4), 0);
  link([user], [lb]);
  link([lb], web);
  link(web, app);
  bundle("웹 서버군", web);
  bundle("앱 서버군", app);
  const copies =
    stage >= 2 ? [-dbGap, dbGap].map((dy) => add("rep", db.x, dy)) : [];
  if (copies.length) {
    link([db], copies);
    bundle("DB 클러스터", [db, ...copies]);
  }
  let readers = app;
  if (stage >= 3) {
    const cache = add("cache", column * 4, -dbGap);
    link(app, [cache]);
    readers = [cache];
  }
  link(app, [db]);
  if (readers !== app) link(readers, [db]);
  link(readers, copies);
  return configure(c, g);
}

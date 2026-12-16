import { initial, type Config } from "./model.ts";
import { configure, type Diagram, type Item, type Kind } from "./topology.ts";

export const stages = [
  "단일 서버",
  "수평 확장",
  "주·부 DB",
  "캐시·CDN·스토리지",
  "다중 데이터센터·샤딩",
  "운영 블록",
];
const stageUsers = [1_000, 5_000, 10_000, 25_000, 50_000, 100_000];
const stageSixSlots = { cache: 16, db: 64, rep: 80 };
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
export function architecture(c: Config, stage: number): Config {
  if (!Number.isInteger(stage) || stage < 0 || stage > 5)
    throw Error("잘못된 단계");
  const usersCustomized = c.usersCustomized ?? c.users !== initial.users;
  const slots = { ...c.slots };
  for (const service of sizedServices) {
    const previousDefault =
      c.graph?.stage === 5 ? stageSixSlots[service] : initial.slots[service];
    if (slots[service] === previousDefault) {
      slots[service] =
        stage === 5 ? stageSixSlots[service] : initial.slots[service];
    }
  }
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
  function link(a: Item[], b: Item[]) {
    for (const source of a)
      for (const target of b)
        g.links.push({ source: source.id, target: target.id });
  }
  function bundle(name: string, items: Item[]) {
    g.groups!.push({
      name,
      ids: items.map((v) => v.id),
      folded: items.length >= 3,
    });
  }
  if (stage >= 4) g.shards = [0, 1];
  const column = 230;
  const row = 165;
  const appRow = 130;
  const centerGap = 540;
  const entryRow = stage === 5 ? appRow : row / 2;
  const appColumns = stage === 5 ? 2 : 1;
  const user = add(
    "user",
    stage >= 4 ? -column : 0,
    stage >= 4 ? centerGap / 2 + entryRow : row / 2,
  );
  if (stage === 0) {
    const web = add("web", column, user.y),
      db = add("db", column * 2, user.y);
    link([user], [web]);
    link([web], [db]);
    return configure(c, g);
  }
  if (stage >= 3) {
    const cdn = add("cdn", column, -245),
      store = add("store", column * 2, -245);
    link([user], [cdn]);
    link([cdn], [store]);
  }
  const ingress = stage >= 4 ? add("geodns", 0, user.y) : user;
  if (ingress !== user) link([user], [ingress]);
  const databases: Item[] = [],
    replicas: Item[] = [],
    routers: Item[] = [];
  for (let dc = 0; dc < (stage >= 4 ? 2 : 1); dc++) {
    const center = stage >= 4 ? "dc-" + dc : undefined;
    if (center)
      g.centers!.push({
        id: center,
        name: dc ? "해외 데이터센터" : "국내 데이터센터",
        folded: false,
      });
    const y = dc * centerGap;
    const lb = add("lb", column, y + entryRow, center);
    const web = [0, row].map((dy) => add("web", column * 2, y + dy, center));
    const appPositions = [
      [0, appRow],
      [0, 0],
      [0, appRow * 2],
    ];
    if (appColumns === 2) appPositions.push([0.85, 0], [0.85, appRow]);
    const app = appPositions.map(([dx, dy]) =>
      add("app", column * (3 + dx), y + dy, center),
    );
    const db = add(
      "db",
      column * (stage >= 4 ? 5 + appColumns : stage >= 3 ? 5 : 4),
      y + (center || stage < 2 ? entryRow : row),
      center,
      center ? dc : undefined,
    );
    databases.push(db);
    link([ingress], [lb]);
    link([lb], web);
    link(web, app);
    bundle("웹 서버군", web);
    bundle("앱 서버군", app);
    const copies =
      stage >= 2
        ? [0, center ? row : row * 2].map((dy) =>
            add("rep", db.x + (center ? column : 0), y + dy, center, db.shard),
          )
        : [];
    if (copies.length) {
      replicas.push(...copies);
      link([db], copies);
      bundle("DB 클러스터" + (center ? " " + (dc + 1) : ""), [db, ...copies]);
    }
    let readers = app;
    if (stage >= 3) {
      const cache = add(
        "cache",
        column * (appColumns === 2 ? 4.7 : 4),
        y + (stage === 5 ? entryRow : 0),
        center,
      );
      link(app, [cache]);
      readers = [cache];
    }
    if (stage >= 4) {
      const route = add(
        "router",
        column * (4 + appColumns),
        y + entryRow,
        center,
      );
      link([...app, ...readers], [route]);
      routers.push(route);
    } else {
      link(app, [db]);
      if (readers !== app) link(readers, [db]);
      link(readers, copies);
    }
  }
  for (const route of routers) link([route], [...databases, ...replicas]);
  if (stage === 5) {
    g.operations = { folded: true };
    g.decorations = ["메시지 큐", "로그", "메트릭", "자동화"].map(
      (name, i) => ({
        id: "dec-" + i,
        name,
        x: column * (i + 2),
        y: centerGap + appRow * 2 + 158,
      }),
    );
  }
  return configure(c, g);
}

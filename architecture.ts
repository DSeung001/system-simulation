import { type Config } from "./model.ts";
import { configure, type Diagram, type Item, type Kind } from "./topology.ts";

export const stages = [
  "단일 서버",
  "수평 확장",
  "주·부 DB",
  "캐시·CDN·스토리지",
  "다중 데이터센터·샤딩",
  "운영 블록",
];
export const descriptions: Record<string, string> = {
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
    g.groups!.push({ name, ids: items.map((v) => v.id), folded: false });
  }
  if (stage >= 4) g.shards = [0, 1];
  const user = add("user", 0, 130);
  if (stage === 0) {
    const web = add("web", 300, 130),
      db = add("db", 600, 130);
    link([user], [web]);
    link([web], [db]);
    return configure(c, g);
  }
  if (stage >= 3) {
    const cdn = add("cdn", 260, -340),
      store = add("store", 520, -340);
    link([user], [cdn]);
    link([cdn], [store]);
  }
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
    const y = dc * 780;
    const lb = add("lb", 300, y + 100, center);
    const web = [add("web", 570, y, center), add("web", 570, y + 190, center)];
    const app = [add("app", 860, y, center), add("app", 860, y + 190, center)];
    const db = add(
      "db",
      stage >= 4 ? 1740 : 1450,
      y + 190,
      center,
      center ? dc : undefined,
    );
    databases.push(db);
    link([user], [lb]);
    link([lb], web);
    link(web, app);
    bundle("웹 서버 클러스터" + (center ? " " + (dc + 1) : ""), web);
    bundle("앱 서버 클러스터" + (center ? " " + (dc + 1) : ""), app);
    const rep =
      stage >= 2
        ? add("rep", db.x, y - 10, center, center ? dc : undefined)
        : undefined;
    if (rep) {
      replicas.push(rep);
      link([db], [rep]);
      bundle("DB 클러스터" + (center ? " " + (dc + 1) : ""), [db, rep]);
    }
    let readers = app;
    if (stage >= 3) {
      const cache = add("cache", 1150, y - 30, center);
      link(app, [cache]);
      readers = [cache];
    }
    if (stage >= 4) {
      const route = add("router", 1450, y + 80, center);
      link([...app, ...readers], [route]);
      routers.push(route);
    } else {
      link(app, [db]);
      if (readers !== app) link(readers, [db]);
      if (rep) link(readers, [rep]);
    }
  }
  for (const route of routers) link([route], [...databases, ...replicas]);
  if (stage === 5) {
    g.operations = { folded: true };
    g.decorations = ["메시지 큐", "로그", "메트릭", "자동화"].map(
      (name, i) => ({ id: "dec-" + i, name, x: 570 + i * 290, y: 1300 }),
    );
  }
  return configure(c, g);
}

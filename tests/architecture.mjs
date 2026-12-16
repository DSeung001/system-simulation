import test from "node:test";
import assert from "node:assert/strict";
import { architecture } from "../architecture.ts";
import { initial, simulate } from "../model.ts";
import {
  validateDiagram,
  toggleCenter,
  toggleOperations,
  toggleGroup,
  renameGroup,
  remove,
  configure,
  resolved,
} from "../topology.ts";
const base = {
  ...initial,
  users: 200,
  remote: 40,
  hit: 0,
  edge: 0,
  static: 20,
};

test("6개 단계가 유효하고 설정 유지 및 JSON 왕복을 지원한다", () => {
  for (let stage = 0; stage <= 5; stage++) {
    const c = architecture(base, stage);
    validateDiagram(c.graph);
    assert.equal(c.graph.stage, stage);
    for (const key of Object.keys(base).filter(
      (k) => !["nodes", "graph", "slots"].includes(k),
    ))
      assert.deepEqual(c[key], base[key]);
    assert.deepEqual(
      c.slots,
      stage === 5 ? { ...base.slots, cache: 16, db: 64, rep: 80 } : base.slots,
    );
    assert.equal(simulate(c).missing, 0);
    assert.deepEqual(simulate(c), simulate(JSON.parse(JSON.stringify(c))));
    assert.equal(c.nodes.web, stage >= 4 ? 4 : stage === 0 ? 1 : 2);
    assert.equal(
      c.nodes.app,
      stage === 5 ? 10 : stage === 4 ? 6 : stage === 0 ? 0 : 3,
    );
    assert.equal(c.nodes.rep, stage >= 4 ? 4 : stage >= 2 ? 2 : 0);
    assert.ok(
      c.graph.groups.every((group) => group.folded === group.ids.length >= 3),
    );
  }
});

test("단계별 사용자 기본값과 직접 지정한 사용자 수를 구분한다", () => {
  let automatic = initial;
  for (const [stage, users] of [
    1000, 5000, 10000, 25000, 50000, 100000,
  ].entries()) {
    automatic = architecture(automatic, stage);
    assert.equal(automatic.users, users);
    assert.equal(automatic.usersCustomized, false);
  }
  const saved = JSON.parse(
    JSON.stringify({ ...automatic, users: 10000, usersCustomized: true }),
  );
  assert.equal(architecture(saved, 5).users, 10000);
  assert.equal(architecture({ ...initial, users: 4200 }, 4).users, 4200);
});

test("6단계에서 사용자 10만 명을 앱, Redis, DB가 부하 80% 미만으로 처리한다", () => {
  const c = architecture({ ...initial, remote: 50 }, 5);
  assert.equal(c.users, 100_000);
  const result = simulate(c);
  assert.equal(result.missing, 0);
  assert.equal(result.error, 0);
  for (const item of c.graph.items.filter((v) =>
    ["cache", "db", "rep"].includes(v.kind),
  )) {
    assert.ok(result.instances[item.id].calls > 0);
    assert.ok(result.instances[item.id].load < 0.8);
  }
  for (const center of c.graph.centers) {
    const apps = c.graph.items.filter(
      (item) => item.kind === "app" && item.center === center.id,
    );
    assert.equal(apps.length, 5);
    for (const app of apps) {
      assert.ok(result.instances[app.id].calls > 0);
      assert.ok(result.instances[app.id].load < 0.8);
    }
  }
});

test("6단계 슬롯 기본값은 5단계로 돌아갈 때 복원되고 별도 설정은 유지된다", () => {
  const six = architecture(initial, 5);
  const adjusted = { ...six, slots: { ...six.slots, cache: 24 } };
  assert.deepEqual(architecture(adjusted, 4).slots, {
    ...initial.slots,
    cache: 24,
  });
  assert.equal(architecture(adjusted, 5).slots.cache, 24);
});

test("센터·클러스터 접기와 이름 변경, 표시 전용 블록은 계산을 바꾸지 않는다", () => {
  const c = architecture(base, 5),
    g = c.graph;
  const edited = renameGroup(
    toggleGroup(toggleCenter(g, "dc-0"), g.groups[0].ids[0]),
    g.groups[0].ids[0],
    "  주문 웹  ",
  );
  assert.equal(edited.groups[0].name, "주문 웹");
  assert.deepEqual(resolved(edited), resolved(g));
  assert.deepEqual(simulate(configure(c, edited)), simulate(c));
  assert.deepEqual(
    simulate(configure(c, { ...g, decorations: [], operations: undefined })),
    simulate(c),
  );
  assert.equal(renameGroup(g, g.groups[0].ids[0], " "), g);
  assert.equal(renameGroup(g, g.groups[0].ids[0], "x".repeat(25)), g);
  validateDiagram(edited);
});

test("지역 진입과 샤드 소유권, 읽기·쓰기·복제 분리", () => {
  const c = architecture({ ...base, static: 0, remote: 0, skew: 0 }, 4);
  const reads = simulate({ ...c, read: 100 }),
    writes = simulate({ ...c, read: 0 });
  for (const db of c.graph.items.filter((v) => v.kind === "db")) {
    const replicas = c.graph.items.filter(
      (v) => v.kind === "rep" && v.shard === db.shard,
    );
    assert.equal(replicas.length, 2);
    assert.ok(writes.operations[db.id].write > 0);
    let totalReads = 0;
    for (const rep of replicas) {
      assert.equal(
        writes.operations[rep.id].copy,
        writes.operations[db.id].write,
      );
      assert.equal(writes.operations[rep.id].write, 0);
      assert.ok(reads.operations[rep.id].read > 0);
      totalReads += reads.operations[rep.id].read;
    }
    assert.ok(Math.abs(totalReads - writes.operations[db.id].write) < 1e-6);
  }
  const lbs = c.graph.items.filter((v) => v.kind === "lb");
  assert.ok(reads.instances[lbs[0].id].calls > 0);
  assert.equal(reads.instances[lbs[1].id], undefined);
  const dns = c.graph.items.find((v) => v.kind === "geodns");
  const mixed = simulate({ ...c, remote: 50, read: 100 });
  assert.equal(mixed.missing, 0);
  const [domesticFlow, overseasFlow] = lbs.map(
    (lb) => mixed.flows[dns.id + "-" + lb.id],
  );
  assert.ok(domesticFlow > 0 && overseasFlow > 0);
  assert.ok(
    Math.abs(domesticFlow / (domesticFlow + overseasFlow) - 0.5) < 0.03,
  );
  const foreign = simulate({ ...c, remote: 100, read: 100 });
  assert.ok(foreign.instances[lbs[1].id].calls > 0);
  assert.equal(foreign.instances[lbs[0].id], undefined);
  const concentrated = simulate({ ...c, skew: 100, read: 0 });
  const dbs = c.graph.items.filter((v) => v.kind === "db");
  assert.ok(concentrated.operations[dbs[0].id].write > 0);
  assert.equal(concentrated.operations[dbs[1].id], undefined);
  const local = simulate({ ...c, skew: 100, remote: 0, read: 0 });
  const distant = simulate({ ...c, skew: 100, remote: 100, read: 0 });
  assert.ok(Math.abs(distant.avg - local.avg - c.lat[12] / 1e6) < 1e-6);
});

test("부 DB 삭제·복제 연결 해제 시 같은 샤드 주 DB로 조회하고 경로 누락은 실패한다", () => {
  const c = architecture({ ...base, static: 0, read: 100 }, 4);
  const replicas = c.graph.items.filter(
    (v) => v.kind === "rep" && v.shard === 0,
  );
  const replicaIds = replicas.map((v) => v.id);
  const db = c.graph.items.find((v) => v.kind === "db" && v.shard === 0);
  const removed = replicaIds.reduce((graph, id) => remove(graph, id), c.graph);
  validateDiagram(removed);
  const r = simulate(configure(c, removed));
  assert.equal(r.missing, 0);
  assert.ok(r.operations[db.id].read > 0);
  const detached = {
    ...c.graph,
    links: c.graph.links.filter(
      (l) => !(l.source === db.id && replicaIds.includes(l.target)),
    ),
  };
  assert.ok(simulate(configure(c, detached)).operations[db.id].read > 0);
  const broken = {
    ...c.graph,
    links: c.graph.links.filter(
      (l) => ![db.id, ...replicaIds].includes(l.target) || l.source === db.id,
    ),
  };
  assert.ok(simulate(configure(c, broken)).missing > 0);
});

test("추가 메타데이터의 잘못된 참조와 표시 블록 연결은 거부한다", () => {
  const g = architecture(base, 5).graph;
  assert.throws(() =>
    validateDiagram({
      ...g,
      items: g.items.map((i, n) => (n === 1 ? { ...i, center: "missing" } : i)),
    }),
  );
  assert.throws(() =>
    validateDiagram({
      ...g,
      links: [...g.links, { source: "n0", target: "dec-0" }],
    }),
  );
  assert.throws(() =>
    validateDiagram({ ...g, decorations: [{ ...g.decorations[0], x: NaN }] }),
  );
});

test("샤드 전체를 삭제해도 다른 샤드로 소유권이 바뀌지 않는다", () => {
  const c = architecture({ ...base, static: 0, read: 0 }, 4);
  let g = c.graph;
  for (const i of g.items.filter((i) => i.shard === 1)) g = remove(g, i.id);
  const r = simulate(configure(c, g));
  assert.ok(r.missing > 45 && r.missing < 55);
});

test("단일 서버는 로드 밸런서 없이 웹 서버와 DB로 시작한다", () => {
  const c = architecture(base, 0);
  assert.equal(c.nodes.lb, 0);
  assert.equal(c.nodes.app, 0);
  assert.equal(c.nodes.web, 1);
  assert.equal(c.nodes.db, 1);
  assert.equal(c.graph.groups.length, 0);
});
test("운영 묶음의 접힘 상태를 저장하며 계산에는 참여하지 않는다", () => {
  const c = architecture(base, 5);
  assert.equal(c.graph.operations.folded, true);
  assert.equal(c.graph.decorations.length, 4);
  const expanded = toggleOperations(c.graph);
  validateDiagram(JSON.parse(JSON.stringify(expanded)));
  assert.equal(expanded.operations.folded, false);
  assert.deepEqual(simulate(configure(c, expanded)), simulate(c));
});

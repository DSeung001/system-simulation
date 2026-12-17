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
const stageSlots = {
  5: { db: 96, rep: 128 },
  6: { cache: 16, db: 64, rep: 80 },
};
const counts = {
  web: [1, 2, 2, 2, 4, 6, 6],
  app: [0, 3, 3, 3, 6, 9, 10],
  db: [1, 1, 1, 1, 2, 1, 4],
  rep: [0, 0, 2, 2, 4, 4, 8],
};
function assertUnderLoad(c, kinds = ["app", "cache", "db", "rep"]) {
  const result = simulate(c);
  assert.equal(result.missing, 0);
  assert.equal(result.error, 0);
  for (const item of c.graph.items.filter((v) => kinds.includes(v.kind))) {
    assert.ok(result.instances[item.id].calls > 0, item.id);
    assert.ok(result.instances[item.id].load < 0.8, item.id);
  }
  return result;
}

test("7개 단계가 유효하고 설정 유지 및 JSON 왕복을 지원한다", () => {
  for (let stage = 0; stage <= 6; stage++) {
    const c = architecture(base, stage);
    validateDiagram(c.graph);
    validateDiagram(JSON.parse(JSON.stringify(c.graph)));
    assert.equal(c.graph.stage, stage);
    for (const key of Object.keys(base).filter(
      (k) => !["nodes", "graph", "slots"].includes(k),
    ))
      assert.deepEqual(c[key], base[key]);
    assert.deepEqual(c.slots, { ...base.slots, ...stageSlots[stage] });
    assert.equal(simulate(c).missing, 0);
    assert.deepEqual(simulate(c), simulate(JSON.parse(JSON.stringify(c))));
    for (const [kind, expected] of Object.entries(counts))
      assert.equal(c.nodes[kind], expected[stage], `${stage} ${kind}`);
    assert.equal(c.graph.centers.length, stage === 5 ? 2 : 0);
    assert.equal(c.nodes.router, stage === 4 || stage === 6 ? 1 : 0);
    assert.equal(
      c.graph.items.filter((v) => v.kind === "user").length,
      stage === 5 ? 2 : 1,
    );
    assert.equal(c.graph.decorations.length, stage === 6 ? 4 : 0);
    assert.ok(
      c.graph.groups.every((group) => group.folded === group.ids.length >= 3),
    );
  }
});

test("단계별 사용자 기본값과 직접 지정한 사용자 수를 구분한다", () => {
  let automatic = initial;
  for (const [stage, users] of [
    1000, 5000, 10000, 25000, 50000, 75000, 100000,
  ].entries()) {
    automatic = architecture(automatic, stage);
    assert.equal(automatic.users, users);
    assert.equal(automatic.usersCustomized, false);
  }
  const saved = JSON.parse(
    JSON.stringify({ ...automatic, users: 10000, usersCustomized: true }),
  );
  assert.equal(architecture(saved, 6).users, 10000);
  assert.equal(architecture({ ...initial, users: 4200 }, 4).users, 4200);
});

test("5단계 샤딩은 단일 센터에서 사용자 5만 명을 부하 80% 미만으로 처리한다", () => {
  const c = architecture(initial, 4);
  assert.equal(c.users, 50_000);
  assert.equal(c.graph.centers.length, 0);
  assert.deepEqual(c.graph.shards, [0, 1]);
  assertUnderLoad(c);
});

test("6단계 다중 센터는 국내 5만·해외 2만 5천 명을 부하 80% 미만으로 처리한다", () => {
  const c = architecture({ ...initial, remote: 33 }, 5);
  assert.equal(c.users, 75_000);
  assert.equal(c.graph.shards, undefined);
  assert.ok(c.graph.items.every((v) => v.shard === undefined));
  assertUnderLoad(c);
});

test("7단계 운영 블록은 샤딩만으로 사용자 10만 명을 부하 80% 미만으로 처리한다", () => {
  const c = architecture(initial, 6);
  assert.equal(c.users, 100_000);
  assert.equal(c.graph.centers.length, 0);
  assert.deepEqual(c.graph.shards, [0, 1, 2, 3]);
  assert.equal(c.graph.items.filter((v) => v.kind === "app").length, 10);
  assertUnderLoad(c);
});

test("단계별 슬롯 기본값은 단계 전환 시 복원되고 별도 설정은 유지된다", () => {
  const seven = architecture(initial, 6);
  const adjusted = { ...seven, slots: { ...seven.slots, cache: 24 } };
  assert.deepEqual(architecture(adjusted, 4).slots, {
    ...initial.slots,
    cache: 24,
  });
  assert.equal(architecture(adjusted, 6).slots.cache, 24);
  const six = architecture(initial, 5);
  assert.deepEqual(architecture(six, 6).slots, {
    ...initial.slots,
    ...stageSlots[6],
  });
  assert.deepEqual(architecture(six, 3).slots, initial.slots);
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
  const ops = architecture(base, 6);
  assert.deepEqual(
    simulate(
      configure(ops, { ...ops.graph, decorations: [], operations: undefined }),
    ),
    simulate(ops),
  );
  assert.equal(renameGroup(g, g.groups[0].ids[0], " "), g);
  assert.equal(renameGroup(g, g.groups[0].ids[0], "x".repeat(25)), g);
  validateDiagram(edited);
});

test("샤드 소유권과 읽기·쓰기·복제 분리", () => {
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
  const concentrated = simulate({ ...c, skew: 100, read: 0 });
  const dbs = c.graph.items.filter((v) => v.kind === "db");
  assert.ok(concentrated.operations[dbs[0].id].write > 0);
  assert.equal(concentrated.operations[dbs[1].id], undefined);
});

test("해외 사용자는 해외 센터로 진입하고 쓰기만 국내 주 DB로 건넌다", () => {
  const c = architecture({ ...base, static: 0, remote: 0, skew: 0 }, 5);
  const g = c.graph;
  const [domestic, overseas] = g.items.filter((v) => v.kind === "user");
  assert.equal(domestic.center, undefined);
  assert.equal(overseas.center, "dc-1");
  const dns = g.items.find((v) => v.kind === "geodns");
  const lbs = g.items.filter((v) => v.kind === "lb");
  const primary = g.items.find((v) => v.kind === "db");
  assert.equal(primary.center, "dc-0");
  const reps = (center) =>
    g.items.filter((v) => v.kind === "rep" && v.center === center);

  const local = simulate({ ...c, read: 100 });
  assert.ok(local.instances[lbs[0].id].calls > 0);
  assert.equal(local.instances[lbs[1].id], undefined);

  const mixed = simulate({ ...c, remote: 50, read: 100 });
  assert.equal(mixed.missing, 0);
  const domesticFlow = mixed.flows[domestic.id + "-" + dns.id];
  const overseasFlow = mixed.flows[overseas.id + "-" + dns.id];
  assert.ok(
    Math.abs(overseasFlow / (domesticFlow + overseasFlow) - 0.5) < 0.03,
  );
  assert.ok(mixed.flows[dns.id + "-" + lbs[0].id] > 0);
  assert.ok(mixed.flows[dns.id + "-" + lbs[1].id] > 0);

  const foreignReads = simulate({ ...c, remote: 100, read: 100 });
  assert.equal(foreignReads.flows[domestic.id + "-" + dns.id], undefined);
  assert.equal(foreignReads.instances[lbs[0].id], undefined);
  for (const rep of reps("dc-1"))
    assert.ok(foreignReads.operations[rep.id].read > 0);
  for (const rep of reps("dc-0"))
    assert.equal(foreignReads.operations[rep.id]?.read ?? 0, 0);

  const localWrites = simulate({ ...c, remote: 0, read: 0 });
  const foreignWrites = simulate({ ...c, remote: 100, read: 0 });
  assert.ok(foreignWrites.operations[primary.id].write > 0);
  for (const rep of [...reps("dc-0"), ...reps("dc-1")])
    assert.equal(
      foreignWrites.operations[rep.id].copy,
      foreignWrites.operations[primary.id].write,
    );
  assert.ok(
    Math.abs(foreignWrites.avg - localWrites.avg - c.lat[12] / 1e6) < 1,
  );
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
      items: g.items.map((i, n) => (n === 2 ? { ...i, center: "missing" } : i)),
    }),
  );
  assert.throws(() =>
    validateDiagram({
      ...g,
      items: g.items.map((i) => (i.kind === "user" ? { ...i, center: undefined } : i)),
    }),
  );
  assert.throws(() =>
    validateDiagram({ ...g, centers: undefined }),
  );
  const ops = architecture(base, 6).graph;
  assert.throws(() =>
    validateDiagram({
      ...ops,
      links: [...ops.links, { source: "n0", target: "dec-0" }],
    }),
  );
  assert.throws(() =>
    validateDiagram({ ...ops, decorations: [{ ...ops.decorations[0], x: NaN }] }),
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
  const c = architecture(base, 6);
  assert.equal(c.graph.operations.folded, false);
  assert.equal(c.graph.decorations.length, 4);
  assert.equal(new Set(c.graph.decorations.map((d) => d.y)).size, 1);
  const collapsed = toggleOperations(c.graph);
  validateDiagram(JSON.parse(JSON.stringify(collapsed)));
  assert.equal(collapsed.operations.folded, true);
  assert.deepEqual(simulate(configure(c, collapsed)), simulate(c));
});

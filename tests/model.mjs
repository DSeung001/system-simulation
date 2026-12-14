import test from "node:test";
import assert from "node:assert/strict";
import { initial, simulate, traffic, times } from "../model.ts";
const run = (config = {}, nodes = {}) =>
  simulate({ ...initial, ...config, nodes: { ...initial.nodes, ...nodes } });
test("단위 환산 및 트래픽", () => {
  assert.equal(times[12] / 1e6, 150);
  assert.equal(traffic(initial), 5000);
  assert.equal(traffic({ ...initial, daily: 1, dau: 86400 }), 300);
});
test("경로별 시간 합산과 재현성", () => {
  const r = run();
  assert.deepEqual(r, run());
  for (const tr of Object.values(r.traces))
    assert.equal(
      tr.total,
      tr.steps.reduce((a, s) => a + (s.ms + s.wait), 0),
    );
  assert.ok(r.p50 <= r.p95 && r.p95 <= r.p99);
});
test("읽기 캐시 적중 시 DB 우회", () => {
  const r = run({ read: 100, hit: 100, static: 0 }, { cache: 1 });
  assert.equal(r.stats.db, undefined);
  assert.equal(r.stats.cache.load > 0, true);
});
test("증설 및 샤딩 효과", () => {
  const base = run(),
    more = run({}, { web: 3 }),
    split = run({}, { web: 3, db: 2 });
  assert.ok(base.p95 > more.p95);
  assert.ok(more.stats.db.load > split.stats.db.load);
  assert.ok(
    run({ skew: 100 }, { web: 3, db: 2 }).stats.db.load > split.stats.db.load,
  );
});
test("과부하 시 타임아웃", () => assert.ok(run({ users: 100000 }).error > 0));
test("비동기 작업은 응답 후 처리", () => {
  const r = run({ read: 0, static: 0 }, { mq: 1 });
  assert.ok(r.asyncTime > r.avg);
  assert.equal(
    r.traces["쓰기"].steps.find((s) => s.id === "worker").async,
    true,
  );
});
test("CDN 적중 시 원본 서버 우회", () =>
  assert.equal(
    run({ static: 100, edge: 100 }, { cdn: 1 }).stats.web,
    undefined,
  ));

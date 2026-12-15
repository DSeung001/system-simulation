import test from "node:test";
import assert from "node:assert/strict";
import { initial, simulate, preset } from "../model.ts";
import {
  diagram,
  configure,
  valid,
  connect,
  insert,
  validateDiagram,
  regroup,
  remove,
  resolved,
  toggleGroup,
} from "../topology.ts";
const sample = diagram(preset(4));
const route = { source: "frame-n2", target: "frame-n5" };
const run = (g) =>
  simulate(configure({ ...initial, static: 0, users: 2000 }, g));
const raw = { ...sample, links: [], routes: sample.routes.slice(0, 1) };
raw.links.push({ source: "n0", target: "n1" });
const linked = connect(raw, route);
test("클러스터 연결이 자동으로 복제 경로를 만들고 읽기와 쓰기를 분리한다", () => {
  assert.equal(run(raw).missing, 100);
  assert.equal(run(linked).missing, 0);
  const r = run(linked);
  assert.ok(r.operations.n5.write > 0 && r.operations.n6.read > 0);
  assert.equal(r.operations.n5.read + r.operations.n6.write, 0);
  assert.equal(r.operations.n5.write, r.operations.n6.copy);
  for (const web of ["n2", "n3", "n4"]) {
    assert.ok(r.operations[web + "-n5"].write > 0);
    assert.ok(r.operations[web + "-n6"].read > 0);
  }
  assert.deepEqual(run(toggleGroup(linked, "n5")), r);
  validateDiagram(JSON.parse(JSON.stringify(linked)));
});
test("같은 구간의 수동 연결 통합, 중복 및 역방향 방지", () => {
  const manual = {
    ...raw,
    links: [...raw.links, { source: "n2", target: "n5" }],
  };
  const next = connect(manual, route);
  assert.deepEqual(next, linked);
  assert.ok(
    !valid(next, route) && !valid(next, { source: "n2", target: "n6" }),
  );
  assert.ok(!valid(next, { source: route.target, target: route.source }));
  assert.throws(() =>
    validateDiagram({ ...next, routes: [...next.routes, route] }),
  );
});
test("웹 증설과 부 DB 증설 후 신규 서버까지 분산", () => {
  const scaled = insert(insert(linked, "web", true), "rep", true);
  validateDiagram(scaled);
  const r = run(scaled);
  assert.ok(r.instances.n7.calls > 0);
  assert.ok(r.operations.n8.read > 0 && r.operations.n6.read > 0);
  assert.equal(r.operations.n8.copy, r.operations.n5.write);
  assert.ok(Math.abs(r.operations.n8.read - r.operations.n6.read) < 100);
});
test("첫 구성원 교체, 해제, 단일 주 DB로 축소해도 경로 유지", () => {
  const smaller = remove(linked, "n2");
  validateDiagram(smaller);
  assert.equal(run(smaller).missing, 0);
  const single = remove(smaller, "n6");
  validateDiagram(single);
  assert.ok(run(single).operations.n5.read > 0);
  const free = regroup(linked, { ...linked, groups: [] });
  validateDiagram(free);
  assert.equal(free.routes.length, 0);
  assert.deepEqual(resolved(free), resolved(linked));
});

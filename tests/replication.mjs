import test from "node:test";
import assert from "node:assert/strict";
import { initial, simulate } from "../model.ts";
import {
  diagram,
  configure,
  attachReplica,
  bundleBySize,
  toggleGroup,
  remove,
  validateDiagram,
  insert,
} from "../topology.ts";
const g = attachReplica(diagram(initial), "n4");
const run = (graph, read = 75) =>
  simulate(configure({ ...initial, users: 1000, static: 0, read }, graph));
test("주 DB 쓰기와 부 DB 읽기 및 복제 분리", () => {
  const { operations: o } = run(g);
  assert.ok(o.n4.write > 0 && o.n5.read > 0);
  assert.equal(o.n4.write, o.n5.copy);
  assert.equal(o.n5.write + o.n4.read, 0);
  assert.equal(run(g, 100).operations.n4, undefined);
  assert.equal(run(g, 0).operations.n5.read, 0);
});
test("복제 연결 해제 시 주 DB 조회", () => {
  const o = run({
    ...g,
    links: g.links.filter((e) => e.source !== "n4"),
  }).operations;
  assert.ok(o.n4.read > 0);
  assert.equal(o.n5, undefined);
});
test("묶음과 펼치기는 시뮬레이션에 영향 없음", () => {
  const grouped = bundleBySize(g, "web", 2, "웹");
  validateDiagram(grouped);
  assert.deepEqual(run(grouped), run(g));
  assert.equal(toggleGroup(grouped, "n2").groups[0].folded, false);
  assert.equal(remove(grouped, "n2").groups.length, 0);
  assert.throws(() =>
    validateDiagram({
      ...grouped,
      groups: [...grouped.groups, ...grouped.groups],
    }),
  );
  const expanded = insert(insert(insert(g, "web"), "web"), "web");
  assert.deepEqual(
    bundleBySize(expanded, "web", 2, "웹").groups.map((b) => b.ids.length),
    [2, 2],
  );
});

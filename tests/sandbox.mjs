import test from "node:test";
import assert from "node:assert/strict";
import { initial, simulate, presets, preset } from "../model.ts";
import {
  diagram,
  configure,
  insert,
  remove,
  valid,
  validateDiagram,
  renameGroup,
} from "../topology.ts";
const base = diagram(initial);
const run = (g, extra = {}) =>
  simulate(configure({ ...initial, users: 1000, ...extra }, g));
test("모든 시나리오가 유효한 경로로 구성되고 직렬화된다", () => {
  presets.forEach((_, i) => {
    const c = preset(i),
      g = diagram(c);
    validateDiagram(g);
    const result = simulate(c);
    assert.equal(result.missing, 0);
    assert.ok(
      Object.values(result.instances).every((instance) => instance.load < 0.8),
      presets[i][0],
    );
    assert.deepEqual(
      simulate(c),
      simulate(JSON.parse(JSON.stringify(configure(c, g)))),
    );
  });
});
test("쇼핑몰과 쿠폰 경로가 분리되고 상시·피크 부하를 처리한다", () => {
  const normal = preset(
    presets.findIndex(([name]) => name.includes("상시 쿠폰")),
  );
  const peak = { ...normal, couponLoad: { rps: 2000, issuePercent: 45 } };
  const graph = diagram(normal);
  const web = new Set(
    graph.items.filter((item) => item.kind === "web").map((item) => item.id),
  );
  const couponApps = graph.items.filter(
    (item) => item.kind === "app" && item.service === "coupon",
  );
  const read = couponApps.find((item) => item.role === "read");
  const issue = couponApps.find((item) => item.role === "write");
  const before = simulate(normal);
  const after = simulate(peak);
  for (const [result, shopRps, couponRps] of [
    [before, 5000, 93],
    [after, 5000, 2000],
  ]) {
    assert.equal(result.rps, shopRps + couponRps);
    assert.equal(result.missing, 0);
    assert.equal(result.error, 0);
    assert.ok(
      Object.values(result.instances).every((instance) => instance.load < 0.8),
    );
    const measuredCouponRps = couponApps.reduce(
      (sum, item) => sum + result.instances[item.id].calls,
      0,
    );
    assert.ok(Math.abs(measuredCouponRps - couponRps) < 1);
    for (const [type, target] of [
      ["쿠폰 조회", read],
      ["발급 상태 확인", read],
      ["쿠폰 발급 요청", issue],
    ]) {
      const trace = result.traces[type];
      const index = trace.steps.findIndex((step) => step.id === "app");
      assert.equal(trace.steps[index].instance, target.id);
      assert.ok(web.has(trace.steps[index - 1].instance));
    }
    for (const type of ["상품 조회", "주문"]) {
      assert.ok(
        result.traces[type].steps.every(
          (step) =>
            graph.items.find((item) => item.id === step.instance)?.service !==
            "coupon",
        ),
      );
    }
  }
  assert.ok(after.instances[issue.id].calls > before.instances[issue.id].calls);
  const renamed = renameGroup(graph, read.id, "이름 변경");
  assert.notDeepEqual(renamed.groups, graph.groups);
  assert.deepEqual(simulate(configure(peak, renamed)), after);

  const withoutCoupon = {
    ...graph,
    links: graph.links.filter(
      (link) =>
        !web.has(link.source) ||
        !couponApps.some((item) => item.id === link.target),
    ),
  };
  const disconnected = simulate(configure(peak, withoutCoupon));
  assert.ok(Math.abs(disconnected.missing - (2000 / 7000) * 100) < 0.01);
  assert.ok(disconnected.traces["주문"]);
});
test("상시 쿠폰 구성이 생기기 전에 저장한 쿠폰도 실행된다", () => {
  const result = simulate({
    ...initial,
    coupon: "event",
    static: 0,
    users: 1000,
    read: 55,
  });
  assert.equal(result.missing, 0);
  assert.ok(result.traces["쿠폰 발급 요청"]);
});
test("서버 추가만으로 처리량이 늘어나지 않는다", () => {
  const g = insert(base, "web");
  assert.deepEqual(run(g), run(base));
  assert.equal(run(g).instances.n5, undefined);
  const clone = insert(base, "web", true);
  assert.ok(run(clone).instances.n5.calls > 0);
  assert.ok(run(clone).stats.web.load < run(base).stats.web.load);
});
test("연결 방향과 중복 검사", () => {
  const g = insert(base, "cache");
  for (const [source, target] of [
    ["n0", "n0"],
    ["n0", "n1"],
    ["n0", "n5"],
    ["n4", "n2"],
    ["n5", "n8"],
  ])
    assert.equal(valid(g, { source, target }), false);
  assert.equal(valid(g, { source: "n2", target: "n5" }), true);
  assert.throws(() =>
    validateDiagram({ ...base, links: [...base.links, base.links[0]] }),
  );
});
test("웹 서버 하나에만 연결한 캐시는 해당 경로에서만 동작한다", () => {
  const g = insert(base, "cache");
  g.links.push({ source: "n2", target: "n5" });
  const a = run(g, { read: 100, static: 0, hit: 0 });
  assert.ok(a.missing > 45 && a.missing < 55);
  g.links.push({ source: "n5", target: "n4" });
  const b = run(g, { read: 100, static: 0, hit: 100 });
  assert.equal(b.missing, 0);
  assert.ok(b.stats.db.calls > 220 && b.stats.db.calls < 280);
  assert.equal(run(remove(g, "n5")).stats.cache, undefined);
});
test("사용자만 있거나 경로가 끊기면 실패로 표시한다", () => {
  const r = run(remove(base, "n1"));
  assert.equal(r.error, 100);
  assert.equal(r.missing, 100);
  assert.equal(r.traces["연결 누락"].failed, true);
});
test("자동 개선안 적용 후에도 직접 만든 연결 유지", () => {
  const g = insert(base, "cache", true);
  validateDiagram(g);
  assert.ok(run(g).stats.db.calls < run(base).stats.db.calls);
  assert.ok(base.links.every((e) => g.links.includes(e)));
});

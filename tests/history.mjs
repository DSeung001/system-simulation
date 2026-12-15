import test from "node:test";
import assert from "node:assert/strict";
import { historyReducer } from "../history.ts";
import { initial } from "../model.ts";
import { architecture } from "../architecture.ts";
import { insert, configure } from "../topology.ts";
const start = (present) => ({ past: [], present, future: [] });
test("여러 변경을 순서대로 취소·재실행하고 새 편집 시 재실행을 비운다", () => {
  const single = architecture(initial, 0),
    scaled = architecture(initial, 1);
  const added = configure(scaled, insert(scaled.graph, "cache"));
  let h = start(single);
  h = historyReducer(h, { type: "set", value: scaled });
  h = historyReducer(h, { type: "set", value: added });
  h = historyReducer(h, { type: "undo" });
  assert.equal(h.present, scaled);
  h = historyReducer(h, { type: "undo" });
  assert.equal(h.present, single);
  assert.equal(historyReducer(h, { type: "undo" }), h);
  h = historyReducer(h, { type: "redo" });
  assert.equal(h.present, scaled);
  h = historyReducer(h, { type: "set", value: { ...scaled, users: 12 } });
  assert.equal(h.future.length, 0);
  assert.equal(historyReducer(h, { type: "redo" }), h);
});
test("한 번의 슬라이더 조작은 한 단계로 취소하며 중복 변경은 기록하지 않는다", () => {
  let h = start(1);
  h = historyReducer(h, { type: "set", value: 2, group: "slider-1" });
  h = historyReducer(h, { type: "set", value: 3, group: "slider-1" });
  assert.deepEqual(h.past, [1]);
  assert.equal(historyReducer(h, { type: "set", value: 3 }), h);
  h = historyReducer(h, { type: "set", value: 4, group: "slider-2" });
  h = historyReducer(h, { type: "undo" });
  assert.equal(h.present, 3);
  h = historyReducer(h, { type: "undo" });
  assert.equal(h.present, 1);
});
test("기록은 최근 100단계로 제한한다", () => {
  let h = start(0);
  for (let value = 1; value <= 110; value++)
    h = historyReducer(h, { type: "set", value });
  assert.equal(h.past.length, 100);
  assert.equal(h.past[0], 10);
});

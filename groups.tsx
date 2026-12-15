import { useState } from "react";
import { names, type Key } from "./model.ts";
import { bundleBySize, toggleGroup, type Diagram } from "./topology.ts";
export function GroupEditor({
  g,
  apply,
}: {
  g: Diagram;
  apply: (next: Diagram) => void;
}) {
  const [ids, pick] = useState<string[]>([]),
    [name, title] = useState(""),
    [size, count] = useState(2);
  const groups = g.groups ?? [];
  const free = g.items.filter(
    (i) => i.kind !== "user" && !groups.some((b) => b.ids.includes(i.id)),
  );
  const types = [...new Set(free.map((v) => v.kind as Key))].filter(
    (k) => free.filter((i) => i.kind === k).length >= 2,
  );
  const [kind, set] = useState<Key>();
  const active = kind && types.includes(kind) ? kind : types[0];
  return (
    <>
      <p>
        접힌 묶음에는 가장 높은 부하와 DB 작업 합계를 표시합니다. 묶음을 누르면
        개별 서버가 펼쳐집니다.
      </p>
      {groups.map((b, i) => (
        <div key={i} className="row line">
          <strong>
            {b.name} · {b.ids.length}대
          </strong>
          <button onClick={() => apply(toggleGroup(g, b.ids[0]))}>
            {b.folded ? "펼치기" : "접기"}
          </button>
          <button
            onClick={() =>
              apply({ ...g, groups: groups.filter((v) => v !== b) })
            }
          >
            해제
          </button>
        </div>
      ))}
      {free.length >= 2 && (
        <>
          <h3>직접 묶기</h3>
          <input
            type="text"
            placeholder="묶음 이름 (예: 주문 DB)"
            maxLength={24}
            value={name}
            onChange={(e) => title(e.target.value)}
          />
          <div className="members">
            {free.map((v) => (
              <label key={v.id}>
                <input
                  type="checkbox"
                  checked={ids.includes(v.id)}
                  onChange={(e) =>
                    pick(
                      e.target.checked
                        ? [...ids, v.id]
                        : ids.filter((id) => id !== v.id),
                    )
                  }
                />
                {names[v.kind]} · {v.id.slice(1)}
              </label>
            ))}
          </div>
          <button
            className="primary"
            disabled={ids.length < 2}
            onClick={() =>
              apply({
                ...g,
                groups: [
                  ...groups,
                  {
                    ids,
                    name: name.trim() || "묶음 " + (groups.length + 1),
                    folded: true,
                  },
                ],
              })
            }
          >
            선택한 {ids.length}대 묶기
          </button>
        </>
      )}
      {active && (
        <>
          <h3>종류별 자동 묶기</h3>
          <div className="row auto">
            <select
              aria-label="대상 종류"
              value={active}
              onChange={(e) => set(e.target.value as Key)}
            >
              {types.map((k) => (
                <option key={k} value={k}>
                  {names[k]}
                </option>
              ))}
            </select>
            <select
              aria-label="묶음 단위"
              value={size}
              onChange={(e) => count(+e.target.value)}
            >
              {Array.from({ length: 15 }, (_, i) => (
                <option key={i} value={i + 2}>
                  {i + 2}대씩
                </option>
              ))}
            </select>
            <button
              onClick={() =>
                apply(bundleBySize(g, active, size, names[active]))
              }
            >
              자동 묶기
            </button>
          </div>
          <p>
            아직 묶이지 않은 서버를 설정한 대수까지 묶습니다. 한 대만 남으면
            개별 표시합니다.
          </p>
        </>
      )}
      {free.length < 2 && !groups.length && (
        <p>서버를 두 대 이상 추가하세요.</p>
      )}
    </>
  );
}

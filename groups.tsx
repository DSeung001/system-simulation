import { useState } from "react";
import { names, type Key } from "./model.ts";
import {
  regroup,
  clusterId,
  bundleBySize,
  toggleGroup,
  type Diagram,
} from "./topology.ts";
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
  const [editing, select] = useState(-1);
  const groups = g.groups ?? [];
  const free = g.items.filter(
    (i) =>
      i.kind !== "user" &&
      !groups.some((b, index) => index !== editing && b.ids.includes(i.id)),
  );
  const types = [...new Set(free.map((v) => v.kind as Key))].filter(
    (k) => free.filter((i) => i.kind === k).length >= 2,
  );
  const [kind, set] = useState<Key>();
  const active = kind && types.includes(kind) ? kind : types[0];
  return (
    <>
      <p>
        클러스터 안에는 개별 서버와 연결이 표시됩니다. 이름을 끌어 함께
        이동하고, − 버튼으로 접을 수 있습니다. 테두리의 사각 포트끼리 연결하면
        호환되는 서버에 자동으로 분산됩니다. 기존 개별 연결은 해당 구간에서
        하나로 통합됩니다.
      </p>
      {groups.map((b, i) => (
        <div key={i} className="row line">
          <strong>
            {b.name} · {b.ids.length}대
          </strong>
          <button
            onClick={() => {
              select(i);
              pick(b.ids);
              title(b.name);
            }}
          >
            편집
          </button>
          <button onClick={() => apply(toggleGroup(g, b.ids[0]))}>
            {b.folded ? "펼치기" : "접기"}
          </button>
          <button
            onClick={() =>
              apply(regroup(g, { ...g, groups: groups.filter((v) => v !== b) }))
            }
          >
            해제
          </button>
        </div>
      ))}
      {g.routes?.length ? (
        <>
          <h3>자동 분산 연결</h3>
          {g.routes.map((l) => (
            <div className="row line" key={l.source + l.target}>
              <span>
                {[l.source, l.target]
                  .map(
                    (id) =>
                      groups.find((b) => clusterId(b) === id)?.name ??
                      names[g.items.find((i) => i.id === id)!.kind] +
                        " · " +
                        id.slice(1),
                  )
                  .join(" → ")}
              </span>
              <button
                onClick={() =>
                  apply({ ...g, routes: g.routes?.filter((v) => v !== l) })
                }
              >
                연결 삭제
              </button>
            </div>
          ))}
        </>
      ) : null}
      {free.length >= 2 && (
        <>
          <h3>{editing === -1 ? "클러스터 만들기" : "클러스터 편집"}</h3>
          <input
            type="text"
            placeholder="클러스터 이름 (예: 주문 DB)"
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
            onClick={() => {
              const b = {
                ids,
                name: name.trim() || "클러스터 " + (groups.length + 1),
                folded: false,
              };
              apply(
                regroup(
                  g,
                  {
                    ...g,
                    groups: [...groups.filter((_, i) => i !== editing), b],
                  },
                  editing < 0 ? undefined : { old: groups[editing], next: b },
                ),
              );
            }}
          >
            {editing === -1 ? "클러스터 생성" : "변경 저장"} · {ids.length}대
          </button>
        </>
      )}
      {active && editing === -1 && (
        <>
          <h3>종류별 자동 구성</h3>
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
              aria-label="클러스터 단위"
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
                apply(
                  bundleBySize(g, active, size, names[active] + " 클러스터"),
                )
              }
            >
              자동 구성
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

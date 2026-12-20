import { useState, useEffect, useRef } from "react";
import {
  ReactFlow,
  useNodesState,
  type Node,
  Handle,
  Position,
  Background,
  Controls,
  MarkerType,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  Route as RouteIcon,
  Pencil,
  Users,
  X,
  Server,
  Database,
  Globe,
  Network,
  Layers,
  Boxes,
  HardDrive,
  Inbox,
  Cpu,
  Cylinder,
  MemoryStick,
  Workflow,
} from "lucide-react";
import {
  names,
  roleName,
  type Config,
  type Result,
  type Key,
} from "./model.ts";
export const icons: Record<string, typeof Users> = {
  user: Users,
  geodns: Globe,
  web: Server,
  db: Database,
  cdn: Globe,
  lb: Network,
  app: Layers,
  cache: MemoryStick,
  store: HardDrive,
  mq: Inbox,
  worker: Cpu,
  nosql: Boxes,
  rep: Cylinder,
  region: Workflow,
  router: RouteIcon,
};

import {
  diagram,
  connect,
  pairs,
  clusterId,
  type Link,
  valid,
  toggleGroup,
  toggleCenter,
  toggleOperations,
  renameGroup,
  remove,
  type Diagram,
  type Item,
  type Kind,
} from "./topology.ts";
type BoxNode = Node<{
  k: Kind;
  load: number;
  suffix: string;
  users: string;
  target: boolean;
  vertical: boolean;
  active: boolean;
  group?: string;
  label?: string;
  rename?: (name: string) => void;
  decoration?: string;
  centerSummary?: boolean;
  expand?: () => void;
  detail?: string;
  frame?: {
    name: string;
    count: number;
    db: boolean;
    center?: boolean;
    unit?: string;
    rename?: (name: string) => void;
    collapse: () => void;
  };
  ops: string;
  deleteNode?: () => void;
}>;
const sides = [Position.Left, Position.Right, Position.Top, Position.Bottom];

function EdgeAnchors() {
  return sides.flatMap((position) =>
    (["source", "target"] as const).map((type) => (
      <Handle
        key={type + position}
        id={"edge-" + position}
        type={type}
        position={position}
        isConnectable={false}
        className="edge-anchor"
      />
    )),
  );
}

function EditableName({
  name,
  save,
}: {
  name: string;
  save?: (value: string) => void;
}) {
  const [editing, edit] = useState(false);
  const [value, set] = useState(name);
  const cancelled = useRef(false);
  if (!editing)
    return (
      <>
        <strong title={name}>{name}</strong>
        {save && (
          <button
            type="button"
            className="rename-button nodrag nopan"
            aria-label={name + " 이름 수정"}
            title="이름 수정"
            onClick={(e) => {
              e.stopPropagation();
              cancelled.current = false;
              set(name);
              edit(true);
            }}
          >
            <Pencil size={12} />
          </button>
        )}
      </>
    );
  return (
    <input
      className="name-input nodrag nopan"
      autoFocus
      aria-label="클러스터 이름"
      maxLength={24}
      value={value}
      onChange={(e) => set(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") {
          cancelled.current = true;
          edit(false);
        }
        if (e.key === "Enter") e.currentTarget.blur();
      }}
      onBlur={() => {
        if (!cancelled.current && value.trim()) save?.(value.trim());
        edit(false);
      }}
    />
  );
}

function Box({ data: d }: { data: BoxNode["data"] }) {
  const Icon = d.decoration ? Workflow : d.group ? Layers : icons[d.k],
    status = d.load >= 1 ? "red" : d.load >= 0.8 ? "orange" : "";
  return (
    <div
      className={
        "box " +
        status +
        (d.target ? " eligible" : "") +
        (d.group ? " bundle" : "") +
        (d.ops ? " db-card" : "")
      }
    >
      {!d.decoration && !d.centerSummary && d.k !== "user" && (
        <Handle
          type="target"
          className={d.group ? "port" : ""}
          position={d.vertical ? Position.Top : Position.Left}
        />
      )}
      {d.expand && (
        <button
          type="button"
          className="node-expand nodrag nopan"
          title={d.group + " 펼치기"}
          aria-label={d.group + " 펼치기"}
          onClick={(e) => {
            e.stopPropagation();
            d.expand?.();
          }}
        >
          +
        </button>
      )}
      {d.deleteNode && (
        <button
          type="button"
          className="node-delete nodrag nopan"
          aria-label={(d.decoration || names[d.k]) + " 삭제"}
          title={(d.decoration || names[d.k]) + " 삭제"}
          onClick={(event) => {
            event.stopPropagation();
            d.deleteNode?.();
          }}
        >
          <X size={14} />
        </button>
      )}
      <EdgeAnchors />
      <div className="glyph">
        <Icon />
      </div>
      <div className="node-name">
        <EditableName
          name={d.decoration || d.group || d.label || names[d.k]}
          save={d.rename}
        />
        {d.suffix && <small className="bundle-count">{d.suffix}</small>}
      </div>
      {d.detail && <small>{d.detail}</small>}
      {d.ops && <small className="op">{d.ops}</small>}

      {d.decoration ? (
        <span>표시 전용</span>
      ) : d.k === "user" && !d.group ? (
        <span>{d.users}</span>
      ) : (
        <>
          <span className="util">
            {d.active ? Number((d.load * 100).toFixed(1)) + "%" : "유입 없음"}
          </span>
          <div className="meter">
            <i style={{ width: Math.min(100, d.load * 100) + "%" }} />
          </div>
        </>
      )}
      {!d.decoration &&
        !d.centerSummary &&
        (d.group || !["store", "nosql", "rep"].includes(d.k)) && (
          <Handle
            type="source"
            className={d.group ? "port" : ""}
            position={d.vertical ? Position.Bottom : Position.Right}
          />
        )}
    </div>
  );
}
export function operationText(r: Result, ids: string[]) {
  const op = { read: 0, write: 0, copy: 0 };
  for (const id of ids) {
    const a = r.operations[id];
    if (a) {
      op.read += a.read;
      op.write += a.write;
      op.copy += a.copy;
    }
  }
  return (["read", "write", "copy"] as const)
    .filter((k) => op[k])
    .map(
      (k) =>
        ({ read: "읽기", write: "쓰기", copy: "복제" })[k] +
        " " +
        Number(op[k].toFixed(1)).toLocaleString(),
    )
    .join(" · ");
}
function Cluster({ data }: { data: BoxNode["data"] }) {
  const f = data.frame!;
  return (
    <div
      className={
        "cluster-frame" +
        (f.db ? " database" : "") +
        (f.center ? " center-frame" : "")
      }
    >
      <EdgeAnchors />
      {!f.center && (
        <>
          <Handle
            className={"port " + (data.target ? "ready" : "")}
            type="target"
            position={data.vertical ? Position.Top : Position.Left}
          />
          <Handle
            className="port"
            type="source"
            position={data.vertical ? Position.Bottom : Position.Right}
          />
        </>
      )}
      <div className="cluster-head">
        <Layers size={16} />
        <EditableName name={f.name} save={f.rename} />
        <span>
          {f.count}
          {f.unit ?? "대"}
        </span>
        <button
          type="button"
          className="nodrag"
          title={f.name + " 접기"}
          onClick={f.collapse}
        >
          −
        </button>
      </div>
    </div>
  );
}
const types = { box: Box, cluster: Cluster };
const mobileColumnSpacing = 1.3;
const mobileRowSpacing = 0.86;
export function Graph({
  c,
  r,
  open,
  run,
  edit,
}: {
  c: Config;
  r: Result;
  open: (item: Item) => void;
  run: boolean;
  edit: (g: Diagram, move?: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null),
    [size, resize] = useState(""),
    [from, start] = useState(""),
    [del, select] = useState("");
  useEffect(() => {
    const obs = new ResizeObserver(([e]) =>
      resize(e.contentRect.width + "x" + e.contentRect.height),
    );
    obs.observe(ref.current!);
    return () => obs.disconnect();
  }, []);
  const g = diagram(c);
  const vertical = window.matchMedia("(max-width: 600px)").matches;
  const groups = g.groups ?? [];
  const centers = (g.centers ?? [])
    .map((c) => ({
      ...c,
      ids: g.items
        .filter((i) => i.center === c.id && i.kind !== "user")
        .map((i) => i.id),
    }))
    .filter((c) => c.ids.length);
  const foldedCenters = centers.filter((c) => c.folded);
  const folded = [
    ...foldedCenters,
    ...groups.filter(
      (b) =>
        b.folded &&
        !foldedCenters.some((c) => b.ids.some((id) => c.ids.includes(id))),
    ),
  ];
  function unfold(id: string) {
    const center = foldedCenters.find((c) => c.ids[0] === id);
    edit(center ? toggleCenter(g, center.id) : toggleGroup(g, id), true);
  }
  const representative = (id: string) =>
    folded.find((b) => b.ids.includes(id))?.ids[0] ?? id;
  const grouped = (id: string) => folded.find((b) => b.ids[0] === id);
  const endpoint = (id: string) => {
    const b = grouped(id);
    return b ? clusterId(b) : id;
  };
  const displayed = (id: string) => {
    const group = groups.find((b) => clusterId(b) === id);
    return representative(group?.ids[0] ?? id);
  };
  const splitUsers = g.items.some((i) => i.kind === "user" && i.center);
  function renderNodes(): BoxNode[] {
    const children: BoxNode[] = g.items
      .filter((i) => representative(i.id) === i.id)
      .map(({ id, kind: k, x, y, center, shard, role, service }) => {
        const b = grouped(id),
          members = b?.ids ?? [id];
        const roleLabel = role
          ? roleName(role, service === "coupon" || !!c.coupon)
          : undefined;
        if (b) {
          const placed = g.items.filter((i) => members.includes(i.id));
          x = Math.min(...placed.map((i) => i.x));
          y = placed.reduce((v, i) => v + i.y, 0) / placed.length;
        }

        const ops = operationText(r, members);
        return {
          id,
          type: "box",
          position: vertical
            ? { x: y * mobileColumnSpacing, y: x * mobileRowSpacing }
            : { x, y },
          ariaLabel: b
            ? `${b.name} ${members.length}대 펼치기`
            : roleLabel || names[k],
          data: {
            k,
            group: b?.name,
            label:
              roleLabel ??
              (k === "user" && splitUsers
                ? center
                  ? "해외 사용자"
                  : "국내 사용자"
                : undefined),
            expand: b ? () => unfold(id) : undefined,
            centerSummary: foldedCenters.some((c) => c.ids[0] === id),
            rename:
              b && !foldedCenters.some((c) => c.ids[0] === id)
                ? (name) => edit(renameGroup(g, id, name), true)
                : undefined,
            detail: b
              ? members
                  .reduce((v, id) => v + (r.instances[id]?.calls || 0), 0)
                  .toFixed(1) + " 작업/s"
              : [
                  g.centers?.find((c) => c.id === center)?.name,
                  shard !== undefined ? "샤드 " + (shard + 1) : "",
                  k !== "user"
                    ? (r.instances[id]?.calls || 0).toFixed(1) + " RPS"
                    : "",
                ]
                  .filter(Boolean)
                  .join(" · "),
            deleteNode:
              !b && k !== "user" ? () => edit(remove(g, id)) : undefined,
            ops: ops
              ? ops + " /s"
              : k === "rep"
                ? "읽기 전용"
                : k === "db"
                  ? "읽기 · 쓰기"
                  : "",
            load: Math.max(...members.map((i) => r.instances[i]?.load || 0)),
            active: members.some((i) => !!r.instances[i]),
            suffix: b ? members.length + "대" : "",
            users:
              Math.round(
                ((c.daily ? c.dau : c.users) *
                  (!splitUsers ? 100 : center ? c.remote : 100 - c.remote)) /
                  100,
              ).toLocaleString() + (c.daily ? " DAU" : "명"),
            vertical,
            target: !!from && valid(g, { source: from, target: endpoint(id) }),
          },
        };
      });
    const frames: BoxNode[] = [];
    for (const b of groups) {
      if (
        b.folded ||
        foldedCenters.some((c) => b.ids.some((id) => c.ids.includes(id)))
      )
        continue;
      const members = children.filter((n) => b.ids.includes(n.id));
      if (members.length < 2) continue;
      const id = "frame-" + b.ids[0];
      const x = Math.min(...members.map((n) => n.position.x)) - 20;
      const y = Math.min(...members.map((n) => n.position.y)) - 54;
      const width =
        Math.max(
          ...members.map((n) => n.position.x + (n.data.ops ? 168 : 158)),
        ) +
        20 -
        x;
      const height =
        Math.max(
          ...members.map((n) => n.position.y + (n.data.ops ? 124 : 112)),
        ) +
        20 -
        y;
      frames.push({
        id,
        type: "cluster",
        position: { x, y },
        style: { width, height },
        dragHandle: ".cluster-head",
        selectable: false,
        connectable: true,
        ariaLabel: b.name,
        data: {
          ...members[0].data,
          target: !!from && valid(g, { source: from, target: id }),
          frame: {
            name: b.name,
            rename: (name) => edit(renameGroup(g, b.ids[0], name), true),
            count: b.ids.length,
            db: members.every((n) => ["db", "rep"].includes(n.data.k)),
            collapse: () => edit(toggleGroup(g, b.ids[0]), true),
          },
        },
      });
      for (const child of members) {
        child.parentId = id;
        child.position = { x: child.position.x - x, y: child.position.y - y };
      }
    }
    const centerFrames: BoxNode[] = [];
    for (const center of centers) {
      if (center.folded) continue;
      const roots = [...frames, ...children.filter((n) => !n.parentId)].filter(
        (n) =>
          center.ids.includes(n.id) ||
          groups.some(
            (b) =>
              clusterId(b) === n.id &&
              b.ids.every((id) => center.ids.includes(id)),
          ),
      );
      if (!roots.length) continue;
      const x = Math.min(...roots.map((n) => n.position.x)) - 30;
      const y = Math.min(...roots.map((n) => n.position.y)) - 60;
      const width =
        Math.max(
          ...roots.map((n) => n.position.x + Number(n.style?.width ?? 190)),
        ) -
        x +
        30;
      const height =
        Math.max(
          ...roots.map((n) => n.position.y + Number(n.style?.height ?? 170)),
        ) -
        y +
        30;
      centerFrames.push({
        id: center.id,
        type: "cluster",
        position: { x, y },
        style: { width, height },
        dragHandle: ".cluster-head",
        selectable: false,
        connectable: false,
        ariaLabel: center.name,
        data: {
          ...roots[0].data,
          frame: {
            name: center.name,
            count: center.ids.length,
            db: false,
            center: true,
            collapse: () => edit(toggleCenter(g, center.id), true),
          },
        },
      });
      for (const root of roots) {
        root.parentId = center.id;
        root.position = { x: root.position.x - x, y: root.position.y - y };
      }
    }
    const blocks = g.decorations ?? [];
    const operationsFolded = !!g.operations?.folded;
    const toggleOps = () => edit(toggleOperations(g), true);
    const decorations: BoxNode[] = (
      operationsFolded ? blocks.slice(0, 1) : blocks
    ).map((d) => ({
      id: operationsFolded ? "operations" : d.id,
      type: "box",
      ariaLabel: operationsFolded ? "운영 펼치기" : d.name,
      position: vertical
        ? { x: d.y * mobileColumnSpacing, y: d.x * mobileRowSpacing }
        : { x: d.x, y: d.y },
      data: {
        k: "mq",
        decoration: operationsFolded ? "운영" : d.name,
        detail: operationsFolded
          ? blocks.map((b) => b.name).join(" · ")
          : undefined,
        expand: operationsFolded ? toggleOps : undefined,
        group: operationsFolded ? "운영" : undefined,
        load: 0,
        suffix: "",
        users: "",
        target: false,
        vertical,
        active: false,
        ops: "",
        deleteNode: operationsFolded
          ? undefined
          : () =>
              edit({ ...g, decorations: blocks.filter((v) => v.id !== d.id) }),
      },
    }));
    const operationFrames: BoxNode[] = [];
    if (!operationsFolded && decorations.length) {
      const x = Math.min(...decorations.map((n) => n.position.x)) - 20;
      const y = Math.min(...decorations.map((n) => n.position.y)) - 54;
      const width =
        Math.max(...decorations.map((n) => n.position.x + 158)) - x + 20;
      const height =
        Math.max(...decorations.map((n) => n.position.y + 112)) - y + 20;
      operationFrames.push({
        id: "operations",
        type: "cluster",
        ariaLabel: "운영",
        position: { x, y },
        style: { width, height },
        dragHandle: ".cluster-head",
        selectable: false,
        connectable: false,
        data: {
          ...decorations[0].data,
          frame: {
            name: "운영",
            count: decorations.length,
            unit: "개",
            db: false,
            center: true,
            collapse: toggleOps,
          },
        },
      });
      for (const d of decorations) {
        d.parentId = "operations";
        d.position = { x: d.position.x - x, y: d.position.y - y };
      }
    }
    return [
      ...centerFrames,
      ...frames,
      ...operationFrames,
      ...children,
      ...decorations,
    ];
  }
  const [nodes, setNodes, onNodesChange] = useNodesState(renderNodes());
  useEffect(() => {
    setNodes(renderNodes());
  }, [c, r, from, vertical]);
  const combined = new Map<
    string,
    { id: string; source: string; target: string; keys: string[]; route?: Link }
  >();
  for (const l of g.links) {
    const source = representative(l.source),
      target = representative(l.target);
    if (source === target) continue;
    const id = source + "-" + target;
    const entry = combined.get(id) ?? { id, source, target, keys: [] };
    entry.keys.push(l.source + "-" + l.target);
    combined.set(id, entry);
  }
  for (const route of g.routes ?? []) {
    const source = groups.some(
        (b) =>
          clusterId(b) === route.source &&
          !b.folded &&
          !foldedCenters.some((c) => b.ids.some((id) => c.ids.includes(id))),
      )
        ? route.source
        : displayed(route.source),
      target = groups.some(
        (b) =>
          clusterId(b) === route.target &&
          !b.folded &&
          !foldedCenters.some((c) => b.ids.some((id) => c.ids.includes(id))),
      )
        ? route.target
        : displayed(route.target),
      id = "route-" + route.source + "-" + route.target;
    if (source === target) continue;
    combined.set(id, {
      id,
      source,
      target,
      route,
      keys: pairs(g, route).map((p) => p.source + "-" + p.target),
    });
  }
  const shown = new Set<string>();
  const couponEntries = new Set(
    g.items
      .filter((item) => item.kind === "app" && item.service === "coupon")
      .map((item) => item.id),
  );
  const nodeIndex = new Map(nodes.map((node) => [node.id, node]));
  function bounds(id: string) {
    const node = nodeIndex.get(id);
    if (!node) return;
    let x = node.position.x,
      y = node.position.y;
    let parent = node.parentId ? nodeIndex.get(node.parentId) : undefined;
    while (parent) {
      x += parent.position.x;
      y += parent.position.y;
      parent = parent.parentId ? nodeIndex.get(parent.parentId) : undefined;
    }
    return {
      x,
      y,
      width: Number(node.style?.width ?? (node.data.ops ? 168 : 158)),
      height: Number(node.style?.height ?? (node.data.ops ? 124 : 112)),
    };
  }
  const edges = [...combined.values()].map((e) => {
    const ops = operationText(r, e.keys);
    const rate = e.keys.reduce((v, k) => v + (r.flows[k] || 0), 0);
    const couponCall = e.keys.some((key) =>
      couponEntries.has(key.split("-")[1]),
    );
    const label = couponCall
      ? "쿠폰 API"
      : ops
          .split(" · ")
          .map((v) => v.split(" ")[0])
          .join("·");
    const repeated = shown.has(e.target + label);
    shown.add(e.target + label);
    const color =
      del === e.id
        ? "#dd483c"
        : label === "복제"
          ? "#8756bd"
          : label === "쓰기"
            ? "#b56814"
            : label === "읽기"
              ? "#008069"
              : "#5377be";
    const a = bounds(e.source),
      b = bounds(e.target);
    let anchors = {};
    if (a && b) {
      const dx = b.x + b.width / 2 - a.x - a.width / 2;
      const dy = b.y + b.height / 2 - a.y - a.height / 2;
      const gapX = Math.abs(dx) - (a.width + b.width) / 2;
      const gapY = Math.abs(dy) - (a.height + b.height) / 2;
      const [out, incoming] =
        gapX >= gapY
          ? dx >= 0
            ? [Position.Right, Position.Left]
            : [Position.Left, Position.Right]
          : dy >= 0
            ? [Position.Bottom, Position.Top]
            : [Position.Top, Position.Bottom];
      anchors = {
        sourceHandle: "edge-" + out,
        targetHandle: "edge-" + incoming,
      };
    }
    return {
      ...e,
      ...anchors,
      rate,
      ops,
      label: e.route
        ? label || "자동 분산"
        : repeated && del !== e.id
          ? ""
          : label,
      labelStyle: { fill: color, fontSize: 12, fontWeight: 650 },
      labelBgStyle: { fill: "#fbfcfe" },
      animated: run && !!rate,
      style: {
        stroke: color,
        strokeWidth: del === e.id ? 3.5 : e.route ? 2.8 : 1.7,
      },
      interactionWidth: 25,
      markerEnd: { type: MarkerType.ArrowClosed, color },
    };
  });
  const chosen = edges.find((e) => e.id === del);
  return (
    <div className={from ? "sandbox connecting" : "sandbox"} ref={ref}>
      <ReactFlow
        key={
          size +
          ":" +
          g.stage +
          ":" +
          nodes.map((n) => n.id + n.data.k + (n.data.group || "")).join()
        }
        nodes={nodes}
        edges={edges}
        nodeTypes={types}
        onNodesChange={onNodesChange}
        deleteKeyCode={null}
        onNodeClick={(ev, node) => {
          if (
            (ev.target as Element).closest(".react-flow__handle, button, input")
          )
            return;
          select("");
          if (node.type === "cluster") return;
          if (node.id === "operations") {
            edit(toggleOperations(g), true);
            return;
          }
          if (grouped(node.id)) {
            unfold(node.id);
            return;
          }
          const item = g.items.find((i) => i.id === node.id);
          if (item) open(item);
        }}
        onNodeDragStop={(_, node) => {
          const original = renderNodes().find((n) => n.id === node.id);
          if (!original) return;
          const shiftX = node.position.x - original.position.x,
            shiftY = node.position.y - original.position.y;
          const dx = vertical ? shiftY / mobileRowSpacing : shiftX,
            dy = vertical ? shiftX / mobileColumnSpacing : shiftY;
          const ids =
            centers.find(
              (c) => c.id === node.id || (c.folded && c.ids[0] === node.id),
            )?.ids ?? groups.find((b) => "frame-" + b.ids[0] === node.id)?.ids;
          edit(
            {
              ...g,
              decorations: g.decorations?.map((d) =>
                d.id === node.id || node.id === "operations"
                  ? { ...d, x: d.x + dx, y: d.y + dy }
                  : d,
              ),
              items: g.items.map((i) =>
                (ids ? ids.includes(i.id) : representative(i.id) === node.id)
                  ? { ...i, x: i.x + dx, y: i.y + dy }
                  : i,
              ),
            },
            true,
          );
        }}
        onConnectStart={(_, p) => {
          select("");
          if (p.handleType === "source") start(endpoint(p.nodeId ?? ""));
        }}
        onConnectEnd={() => start("")}
        isValidConnection={(l) =>
          valid(g, { source: endpoint(l.source), target: endpoint(l.target) })
        }
        onConnect={(l) =>
          edit(
            connect(g, {
              source: endpoint(l.source),
              target: endpoint(l.target),
            }),
          )
        }
        onEdgeClick={(_, e) => select(e.id)}
        onPaneClick={() => select("")}
        fitView
        fitViewOptions={{ padding: vertical ? "4%" : "6%", maxZoom: 1.35 }}
        minZoom={0.06}
        zoomOnScroll
      >
        <Background gap={20} size={0.9} color="#d9e0ea" />
        <Controls showInteractive={false} />
      </ReactFlow>
      {chosen && (
        <div className="unlink">
          <small>
            {chosen.ops ? chosen.ops + " /s" : chosen.rate.toFixed(1) + " RPS"}
          </small>
          {chosen.route ? (
            <button
              onClick={() => {
                edit({
                  ...g,
                  routes: g.routes?.filter((l) => l !== chosen.route),
                });
                select("");
              }}
            >
              클러스터 연결 삭제
            </button>
          ) : grouped(chosen.source) || grouped(chosen.target) ? (
            <button
              onClick={() => {
                unfold(grouped(chosen.source) ? chosen.source : chosen.target);
                select("");
              }}
            >
              묶음 펼치기
            </button>
          ) : (
            <button
              onClick={() => {
                edit({
                  ...g,
                  links: g.links.filter(
                    (l) =>
                      l.source !== chosen.source || l.target !== chosen.target,
                  ),
                });
                select("");
              }}
            >
              연결 삭제
            </button>
          )}
          <button onClick={() => select("")}>취소</button>
        </div>
      )}
    </div>
  );
}

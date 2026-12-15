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
import { names, type Config, type Result, type Key } from "./model.ts";
export const icons: Record<string, typeof Users> = {
  user: Users,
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
};

import {
  diagram,
  connect,
  pairs,
  clusterId,
  type Link,
  valid,
  toggleGroup,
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
  frame?: { name: string; count: number; db: boolean; collapse: () => void };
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

function Box({ data: d }: { data: BoxNode["data"] }) {
  const Icon = d.group ? Layers : icons[d.k],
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
      {d.k !== "user" && (
        <Handle
          type="target"
          className={d.group ? "port" : ""}
          position={d.vertical ? Position.Top : Position.Left}
        />
      )}
      {d.deleteNode && (
        <button
          type="button"
          className="node-delete nodrag nopan"
          aria-label={names[d.k] + " 삭제"}
          title={names[d.k] + " 삭제"}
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
      <strong>
        {d.group || names[d.k]}
        {d.suffix}
      </strong>
      {d.ops && <small className="op">{d.ops}</small>}

      {d.k === "user" ? (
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
      {(d.group || !["store", "nosql", "rep"].includes(d.k)) && (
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
    <div className={"cluster-frame" + (f.db ? " database" : "")}>
      <EdgeAnchors />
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
      <div className="cluster-head">
        <Layers size={16} />
        <strong title={f.name}>{f.name}</strong>
        <span>{f.count}대</span>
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
  const folded = groups.filter((b) => b.folded);
  const representative = (id: string) =>
    folded.find((b) => b.ids.includes(id))?.ids[0] ?? id;
  const grouped = (id: string) => folded.find((b) => b.ids[0] === id);
  const endpoint = (id: string) => {
    const b = grouped(id);
    return b ? clusterId(b) : id;
  };
  const displayed = (id: string) =>
    folded.find((b) => clusterId(b) === id)?.ids[0] ?? id;
  function renderNodes(): BoxNode[] {
    const children: BoxNode[] = g.items
      .filter((i) => representative(i.id) === i.id)
      .map(({ id, kind: k, x, y }) => {
        const b = grouped(id),
          members = b?.ids ?? [id];

        const ops = operationText(r, members);
        return {
          id,
          type: "box",
          position: vertical ? { x: y * 1.18, y: x * 0.71 } : { x, y },
          ariaLabel: b ? b.name + " 펼치기" : names[k],
          data: {
            k,
            group: b?.name,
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
            suffix: b ? " × " + members.length : "",
            users:
              (c.daily ? c.dau : c.users).toLocaleString() +
              (c.daily ? " DAU" : "명"),
            vertical,
            target: !!from && valid(g, { source: from, target: endpoint(id) }),
          },
        };
      });
    const frames: BoxNode[] = [];
    for (const b of groups) {
      if (b.folded) continue;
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
    return [...frames, ...children];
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
    const source = displayed(route.source),
      target = displayed(route.target),
      id = "route-" + route.source + "-" + route.target;
    combined.set(id, {
      id,
      source,
      target,
      route,
      keys: pairs(g, route).map((p) => p.source + "-" + p.target),
    });
  }
  const shown = new Set<string>();
  const nodeIndex = new Map(nodes.map((node) => [node.id, node]));
  function bounds(id: string) {
    const node = nodeIndex.get(id);
    if (!node) return;
    const parent = node.parentId ? nodeIndex.get(node.parentId) : undefined;
    return {
      x: node.position.x + (parent?.position.x ?? 0),
      y: node.position.y + (parent?.position.y ?? 0),
      width: Number(node.style?.width ?? (node.data.ops ? 168 : 158)),
      height: Number(node.style?.height ?? (node.data.ops ? 124 : 112)),
    };
  }
  const edges = [...combined.values()].map((e) => {
    const ops = operationText(r, e.keys);
    const rate = e.keys.reduce((v, k) => v + (r.flows[k] || 0), 0);
    const label = ops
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
          size + nodes.map((n) => n.id + n.data.k + (n.data.group || "")).join()
        }
        nodes={nodes}
        edges={edges}
        nodeTypes={types}
        onNodesChange={onNodesChange}
        deleteKeyCode={null}
        onNodeClick={(ev, node) => {
          if ((ev.target as Element).closest(".react-flow__handle")) return;
          select("");
          if (node.type === "cluster") return;
          if (grouped(node.id)) {
            edit(toggleGroup(g, node.id), true);
            return;
          }
          open(g.items.find((i) => i.id === node.id)!);
        }}
        onNodeDragStop={(_, node) => {
          const original = renderNodes().find((n) => n.id === node.id);
          if (!original) return;
          const shiftX = node.position.x - original.position.x,
            shiftY = node.position.y - original.position.y;
          const dx = vertical ? shiftY / 0.71 : shiftX,
            dy = vertical ? shiftX / 1.18 : shiftY;
          const ids = groups.find((b) => "frame-" + b.ids[0] === node.id)?.ids;
          edit(
            {
              ...g,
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
                edit(
                  toggleGroup(
                    g,
                    grouped(chosen.source) ? chosen.source : chosen.target,
                  ),
                  true,
                );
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

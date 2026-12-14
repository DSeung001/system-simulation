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
  valid,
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
}>;
function Box({ data: d }: { data: BoxNode["data"] }) {
  const Icon = icons[d.k],
    status = d.load >= 1 ? "red" : d.load >= 0.8 ? "orange" : "";
  return (
    <div className={"box " + status + (d.target ? " eligible" : "")}>
      {d.k !== "user" && (
        <Handle
          type="target"
          position={d.vertical ? Position.Top : Position.Left}
        />
      )}
      <div className="glyph">
        <Icon />
      </div>
      <strong>
        {names[d.k]}
        {d.suffix}
      </strong>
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
      {!["store", "nosql", "rep"].includes(d.k) && (
        <Handle
          type="source"
          position={d.vertical ? Position.Bottom : Position.Right}
        />
      )}
    </div>
  );
}
const types = { box: Box };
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
  function renderNodes(): BoxNode[] {
    return g.items.map(({ id, kind: k, x, y }) => ({
      id,
      type: "box",
      position: vertical ? { x: y * 1.18, y: x * 0.71 } : { x, y },
      ariaLabel: names[k] + " " + id.slice(1),
      data: {
        k,
        load: r.instances[id]?.load || 0,
        active: !!r.instances[id],
        suffix: k === "user" ? "" : " · " + id.slice(1),
        users:
          (c.daily ? c.dau : c.users).toLocaleString() +
          (c.daily ? " DAU" : "명"),
        vertical,
        target: !!from && valid(g, { source: from, target: id }),
      },
    }));
  }
  const [nodes, setNodes, onNodesChange] = useNodesState(renderNodes());
  useEffect(() => {
    setNodes(renderNodes());
  }, [c, r, from, vertical]);
  const edges = g.links.map(({ source, target }) => {
    const id = source + "-" + target,
      color = del === id ? "#e23e39" : "#5377be";
    return {
      id,
      source,
      target,
      animated: run && !!r.flows[id],
      style: { stroke: color, strokeWidth: del === id ? 3 : 1.7 },
      interactionWidth: 25,
      markerEnd: { type: MarkerType.ArrowClosed, color },
    };
  });
  const chosen = edges.find((e) => e.id === del);
  return (
    <div className="sandbox" ref={ref}>
      <ReactFlow
        key={size + nodes.map((n) => n.id + n.data.k).join()}
        nodes={nodes}
        edges={edges}
        nodeTypes={types}
        onNodesChange={onNodesChange}
        deleteKeyCode={null}
        onNodeClick={(ev, node) => {
          if ((ev.target as Element).closest(".react-flow__handle")) return;
          select("");
          open(g.items.find((i) => i.id === node.id)!);
        }}
        onNodeDragStop={(_, node) =>
          edit(
            {
              ...g,
              items: g.items.map((i) =>
                i.id === node.id
                  ? {
                      ...i,
                      ...(vertical
                        ? {
                            x: node.position.y / 0.71,
                            y: node.position.x / 1.18,
                          }
                        : node.position),
                    }
                  : i,
              ),
            },
            true,
          )
        }
        onConnectStart={(_, p) => {
          select("");
          if (p.handleType === "source") start(p.nodeId ?? "");
        }}
        onConnectEnd={() => start("")}
        isValidConnection={(l) => valid(g, l)}
        onConnect={(l) => {
          if (valid(g, l))
            edit({
              ...g,
              links: [...g.links, { source: l.source, target: l.target }],
            });
        }}
        onEdgeClick={(_, e) => select(e.id)}
        onPaneClick={() => select("")}
        fitView
        fitViewOptions={{ padding: vertical ? "4%" : "10%", maxZoom: 1.35 }}
        minZoom={0.06}
        zoomOnScroll={false}
      >
        <Background gap={20} size={0.9} color="#d9e0ea" />
        <Controls showInteractive={false} />
      </ReactFlow>
      {chosen && (
        <div className="unlink">
          <small>{(r.flows[chosen.id] || 0).toFixed(1)} RPS</small>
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
          <button onClick={() => select("")}>취소</button>
        </div>
      )}
    </div>
  );
}

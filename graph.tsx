import { useState, useEffect, useRef } from "react";
import {
  ReactFlow,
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
function Box({ data: d }: any) {
  const Icon = icons[d.k],
    status = d.load >= 1 ? "red" : d.load >= 0.8 ? "orange" : "";
  return (
    <button className={"box " + status} onClick={d.open}>
      <Handle type="target" position={Position.Left} />
      <div className="glyph">
        <Icon size={29} />
      </div>
      <strong>
        {names[d.k]}
        {d.suffix}
      </strong>
      {d.k === "user" ? (
        <span>{d.users}</span>
      ) : (
        <>
          <span className="util">{Number((d.load * 100).toFixed(1))}%</span>
          <div className="meter">
            <i style={{ width: Math.min(100, d.load * 100) + "%" }} />
          </div>
        </>
      )}
      <Handle type="source" position={Position.Right} />
    </button>
  );
}
const types = { box: Box };
export function Graph({
  c,
  r,
  open,
  run,
}: {
  c: Config;
  r: Result;
  open: (k: string) => void;
  run: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null),
    [size, resize] = useState("");
  useEffect(() => {
    const obs = new ResizeObserver(([e]) =>
      resize(e.contentRect.width + "x" + e.contentRect.height),
    );
    obs.observe(ref.current!);
    return () => obs.disconnect();
  }, []);
  const n = c.nodes,
    nodes: any[] = [],
    edges: any[] = [];
  let x = 0;
  function add(k: string, parents: string[], y = 0, split = false) {
    let count = n[k as Key] || 1,
      num = split && count <= 3 ? count : 1;
    return Array.from({ length: num }, (_, i) => {
      const id = k + i,
        load = r.stats[k]?.load || 0;
      nodes.push({
        id,
        type: "box",
        position: { x, y: y + (i - (num - 1) / 2) * 169 },
        data: {
          k,
          users:
            (c.daily ? c.dau : c.users).toLocaleString() +
            (c.daily ? " DAU" : "명"),
          load,
          suffix: num > 1 ? " " + (i + 1) : count > 1 ? " ×" + count : "",
          open: () => open(k),
        },
      });
      for (const source of parents) {
        const color =
          load >= 1 ? "#ed6157" : load >= 0.8 ? "#e69a26" : "#5086ed";
        edges.push({
          id: source + id,
          source,
          target: id,
          animated: run,
          style: { stroke: color, strokeWidth: 1.7 },
          markerEnd: { type: MarkerType.ArrowClosed, color },
        });
      }
      return id;
    });
  }
  let prev = add("user", []);
  const users = prev;
  x += 224;
  if (n.cdn) {
    prev = add("cdn", prev, -155);
    x += 224;
  }
  if (n.store) add("store", prev, -340);
  if (n.lb) {
    prev = add("lb", prev);
    x += 224;
  }
  prev = add("web", prev, 0, true);
  x += 224;
  if (n.app) {
    prev = add("app", prev);
    x += 224;
  }
  const origin = prev;
  if (n.cache) {
    prev = add("cache", prev, -75);
    x += 224;
  }
  let writes = origin;
  if (n.mq) {
    writes = add("mq", origin, 245);
    x += 224;
    writes = add("worker", writes, 245);
    x += 224;
  }
  const db = add("db", [...new Set([...prev, ...writes])]);
  if (n.nosql) add("nosql", [...new Set([...prev, ...writes])], 185);
  if (n.rep) add("rep", [...prev, ...db], -185);
  if (n.cdn)
    edges.push({
      id: "dynamic",
      source: users[0],
      target: n.lb ? "lb0" : "web0",
      type: "smoothstep",
      style: { stroke: "#879bbf" },
    });
  return (
    <div style={{ height: "100%" }} ref={ref}>
      <ReactFlow
        key={size + nodes.map((n) => n.id).join()}
        nodes={nodes}
        edges={edges}
        nodeTypes={types}
        nodesDraggable={false}
        nodesConnectable={false}
        fitView
        fitViewOptions={{ padding: "8%", maxZoom: 1.24 }}
        minZoom={0.15}
        zoomOnScroll={false}
      >
        <Background gap={20} size={0.9} color="#d9e0ea" />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}

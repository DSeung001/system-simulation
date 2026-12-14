import type { Config, Key } from "./model.ts";
export type Kind = Key | "user";
export type Point = { x: number; y: number };
export type Item = Point & { id: string; kind: Kind };
export type Link = { source: string; target: string };
export type Diagram = { items: Item[]; links: Link[] };
const destinations: Record<Kind, Kind[]> = {
  user: ["cdn", "lb", "web", "app", "store"],
  cdn: ["lb", "web", "app", "store"],
  lb: ["web", "app"],
  web: ["app", "cache", "db", "nosql", "mq", "rep", "store"],
  app: ["cache", "db", "nosql", "mq", "rep", "store"],
  cache: ["db", "rep", "nosql"],
  db: ["rep"],
  mq: ["worker"],
  worker: ["db", "nosql", "store"],
  rep: [],
  nosql: [],
  store: [],
};
export const accepts = (from: Kind, to: Kind) =>
  destinations[from]?.includes(to);
export function valid(g: Diagram, l: Link) {
  const a = g.items.find((v) => v.id === l.source),
    b = g.items.find((v) => v.id === l.target);
  return (
    !!a &&
    !!b &&
    accepts(a.kind, b.kind) &&
    !g.links.some((e) => e.source === l.source && e.target === l.target)
  );
}
export function validateDiagram(g: Diagram) {
  if (
    !Array.isArray(g.items) ||
    !Array.isArray(g.links) ||
    g.items.length > 177 ||
    g.links.length > 5000 ||
    g.items.filter((i) => i.kind === "user").length !== 1
  )
    throw Error();
  const ids = new Set();
  for (const v of g.items) {
    if (
      !Object.hasOwn(destinations, v.kind) ||
      !/^n\d+$/.test(v.id) ||
      ids.has(v.id) ||
      ![v.x, v.y].every((x) => Number.isFinite(x) && Math.abs(x) < 1e6) ||
      g.items.filter((i) => i.kind === v.kind).length > 16
    )
      throw Error();
    ids.add(v.id);
  }
  const check = { items: g.items, links: [] as Link[] };
  for (const l of g.links) {
    if (!valid(check, l)) throw Error();
    check.links.push(l);
  }
}
export function diagram(c: Config): Diagram {
  if (c.graph) return c.graph;
  const n = c.nodes,
    items: Item[] = [],
    links: Link[] = [];
  let x = 0;
  function add(kind: Kind, sources: Item[], y = 0) {
    const count = kind === "user" ? 1 : n[kind];
    const group: Item[] = [];
    for (let i = 0; i < count; i++) {
      const v = {
        id: "n" + items.length,
        kind,
        x,
        y: y + (i - (count - 1) / 2) * 150,
      };
      items.push(v);
      group.push(v);
      for (const a of sources) links.push({ source: a.id, target: v.id });
    }
    if (count) x += 245;
    return group;
  }
  const root = add("user", []);
  const cdn = add("cdn", root, -135);
  const front = n.cdn && !n.store ? [...root, ...cdn] : root;
  const lb = add("lb", front);
  if (n.store) {
    const before = x;
    add("store", n.cdn ? cdn : root, -(n.web + 1) * 85);
    x = before;
  }
  const web = add("web", n.lb ? lb : front);
  const origin = n.app ? add("app", web) : web;
  const cache = add("cache", origin, -115);
  const mq = add("mq", origin, 130);
  const writers = n.mq ? add("worker", mq, 155) : origin;
  const readers = n.cache ? cache : origin;
  const dbSources = [...new Set([...writers, ...readers])];
  const db = add("db", dbSources);
  add("rep", [...readers, ...db], -125);
  add("nosql", dbSources, 120);
  return { items, links };
}
export function configure(c: Config, g: Diagram): Config {
  const nodes = { ...c.nodes };
  for (const k of Object.keys(nodes) as Key[])
    nodes[k] = g.items.filter((v) => v.kind === k).length;
  return { ...c, nodes, graph: g };
}
export function remove(g: Diagram, id: string): Diagram {
  return {
    items: g.items.filter((v) => v.id !== id),
    links: g.links.filter((l) => l.source !== id && l.target !== id),
  };
}
export function insert(
  g: Diagram,
  kind: Key,
  auto = false,
  copyId?: string,
): Diagram {
  const peers = g.items.filter((v) => v.kind === kind);
  if (peers.length >= 16) return g;
  const copy = peers.find((v) => v.id === copyId) ?? peers[0];
  let i = 0;
  while (g.items.some((v) => v.id === "n" + i)) i++;
  const id = "n" + i;
  const parents = g.items.filter((v) => accepts(v.kind, kind));
  let x = copy?.x ?? Math.max(0, ...parents.map((p) => p.x)) + 245,
    y = copy?.y ?? 0;
  while (
    g.items.some((v) => Math.abs(v.x - x) < 186 && Math.abs(v.y - y) < 138)
  )
    y += 150;
  const next: Diagram = {
    items: [...g.items, { id, kind, x, y }],
    links: [...g.links],
  };
  function link(source: string, target: string) {
    if (valid(next, { source, target })) next.links.push({ source, target });
  }
  if (auto) {
    if (copy) {
      for (const l of g.links) {
        if (l.source === copy.id) link(id, l.target);
        if (l.target === copy.id) link(l.source, id);
      }
    } else if (kind === "cdn") {
      const root = g.items.find((v) => v.kind === "user")!;
      link(root.id, id);
      for (const e of g.links) if (e.source === root.id) link(id, e.target);
    } else if (kind === "cache" || kind === "rep") {
      for (const e of g.links) {
        const db = g.items.find((v) => v.id === e.target);
        if (db?.kind === "db" || (kind === "cache" && db?.kind === "nosql")) {
          link(e.source, id);
          if (kind === "cache") link(id, e.target);
          else link(e.target, id);
        }
      }
    }
  }
  return next;
}
// Route each request along the drawn links. Select a tier by request type,
// then split traffic between peers within that tier.
export function router(g: Diagram) {
  const root = g.items.find((v) => v.kind === "user")!;
  const index = new Map(g.items.map((v) => [v.id, v]));
  const out: Record<string, Partial<Record<Kind, Item[]>>> = {};
  for (const v of g.items) out[v.id] = {};
  for (const l of g.links) {
    const v = index.get(l.target)!;
    (out[l.source][v.kind] ??= []).push(v);
  }
  return { out, root };
}

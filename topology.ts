import type { Config, Key } from "./model.ts";
export type Kind = Key | "user";
export const nodeRoles = {
  read: "조회 API",
  write: "쓰기 API",
} as const;
export type NodeRole = keyof typeof nodeRoles;
export const supportsRole = (kind: Kind) => kind === "web" || kind === "app";
export type Point = { x: number; y: number };
export type Item = Point & {
  id: string;
  kind: Kind;
  role?: NodeRole;
  service?: "coupon";
  localData?: boolean;
  center?: string;
  shard?: number;
};
export type Link = { source: string; target: string };
export type Bundle = { name: string; ids: string[]; folded: boolean };
export type Center = { id: string; name: string; folded: boolean };
export type Decoration = Point & { id: string; name: string };
export type Diagram = {
  stage?: number;
  shards?: number[];
  centers?: Center[];
  decorations?: Decoration[];
  operations?: { folded: boolean };
  routes?: Link[];
  groups?: Bundle[];
  items: Item[];
  links: Link[];
};
const destinations: Record<Kind, Kind[]> = {
  user: ["cdn", "geodns", "lb", "web", "app", "store"],
  geodns: ["lb"],
  cdn: ["lb", "web", "app", "store"],
  lb: ["web", "app"],
  web: ["app", "cache", "db", "nosql", "mq", "rep", "store", "router"],
  app: ["cache", "db", "nosql", "mq", "rep", "store", "router"],
  cache: ["db", "rep", "nosql", "router"],
  router: ["db", "rep"],
  db: ["rep"],
  mq: ["worker"],
  worker: ["db", "nosql", "store", "router"],
  rep: [],
  nosql: [],
  store: [],
};
export const accepts = (from: Kind, to: Kind) =>
  destinations[from]?.includes(to);
export const clusterId = (b: Bundle) => "frame-" + b.ids[0];
export function endpoints(g: Diagram, id: string) {
  const group = g.groups?.find((b) => clusterId(b) === id);
  return g.items.filter((v) =>
    group ? group.ids.includes(v.id) : v.id === id,
  );
}
export function pairs(g: Diagram, l: Link): Link[] {
  const a = endpoints(g, l.source),
    b = endpoints(g, l.target);
  if (a.some((v) => b.includes(v))) return [];
  return a.flatMap((v) =>
    b
      .filter((w) => accepts(v.kind, w.kind))
      .map((w) => ({ source: v.id, target: w.id })),
  );
}
const key = (l: Link) => l.source + "-" + l.target;
export const logical = (l: Link) =>
  l.source.startsWith("frame-") || l.target.startsWith("frame-");
export function resolved(g: Diagram) {
  const all = [...g.links, ...(g.routes ?? []).flatMap((l) => pairs(g, l))];
  return [...new Map(all.map((l) => [key(l), l])).values()];
}
export function valid(g: Diagram, l: Link) {
  if (logical(l)) {
    const candidates = pairs(g, l);
    if (!candidates.length) return false;
    const taken = new Set(g.routes?.flatMap((e) => pairs(g, e).map(key)));
    return candidates.every((p) => !taken.has(key(p)));
  }
  return (
    direct(g, l) &&
    !g.routes?.some((e) => pairs(g, e).some((v) => key(v) === key(l)))
  );
}
function direct(g: Diagram, l: Link) {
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
    g.items.length > 193 ||
    g.links.length > 5000 ||
    g.items.filter((i) => i.kind === "user" && i.center === undefined)
      .length !== 1 ||
    g.items.filter((i) => i.kind === "user").length > 2
  )
    throw Error();
  const ids = new Set();
  for (const v of g.items) {
    if (
      !Object.hasOwn(destinations, v.kind) ||
      (v.role !== undefined &&
        (!supportsRole(v.kind) || (v.role !== "read" && v.role !== "write"))) ||
      (v.service !== undefined && v.service !== "coupon") ||
      (v.localData !== undefined &&
        (!supportsRole(v.kind) || typeof v.localData !== "boolean")) ||
      !/^n\d+$/.test(v.id) ||
      ids.has(v.id) ||
      ![v.x, v.y].every((x) => Number.isFinite(x) && Math.abs(x) < 1e6) ||
      g.items.filter((i) => i.kind === v.kind).length > 16
    )
      throw Error();
    ids.add(v.id);
  }
  if (
    g.stage !== undefined &&
    (!Number.isInteger(g.stage) || g.stage < 0 || g.stage > 6)
  )
    throw Error();
  if (
    g.shards !== undefined &&
    (!Array.isArray(g.shards) ||
      !g.shards.length ||
      g.shards.length > 16 ||
      new Set(g.shards).size !== g.shards.length ||
      g.shards.some((s) => !Number.isInteger(s) || s < 0 || s > 15))
  )
    throw Error();
  if (g.centers !== undefined) {
    if (!Array.isArray(g.centers) || g.centers.length > 16) throw Error();
    const centers = new Set<string>();
    for (const c of g.centers) {
      if (
        typeof c.id !== "string" ||
        !/^dc-\d+$/.test(c.id) ||
        centers.has(c.id) ||
        typeof c.name !== "string" ||
        !c.name.trim() ||
        c.name.length > 24 ||
        typeof c.folded !== "boolean"
      )
        throw Error();
      centers.add(c.id);
    }
  }
  for (const i of g.items) {
    if (i.center !== undefined && !g.centers?.some((c) => c.id === i.center))
      throw Error();
    if (
      i.shard !== undefined &&
      (!Number.isInteger(i.shard) ||
        i.shard < 0 ||
        i.shard > 15 ||
        (g.shards && !g.shards.includes(i.shard)) ||
        !["db", "rep"].includes(i.kind))
    )
      throw Error();
  }
  if (
    g.operations !== undefined &&
    (!g.operations || typeof g.operations.folded !== "boolean")
  )
    throw Error();
  if (g.decorations !== undefined) {
    if (!Array.isArray(g.decorations) || g.decorations.length > 32)
      throw Error();
    const seen = new Set<string>();
    for (const d of g.decorations) {
      if (
        typeof d.id !== "string" ||
        !/^dec-\d+$/.test(d.id) ||
        seen.has(d.id) ||
        typeof d.name !== "string" ||
        !d.name.trim() ||
        d.name.length > 24 ||
        ![d.x, d.y].every((v) => Number.isFinite(v) && Math.abs(v) < 1e6)
      )
        throw Error();
      seen.add(d.id);
    }
  }
  const seen = new Set<string>();
  if (g.groups !== undefined) {
    if (!Array.isArray(g.groups)) throw Error();
    for (const group of g.groups) {
      if (
        typeof group.name !== "string" ||
        !group.name.trim() ||
        group.name.length > 24 ||
        typeof group.folded !== "boolean" ||
        !Array.isArray(group.ids) ||
        group.ids.length < 2
      )
        throw Error();
      for (const id of group.ids) {
        if (
          !ids.has(id) ||
          seen.has(id) ||
          g.items.find((v) => v.id === id)?.kind === "user"
        )
          throw Error();
        seen.add(id);
      }
    }
  }
  const check: Diagram = {
    items: g.items,
    groups: g.groups,
    links: [],
    routes: [],
  };
  if (g.routes !== undefined) {
    if (!Array.isArray(g.routes) || g.routes.length > 5000) throw Error();
    for (const l of g.routes) {
      if (!logical(l) || !valid(check, l)) throw Error();
      check.routes!.push(l);
    }
  }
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
  const dns = add("geodns", root);
  const lb = add(
    "lb",
    dns.length ? [...dns, ...front.filter((v) => v.kind !== "user")] : front,
  );
  if (n.store) {
    const before = x;
    add("store", n.cdn ? cdn : root, -(n.web + 1) * 85);
    x = before;
  }
  if (n.web > 1) x += 60;
  const web = add("web", n.lb ? lb : front);
  const origin = n.app ? add("app", web) : web;
  const cache = add("cache", origin, -115);
  const mq = add("mq", origin, 130);
  const writers = n.mq ? add("worker", mq, 155) : origin;
  const readers = n.cache ? cache : origin;
  const sources = [...new Set([...writers, ...readers])];
  const dispatch = n.router ? add("router", sources) : [];
  const dbSources = dispatch.length ? dispatch : sources;
  if (n.web > 1) x += 155;
  const db = add("db", dbSources, n.rep ? 100 : 0);
  if (n.rep) x -= 245;
  add(
    "rep",
    [...(dispatch.length ? dispatch : readers), ...db],
    -100 - 75 * (n.rep + n.db - 2),
  );
  add("nosql", dbSources, 120);
  const groups: Bundle[] = [];
  if (web.length > 1)
    groups.push({
      name: "웹 서버 클러스터",
      ids: web.map((v) => v.id),
      folded: false,
    });
  if (n.rep)
    groups.push({
      name: "DB 클러스터",
      ids: items
        .filter((v) => v.kind === "db" || v.kind === "rep")
        .map((v) => v.id),
      folded: false,
    });
  let g: Diagram = { items, links, groups };
  if (n.rep && n.web > 1 && !n.app && !n.cache && !n.mq) {
    const webId = clusterId(groups[0]);
    if (n.lb)
      for (const v of lb) g = connect(g, { source: v.id, target: webId });
    g = connect(g, { source: webId, target: clusterId(groups[1]) });
  }
  return g;
}
export function configure(c: Config, g: Diagram): Config {
  const nodes = { ...c.nodes };
  for (const k of Object.keys(nodes) as Key[])
    nodes[k] = g.items.filter((v) => v.kind === k).length;
  return { ...c, nodes, graph: g };
}
export function remove(g: Diagram, id: string): Diagram {
  return regroup(g, {
    ...g,
    groups: g.groups
      ?.map((b) => ({ ...b, ids: b.ids.filter((i) => i !== id) }))
      .filter((b) => b.ids.length > 1),
    items: g.items.filter((v) => v.id !== id),
    links: g.links.filter((l) => l.source !== id && l.target !== id),
  });
}
export function insert(
  g: Diagram,
  kind: Key,
  auto = false,
  copyId?: string,
): Diagram {
  const peers = g.items.filter((v) => v.kind === kind);
  if (peers.length >= 16) return g;
  if (
    auto &&
    kind === "rep" &&
    !peers.length &&
    g.items.filter((v) => v.kind === "db").length === 1
  )
    return attachReplica(g, g.items.find((v) => v.kind === "db")!.id);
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
    ...g,
    items: [
      ...g.items,
      {
        id,
        kind,
        x,
        y,
        ...(auto && copy
          ? {
              center: copy.center,
              shard: copy.shard,
              role: copy.role,
              service: copy.service,
              localData: copy.localData,
            }
          : {}),
      },
    ],
    links: [...g.links],
  };
  function link(source: string, target: string) {
    if (valid(next, { source, target })) next.links.push({ source, target });
  }
  if (auto) {
    if (copy) {
      next.groups = g.groups?.map((b) =>
        b.ids.includes(copy.id) ? { ...b, ids: [...b.ids, id] } : b,
      );
      for (const l of g.links) {
        if (l.source === copy.id) link(id, l.target);
        if (l.target === copy.id) link(l.source, id);
      }
    } else if (kind === "cdn") {
      for (const root of g.items.filter((v) => v.kind === "user")) {
        link(root.id, id);
        for (const e of g.links) if (e.source === root.id) link(id, e.target);
      }
    } else if (kind === "cache" || kind === "rep") {
      for (const e of resolved(g)) {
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
  const root = g.items.find((v) => v.kind === "user" && !v.center)!;
  const entries = g.items.filter((v) => v.kind === "user" && v.center);
  const index = new Map(g.items.map((v) => [v.id, v]));
  const out: Record<string, Partial<Record<Kind, Item[]>>> = {};
  for (const v of g.items) out[v.id] = {};
  for (const l of resolved(g)) {
    const v = index.get(l.target)!;
    (out[l.source][v.kind] ??= []).push(v);
  }
  return { out, root, entries };
}
export function attachReplica(g: Diagram, primary: string): Diagram {
  if (!g.items.some((v) => v.id === primary && v.kind === "db")) return g;
  const next = insert(g, "rep");
  if (next === g) return g;
  const rep = next.items.at(-1)!;
  const db = g.items.find((v) => v.id === primary)!;
  rep.center = db.center;
  rep.shard = db.shard;
  rep.x = db.x;
  rep.y = db.y - 200;
  while (
    g.items.some(
      (i) => Math.abs(i.x - rep.x) < 185 && Math.abs(i.y - rep.y) < 145,
    )
  )
    rep.y -= 160;
  const owner = g.groups?.find((b) => b.ids.includes(primary));
  next.groups = owner
    ? g.groups?.map((b) =>
        b === owner ? { ...b, ids: [...b.ids, rep.id] } : b,
      )
    : [
        ...(g.groups ?? []),
        { name: "DB 클러스터", ids: [primary, rep.id], folded: false },
      ];
  next.links.push({ source: primary, target: rep.id });
  for (const l of g.links)
    if (
      l.target === primary &&
      valid(next, { source: l.source, target: rep.id })
    )
      next.links.push({ source: l.source, target: rep.id });
  return next;
}
export function bundleBySize(
  g: Diagram,
  kind: Kind,
  size: number,
  title: string,
) {
  const assigned = new Set(g.groups?.flatMap((b) => b.ids));
  const free = g.items.filter((i) => i.kind === kind && !assigned.has(i.id));
  const groups = [...(g.groups ?? [])];
  for (let i = 0; i + 1 < free.length; i += size) {
    groups.push({
      name: title + " " + (i / size + 1),
      ids: free.slice(i, i + size).map((v) => v.id),
      folded: false,
    });
  }
  // Leave space for the next frame's title when partitioning a column.
  const items = g.items.map((v) => {
    const i = free.indexOf(v);
    return i < size ? v : { ...v, y: v.y + Math.floor(i / size) * 90 };
  });
  return { ...g, items, groups };
}
export function toggleGroup(g: Diagram, id: string) {
  return {
    ...g,
    groups: g.groups?.map((b) =>
      b.ids.includes(id) ? { ...b, folded: !b.folded } : b,
    ),
  };
}
function syncReplicas(g: Diagram) {
  const next = { ...g, links: [...g.links] };
  for (const b of g.groups ?? []) {
    if (!g.routes?.some((l) => l.target === clusterId(b))) continue;
    const members = endpoints(g, clusterId(b));
    const db = members.filter((v) => v.kind === "db");
    if (!db.length) continue;
    const replicas = members.filter((v) => v.kind === "rep");
    for (const [i, rep] of replicas.entries()) {
      if (
        !next.links.some(
          (l) =>
            l.target === rep.id &&
            g.items.some((v) => v.kind === "db" && v.id === l.source),
        )
      ) {
        next.links.push({ source: db[i % db.length].id, target: rep.id });
      }
    }
  }
  return next;
}
export function connect(g: Diagram, l: Link): Diagram {
  if (!valid(g, l)) return g;
  if (!logical(l)) return { ...g, links: [...g.links, l] };
  const covered = new Set(pairs(g, l).map(key));
  return syncReplicas({
    ...g,
    links: g.links.filter((e) => !covered.has(key(e))),
    routes: [...(g.routes ?? []), l],
  });
}
// Rebind a cluster after editing membership. Dissolving a frame keeps its surviving physical links.
export function regroup(
  before: Diagram,
  after: Diagram,
  replacement?: { old: Bundle; next: Bundle },
): Diagram {
  if (!before.routes?.length) return after;
  let next: Diagram = { ...after, routes: [], links: [...after.links] };
  function rebind(id: string) {
    const b = before.groups?.find((b) => clusterId(b) === id);
    if (!b) return id;
    const match =
      replacement?.old === b
        ? replacement.next
        : after.groups?.find((v) => v.ids.some((i) => b.ids.includes(i)));
    return match ? clusterId(match) : undefined;
  }
  for (const route of before.routes) {
    const source = rebind(route.source),
      target = rebind(route.target);
    if (source && target && valid(next, { source, target }))
      next = connect(next, { source, target });
    else
      for (const p of pairs(before, route))
        if (valid(next, p)) next.links.push(p);
  }
  return next;
}

export function renameGroup(g: Diagram, id: string, name: string): Diagram {
  const value = name.trim();
  if (!value || value.length > 24) return g;
  return {
    ...g,
    groups: g.groups?.map((b) => (b.ids[0] === id ? { ...b, name: value } : b)),
  };
}
export function toggleCenter(g: Diagram, id: string): Diagram {
  return {
    ...g,
    centers: g.centers?.map((c) =>
      c.id === id ? { ...c, folded: !c.folded } : c,
    ),
  };
}

export function toggleOperations(g: Diagram): Diagram {
  return { ...g, operations: { folded: !(g.operations?.folded ?? false) } };
}

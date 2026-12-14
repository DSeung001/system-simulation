import { simulate } from "./model.ts";
self.onmessage = (e) => {
  const c = e.data,
    key = c.daily ? "dau" : "users";
  const result = simulate(c);
  const curve = Array.from({ length: 13 }, (_, i) => {
    const u = Math.max(1, Math.round((c[key] * (i || 0.1)) / 10));
    const r = i === 10 ? result : simulate({ ...c, [key]: u }, 2000);
    return [u, +r.p95.toFixed(2), +r.avg.toFixed(2)];
  });
  self.postMessage({ result, curve });
};

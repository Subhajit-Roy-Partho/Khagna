// Consistency check for agent access (run: npx tsx scripts/agent-spec-check.ts). Exits 1 on any problem.
//  1. every route file that calls requireUser(req, "<scope>") has matching entries in src/lib/agent-spec.ts
//  2. every non-GET spec entry exists in the replay registry with the same scope; every GET entry is read-only
//  3. every registry entry is listed in the spec, and its route module exports the handler
//  4. no route outside the opted-in set accepts a token (plain requireUser() stays session-only)
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { AGENT_ENDPOINTS } from "../src/lib/agent-spec";
import { REPLAY_TABLE, matchRoute } from "../src/lib/agent-replay";
import { AGENT_SCOPES } from "../src/lib/agent-types";

let fails = 0;
let passes = 0;
const ok = (c: boolean, m: string) => {
  if (c) passes++;
  else {
    fails++;
    console.log("FAIL", m);
  }
};

const API = join(process.cwd(), "src/app/api");
const files: string[] = [];
(function walk(d: string) {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (f === "route.ts") files.push(p);
  }
})(API);

const routePath = (f: string) => "/api/" + relative(API, f).replace(/\/?route\.ts$/, "");
const found: { method: string; path: string; scope: string }[] = [];
for (const f of files) {
  const src = readFileSync(f, "utf8");
  const re = /export (?:async )?function (GET|POST|PUT|PATCH|DELETE)\b/g;
  const idx: { m: string; at: number }[] = [];
  for (let x = re.exec(src); x; x = re.exec(src)) idx.push({ m: x[1], at: x.index });
  idx.forEach((h, i) => {
    const seg = src.slice(h.at, i + 1 < idx.length ? idx[i + 1].at : src.length);
    const sc = /requireUser\(\s*req\s*,\s*"([a-z:]+)"/.exec(seg) ?? (/authorize\(\s*req\s*,\s*ctx\s*,\s*"([a-z:]+)"/.exec(seg));
    if (sc) found.push({ method: h.m, path: routePath(f), scope: sc[1] });
    else if (/requireUser\(\s*req/.test(seg)) ok(false, `${h.m} ${routePath(f)} calls requireUser(req, ...) without a literal scope`);
  });
}

for (const e of found) {
  const spec = AGENT_ENDPOINTS.find((s) => s.method === e.method && s.path === e.path);
  ok(!!spec, `route ${e.method} ${e.path} accepts a token but is missing in agent-spec.ts`);
  if (spec) ok(spec.scope === e.scope, `scope of ${e.method} ${e.path}: route says ${e.scope}, spec says ${spec.scope}`);
}

for (const s of AGENT_ENDPOINTS) {
  ok((AGENT_SCOPES as readonly string[]).includes(s.scope), `unknown scope ${s.scope}`);
  ok(found.some((e) => e.method === s.method && e.path === s.path), `spec lists ${s.method} ${s.path} but the route does not opt in`);
  if (s.method === "GET") {
    ok(s.readOnly === true, `GET ${s.path} must be readOnly`);
    ok(!REPLAY_TABLE.some((r) => (r.method as string) === "GET"), "GET must never be in the replay table");
  } else {
    const concrete = s.path.replace(/\[\w+\]/g, "7");
    const hit = matchRoute(s.method, concrete);
    ok(!!hit && hit.entry.pattern === s.path, `${s.method} ${s.path} is not in the replay registry`);
    if (hit) ok(hit.entry.scope === s.scope, `registry scope of ${s.method} ${s.path} differs from the spec`);
    if (s.method === "DELETE") ok(s.writes === "always-queued", `DELETE ${s.path} must be always-queued`);
  }
}

for (const r of REPLAY_TABLE) {
  ok(AGENT_ENDPOINTS.some((s) => s.method === r.method && s.path === r.pattern), `registry entry ${r.method} ${r.pattern} is not in the spec`);
  ok(found.some((e) => e.method === r.method && e.path === r.pattern), `registry entry ${r.method} ${r.pattern}: route does not opt in`);
}
// the dangerous ones must never be replayable
for (const [m, p] of [["DELETE", "/api/wallet"], ["POST", "/api/account/agents"], ["DELETE", "/api/account/agents/1"], ["POST", "/api/account/password"], ["PATCH", "/api/admin/suggestions/1"], ["POST", "/api/account/agent-proposals/1"]] as const) {
  ok(!matchRoute(m, p), `${m} ${p} must not be in the replay registry`);
}
// account / admin / agent management routes never opt in
for (const e of found) ok(!/^\/api\/(account|admin|agent)\b/.test(e.path), `${e.path} must be session only`);

// the registry's route modules export their handler (loads the real modules)
(async () => {
  for (const r of REPLAY_TABLE) {
    try {
      const mod = await r.load();
      ok(typeof mod[r.method] === "function", `${r.pattern}: module has no ${r.method} export`);
    } catch (e) {
      ok(false, `${r.pattern}: could not load the route module (${(e as Error).message.slice(0, 80)})`);
    }
  }
  console.log(`agent-spec-check: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})();

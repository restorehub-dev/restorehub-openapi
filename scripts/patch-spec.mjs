#!/usr/bin/env node
// Applies known corrections to the upstream spec. Every patch is idempotent and
// documented in README.md ("Corrections"). Drop a patch once upstream is fixed.
//   node scripts/patch-spec.mjs [in.json] [out.json]
import { readFileSync, writeFileSync } from "node:fs";

export function patchSpec(spec) {
  const notes = [];
  const op = (path, m) => spec.paths?.[path]?.[m];

  // 1. Creating a backup needs backups:write (the API enforces it), not backups:read.
  const createBackup = op("/api/v1/servers/{id}/backups", "post");
  if (createBackup?.["x-scopes"]?.[0] === "backups:read") {
    createBackup["x-scopes"] = ["backups:write"];
    createBackup.description = (createBackup.description ?? "").replace("`backups:read`", "`backups:write`");
    notes.push("POST /servers/{id}/backups scope backups:read -> backups:write");
  }

  // 2. Audit-log query params the API accepts but the spec omits.
  const addParam = (o, p) => {
    if (o && !(o.parameters ??= []).some((x) => x.name === p.name && x.in === p.in)) { o.parameters.push(p); return true; }
    return false;
  };
  const cursor = { name: "cursor", in: "query", schema: { type: "string" }, description: "Start after this entry id (`pagination.nextCursor` from the previous page)." };
  const actor = { name: "actor", in: "query", schema: { type: "string", pattern: "^(user|api_key:[\\w-]+)$" }, description: "Only entries written by `user` (dashboard) or `api_key:<id>`." };
  if (addParam(op("/api/v1/audit-log", "get"), cursor)) notes.push("GET /audit-log: + cursor");
  if (addParam(op("/api/v1/audit-log", "get"), actor)) notes.push("GET /audit-log: + actor");
  if (addParam(op("/api/v1/servers/{id}/audit-log", "get"), cursor)) notes.push("GET /servers/{id}/audit-log: + cursor");

  // 3. No operation had an operationId; generators and Postman need stable ones.
  let added = 0;
  for (const [path, item] of Object.entries(spec.paths ?? {})) {
    for (const m of ["get", "post", "put", "patch", "delete"]) {
      const o = item[m];
      if (!o || o.operationId) continue;
      const words = path.replace(/^\/api\/(v1\/)?/, "").split("/").filter(Boolean)
        .map((s) => (s.startsWith("{") ? "by-" + s.slice(1, -1) : s));
      o.operationId = [m, ...words].join("-").split(/[^a-zA-Z0-9]+/).filter(Boolean)
        .map((w, i) => (i ? w[0].toUpperCase() + w.slice(1) : w.toLowerCase())).join("");
      added++;
    }
  }
  for (const [ev, item] of Object.entries(spec.webhooks ?? {})) {
    if (item.post && !item.post.operationId) { item.post.operationId = "webhook" + ev.split(/[^a-zA-Z0-9]+/).map((w) => w[0].toUpperCase() + w.slice(1)).join(""); added++; }
  }
  if (added) notes.push(`added ${added} operationIds`);

  // 4. `nullable` is OpenAPI 3.0; in 3.1 null goes in the type array.
  let fixedNullable = 0;
  const walk = (node) => {
    if (!node || typeof node !== "object") return;
    if (node.nullable === true && typeof node.type === "string") { node.type = [node.type, "null"]; delete node.nullable; fixedNullable++; }
    for (const v of Object.values(node)) walk(v);
  };
  walk(spec.paths);
  if (fixedNullable) notes.push(`converted ${fixedNullable} 3.0-style nullable to 3.1 type arrays`);
  return notes;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [inp = "openapi.json", out = inp] = process.argv.slice(2);
  const spec = JSON.parse(readFileSync(inp, "utf8"));
  const notes = patchSpec(spec);
  writeFileSync(out, JSON.stringify(spec, null, 2) + "\n");
  console.log(notes.length ? notes.map((n) => `patched: ${n}`).join("\n") : "no patches needed");
}

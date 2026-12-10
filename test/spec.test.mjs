import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import YAML from "yaml";
import { patchSpec } from "../scripts/patch-spec.mjs";

const spec = JSON.parse(readFileSync("openapi.json", "utf8"));
const ops = Object.values(spec.paths).flatMap((i) => ["get", "post", "put", "patch", "delete"].filter((m) => i[m]).map((m) => i[m]));

test("spec is OpenAPI 3.1 with operations", () => {
  assert.match(spec.openapi, /^3\.1/);
  assert.ok(ops.length >= 180);
});

test("every operation has a unique operationId", () => {
  const ids = ops.map((o) => o.operationId);
  assert.ok(ids.every(Boolean));
  assert.equal(new Set(ids).size, ids.length);
});

test("yaml mirrors json", () => {
  assert.deepEqual(YAML.parse(readFileSync("openapi.yaml", "utf8")), spec);
});

test("postman collection has one request per operation", () => {
  const c = JSON.parse(readFileSync("postman/restorehub.postman_collection.json", "utf8"));
  assert.equal(c.item.flatMap((f) => f.item).length, ops.length);
  assert.ok(!JSON.stringify(c).match(/rh_[A-Za-z0-9]{20,}/), "no real-looking keys");
});

test("corrections are applied and idempotent", () => {
  assert.equal(spec.paths["/api/v1/servers/{id}/backups"].post["x-scopes"][0], "backups:write");
  assert.deepEqual(patchSpec(structuredClone(spec)), []);
});

test("every webhook event is documented in webhooks.md", () => {
  const md = readFileSync("webhooks.md", "utf8");
  for (const ev of Object.keys(spec.webhooks)) assert.ok(md.includes(`\`${ev}\``), ev);
});

test("every scope in the spec is documented in scopes.md", () => {
  const md = readFileSync("scopes.md", "utf8");
  for (const o of ops) for (const s of o["x-scopes"] ?? []) assert.ok(md.includes(`\`${s}\``), s);
});

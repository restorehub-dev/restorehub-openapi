#!/usr/bin/env node
// Pulls the live spec, applies the documented corrections, and rebuilds derived files.
//   node scripts/sync.mjs [url]
import { writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { patchSpec } from "./patch-spec.mjs";

const url = process.argv[2] ?? process.env.RESTOREHUB_SPEC_URL ?? "https://api.restorehub.net/api/v1/openapi.json";
const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "restorehub-openapi-sync" } });
if (!res.ok) throw new Error(`GET ${url} -> HTTP ${res.status}`);
const spec = await res.json();
if (!spec.openapi || !spec.paths) throw new Error("Response is not an OpenAPI document");
for (const n of patchSpec(spec)) console.log(`patched: ${n}`);
writeFileSync("openapi.json", JSON.stringify(spec, null, 2) + "\n");
execFileSync(process.execPath, ["scripts/build.mjs"], { stdio: "inherit" });
console.log(`synced ${Object.keys(spec.paths).length} paths from ${url}`);

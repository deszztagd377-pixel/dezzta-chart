#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PRODUCTION_INGRESS_ENTRYPOINTS = [
  "cloudflare/production-ingress/worker.mjs",
  "cloudflare/http-ingress/worker.mjs",
];

const FORBIDDEN_PATTERNS = [
  { label: "Durable Object storage.setAlarm API reference", pattern: /\\bsetAlarm\\b/ },
  { label: "Durable Object storage.deleteAlarm API reference", pattern: /\\bdeleteAlarm\\b/ },
  { label: "Durable Object alarm() handler or call", pattern: /\\b(?:async\\s+)?alarm\\s*\\(/ },
];

export function findProductionAlarmUsage(source) {
  const findings = [];
  for (const { label, pattern } of FORBIDDEN_PATTERNS) {
    if (pattern.test(source)) findings.push(label);
  }
  return findings;
}

async function main() {
  const root = process.argv[2] ? resolve(process.argv[2]) : process.cwd();
  const findings = [];
  for (const relativePath of PRODUCTION_INGRESS_ENTRYPOINTS) {
    const source = await readFile(resolve(root, relativePath), "utf8");
    for (const finding of findProductionAlarmUsage(source)) {
      findings.push(relativePath + ": " + finding);
    }
  }
  if (findings.length) {
    console.error("Production ingress Durable Object alarm guard: BLOCKED");
    for (const finding of findings) console.error("- " + finding);
    process.exitCode = 1;
    return;
  }
  console.log("Production ingress Durable Object alarm guard: PASS (HTTP and WSS ingress entrypoints only)");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error("Production ingress Durable Object alarm guard could not inspect its explicit entrypoints.");
    console.error(error?.message ?? String(error));
    process.exitCode = 1;
  });
}

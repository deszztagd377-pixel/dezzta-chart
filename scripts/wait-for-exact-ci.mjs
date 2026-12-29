import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const CI_WORKFLOW_NAME = "DEZZTA CHART - Automated Tests";
export const CI_WAIT_INTERVAL_MS = 10_000;
export const CI_WAIT_MAX_ATTEMPTS = 150;

export function selectExactCiRun(runs, expectedSha) {
  if (!Array.isArray(runs)) {
    throw new TypeError("GitHub run list must be an array");
  }

  const matches = runs.filter((run) =>
    run &&
    run.headSha === expectedSha &&
    run.event === "push" &&
    run.workflowName === CI_WORKFLOW_NAME
  );
  matches.sort((left, right) => Number(left.databaseId) - Number(right.databaseId));
  return matches.at(-1) ?? null;
}

export function classifyExactCiRun(run) {
  if (!run || run.status !== "completed") return "pending";
  return run.conclusion === "success" ? "success" : "failure";
}

function listExactCommitRuns(expectedSha) {
  const result = spawnSync("gh", [
    "run", "list",
    "--commit", expectedSha,
    "--event", "push",
    "--json", "databaseId,headSha,status,conclusion,event,workflowName",
    "--limit", "100",
  ], { encoding: "utf8" });

  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error((result.stderr || "gh run list failed").trim());
  }
  return JSON.parse(result.stdout);
}

async function main() {
  const expectedSha = process.env.GITHUB_SHA;
  if (!/^[0-9a-f]{40}$/i.test(expectedSha || "")) {
    console.error("GITHUB_SHA must be a full 40-character commit SHA.");
    process.exitCode = 2;
    return;
  }

  for (let attempt = 1; attempt <= CI_WAIT_MAX_ATTEMPTS; attempt += 1) {
    let run;
    try {
      run = selectExactCiRun(listExactCommitRuns(expectedSha), expectedSha);
    } catch (error) {
      console.error("Unable to query exact-commit CI:", error.message);
      process.exitCode = 2;
      return;
    }

    const decision = classifyExactCiRun(run);
    if (decision === "success") {
      console.log(`Exact-commit CI passed: ${expectedSha} (run ${run.databaseId}).`);
      return;
    }
    if (decision === "failure") {
      console.error(
        `Exact-commit CI failed: ${expectedSha} (run ${run.databaseId}, conclusion ${run.conclusion}).`,
      );
      process.exitCode = 1;
      return;
    }

    if (attempt < CI_WAIT_MAX_ATTEMPTS) {
      await new Promise((resolvePromise) => setTimeout(resolvePromise, CI_WAIT_INTERVAL_MS));
    }
  }

  console.error(`Timed out waiting for exact-commit CI: ${expectedSha}`);
  process.exitCode = 1;
}

const invokedPath = process.argv[1]
  ? pathToFileURL(resolve(process.argv[1])).href
  : null;
if (import.meta.url === invokedPath) await main();

#!/usr/bin/env node
/**
 * Unified CLI wrapper (`gp`) for @yangdw2024/gp:
 *   gp doctor [--json] [--strict] [--check-path <p>]
 *   gp audit-export [--format json|jsonl|csv] [--limit N] [--no-verify]
 *   gp approve <gjf_path> --preflight-id <id> --approve-by <operator>
 *   gp mcp
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

function resolvePython() {
  const candidates = [];
  if (process.env.GAUSSIAN_PYTHON) {
    candidates.push(process.env.GAUSSIAN_PYTHON);
  }
  if (process.platform === "win32") {
    candidates.push("python", "py");
  } else {
    candidates.push("python3", "python");
  }
  for (const cmd of candidates) {
    const res = spawnSync(cmd, ["--version"], { encoding: "utf8", shell: false });
    if (res.status === 0) {
      return cmd;
    }
  }
  return process.platform === "win32" ? "python" : "python3";
}

const childEnv = {
  ...process.env,
  PYTHONIOENCODING: "utf-8",
  PYTHONUTF8: "1",
};

function runPythonModule(modName, args) {
  const py = resolvePython();
  const res = spawnSync(py, ["-m", modName, ...args], {
    cwd: repoRoot,
    env: childEnv,
    stdio: "inherit",
    shell: false,
  });
  process.exit(res.status ?? 1);
}

function runPythonScript(relPath, args) {
  const py = resolvePython();
  const scriptPath = path.join(repoRoot, relPath);
  if (!fs.existsSync(scriptPath)) {
    console.error(`Error: missing script at ${scriptPath}`);
    process.exit(1);
  }
  const res = spawnSync(py, [scriptPath, ...args], {
    cwd: repoRoot,
    env: childEnv,
    stdio: "inherit",
    shell: false,
  });
  process.exit(res.status ?? 1);
}

const [, , subcmd = "help", ...rest] = process.argv;

switch (subcmd) {
  case "doctor":
    runPythonModule("backend.doctor", rest);
    break;
  case "audit":
  case "audit-export":
    runPythonModule("backend.audit_log", rest);
    break;
  case "approve":
    runPythonScript(path.join("scripts", "approve_gaussian_job.py"), rest);
    break;
  case "mcp":
    // backend/ ships in the npm tarball; the repo-root mcp_server.py shim does not.
    runPythonModule("backend.mcp_server", rest);
    break;
  default:
    console.log(
      [
        "Usage: gp <command> [options]",
        "",
        "Commands:",
        "  doctor        Diagnose Gaussian/Multiwfn/VMD/OpenBabel/RDKit, encoding, paths, and security gates",
        "  audit-export  Read-only export of tamper-evident execution audit log (json|jsonl|csv)",
        "  approve       Out-of-band human operator CLI to approve a real calculation",
        "  mcp           Start the Gaussian MCP stdio server",
      ].join("\n")
    );
    process.exit(subcmd === "help" || subcmd === "--help" || subcmd === "-h" ? 0 : 2);
}

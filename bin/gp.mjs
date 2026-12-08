#!/usr/bin/env node
/**
 * Unified CLI wrapper (`gp` / `gp-cli` / `quantchem`) for @yangdw2024/gp:
 *   gp-cli doctor [--json] [--strict] [--check-path <p>]
 *   gp-cli scan <folder> [--dry-run] [--json]
 *   gp-cli parse <file_path> [--json]
 *   gp-cli audit <folder> [--json]
 *   gp-cli heal <log_path> [--strategy auto|...] [--dry-run|--write] [--json]
 *   gp-cli si <folder> [--dry-run|--write] [--json]
 *   gp-cli repl [--json]
 *   gp-cli audit-export [--format json|jsonl|csv] [--limit N] [--no-verify]
 *   gp-cli approve <gjf_path> --preflight-id <id> --approve-by <operator>
 *   gp-cli mcp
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
  GP_CALLER_CWD: process.cwd(),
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

const rawArgs = process.argv.slice(2);
const pkgJson = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));
const knownCmds = new Set([
  "doctor",
  "audit-export",
  "scan",
  "parse",
  "audit",
  "heal",
  "si",
  "repl",
  "approve",
  "mcp",
  "help",
]);

let subcmd = null;
const rest = [];
for (const arg of rawArgs) {
  if (subcmd === null && !arg.startsWith("-") && knownCmds.has(arg)) {
    subcmd = arg;
  } else {
    rest.push(arg);
  }
}

if (subcmd === null) {
  if (rawArgs.includes("--version") || rawArgs.includes("-v")) {
    console.log(`${pkgJson.name} ${pkgJson.version}`);
    process.exit(0);
  }
  if (rawArgs.includes("--help") || rawArgs.includes("-h") || rawArgs.length === 0) {
    subcmd = "help";
  } else {
    subcmd = rawArgs[0];
  }
}

switch (subcmd) {
  case "doctor":
    runPythonModule("backend.doctor", rest);
    break;
  case "audit-export":
    runPythonModule("backend.audit_log", rest);
    break;
  case "scan":
  case "parse":
  case "audit":
  case "heal":
  case "si":
  case "repl":
    runPythonModule("backend.cli_commands", [subcmd, ...rest]);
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
        "Usage: gp-cli <command> [options]   (aliases: gp, quantchem; use gp-cli/quantchem in PowerShell)",
        "",
        "Commands:",
        "  doctor        Diagnose Gaussian/Multiwfn/VMD/OpenBabel/RDKit, encoding, paths, and security gates",
        "  scan          Scan a calculation campaign folder (.log/.out/.gjf) with --json / --dry-run",
        "  parse         Inspect a single .log/.out/.gjf/.xyz file with --json",
        "  audit         Run peer-reviewer consistency audit on a campaign folder with --json",
        "  heal          Generate self-healed recovery .gjf (preview by default; pass --write to save)",
        "  si            Build Supporting Information bundle (preview by default; pass --write to save)",
        "  repl          Enter stateful campaign REPL (bind/scan/audit/parse/heal/si)",
        "  audit-export  Read-only export of tamper-evident execution audit log (json|jsonl|csv)",
        "  approve       Out-of-band human operator CLI to approve a real calculation",
        "  mcp           Start the Gaussian MCP stdio server",
      ].join("\n")
    );
    process.exit(subcmd === "help" || subcmd === "--help" || subcmd === "-h" ? 0 : 2);
}

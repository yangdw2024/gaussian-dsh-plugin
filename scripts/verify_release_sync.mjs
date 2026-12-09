#!/usr/bin/env node
/**
 * Release & cross-plane version/tarball contract gate for @yangdw2024/gp.
 * Enforces version alignment across Node, Python, Antigravity Sidecar, README,
 * and validates DSH 0.2.3-alpha.4 contracts + npm pack tarball contents.
 */
import assert from "node:assert/strict";
import { execFileSync, execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, "..");

function read(rel) {
  return readFileSync(resolve(root, rel), "utf8");
}

const pkg = JSON.parse(read("package.json"));
const version = pkg.version;
assert.match(version, /^\d+\.\d+\.\d+$/, `Invalid SemVer in package.json: ${version}`);

// 1. Multi-place runtime version sync
const pyVerMatch = read("backend/config.py").match(/SERVICE_VERSION\s*:\s*str\s*=\s*"([^"]+)"/);
assert.equal(pyVerMatch?.[1], version, "backend/config.py SERVICE_VERSION mismatch");

const jsVerMatch = read("src/index.js").match(/const SERVICE_VERSION\s*=\s*"([^"]+)"/);
assert.equal(jsVerMatch?.[1], version, "src/index.js SERVICE_VERSION mismatch");

const libVerMatch = read("lib/index.js").match(/SERVICE_VERSION\s*=\s*"([^"]+)"/);
assert.equal(libVerMatch?.[1], version, "lib/index.js SERVICE_VERSION mismatch (run npm run build)");

const pluginJson = JSON.parse(read("antigravity-plugin/agy-quantchem-suite/plugin.json"));
assert.equal(pluginJson.version, version, "antigravity-plugin plugin.json version mismatch");

const mcpCfg = JSON.parse(read("antigravity-plugin/agy-quantchem-suite/mcp_config.json"));
const expectedNpxPkg = `${pkg.name}@${version}`;
assert.equal(
  mcpCfg?.mcpServers?.["agy-quantchem-suite"]?.args?.[1],
  expectedNpxPkg,
  `mcp_config.json must pin ${expectedNpxPkg}`,
);

const suiteVerMatch = read("antigravity-plugin/agy-quantchem-suite/sidecars/quantchem_workbench/qc_service.mjs").match(
  /export const SUITE_VERSION\s*=\s*'([^']+)'/,
);
assert.equal(suiteVerMatch?.[1], version, "qc_service.mjs SUITE_VERSION mismatch");

const bridgeHead = read("antigravity-plugin/agy-quantchem-suite/sidecars/quantchem_workbench/qc_bridge.py");
assert.ok(bridgeHead.includes(`(v${version})`), `qc_bridge.py docstring missing (v${version})`);

const readme = read("README.md");
assert.ok(readme.includes(`v${version}`), `README.md missing v${version}`);

const changelog = read("CHANGELOG.md");
assert.ok(changelog.includes(`## [${version}]`), `CHANGELOG.md missing section ## [${version}]`);


const cff = read("CITATION.cff");
assert.match(cff, new RegExp(`version:\\s*"${version.replace(/\./g, "\\.")}"`), `CITATION.cff version must match ${version}`);
assert.equal(existsSync(resolve(root, "docs/_dsh_unpack")), false, "Forbidden docs/_dsh_unpack directory must not exist");

// Optional Git tag gate (passed via RELEASE_TAG=vX.Y.Z in CI release workflow)
const releaseTag = process.env.RELEASE_TAG?.trim();
if (releaseTag) {
  assert.equal(releaseTag, `v${version}`, `Tag ${releaseTag} must match package.json ${version}`);
}

// 2. DSH 0.2.3-alpha.4 contracts
assert.equal(pkg.bin?.gp, "bin/gp.mjs", "bin.gp must not start with ./");
assert.equal(pkg.bin?.["gp-cli"], "bin/gp.mjs", "bin.gp-cli must not start with ./");
assert.equal(pkg.bin?.quantchem, "bin/gp.mjs", "bin.quantchem must not start with ./");
assert.ok(
  pkg.dsh?.client?.inject?.includes("@deepseek-ai/dsh-client-ui-renderer"),
  "dsh.client.inject must include @deepseek-ai/dsh-client-ui-renderer",
);

const clientSrc = read("lib/client.js");
assert.ok(clientSrc.includes("plugins.bundle.config"), "lib/client.js must register plugins.bundle.config");
assert.ok(clientSrc.includes(`key: "${pkg.name}"`), `lib/client.js must pass key: "${pkg.name}"`);
assert.equal(clientSrc.includes('"/api/gaussian/'), false, "lib/client.js must use relative api/gaussian/* paths");

const indexLib = read("lib/index.js");
assert.ok(indexLib.includes("agent: exec.agent"), "lib/index.js approvalSvc.request must forward exec.agent");

for (const lang of ["zh", "en"]) {
  const loc = JSON.parse(read(`locale/${lang}.json`));
  assert.ok(loc?.meta?.title && loc?.meta?.description, `locale/${lang}.json must have meta.title and meta.description`);
}

// 3. npm pack tarball audit (JSON output, Windows/POSIX safe without DEP0190)
const rawPack = process.env.npm_execpath
  ? execFileSync(process.execPath, [process.env.npm_execpath, "pack", "--dry-run", "--json"], {
      cwd: root,
      encoding: "utf8",
    })
  : execSync("npm pack --dry-run --json", { cwd: root, encoding: "utf8" });
const packInfo = JSON.parse(rawPack);
const fileSet = new Set((packInfo[0]?.files || []).map((f) => f.path));

for (const requiredFile of [
  "bin/gp.mjs",
  "lib/index.js",
  "lib/client.js",
  "backend/app.py",
  "backend/cli_commands.py",
  "backend/mcp_server.py",
  "scripts/approve_gaussian_job.py",
  "mcp_server.py",
  "locale/zh.json",
  "locale/en.json",
  "requirements.txt",
  "requirements-mcp.txt",
  "THIRD_PARTY_LICENSES.md",
  "LICENSE",
  "README.md",
]) {
  assert.ok(fileSet.has(requiredFile), `npm tarball missing required file: ${requiredFile}`);
}

for (const f of fileSet) {
  assert.equal(f.startsWith("runtimes/"), false, `Forbidden runtimes artifact in npm tarball: ${f}`);
  assert.equal(/\.(exe|dll|zip|pyc|log)$/i.test(f), false, `Forbidden binary/archive in npm tarball: ${f}`);
}

console.log(`[PASS] Release sync & tarball gate verified for ${pkg.name}@${version} (${fileSet.size} files)`);

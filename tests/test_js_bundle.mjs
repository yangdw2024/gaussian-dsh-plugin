import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { apply } from "../lib/index.js";

test("DSH plugin bundle registers updated schema, consumes config, omits unconfigured Sobko, and runs approval loop", async () => {
  const registeredTools = [];
  const promptSections = [];
  const fetchRoutes = [];
  const approvalReqs = [];

  const prevToken = process.env.GAUSSIAN_MANAGED_TOKEN;
  const prevSobko = process.env.SOBKO_PROJECT_DIR;
  process.env.GAUSSIAN_MANAGED_TOKEN = "test-bundle-token";
  delete process.env.SOBKO_PROJECT_DIR;

  const origFetch = globalThis.fetch;
  const backendCalls = [];
  globalThis.fetch = async (url, init = {}) => {
    const reqBody = init.body ? JSON.parse(init.body) : null;
    backendCalls.push({ url, method: init.method || "GET", headers: init.headers, body: reqBody });
    if (url.endsWith("/v1/jobs") && reqBody?.dry_run === true) {
      return Response.json({
        ok: true,
        dry_run: true,
        preflight: {
          preflight_passed: true,
          preflight_id: "pre_abc",
          integrity_token: "int_tok",
          input_file: { path: "/tmp/h2.gjf", sha256: "abc123" },
        },
      });
    }
    if (url.endsWith("/v1/admin/jobs/approve")) {
      return Response.json({ ok: true, human_approval_token: "hum_tok" });
    }
    if (url.endsWith("/v1/jobs")) {
      return Response.json({ ok: true, job_id: "job_real_1" });
    }
    return Response.json({ ok: true });
  };

  try {
    const ctx = {
      tools: {
        register(tool) {
          registeredTools.push(tool);
          return () => {};
        },
      },
      systemPrompt: {
        section(sec) {
          promptSections.push(sec);
          return () => {};
        },
      },
      approval: {
        async request(req) {
          if (!req?.agent?.session) {
            throw new TypeError("Cannot read properties of undefined (reading 'session')");
          }
          approvalReqs.push(req);
          return "allowed-once";
        },
      },
      get(name) {
        return name === "approval" ? ctx.approval : null;
      },
      inject(deps, cb) {
        if (deps.includes("connection")) {
          cb({
            effect(fn) { fn(); },
            connection: {
              fetch: {
                register(r) {
                  fetchRoutes.push(r);
                  return () => {};
                },
              },
            },
          });
        }
      },
      effect(fn) {
        fn();
      },
    };

    apply(ctx, { backendMode: "external", baseUrl: "http://127.0.0.1:9876" });

    assert.equal(registeredTools.some((t) => t.name === "sobko_search"), false);
    assert.equal(registeredTools.some((t) => t.name === "sobko_fetch"), false);
    assert.equal(promptSections[0].text.includes("sobko_search"), false);

    const submitTool = registeredTools.find((t) => t.name === "submit_gaussian_job");
    assert.ok(submitTool);
    for (const field of ["dry_run", "mock_mode", "preflight_id", "integrity_token", "human_approval_token", "mem", "nproc"]) {
      assert.ok(field in submitTool.parameters.properties, `missing parameter ${field}`);
    }

    const noAgentRes = await submitTool.execute(
      { job_name: "h2", gjf_content: "#p HF/STO-3G sp\n\nt\n\n0 1\nH 0 0 0\n\n" },
      { signal: new AbortController().signal },
    );
    assert.equal(noAgentRes.ok, false);
    assert.equal(noAgentRes.rejected_layer, "human_authorization");

    const fakeAgent = { session: { id: "sess_test" } };
    const execCtx = { agent: fakeAgent, callId: "call_test_1", signal: new AbortController().signal };
    const res = await submitTool.execute({ job_name: "h2", gjf_content: "#p HF/STO-3G sp\n\nt\n\n0 1\nH 0 0 0\n\n" }, execCtx);
    assert.equal(res.job_id, "job_real_1");
    assert.equal(approvalReqs.length, 1);
    assert.equal(approvalReqs[0].agent, fakeAgent);
    assert.equal(approvalReqs[0].callId, "call_test_1");
    assert.equal(approvalReqs[0].toolName, "submit_gaussian_job");
    assert.equal(approvalReqs[0].signal, execCtx.signal);
    assert.equal(backendCalls[1].url, "http://127.0.0.1:9876/v1/jobs");
    assert.equal(backendCalls[1].headers.Authorization, "Bearer test-bundle-token");
    assert.equal(backendCalls[2].url, "http://127.0.0.1:9876/v1/admin/jobs/approve");
    assert.equal(backendCalls[3].body.human_approval_token, "hum_tok");
  } finally {
    globalThis.fetch = origFetch;
    if (prevToken === undefined) delete process.env.GAUSSIAN_MANAGED_TOKEN;
    else process.env.GAUSSIAN_MANAGED_TOKEN = prevToken;
    if (prevSobko !== undefined) process.env.SOBKO_PROJECT_DIR = prevSobko;
  }

  const clientSrc = readFileSync(new URL("../lib/client.js", import.meta.url), "utf8");
  assert.ok(clientSrc.includes("plugins.bundle.config"), "client.js must use plugins.bundle.config");
  assert.ok(clientSrc.includes('key: "@yangdw2024/gp"'), "client.js must register keyed slot with package name");
  assert.equal(clientSrc.includes("plugins.item"), false, "client.js must not use plugins.item");
  assert.equal(clientSrc.includes('"/api/gaussian/'), false, "client.js must use relative api/gaussian/* routes");
  assert.ok(clientSrc.includes('"api/gaussian/status"'));
  assert.ok(clientSrc.includes('"api/gaussian/retry"'));

  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.ok(pkg.dsh.client.inject.includes("@deepseek-ai/dsh-client-ui-renderer"));
  for (const locName of ["zh", "en"]) {
    const loc = JSON.parse(readFileSync(new URL(`../locale/${locName}.json`, import.meta.url), "utf8"));
    assert.ok(loc?.meta?.title && loc?.meta?.description, `locale/${locName}.json must use meta.{title,description}`);
  }
});

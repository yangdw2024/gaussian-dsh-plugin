// src/index.js
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve as resolvePath, join, isAbsolute, relative, sep } from "node:path";
import { tmpdir as osTmpdir, homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
var SERVICE_NAME = "gaussian-dsh-backend";
var SERVICE_VERSION = "0.9.0";
function resolvePackageRoot() {
  try {
    const here = fileURLToPath(new URL(".", import.meta.url));
    if (existsSync(join(here, "backend", "app.py"))) return here;
    const parent = resolvePath(here, "..");
    if (existsSync(join(parent, "backend", "app.py"))) return parent;
    return parent;
  } catch {
    return process.cwd();
  }
}
function findPythonExecutable() {
  const explicit = process.env.GAUSSIAN_PYTHON_EXE || process.env.GAUSSIAN_PYTHON;
  if (explicit && existsSync(explicit)) return explicit;
  const isWin = process.platform === "win32";
  const envRoots = [process.env.VIRTUAL_ENV, process.env.CONDA_PREFIX].filter(Boolean);
  for (const root of envRoots) {
    const cands = isWin ? [join(root, "Scripts", "python.exe"), join(root, "python.exe")] : [join(root, "bin", "python3"), join(root, "bin", "python")];
    for (const c of cands) {
      if (existsSync(c)) return c;
    }
  }
  const names = isWin ? ["python.exe", "python3.exe"] : ["python3", "python"];
  const pathDirs = (process.env.PATH || "").split(isWin ? ";" : ":").filter(Boolean);
  for (const dir of pathDirs) {
    for (const name2 of names) {
      const cand = join(dir, name2);
      if (existsSync(cand)) return cand;
    }
  }
  return null;
}
function packagedExecutable() {
  try {
    const target = `${process.platform}-${process.arch}`;
    const runtimeRoot = fileURLToPath(new URL("../runtimes/", import.meta.url));
    const directory = join(runtimeRoot, target);
    const manifestPath = join(directory, "runtime.json");
    if (!existsSync(manifestPath)) return null;
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8").replace(/^\uFEFF/, ""));
    if (!manifest || manifest.target !== target || manifest.version !== SERVICE_VERSION) return null;
    const safePath = (name2) => {
      if (isAbsolute(name2)) throw new Error("runtime manifest \u542B\u7EDD\u5BF9\u8DEF\u5F84");
      const p = resolvePath(directory, name2);
      const rel = relative(directory, p);
      if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
        throw new Error("runtime \u6587\u4EF6\u8D8A\u51FA\u63D2\u4EF6\u76EE\u5F55");
      }
      return p;
    };
    const entry = (manifest.files ?? []).find((e) => e && e.path === manifest.executable);
    if (!entry) return null;
    const exe = safePath(manifest.executable);
    if (!existsSync(exe)) return null;
    const digest = createHash("sha256").update(readFileSync(exe)).digest("hex");
    if (digest !== entry.sha256) return null;
    return exe;
  } catch {
    return null;
  }
}
var GaussianClient = class {
  /**
   * @param {string|((signal?: AbortSignal) => Promise<string>|string)} baseUrlResolver
   *        固定 URL，或异步解析器（managed 模式等后端就绪后返回 baseUrl）
   */
  constructor(baseUrlResolver, timeoutMs = 3e4, maxResponseBytes = 1048576, tokenResolver = null) {
    this.resolveBaseUrl = typeof baseUrlResolver === "function" ? baseUrlResolver : async () => String(baseUrlResolver ?? "http://127.0.0.1:8765");
    this.timeoutMs = timeoutMs;
    this.maxResponseBytes = maxResponseBytes;
    this.resolveToken = typeof tokenResolver === "function" ? tokenResolver : () => null;
  }
  async workflow(method, path, body, signal) {
    const baseUrl = (await this.resolveBaseUrl(signal)).replace(/\/$/, "");
    const url = `${baseUrl}${path}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    if (signal) signal.addEventListener("abort", () => controller.abort());
    try {
      const headers = { "Content-Type": "application/json" };
      const token = await this.resolveToken();
      if (token) headers.Authorization = `Bearer ${token}`;
      const init = {
        method,
        headers,
        signal: controller.signal
      };
      if (body !== void 0 && body !== null) {
        init.body = JSON.stringify(body);
      }
      const response = await fetch(url, init);
      const text = await response.text();
      if (text.length > this.maxResponseBytes) {
        throw new Error(`Gaussian backend response too large: ${text.length} bytes`);
      }
      let data;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = { raw: text };
      }
      if (!response.ok) {
        const detail = data?.detail || data?.error || `HTTP ${response.status}`;
        throw new Error(`Gaussian backend ${method} ${path} failed: ${JSON.stringify(detail)}`);
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }
  get(path, signal) {
    return this.workflow("GET", path, void 0, signal);
  }
  post(path, body, signal) {
    return this.workflow("POST", path, body, signal);
  }
};
var BackendManager = class {
  constructor(config) {
    this.config = config;
    this.owned = false;
    this.baseUrl = config.baseUrl;
    this.managedToken = null;
    this.handle = null;
    this.state = "idle";
    this.error = null;
    this.startAttempt = null;
    this.disposed = false;
  }
  async probe(baseUrl, signal) {
    try {
      const resp = await fetch(`${baseUrl.replace(/\/$/, "")}/v1/health`, {
        signal: AbortSignal.any([signal ?? new AbortController().signal, AbortSignal.timeout(3e3)])
      });
      if (!resp.ok) return null;
      const body = await resp.json();
      if (body && body.ok === true && body.service === SERVICE_NAME) return body;
      return null;
    } catch {
      return null;
    }
  }
  /** 返回可用 baseUrl；external 模式直接返回配置 URL。 */
  async getBaseUrl(signal) {
    if (this.disposed) throw new Error("\u63D2\u4EF6\u5DF2\u5378\u8F7D\uFF0C\u540E\u7AEF\u751F\u547D\u5468\u671F\u7EC8\u6B62");
    if (this.config.backendMode === "external") return this.config.baseUrl;
    if (this.state === "ready" && this.baseUrl) return this.baseUrl;
    if (this.startAttempt) await this.startAttempt;
    if (this.disposed) throw new Error("\u7B49\u5F85\u542F\u52A8\u671F\u95F4\u63D2\u4EF6\u5DF2\u5378\u8F7D");
    if (this.state === "ready" && this.baseUrl) return this.baseUrl;
    const existing = await this.probe(this.config.baseUrl, signal);
    if (existing) {
      this.state = "ready";
      if (!this.handle) this.owned = false;
      return this.config.baseUrl;
    }
    throw new Error(
      `Gaussian \u540E\u7AEF\u4E0D\u53EF\u7528\uFF08${this.state}\uFF09\uFF1A${this.error || "\u540E\u7AEF\u672A\u542F\u52A8"}\u3002managed \u6A21\u5F0F\u5C06\u4F18\u5148\u4F7F\u7528 GAUSSIAN_BACKEND_EXE \u6216\u672C\u5730 Python 3.10+ (python -m backend.app)\uFF1B\u4E5F\u53EF\u4F7F\u7528 external \u6A21\u5F0F\u624B\u52A8\u542F\u52A8\u540E\u7AEF\u3002`
    );
  }
  getAuthToken() {
    return this.managedToken || process.env.GAUSSIAN_MANAGED_TOKEN || process.env.GAUSSIAN_ADMIN_TOKEN || null;
  }
  /**
   * R15: 供 host `/api/gaussian/status` 同源路由返回的状态快照。
   * renderer 不再直连后端端口；host 把自己掌握的 state/owned/error/baseUrl 与
   * ready 时拉到的后端 /v1/status 摘要一并回给状态卡。快照拉取失败不阻塞 host 状态上报。
   */
  async _fetchStatus(baseUrl) {
    try {
      const headers = {};
      const token = this.getAuthToken();
      if (token) headers.Authorization = `Bearer ${token}`;
      const resp = await fetch(`${baseUrl.replace(/\/$/, "")}/v1/status`, {
        headers,
        signal: AbortSignal.timeout(3e3)
      });
      if (!resp.ok) return null;
      return await resp.json();
    } catch {
      return null;
    }
  }
  async snapshot() {
    const baseUrl = this.baseUrl || this.config.baseUrl;
    let backend = null;
    if (this.state === "ready") {
      backend = await this._fetchStatus(baseUrl);
    }
    return {
      state: this.state,
      version: SERVICE_VERSION,
      mode: this.config.backendMode,
      owned: this.owned,
      ready: this.state === "ready",
      baseUrl,
      dataDir: this.config.dataDir || join(homedir(), ".gaussian-dsh"),
      error: this.error,
      backend
    };
  }
  /** 启动（幂等）。subprocessService 来自 ctx.inject(["subprocess"])。 */
  start(subprocessService) {
    if (this.disposed) return Promise.resolve();
    if (this.startAttempt) return this.startAttempt;
    this.startAttempt = this._launch(subprocessService).finally(() => {
      this.startAttempt = null;
    });
    return this.startAttempt;
  }
  async _launch(subprocessService) {
    if (this.disposed) return;
    if (this.config.backendMode === "external") {
      this.state = "external";
      return;
    }
    const existing = await this.probe(this.config.baseUrl);
    if (existing) {
      if (this.disposed) return;
      this.state = "ready";
      this.baseUrl = this.config.baseUrl;
      if (!this.handle) this.owned = false;
      return;
    }
    if (!subprocessService || typeof subprocessService.spawn !== "function") {
      this.state = "failed";
      this.error = "DSH \u672A\u63D0\u4F9B subprocess \u670D\u52A1\uFF0C\u65E0\u6CD5 managed spawn";
      return;
    }
    const pkgRoot = resolvePackageRoot();
    const exe = this._resolveExecutable();
    const pyExe = exe ? null : findPythonExecutable();
    const hasPythonBackend = Boolean(pyExe && existsSync(join(pkgRoot, "backend", "app.py")));
    if (!exe && !hasPythonBackend) {
      this.state = "failed";
      this.error = "\u672A\u627E\u5230 GAUSSIAN_BACKEND_EXE \u6216\u53EF\u7528\u7684 Python 3.10+ (backend.app)\uFF1B\u8BF7\u5B89\u88C5 Python \u540E\u7AEF\u4F9D\u8D56\u6216\u4F7F\u7528 external \u6A21\u5F0F";
      return;
    }
    let handle;
    try {
      this.state = "starting";
      this.managedToken = this._randomToken();
      const cwd = exe ? this._resolveCwd() : pkgRoot;
      const argv = exe ? [exe] : [pyExe, "-m", "backend.app"];
      const env = {
        GAUSSIAN_MANAGED_TOKEN: this.managedToken,
        GAUSSIAN_BACKEND_PORT: String(this._port())
      };
      if (this.config.dataDir) env.GAUSSIAN_DATA_DIR = String(this.config.dataDir);
      if (this.config.sobkoProjectDir) env.SOBKO_PROJECT_DIR = String(this.config.sobkoProjectDir);
      if (!exe) {
        env.PYTHONPATH = pkgRoot;
        env.PYTHONIOENCODING = "utf-8";
        env.PYTHONUTF8 = "1";
      }
      const spawnSpec = {
        argv,
        env,
        // N1/M12: DSH SubprocessOutputMode 只支持 pipe/inherit/有界 collect，不支持 "ignore"。
        // 我们用 health 轮询判定就绪，不读 ready record；stdout/stderr 用 inherit 直接挂到
        // 宿主输出（由 DSH 自身消费），避免未消费管道缓冲满反堵后端日志，也满足枚举契约。
        stdio: { stdin: "ignore", stdout: "inherit", stderr: "inherit" },
        cwd,
        graceMs: 2e3
      };
      handle = subprocessService.spawn(spawnSpec);
      this.owned = true;
      this.handle = handle;
      await this._waitReady(handle);
      if (this.disposed) {
        await this._controlledStop(handle);
        return;
      }
      this.baseUrl = this.config.baseUrl;
      this.state = "ready";
    } catch (err) {
      this.state = "failed";
      this.error = String(err?.message ?? err);
      await this._controlledStop(handle);
    }
  }
  _port() {
    try {
      return new URL(this.config.baseUrl).port || 8765;
    } catch {
      return 8765;
    }
  }
  _randomToken() {
    if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
    return `managed-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
  }
  _resolveExecutable() {
    if (this.config.backendExe && existsSync(this.config.backendExe)) {
      return this.config.backendExe;
    }
    return packagedExecutable();
  }
  /** B4: 返回真实存在、可写的绝对工作目录；所有候选失败时兜底系统临时目录，始终是字符串。 */
  _resolveCwd() {
    const candidates = [];
    if (this.config.dataDir) candidates.push(resolvePath(this.config.dataDir));
    const exe = this._resolveExecutable();
    if (exe) candidates.push(dirname(resolvePath(exe)));
    for (const c of candidates) {
      try {
        if (!existsSync(c)) mkdirSync(c, { recursive: true });
        return c;
      } catch {
      }
    }
    try {
      return osTmpdir();
    } catch {
      return process.cwd();
    }
  }
  /**
   * B3: done 是 Promise<SubprocessOutcome>，对象本身恒为 truthy，绝不能写成 `if(handle.done)`。
   * 这里订阅 done 的 resolve/reject，配合 health 轮询用 Promise.race 协调退出与就绪。
   */
  async _waitReady(handle) {
    const timeoutMs = this.config.startupTimeoutMs ?? 3e4;
    const deadline = Date.now() + timeoutMs;
    let delay = 500;
    const exited = new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (!settled) {
          settled = true;
          resolve(true);
        }
      };
      handle.done?.then(finish, finish) ?? finish();
    });
    while (Date.now() < deadline) {
      if (this.disposed) throw new Error("\u542F\u52A8\u7B49\u5F85\u671F\u95F4\u63D2\u4EF6\u5DF2\u5378\u8F7D");
      const body = await this.probe(this.config.baseUrl);
      if (body) return;
      const becameExited = await Promise.race([
        exited,
        new Promise((r) => setTimeout(() => r(false), delay))
      ]);
      if (becameExited) throw new Error("\u540E\u7AEF\u8FDB\u7A0B\u5728\u5C31\u7EEA\u524D\u9000\u51FA\uFF0C\u8BF7\u67E5\u770B\u540E\u7AEF\u65E5\u5FD7");
      delay = Math.min(delay * 1.5, 3e3);
    }
    throw new Error(`\u540E\u7AEF\u542F\u52A8\u8D85\u65F6\uFF08${timeoutMs}ms\uFF09`);
  }
  /**
   * B2/N7: 受控关闭一个自己 spawn 的 backend 句柄。
   * 优先 POST /v1/admin/shutdown（后端只关 FastAPI/Sobko，保留正在运行的 Gaussian，
   * 交由下次 reconcile 接管）；只有受控失败/超时才对【backend 句柄本身】兜底 terminate，
   * 绝不调用进程树 kill。注意：CREATE_NEW_PROCESS_GROUP 不等于脱离 Windows Job Object，
   * 因此本插件不把"标志位"当作隔离保证，隔离主要依靠受控 shutdown 的语义，而非强杀。
   *
   * waitForExit 返回 boolean：必须 === true 才算真退出，false/抛错都要走兜底。
   */
  /**
   * R6/B2: 受控关闭自己 spawn 的 backend 句柄，返回是否【确认退出】。
   * - 不局限 ready：只要有 baseUrl 就先 probe 探活，在线才发 /v1/admin/shutdown
   *   （后端只关 FastAPI/Sobko，保留正在运行的 Gaussian，交 reconcile 接管）；
   * - waitForExit 必须 ===true 才算退出；受控失败才 terminate 兜底；
   * - R6: 最终仍未确认退出时【保留 handle 引用】并置 orphan，绝不无条件丢弃，
   *   避免进程失去管理引用（尤其不能保证 Job Object 隔离时）。
   */
  async _shutdownHandle(handle) {
    if (!handle) return true;
    let exited = false;
    if (this.baseUrl) {
      const alive = await this.probe(this.baseUrl).catch(() => null);
      if (alive) {
        try {
          await fetch(`${this.baseUrl}/v1/admin/shutdown`, {
            method: "POST",
            headers: { Authorization: `Bearer ${this.managedToken || ""}` },
            signal: AbortSignal.timeout(3e3)
          }).catch(() => {
          });
        } catch {
        }
        try {
          exited = await handle.waitForExit?.(
            AbortSignal.timeout(this.config.shutdownTimeoutMs ?? 5e3)
          ) === true;
        } catch {
          exited = false;
        }
      }
    }
    if (!exited) {
      try {
        handle.terminate?.();
      } catch {
      }
      try {
        exited = await handle.waitForExit?.(AbortSignal.timeout(2e3)) === true;
      } catch {
        exited = false;
      }
    }
    if (exited) {
      if (this.handle === handle) this.handle = null;
    } else {
      this.state = "orphan";
    }
    return exited;
  }
  /** N7: 受控停止（启动失败/超时路径也调用），真正清理已 spawn 的句柄。 */
  async _controlledStop(handle) {
    const exited = await this._shutdownHandle(handle ?? this.handle);
    if (exited && this.owned) this.owned = false;
  }
  /** disposer：只关闭 owned（自己 spawn）的后端；reuse 不动；Gaussian 子进程始终保留。 */
  async dispose() {
    this.disposed = true;
    try {
      if (this.startAttempt) await this.startAttempt.catch(() => {
      });
    } catch {
    }
    const handle = this.handle;
    let exited = true;
    if (this.owned && handle) {
      exited = await this._shutdownHandle(handle);
      if (exited) this.owned = false;
    }
    if (exited) {
      this.handle = null;
      this.state = "stopped";
    }
  }
};
function defaultRenderJson(_args, value) {
  return [{ type: "text", text: JSON.stringify(value) }];
}
function compileValueNode(def) {
  if (!def || typeof def !== "object" || Array.isArray(def)) return {};
  const node = {};
  if (def.type !== void 0) node.type = def.type;
  if (typeof def.description === "string") node.description = def.description;
  if (Object.hasOwn(def, "default")) node.default = def.default;
  if (Array.isArray(def.enum)) node.enum = def.enum;
  if (def.type === "array" && def.items && typeof def.items === "object") {
    node.items = compileValueNode(def.items);
  }
  return node;
}
function compileParameterSchema(spec) {
  const properties = {};
  const required = [];
  if (spec && typeof spec === "object" && !Array.isArray(spec)) {
    for (const [key, def] of Object.entries(spec)) {
      if (!def || typeof def !== "object" || Array.isArray(def)) continue;
      properties[key] = compileValueNode(def);
      if (def.required === true) required.push(key);
    }
  }
  const schema = { type: "object", properties };
  if (required.length > 0) schema.required = required;
  return schema;
}
function compileOutputSchema(spec) {
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) return {};
  if (spec.type === "json") {
    const node = {};
    if (typeof spec.description === "string") node.description = spec.description;
    return node;
  }
  return compileValueNode(spec);
}
function defineTool(options) {
  if (!options.name) throw new Error("defineTool: name is required");
  if (!options.description) throw new Error(`defineTool(${options.name}): description is required`);
  if (typeof options.execute !== "function") throw new Error(`defineTool(${options.name}): execute must be a function`);
  const timeoutMs = options.timeoutMs ?? 3e4;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error(`defineTool(${options.name}): timeoutMs must be a positive finite number`);
  }
  const userOutput = options.output ?? {};
  const parameters = compileParameterSchema(options.parameters);
  const output = {
    schema: compileOutputSchema(userOutput.schema),
    render: typeof userOutput.render === "function" ? userOutput.render : defaultRenderJson,
    ...typeof userOutput.presentationMeta === "function" ? { presentationMeta: userOutput.presentationMeta } : {}
  };
  return {
    name: options.name,
    description: options.description,
    parameters,
    output,
    timeoutMs,
    execute: options.execute
  };
}
function buildGuidance(sobkoConfigured) {
  const sobkoBullet = sobkoConfigured ? "\n- \u65B9\u6CD5/\u57FA\u7EC4\u63A8\u8350\u524D\u7528 sobko_search \u67E5\u601D\u60F3\u5BB6\u516C\u793E/Multiwfn \u77E5\u8BC6\u5E93\u8BC1\u636E" : "";
  const sobkoTools = sobkoConfigured ? "\nsobko_search, sobko_fetch, " : "\n";
  const diagnoseNote = sobkoConfigured ? "\u8BCA\u65AD\uFF0C\u7ED3\u5408\u5185\u7F6E\u9519\u8BEF\u5E93\u548C Sobko \u89E3\u51B3\u65B9\u6848" : "\u8BCA\u65AD\uFF0C\u7ED3\u5408\u5185\u7F6E\u9519\u8BEF\u5E93";
  return `## Gaussian \u8BA1\u7B97\u52A9\u624B\uFF08gaussian-dsh \u63D2\u4EF6\uFF09

\u672C\u63D2\u4EF6\u8F85\u52A9 Gaussian 16 \u8BA1\u7B97\uFF0C\u540E\u7AEF\u9ED8\u8BA4\u8FD0\u884C\u5728\u672C\u673A http://127.0.0.1:8765\uFF08\u5177\u4F53\u7AEF\u53E3\u4E0E\u8DEF\u5F84\u53EF\u901A\u8FC7\u73AF\u5883\u53D8\u91CF\u6216\u63D2\u4EF6\u914D\u7F6E\u8986\u76D6\uFF09\u3002

### \u5DE5\u4F5C\u6D41
1. **\u73AF\u5883\u68C0\u67E5**\uFF1A\u9996\u6B21\u64CD\u4F5C\u5148\u8C03\u7528 \`gaussian_status\`\uFF0C\u83B7\u53D6\u5F53\u524D\u673A\u5668\u5B9E\u9645\u7684 \`work_dir\`\u3001\`data_dir\`\u3001\`gaussian_exe\`\u3001\`default_mem\` \u4E0E \`default_nproc\`\u3002
2. **\u751F\u6210\u8F93\u5165**\uFF1A\u7528 \`generate_gaussian_input\` \u6216 \`generate_gaussian_input_from_smiles\` \u751F\u6210 \`.gjf\`\uFF08\u81EA\u52A8\u5199\u5165\u53D7\u63A7 \`work_dir\`\uFF09\u3002
3. **\u63D0\u4EA4\u4EFB\u52A1**\uFF1A\u5148\u7528 \`submit_gaussian_job(dry_run=true)\` \u9884\u68C0\uFF0C\u6216\u76F4\u63A5\u8C03\u7528 \`submit_gaussian_job\` \u89E6\u53D1\u9884\u68C0\u4E0E\u5BBF\u4E3B\u4EBA\u5DE5\u5BA1\u6279\u95ED\u73AF\u540E\u63D0\u4EA4\uFF08\u4E0E\u8C03\u5EA6\u5668\u5171\u4EAB\u8DE8\u8FDB\u7A0B\u4E32\u884C\u9501\uFF0C\u7981\u6B62\u5E76\u884C\u91CD\u8BA1\u7B97\uFF09\u3002
4. **\u76D1\u63A7\u72B6\u6001**\uFF1A\u7528 \`get_gaussian_job\` \u67E5\u770B\u8FDB\u5EA6\uFF08\u5F53\u524D\u4F18\u5316\u6B65\u3001\u6700\u65B0\u80FD\u91CF\u3001log \u5C3E\u90E8\uFF09\u3002
5. **\u89E3\u6790\u7ED3\u679C**\uFF1A\u4EFB\u52A1\u5B8C\u6210\u540E\u7528 \`parse_gaussian_output\` \u63D0\u53D6\u80FD\u91CF\u3001HOMO-LUMO\u3001\u5076\u6781\u77E9\u3001\u6536\u655B\u72B6\u6001\u7B49\u3002

### \u786C\u4EF6\u4E0E\u6267\u884C\u7EA6\u675F
- \u9ED8\u8BA4\u5185\u5B58\u4E0E\u6838\u6570\u4EE5 \`gaussian_status\` \u8FD4\u56DE\u4E3A\u51C6\uFF08\u73AF\u5883\u53D8\u91CF \`GAUSSIAN_DEFAULT_MEM\` / \`GAUSSIAN_DEFAULT_NPROC\` \u53EF\u8C03\uFF09\u3002
- Gaussian \u53EF\u6267\u884C\u6587\u4EF6\u4E0E\u5DE5\u4F5C\u76EE\u5F55\u53EF\u901A\u8FC7 \`GAUSSIAN_EXE\`\u3001\`FORMCHK_EXE\`\u3001\`GAUSSIAN_WORK_DIR\` \u8986\u76D6\u3002
- \u4E25\u7981\u5E76\u884C\u591A\u4EFB\u52A1\uFF0C\u91CD\u8BA1\u7B97\uFF08Gaussian / Multiwfn / VMD / RDKit\uFF09\u5168\u5C40\u4E32\u884C\u3002

### \u91CD\u8981\u63D0\u9192
- \u5927\u4F53\u7CFB\uFF08>100\u539F\u5B50\uFF09\u4E0D\u8981\u7528 opt=calcfc\uFF0C\u4F1A\u5185\u5B58\u7206\u70B8
- \u7EAF opt \u65E0 freq \u4E0D\u80FD\u786E\u8BA4\u662F\u6781\u5C0F\u70B9\uFF0C\u9700\u8865 freq \u9A8C\u8BC1\u865A\u9891${sobkoBullet}
- \u57FA\u7EC4\u7528 get_basis_set \u4ECE BSE \u5B98\u65B9\u5E93\u83B7\u53D6\uFF08\u652F\u6301 Gaussian94 \u683C\u5F0F\uFF09
- \u62A5\u9519\u7528 diagnose_gaussian_error ${diagnoseNote}

### \u5DE5\u5177\u5217\u8868
gaussian_status, generate_gaussian_input, generate_gaussian_input_from_smiles,
parse_gaussian_output, submit_gaussian_job, get_gaussian_job, list_gaussian_jobs,
stop_gaussian_job, search_basis_sets, get_basis_set, search_gaussian_keywords,${sobkoTools}diagnose_gaussian_error,
postprocess_capabilities, create_postprocess_task, get_postprocess_task, list_postprocess_tasks,
extract_structure_from_file
`;
}
function isApprovalGranted(res) {
  if (res === true) return true;
  const d = typeof res === "string" ? res : res?.decision;
  return d === "allowed-once" || d === "allowed-always" || d === "allow" || d === "approved";
}
function buildTools(client, opts = {}) {
  const { ctx = null, manager = null, sobkoConfigured = false } = opts;
  const tools = [];
  tools.push(defineTool({
    name: "gaussian_status",
    description: "\u68C0\u67E5 Gaussian \u63D2\u4EF6\u540E\u7AEF\u670D\u52A1\u72B6\u6001\uFF1AGaussian \u53EF\u6267\u884C\u6587\u4EF6\u662F\u5426\u5B58\u5728\u3001Sobko \u77E5\u8BC6\u5E93\u914D\u7F6E\u3001\u5DE5\u4F5C\u76EE\u5F55\u3001\u9ED8\u8BA4\u5185\u5B58/\u6838\u6570\u3001\u662F\u5426\u6709\u4EFB\u52A1\u5728\u8FD0\u884C\u3002",
    parameters: {},
    execute: (_args, exec) => client.get("/v1/status", exec.signal)
  }));
  tools.push(defineTool({
    name: "generate_gaussian_input",
    description: "\u751F\u6210 Gaussian .gjf \u8F93\u5165\u6587\u4EF6\u5E76\u5199\u5165\u5DE5\u4F5C\u76EE\u5F55\u3002\u9700\u63D0\u4F9B\u5206\u5B50\u5750\u6807\uFF08[[\u5143\u7D20,x,y,z],...]\uFF09\u3001\u7535\u8377\u3001\u81EA\u65CB\u3001\u65B9\u6CD5/\u6CDB\u51FD\u3001\u57FA\u7EC4\u3001\u4EFB\u52A1\u7C7B\u578B\uFF08sp/opt/freq/opt+freq/td/irc/scan\uFF09\u3002\u540E\u7AEF\u81EA\u52A8\u6821\u9A8C\u65B9\u6CD5\u57FA\u7EC4\u7EC4\u5408\uFF0C\u8FD4\u56DE\u5185\u5BB9\u3001\u6587\u4EF6\u540D\u3001\u4FDD\u5B58\u8DEF\u5F84\u548C\u8B66\u544A\u3002\u5927\u4F53\u7CFB\u4E0D\u8981\u52A0 calcfc\u3002",
    parameters: {
      job_name: { type: "string", description: "\u4EFB\u52A1\u540D\uFF08\u7528\u4E8E\u6587\u4EF6\u540D\uFF09", default: "gaussian_job" },
      job_type: { type: "string", description: "\u4EFB\u52A1\u7C7B\u578B\uFF1Asp, opt, freq, opt+freq, td, irc, scan", default: "opt" },
      method: { type: "string", description: "\u65B9\u6CD5/\u6CDB\u51FD\uFF0C\u5982 B3LYP, wB97XD, M062X, PBE0, CAM-B3LYP, HF, MP2", default: "B3LYP" },
      basis: { type: "string", description: "\u57FA\u7EC4\uFF0C\u5982 6-31G(d,p), 6-311+G(d,p), def2-SVP, def2-TZVP, cc-pVDZ", default: "6-31G(d,p)" },
      charge: { type: "integer", description: "\u5206\u5B50\u7535\u8377", default: 0 },
      multiplicity: { type: "integer", description: "\u81EA\u65CB\u591A\u91CD\u5EA6\uFF08\u95ED\u58F3\u5C42=1\uFF0C\u4E8C\u91CD\u6001=2\uFF09", default: 1 },
      atoms: { type: "array", description: "\u539F\u5B50\u5750\u6807 [[\u5143\u7D20\u7B26\u53F7, x, y, z], ...]", items: { type: "array" } },
      extra_keywords: { type: "array", description: "\u989D\u5916\u5173\u952E\u8BCD\uFF0C\u5982 ['scf=tight','empiricaldispersion=gd3bj','int=ultrafine']", items: { type: "string" } },
      mem: { type: "string", description: "\u5185\u5B58\uFF0C\u9ED8\u8BA4\u7531\u540E\u7AEF\u914D\u7F6E\uFF08\u5982 12GB\uFF09\uFF0C\u8BF7\u52FF\u8D85\u8FC7\u5BBF\u4E3B\u673A\u53EF\u7528\u7269\u7406\u5185\u5B58" },
      nproc: { type: "integer", description: "\u6838\u6570\uFF0C\u9ED8\u8BA4\u7531\u540E\u7AEF\u914D\u7F6E\uFF08\u5982 8\uFF09" }
    },
    execute: (args, exec) => client.post("/v1/gaussian-inputs", args, exec.signal)
  }));
  tools.push(defineTool({
    name: "parse_gaussian_output",
    description: "\u89E3\u6790 Gaussian .log/.out \u8F93\u51FA\u6587\u4EF6\uFF0C\u63D0\u53D6\uFF1A\u6B63\u5E38\u7ED3\u675F\u6807\u5FD7\u3001\u9519\u8BEF\u4FE1\u606F\u3001\u65B9\u6CD5\u57FA\u7EC4\u3001\u7535\u8377\u81EA\u65CB\u3001\u539F\u5B50\u6570/\u57FA\u51FD\u6570\u6570\u3001\u6700\u7EC8\u80FD\u91CF\u3001\u4F18\u5316\u6536\u655B\uFF08\u9A7B\u70B9/\u529B/\u4F4D\u79FB\uFF09\u3001HOMO-LUMO \u80FD\u7EA7\u548C gap\u3001\u5076\u6781\u77E9\u3001\u9891\u7387\u4E0E\u865A\u9891\u3001\u70ED\u529B\u5B66\u91CF\u3001CPU/\u5899\u949F\u65F6\u95F4\u3002\u4F20 file_path \u6216 content\u3002",
    parameters: {
      file_path: { type: "string", description: "\u65E5\u5FD7\u6587\u4EF6\u7EDD\u5BF9\u8DEF\u5F84\uFF08\u4F18\u5148\uFF09" },
      content: { type: "string", description: "\u65E5\u5FD7\u6587\u672C\u5185\u5BB9\uFF08\u82E5\u4E0D\u4F20 file_path\uFF09" },
      filename: { type: "string", description: "\u6587\u4EF6\u540D\uFF08\u7528\u4E8E\u663E\u793A\uFF09" }
    },
    execute: (args, exec) => client.post("/v1/gaussian-outputs/parse", args, exec.signal)
  }));
  tools.push(defineTool({
    name: "submit_gaussian_job",
    description: "\u63D0\u4EA4 Gaussian \u8BA1\u7B97\u4EFB\u52A1\uFF08\u8DE8\u8FDB\u7A0B\u4E32\u884C\u9501 + \u4E09\u5C42\u6267\u884C\u6388\u6743\u8FB9\u754C\uFF09\u3002\u4F20\u5165 gjf_content\uFF0C\u652F\u6301 dry_run \u9884\u68C0\u3001mock_mode \u6A21\u62DF\u9A8C\u8BC1\uFF1B\u771F\u5B9E\u8BA1\u7B97\u652F\u6301\u81EA\u52A8\u9884\u68C0\u5E76\u8BF7\u6C42 DSH \u4EBA\u5DE5\u5BA1\u6279\u95ED\u73AF\uFF0C\u6216\u4F20\u5165\u9884\u68C0\u83B7\u5F97\u7684 integrity_token / preflight_id / human_approval_token\u3002",
    parameters: {
      job_name: { type: "string", description: "\u4EFB\u52A1\u540D", default: "gaussian_job" },
      gjf_content: { type: "string", description: "\u5B8C\u6574\u7684 .gjf \u6587\u4EF6\u5185\u5BB9\uFF08\u6765\u81EA generate_gaussian_input \u7684 content \u5B57\u6BB5\uFF09", required: true },
      mem: { type: "string", description: "\u663E\u5F0F\u7533\u8BF7\u5185\u5B58\u4E0A\u9650\uFF08\u5982 12GB\uFF09\uFF0C\u987B\u4E0E\u5BA1\u6279\u53C2\u6570\u4E00\u81F4" },
      nproc: { type: "integer", description: "\u663E\u5F0F\u7533\u8BF7 CPU \u6838\u6570\uFF08\u5982 8\uFF09\uFF0C\u987B\u4E0E\u5BA1\u6279\u53C2\u6570\u4E00\u81F4" },
      dry_run: { type: "boolean", description: "\u4EC5\u8FD0\u884C\u65E0\u526F\u4F5C\u7528\u9884\u68C0\u5E76\u7B7E\u53D1 preflight_id \u4E0E integrity_token", default: false },
      mock_mode: { type: "boolean", description: "\u662F\u5426\u8FD0\u884C\u65E0 g16.exe \u7684\u6A21\u62DF\u6267\u884C\u8DEF\u5F84", default: false },
      fail_scf: { type: "boolean", description: "mock_mode \u4E0B\u6A21\u62DF SCF \u6536\u655B\u5931\u8D25\uFF08\u4EC5\u6D4B\u8BD5\u7528\uFF09", default: false },
      mock_duration: { type: "number", description: "mock_mode \u6A21\u62DF\u8017\u65F6\uFF08\u79D2\uFF09", default: 0.5 },
      preflight_id: { type: "string", description: "\u9884\u68C0\u9636\u6BB5\u8FD4\u56DE\u7684 preflight_id" },
      integrity_token: { type: "string", description: "\u7B2C\u4E00\u5C42\u6587\u4EF6\u5B8C\u6574\u6027\u4EE4\u724C\uFF08\u6765\u81EA preflight\uFF09" },
      human_approval_token: { type: "string", description: "\u7B2C\u4E8C\u5C42\u5355\u6B21\u4EBA\u5DE5\u6388\u6743\u4EE4\u724C\uFF08\u6765\u81EA gp approve \u6216 /v1/admin/jobs/approve\uFF09" }
    },
    execute: async (args, exec) => {
      if (args.dry_run === true || args.mock_mode === true || args.human_approval_token) {
        return client.post("/v1/jobs", args, exec.signal);
      }
      let pre = null;
      if (args.preflight_id && args.integrity_token) {
        pre = {
          preflight_id: args.preflight_id,
          integrity_token: args.integrity_token,
          input_file: null
        };
      } else {
        const dryResp = await client.post("/v1/jobs", { ...args, dry_run: true }, exec.signal);
        if (!dryResp?.ok || !dryResp?.preflight?.preflight_passed) {
          return { ok: false, stage: "preflight", ...dryResp };
        }
        pre = dryResp.preflight;
      }
      const approvalSvc = ctx?.get?.("approval");
      if (typeof approvalSvc?.request !== "function") {
        return {
          ok: false,
          rejected_layer: "human_authorization",
          error: "DSH approval service unavailable and no human_approval_token provided; pass dry_run=true or approve via `gp approve`.",
          preflight: pre
        };
      }
      if (!exec?.agent || !exec.agent.session) {
        return {
          ok: false,
          rejected_layer: "human_authorization",
          error: "DSH tool execution context missing exec.agent; pass dry_run=true, mock_mode=true, or approve out-of-band via `gp approve`.",
          preflight: pre
        };
      }
      const decision = await approvalSvc.request({
        agent: exec.agent,
        toolName: "submit_gaussian_job",
        ...exec.callId !== void 0 ? { callId: exec.callId } : {},
        reason: `Execute real Gaussian 16 job '${args.job_name || "gaussian_job"}' (${args.mem || "default mem"}, nproc=${args.nproc ?? "default"}, preflight=${pre.preflight_id}, sha256=${pre.input_file?.sha256 ?? "n/a"})`,
        ...exec.signal ? { signal: exec.signal } : {}
      });
      if (!isApprovalGranted(decision)) {
        return {
          ok: false,
          rejected_layer: "human_authorization",
          error: "Human operator denied Gaussian calculation approval.",
          preflight: pre
        };
      }
      const adminToken = manager?.getAuthToken?.() || process.env.GAUSSIAN_MANAGED_TOKEN || process.env.GAUSSIAN_ADMIN_TOKEN || null;
      if (!adminToken || !pre.input_file?.path) {
        return {
          ok: false,
          rejected_layer: "human_authorization",
          error: "Host approval requires managed/admin Bearer token and preflight input_file path; approve via `gp approve`.",
          preflight: pre
        };
      }
      const approved = await client.post(
        "/v1/admin/jobs/approve",
        {
          gjf_path: pre.input_file.path,
          preflight_id: pre.preflight_id,
          expected_sha256: pre.input_file.sha256,
          job_name: args.job_name || "gaussian_job",
          mem: args.mem ?? null,
          nproc: args.nproc ?? null,
          approved_by: "dsh-host-approval",
          save_receipt: false
        },
        exec.signal
      );
      return client.post(
        "/v1/jobs",
        {
          ...args,
          preflight_id: pre.preflight_id,
          integrity_token: pre.integrity_token,
          human_approval_token: approved.human_approval_token
        },
        exec.signal
      );
    },
    timeoutMs: 12e4
  }));
  tools.push(defineTool({
    name: "get_gaussian_job",
    description: "\u83B7\u53D6\u5355\u4E2A Gaussian \u4EFB\u52A1\u7684\u5B9E\u65F6\u72B6\u6001\uFF1A\u72B6\u6001\uFF08pending/running/completed/failed/stopped\uFF09\u3001\u5F53\u524D\u4F18\u5316\u6B65\u6570\u3001\u6700\u65B0\u80FD\u91CF\u3001log \u5C3E\u90E8\u3001PID\u3001\u8F93\u5165\u8F93\u51FA\u8DEF\u5F84\u3002\u7528\u4E8E\u8F6E\u8BE2\u76D1\u63A7\u4EFB\u52A1\u8FDB\u5EA6\u3002",
    parameters: {
      job_id: { type: "string", description: "\u4EFB\u52A1 ID\uFF08\u6765\u81EA submit_gaussian_job\uFF09", required: true },
      log_tail_lines: { type: "integer", description: "\u8FD4\u56DE log \u5C3E\u90E8\u884C\u6570", default: 30 }
    },
    execute: (args, exec) => client.get(`/v1/jobs/${encodeURIComponent(args.job_id)}?log_tail_lines=${args.log_tail_lines ?? 30}`, exec.signal)
  }));
  tools.push(defineTool({
    name: "list_gaussian_jobs",
    description: "\u5217\u51FA\u6240\u6709 Gaussian \u5386\u53F2\u4EFB\u52A1\uFF08\u6309\u65F6\u95F4\u5012\u5E8F\uFF09\uFF0C\u8FD4\u56DE job_id\u3001\u540D\u79F0\u3001\u72B6\u6001\u3001\u65F6\u95F4\u7B49\u3002\u7528\u4E8E\u91CD\u65B0\u6253\u5F00\u4E4B\u524D\u7684\u5DE5\u4F5C\u3002",
    parameters: {
      limit: { type: "integer", description: "\u8FD4\u56DE\u6570\u91CF", default: 50 }
    },
    execute: (args, exec) => client.get(`/v1/jobs?limit=${args.limit ?? 50}`, exec.signal)
  }));
  tools.push(defineTool({
    name: "stop_gaussian_job",
    description: "\u505C\u6B62\u6B63\u5728\u8FD0\u884C\u7684 Gaussian \u4EFB\u52A1\uFF08\u7EC8\u6B62\u8FDB\u7A0B\u6811\uFF0C\u5305\u62EC l101.exe \u7B49\u5B50\u8FDB\u7A0B\uFF09\u3002\u4EC5\u5BF9 running \u72B6\u6001\u4EFB\u52A1\u6709\u6548\u3002",
    parameters: {
      job_id: { type: "string", description: "\u4EFB\u52A1 ID", required: true }
    },
    execute: (args, exec) => client.post(`/v1/jobs/${encodeURIComponent(args.job_id)}/stop`, {}, exec.signal)
  }));
  tools.push(defineTool({
    name: "search_basis_sets",
    description: "\u641C\u7D22 Basis Set Exchange (BSE) \u5B98\u65B9\u57FA\u7EC4\u5E93\u3002\u6309\u540D\u79F0/\u63CF\u8FF0/\u65CF\u6A21\u7CCA\u5339\u914D\uFF0C\u8FD4\u56DE\u57FA\u7EC4\u540D\u3001\u663E\u793A\u540D\u3001\u65CF\u3001\u652F\u6301\u5143\u7D20\u3001\u6700\u65B0\u7248\u672C\u3002BSE \u662F\u57FA\u7EC4\u6807\u51C6\u6765\u6E90\uFF08basissetexchange.org\uFF09\u3002",
    parameters: {
      query: { type: "string", description: "\u641C\u7D22\u5173\u952E\u8BCD\uFF0C\u5982 def2, cc-pv, 6-31, lanl2", required: true },
      limit: { type: "integer", description: "\u8FD4\u56DE\u6570\u91CF", default: 20 }
    },
    execute: (args, exec) => client.get(`/v1/basis-sets?query=${encodeURIComponent(args.query)}&limit=${args.limit ?? 20}`, exec.signal)
  }));
  tools.push(defineTool({
    name: "get_basis_set",
    description: "\u4ECE BSE \u5B98\u65B9\u5E93\u83B7\u53D6\u6307\u5B9A\u57FA\u7EC4\u7684\u5B8C\u6574\u5185\u5BB9\uFF08\u9ED8\u8BA4 Gaussian94 \u683C\u5F0F\uFF0C\u53EF\u76F4\u63A5\u5D4C\u5165 .gjf \u7684 gen \u6BB5\uFF09\u3002\u9700\u63D0\u4F9B\u57FA\u7EC4\u540D\uFF08\u7528 search_basis_sets \u786E\u8BA4\u51C6\u786E\u540D\u79F0\uFF09\u548C\u539F\u5B50\u5E8F\u6570\u5217\u8868\u3002\u8FD4\u56DE content \u5B57\u6BB5\u4E3A\u57FA\u7EC4\u6587\u672C\u3002",
    parameters: {
      name: { type: "string", description: "\u57FA\u7EC4\u540D\uFF08BSE \u6807\u51C6\u540D\uFF0C\u5982 def2-svp, cc-pvdz, 6-31g_st_\uFF09", required: true },
      elements: { type: "string", description: "\u539F\u5B50\u5E8F\u6570\u9017\u53F7\u5206\u9694\uFF0C\u5982 6,7,8,16", default: "1,6,7,8" },
      format: { type: "string", description: "\u8F93\u51FA\u683C\u5F0F\uFF1Agaussian94, gaussian, nwchem, orca, psi4, qchem", default: "gaussian94" }
    },
    execute: (args, exec) => client.get(`/v1/basis-sets/${encodeURIComponent(args.name)}?elements=${encodeURIComponent(args.elements)}&fmt=${args.format ?? "gaussian94"}`, exec.signal)
  }));
  tools.push(defineTool({
    name: "search_gaussian_keywords",
    description: "\u641C\u7D22 Gaussian \u5173\u952E\u8BCD\u53C2\u8003\u5E93\uFF08\u57FA\u4E8E gaussian.com \u5B98\u65B9\u6587\u6863\u6574\u7406\uFF09\u3002\u8986\u76D6\uFF1A\u4EFB\u52A1\u7C7B\u578B\u3001\u65B9\u6CD5\u6CDB\u51FD\u3001SCF \u63A7\u5236\u3001\u8272\u6563\u6821\u6B63\u3001\u79EF\u5206\u683C\u70B9\u3001\u6EB6\u5242\u6A21\u578B\u3001\u5E03\u5C45\u5206\u6790\u3001\u5E38\u89C1\u9519\u8BEF\u4E0E\u89E3\u51B3\u65B9\u6848\u3002\u8FD4\u56DE\u5173\u952E\u8BCD\u3001\u8BF4\u660E\u3001\u7528\u6CD5\u3001\u6CE8\u610F\u4E8B\u9879\u3002",
    parameters: {
      query: { type: "string", description: "\u641C\u7D22\u5173\u952E\u8BCD\uFF0C\u5982 scf, opt, freq, \u8272\u6563, \u6EB6\u5242, \u6536\u655B\u5931\u8D25", required: true }
    },
    execute: (args, exec) => client.get(`/v1/keywords?query=${encodeURIComponent(args.query)}`, exec.signal)
  }));
  if (sobkoConfigured) {
    tools.push(defineTool({
      name: "sobko_search",
      description: "\u68C0\u7D22 Sobko \u8BA1\u7B97\u5316\u5B66\u77E5\u8BC6\u5E93\uFF08\u601D\u60F3\u5BB6\u516C\u793E\u5B66\u672F\u5E16 + Multiwfn \u7528\u6237\u624B\u518C + OPV \u8BBA\u6587\uFF09\u3002\u8FD4\u56DE\u53EF\u8FFD\u6EAF\u8BC1\u636E\u7247\u6BB5\uFF08source_id\u3001chunk_id\u3001\u6587\u672C\u3001\u6743\u5A01\u7B49\u7EA7\uFF09\u3002\u7528\u4E8E\u65B9\u6CD5\u9009\u62E9\u3001\u9519\u8BEF\u89E3\u51B3\u65B9\u6848\u3001Multiwfn \u540E\u5904\u7406\u7B49\u7684\u6587\u732E\u8BC1\u636E\u652F\u6301\u3002",
      parameters: {
        query: { type: "string", description: "\u68C0\u7D22\u95EE\u9898\uFF0C\u5982 'B3LYP \u4F18\u5316 \u6536\u655B\u5931\u8D25 \u89E3\u51B3'\u3001'Multiwfn \u9759\u7535\u52BF \u5206\u6790'\u3001'OSC \u7ED9\u4F53 \u6CDB\u51FD \u9009\u62E9'", required: true },
        top_k: { type: "integer", description: "\u8FD4\u56DE\u7ED3\u679C\u6570", default: 8 },
        software: { type: "array", description: "\u6309\u8F6F\u4EF6\u8FC7\u6EE4\uFF0C\u5982 ['Gaussian','Multiwfn','ORCA']", items: { type: "string" } },
        authority_at_least: { type: "string", description: "\u6700\u4F4E\u6743\u5A01\u7B49\u7EA7\uFF1AA\uFF08\u624B\u518C\uFF09\u6216 B\uFF08\u5E16\u5B50/\u8BBA\u6587\uFF09" }
      },
      execute: (args, exec) => client.post("/v1/sobko/search", args, exec.signal),
      timeoutMs: 2e5
    }));
    tools.push(defineTool({
      name: "sobko_fetch",
      description: "\u5C55\u5F00 Sobko \u77E5\u8BC6\u5E93\u4E2D\u67D0\u4E2A source/chunk \u7684\u5B8C\u6574\u4E0A\u4E0B\u6587\uFF08\u542B\u76F8\u90BB chunk\uFF09\u3002\u7528\u4E8E sobko_search \u8FD4\u56DE\u7247\u6BB5\u540E\u83B7\u53D6\u5B8C\u6574\u5185\u5BB9\u3002",
      parameters: {
        chunk_id: { type: "string", description: "chunk ID\uFF08\u6765\u81EA sobko_search\uFF09" },
        source_id: { type: "string", description: "source ID\uFF08\u6765\u81EA sobko_search\uFF09" },
        expand_prev_next: { type: "integer", description: "\u5C55\u5F00\u524D\u540E\u5404\u51E0\u4E2A chunk", default: 1 }
      },
      execute: (args, exec) => client.post("/v1/sobko/fetch", args, exec.signal)
    }));
  }
  tools.push(defineTool({
    name: "diagnose_gaussian_error",
    description: "\u8BCA\u65AD Gaussian \u8BA1\u7B97\u9519\u8BEF\uFF1A\u5339\u914D\u5185\u7F6E\u9519\u8BEF\u5E93\uFF08SCF\u6536\u655B\u5931\u8D25\u3001\u5185\u5B58\u4E0D\u8DB3\u3001\u4F18\u5316\u5931\u8D25\u3001\u57FA\u7EC4\u9519\u8BEF\u7B49\uFF09\u5E76\u5728\u914D\u7F6E\u4E86 Sobko \u65F6\u68C0\u7D22\u89E3\u51B3\u65B9\u6848\u3002\u4F20\u5165\u9519\u8BEF\u6587\u672C\uFF08\u4ECE log \u4E2D\u63D0\u53D6\u7684 Error termination \u884C\u6216\u62A5\u9519\u5173\u952E\u8BCD\uFF09\u3002",
    parameters: {
      error_text: { type: "string", description: "\u9519\u8BEF\u6587\u672C\uFF0C\u5982 'Convergence failure'\u3001'Out-of-memory'\u3001'Error termination in l101.exe'", required: true }
    },
    execute: (args, exec) => client.post("/v1/diagnose", args, exec.signal),
    timeoutMs: 2e5
  }));
  tools.push(defineTool({
    name: "generate_gaussian_input_from_smiles",
    description: "\u4ECE SMILES \u5B57\u7B26\u4E32\u81EA\u52A8\u751F\u6210 Gaussian .gjf \u8F93\u5165\u6587\u4EF6\u3002\u540E\u7AEF\u7528 RDKit ETKDGv3 \u751F\u6210 24 \u4E2A\u6784\u8C61\uFF0CMMFF94s \u4F18\u5316\u540E\u9009\u80FD\u91CF\u6700\u4F4E\u6784\u8C61\uFF0C\u81EA\u52A8\u63A8\u65AD\u7535\u8377\u548C\u81EA\u65CB\u591A\u91CD\u5EA6\u3002\u9002\u5408\u6709\u673A\u5C0F\u5206\u5B50\u5FEB\u901F\u8D77\u6B65\u3002\u6CE8\u610F\uFF1A\u76D0/\u591A\u7247\u6BB5\u4F53\u7CFB\u9ED8\u8BA4\u62D2\u7EDD\uFF0C\u8FC7\u6E21\u91D1\u5C5E/\u591A\u81EA\u7531\u57FA\u9700\u663E\u5F0F\u6307\u5B9A multiplicity\u3002",
    parameters: {
      smiles: { type: "string", description: "SMILES \u5B57\u7B26\u4E32\uFF0C\u5982 CCO\uFF08\u4E59\u9187\uFF09\u3001c1ccccc1\uFF08\u82EF\uFF09\u3001[NH4+]\uFF08\u94F5\u6839\uFF09", required: true },
      num_conformers: { type: "integer", description: "\u751F\u6210\u6784\u8C61\u6570\uFF08\u9ED8\u8BA4 24\uFF0C\u8303\u56F4 1-64\uFF09", default: 24 },
      multiplicity: { type: "integer", description: "\u81EA\u65CB\u591A\u91CD\u5EA6\uFF08\u4E0D\u586B\u5219\u81EA\u52A8\u63A8\u65AD\uFF1A\u95ED\u58F3\u5C42=1\uFF0C\u5355\u81EA\u7531\u57FA=2\uFF09", default: null },
      allow_disconnected: { type: "boolean", description: "\u662F\u5426\u5141\u8BB8\u591A\u7247\u6BB5\u4F53\u7CFB\uFF08\u76D0/\u5171\u6676\u7B49\uFF0C\u9ED8\u8BA4 false\uFF09", default: false }
    },
    execute: (args, exec) => client.post("/v1/gaussian-inputs/from-smiles", args, exec.signal),
    timeoutMs: 6e4
  }));
  tools.push(defineTool({
    name: "postprocess_capabilities",
    description: "\u68C0\u6D4B\u540E\u5904\u7406\u73AF\u5883\uFF1Aformchk\u3001Multiwfn\u3001VMD \u53EF\u6267\u884C\u6587\u4EF6\u662F\u5426\u5B58\u5728\u53CA Multiwfn \u7248\u672C\u3001\u7F51\u683C\u70B9\u4E0A\u9650\u3002\u53D1\u8D77\u8F68\u9053/ESP/RDG/MO\u80FD\u7EA7\u56FE\u4EFB\u52A1\u524D\u5148\u8C03\u7528\u3002",
    parameters: {},
    execute: (_args, exec) => client.get("/v1/postprocess/capabilities", exec.signal)
  }));
  tools.push(defineTool({
    name: "create_postprocess_task",
    description: "\u521B\u5EFA\u540E\u5904\u7406\u4EFB\u52A1\u3002kind=orbitals(\u8F68\u9053\u7B49\u503C\u9762), esp(\u9759\u7535\u52BF\u8868\u9762), rdg(NCI\u5F31\u76F8\u4E92\u4F5C\u7528), mo_levels(MO\u80FD\u7EA7\u56FESVG)\u3002\u8F93\u5165\u6E90\u4E09\u9009\u4E00\uFF1Ajob_id(\u5DF2\u6709Gaussian\u4EFB\u52A1\u7684chk)\u3001chk_path\u3001fchk_path\u3002\u540E\u7AEF\u5F02\u6B65\u8C03\u5EA6 Multiwfn \u751F\u6210 cube \u5E76\u7ECF\u7F51\u683C\u4E0A\u9650\u6838\u9A8C\u540E\u7531 VMD \u6E32\u67D3 PNG\uFF08mo_levels \u76F4\u63A5\u4EA7\u51FA SVG\uFF09\uFF0C\u8BF7\u7528 get_postprocess_task \u8F6E\u8BE2\u5B8C\u6210\u72B6\u6001\u4E0E\u4EA7\u7269\u3002",
    parameters: {
      kind: { type: "string", description: "\u4EFB\u52A1\u7C7B\u578B\uFF1Aorbitals / esp / rdg / mo_levels", required: true },
      job_id: { type: "string", description: "\u5DF2\u6709 Gaussian \u4EFB\u52A1 ID\uFF08\u4ECE\u5176 chk \u540E\u5904\u7406\uFF09" },
      chk_path: { type: "string", description: "\u76F4\u63A5\u6307\u5B9A chk \u6587\u4EF6\u8DEF\u5F84\uFF08\u81EA\u52A8 formchk\uFF09" },
      fchk_path: { type: "string", description: "\u76F4\u63A5\u6307\u5B9A fchk \u6587\u4EF6\u8DEF\u5F84" },
      orbitals: { type: "array", description: "\u8F68\u9053\u7F16\u53F7\u5217\u8868\uFF08orbitals \u7528\uFF09\uFF0C\u5982 [87,88]", items: { type: "integer" } },
      orbital_labels: { type: "array", description: "\u8F68\u9053\u6807\u7B7E HOMO/LUMO\uFF08\u81EA\u52A8\u89E3\u6790\u4E3A\u7F16\u53F7\uFF09", items: { type: "string" } },
      grid: { type: "string", description: "\u7F51\u683C\u7CBE\u5EA6 coarse/medium/fine", default: "medium" },
      orbital_isovalue: { type: "number", description: "\u8F68\u9053\u7B49\u503C\u9762", default: 0.02 },
      density_isovalue: { type: "number", description: "\u7535\u5B50\u5BC6\u5EA6\u7B49\u503C\u9762", default: 1e-3 },
      render: { type: "boolean", description: "\u662F\u5426\u7528 VMD \u6E32\u67D3\u56FE\u7247", default: true }
    },
    execute: (args, exec) => client.post("/v1/postprocess/tasks", args, exec.signal),
    timeoutMs: 12e4
  }));
  tools.push(defineTool({
    name: "get_postprocess_task",
    description: "\u6309 task_id \u67E5\u8BE2\u540E\u5904\u7406\u4EFB\u52A1\u72B6\u6001\uFF08pending/running/running_multiwfn/rendering_vmd/completed/failed\uFF09\u3001\u9519\u8BEF\u4FE1\u606F\u4E0E\u5DF2\u751F\u6210\u4EA7\u7269\u8DEF\u5F84\u3002",
    parameters: {
      task_id: { type: "string", description: "\u540E\u5904\u7406\u4EFB\u52A1 ID", required: true }
    },
    execute: (args, exec) => client.get(`/v1/postprocess/tasks/${encodeURIComponent(args.task_id)}`, exec.signal)
  }));
  tools.push(defineTool({
    name: "list_postprocess_tasks",
    description: "\u5217\u51FA\u6700\u8FD1\u7684\u540E\u5904\u7406\u4EFB\u52A1\u53CA\u5176\u72B6\u6001\u3002",
    parameters: {
      limit: { type: "integer", description: "\u8FD4\u56DE\u6761\u6570", default: 50 }
    },
    execute: (args, exec) => client.get(`/v1/postprocess/tasks?limit=${args.limit ?? 50}`, exec.signal)
  }));
  tools.push(defineTool({
    name: "extract_structure_from_file",
    description: "\u4ECE\u7ED3\u6784\u6587\u4EF6\u6216\u8BA1\u7B97\u6587\u4EF6\u8BC6\u522B\u5206\u5B50\u5E76\u8FD4\u56DE SMILES\u3002\u652F\u6301 .mol/.sdf/.mol2/.pdb/.xyz/.cdxml\uFF08OpenBabel \u76F4\u8BFB\uFF0C\u81EA\u52A8\u5224\u952E\uFF09\u3001.gjf\uFF08Cartesian \u5750\u6807\uFF09\u3001.out/.log\uFF08\u53D6\u6700\u540E\u4E00\u5E27\u4F18\u5316\u5750\u6807\uFF09\u3002\u62FF\u5230 SMILES \u540E\u53EF\u76F4\u63A5\u63A5 generate_gaussian_input_from_smiles \u5F00\u7B97\u3002\u6CE8\u610F\uFF1A.cdx \u4E8C\u8FDB\u5236\u4E0D\u652F\u6301\uFF0C\u8BF7\u5728 ChemDraw \u91CC\u53E6\u5B58\u4E3A cdxml \u6216 mol\u3002",
    parameters: {
      file_path: { type: "string", description: "\u7ED3\u6784/\u8BA1\u7B97\u6587\u4EF6\u7684\u7EDD\u5BF9\u8DEF\u5F84", required: true }
    },
    execute: (args, exec) => client.post("/v1/structure/extract", args, exec.signal)
  }));
  return tools;
}
function registerTools(ctx, config, resolveBaseUrl, manager = null) {
  const sobkoConfigured = Boolean(config?.sobkoProjectDir || process.env.SOBKO_PROJECT_DIR);
  const client = new GaussianClient(
    resolveBaseUrl || (async () => config?.baseUrl || "http://127.0.0.1:8765"),
    config?.requestTimeoutMs ?? 3e4,
    config?.maxResponseBytes ?? 1048576,
    () => manager?.getAuthToken?.() || process.env.GAUSSIAN_MANAGED_TOKEN || process.env.GAUSSIAN_ADMIN_TOKEN || null
  );
  const disposers = [];
  for (const tool of buildTools(client, { ctx, manager, sobkoConfigured })) {
    disposers.push(ctx.tools.register(tool));
  }
  ctx.effect(() => ctx.systemPrompt.section({
    name: "gaussian:guidance",
    order: 85,
    text: buildGuidance(sobkoConfigured)
  }));
  return () => {
    for (const d of disposers) d();
  };
}
var name = "gaussian-dsh";
var inject = ["tools", "systemPrompt"];
function apply(ctx, userConfig = {}) {
  const cfg = userConfig && typeof userConfig === "object" ? userConfig : {};
  const config = {
    backendMode: cfg.backendMode ?? process.env.GAUSSIAN_BACKEND_MODE ?? "managed",
    baseUrl: cfg.baseUrl ?? process.env.GAUSSIAN_BACKEND_URL ?? "http://127.0.0.1:8765",
    requestTimeoutMs: Number(cfg.requestTimeoutMs ?? 3e4),
    maxResponseBytes: Number(cfg.maxResponseBytes ?? 1048576),
    startupTimeoutMs: Number(cfg.startupTimeoutMs ?? process.env.GAUSSIAN_STARTUP_TIMEOUT_MS ?? 3e4),
    shutdownTimeoutMs: Number(cfg.shutdownTimeoutMs ?? process.env.GAUSSIAN_SHUTDOWN_TIMEOUT_MS ?? 5e3),
    backendExe: cfg.backendExe || process.env.GAUSSIAN_BACKEND_EXE || null,
    dataDir: cfg.dataDir || process.env.GAUSSIAN_DATA_DIR || null,
    sobkoProjectDir: cfg.sobkoProjectDir || process.env.SOBKO_PROJECT_DIR || null
  };
  const manager = new BackendManager(config);
  ctx.effect(() => registerTools(ctx, config, (signal) => manager.getBaseUrl(signal), manager));
  let subprocessService = null;
  if (config.backendMode !== "external") {
    ctx.inject(["subprocess"], (child) => {
      child.effect(() => {
        subprocessService = child.subprocess;
        void manager.start(subprocessService);
        return async () => {
          await manager.dispose();
        };
      });
    });
  }
  ctx.inject(["connection"], (child) => {
    child.effect(() => {
      const disposeStatus = child.connection.fetch.register({
        path: "/api/gaussian/status",
        methods: ["GET"],
        requestBody: "buffered",
        fetch: async () => Response.json(await manager.snapshot())
      });
      let disposeRetry = () => {
      };
      if (config.backendMode !== "external") {
        disposeRetry = child.connection.fetch.register({
          path: "/api/gaussian/retry",
          methods: ["POST"],
          requestBody: "buffered",
          fetch: async () => {
            if (subprocessService) await manager.start(subprocessService);
            return Response.json(await manager.snapshot());
          }
        });
      }
      return async () => {
        await disposeRetry();
        await disposeStatus();
      };
    });
  });
}
var index_default = { name, inject, apply };
export {
  apply,
  index_default as default,
  inject,
  name
};

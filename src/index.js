/**
 * Gaussian DSH Plugin — Cordis 前端插件
 *
 * 基于 AIFS 插件架构（@aifs/dsh-plugin-aifs）开发，辅助 Gaussian 计算：
 * 输入生成、输出解析、任务管理、BSE 基组获取、Sobko 知识库检索、关键词参考、错误诊断。
 *
 * 后端：Python FastAPI（默认 http://127.0.0.1:8765）
 */

// 插件运行于 DSH 的 Node 主进程，可用 node 内置（打包时标记 external）。
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve as resolvePath, join, isAbsolute, relative, sep } from "node:path";
import { tmpdir as osTmpdir, homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

// ============ 后端 HTTP 客户端 ============

const SERVICE_NAME = "gaussian-dsh-backend";
const SERVICE_VERSION = "0.9.2";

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
    const cands = isWin
      ? [join(root, "Scripts", "python.exe"), join(root, "python.exe")]
      : [join(root, "bin", "python3"), join(root, "bin", "python")];
    for (const c of cands) {
      if (existsSync(c)) return c;
    }
  }

  const names = isWin ? ["python.exe", "python3.exe"] : ["python3", "python"];
  const pathDirs = (process.env.PATH || "").split(isWin ? ";" : ":").filter(Boolean);
  for (const dir of pathDirs) {
    for (const name of names) {
      const cand = join(dir, name);
      if (existsSync(cand)) return cand;
    }
  }
  return null;
}

/**
 * R15: 包内 runtime 自定位 exe（对齐 aifs 官方架构）。
 * 不依赖 GAUSSIAN_BACKEND_EXE 环境变量：DSH host 进程环境块若没继承到该变量，
 * 仍可按插件包内 runtimes/<platform>-<arch>/runtime.json 找到后端 exe。
 * 校验 version/target 与 executable 自身 sha256；任一不符或文件缺失返回 null（由调用方兜底）。
 */
function packagedExecutable() {
  try {
    const target = `${process.platform}-${process.arch}`;
    const runtimeRoot = fileURLToPath(new URL("../runtimes/", import.meta.url));
    const directory = join(runtimeRoot, target);
    const manifestPath = join(directory, "runtime.json");
    if (!existsSync(manifestPath)) return null;
    // runtime.json 可能由 PowerShell 写出带 UTF-8 BOM；Node 默认 utf8 不去 BOM，
    // JSON.parse 会在首字符 BOM 处抛错，这里先剥掉 BOM 再解析。
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8").replace(/^\uFEFF/, ""));
    if (!manifest || manifest.target !== target || manifest.version !== SERVICE_VERSION) return null;
    const safePath = (name) => {
      if (isAbsolute(name)) throw new Error("runtime manifest 含绝对路径");
      const p = resolvePath(directory, name);
      const rel = relative(directory, p);
      if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
        throw new Error("runtime 文件越出插件目录");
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

class GaussianClient {
  /**
   * @param {string|((signal?: AbortSignal) => Promise<string>|string)} baseUrlResolver
   *        固定 URL，或异步解析器（managed 模式等后端就绪后返回 baseUrl）
   */
  constructor(baseUrlResolver, timeoutMs = 30000, maxResponseBytes = 1048576, tokenResolver = null) {
    this.resolveBaseUrl = typeof baseUrlResolver === "function"
      ? baseUrlResolver
      : async () => String(baseUrlResolver ?? "http://127.0.0.1:8765");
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
        signal: controller.signal,
      };
      if (body !== undefined && body !== null) {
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

  get(path, signal) { return this.workflow("GET", path, undefined, signal); }
  post(path, body, signal) { return this.workflow("POST", path, body, signal); }
}

// ============ Managed 后端生命周期 ============

/**
 * 后端管理器：probe 已有服务 → reuse；managed 模式按需 spawn；
 * disposer 只关闭自己启动（owned）的进程，绝不杀 reuse 进程和正在运行的 Gaussian 子进程。
 */
class BackendManager {
  constructor(config) {
    this.config = config;
    this.owned = false;
    this.baseUrl = config.baseUrl;
    this.managedToken = null;
    this.handle = null;
    this.state = "idle";   // idle / external / reused / starting / ready / failed / stopped
    this.error = null;
    this.startAttempt = null;
    this.disposed = false; // M11: 卸载终态标志，取消进行中的启动
  }

  async probe(baseUrl, signal) {
    try {
      const resp = await fetch(`${baseUrl.replace(/\/$/, "")}/v1/health`, {
        signal: AbortSignal.any([signal ?? new AbortController().signal, AbortSignal.timeout(3000)]),
      });
      if (!resp.ok) return null;
      const body = await resp.json();
      // 只认自己的 service 名，避免把端口上的其他进程误当后端
      if (body && body.ok === true && body.service === SERVICE_NAME) return body;
      return null;
    } catch {
      return null;
    }
  }

  /** 返回可用 baseUrl；external 模式直接返回配置 URL。 */
  async getBaseUrl(signal) {
    if (this.disposed) throw new Error("插件已卸载，后端生命周期终止");
    if (this.config.backendMode === "external") return this.config.baseUrl;
    if (this.state === "ready" && this.baseUrl) return this.baseUrl;
    if (this.startAttempt) await this.startAttempt;
    if (this.disposed) throw new Error("等待启动期间插件已卸载");
    if (this.state === "ready" && this.baseUrl) return this.baseUrl;
    // 启动未就绪：再探一次（可能用户手动起了后端），失败则抛清晰错误
    const existing = await this.probe(this.config.baseUrl, signal);
    if (existing) {
      this.state = "ready";
      // R6: 已持有自己 spawn 的 handle（含 orphan 未确认退出）时保持所有权，
      // 不能把自己启动的服务降级成 reuse，否则 dispose 会停止管理它。
      if (!this.handle) this.owned = false;
      return this.config.baseUrl;
    }
    throw new Error(
      `Gaussian 后端不可用（${this.state}）：${this.error || "后端未启动"}。` +
      `managed 模式将优先使用 GAUSSIAN_BACKEND_EXE 或本地 Python 3.10+ (` +
      `python -m backend.app)；也可使用 external 模式手动启动后端。`
    );
  }

  getAuthToken() {
    return (
      this.managedToken ||
      process.env.GAUSSIAN_MANAGED_TOKEN ||
      process.env.GAUSSIAN_ADMIN_TOKEN ||
      null
    );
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
        signal: AbortSignal.timeout(3000),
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
      backend,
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
    // M11: 进入启动前先检查卸载标志，避免卸载后又把 owned 置真
    if (this.disposed) return;
    if (this.config.backendMode === "external") {
      this.state = "external";
      return;
    }
    // 已有健康服务 → reuse，owned=false（不关闭别人的进程）。
    // R6: 仅当本插件没有持有自己的 handle 时才算外部 reuse；已有 own/orphan handle
    // 时保持所有权，不把自己启动的进程错认成外部服务。
    const existing = await this.probe(this.config.baseUrl);
    if (existing) {
      if (this.disposed) return;
      this.state = "ready";
      this.baseUrl = this.config.baseUrl;
      if (!this.handle) this.owned = false;
      return;
    }
    // 没有 subprocess 能力或没有 exe：降级为 failed，不崩溃、不杀端口占用
    if (!subprocessService || typeof subprocessService.spawn !== "function") {
      this.state = "failed";
      this.error = "DSH 未提供 subprocess 服务，无法 managed spawn";
      return;
    }
    const pkgRoot = resolvePackageRoot();
    const exe = this._resolveExecutable();
    const pyExe = exe ? null : findPythonExecutable();
    const hasPythonBackend = Boolean(pyExe && existsSync(join(pkgRoot, "backend", "app.py")));
    if (!exe && !hasPythonBackend) {
      this.state = "failed";
      this.error = "未找到 GAUSSIAN_BACKEND_EXE 或可用的 Python 3.10+ (backend.app)；请安装 Python 后端依赖或使用 external 模式";
      return;
    }
    let handle;
    try {
      this.state = "starting";
      this.managedToken = this._randomToken();
      // B4: cwd 是 DSH SpawnSpec 的必需字符串字段，必须始终给一个真实存在的绝对目录，
      // 拿不到候选时兜底系统临时目录，绝不能省略或传 undefined。
      const cwd = exe ? this._resolveCwd() : pkgRoot;
      const argv = exe ? [exe] : [pyExe, "-m", "backend.app"];
      const env = {
        GAUSSIAN_MANAGED_TOKEN: this.managedToken,
        GAUSSIAN_BACKEND_PORT: String(this._port()),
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
        graceMs: 2000,
      };
      handle = subprocessService.spawn(spawnSpec);
      // N7: 一旦 spawn 成功即登记为受管进程（owned），不等 ready——这样启动中/超时/卸载
      // 都能被 dispose 回收，不留已 spawn 但无人管理的 backend。ready 只改状态不改所有权。
      this.owned = true;
      this.handle = handle;
      await this._waitReady(handle);
      if (this.disposed) {
        // M11/N7: 等待就绪期间插件已卸载 → 立即受控清理该进程，不把它留给系统。
        // R6: 复用 _controlledStop，确认退出后同步清 owned，避免 owned=true/handle=null。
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
    try { return new URL(this.config.baseUrl).port || 8765; } catch { return 8765; }
  }

  _randomToken() {
    if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
    return `managed-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
  }

  _resolveExecutable() {
    // R15: 优先环境变量；环境变量缺失/失效时回退包内 runtime.json 自定位，
    // 避免 host 进程环境块未继承 GAUSSIAN_BACKEND_EXE 导致 managed 直接判失败。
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
      } catch { /* 该候选不可用，试下一个 */ }
    }
    // 兜底：系统临时目录必然存在、可写，保证 cwd 永远是合法字符串。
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
    const timeoutMs = this.config.startupTimeoutMs ?? 30000;
    const deadline = Date.now() + timeoutMs;
    let delay = 500;
    // 一次性退出信号：done Promise settle 即说明子进程已离开运行态
    const exited = new Promise((resolve) => {
      let settled = false;
      const finish = () => { if (!settled) { settled = true; resolve(true); } };
      handle.done?.then(finish, finish) ?? finish();
    });
    while (Date.now() < deadline) {
      if (this.disposed) throw new Error("启动等待期间插件已卸载");
      const body = await this.probe(this.config.baseUrl);
      if (body) return;
      // 每轮在“退出信号”和“下一次轮询间隔”之间 race，进程提前退出立即报错而非空等到超时
      const becameExited = await Promise.race([
        exited,
        new Promise((r) => setTimeout(() => r(false), delay)),
      ]);
      if (becameExited) throw new Error("后端进程在就绪前退出，请查看后端日志");
      delay = Math.min(delay * 1.5, 3000);
    }
    throw new Error(`后端启动超时（${timeoutMs}ms）`);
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
            signal: AbortSignal.timeout(3000),
          }).catch(() => {});
        } catch { /* ignore */ }
        try {
          exited = (await handle.waitForExit?.(
            AbortSignal.timeout(this.config.shutdownTimeoutMs ?? 5000)
          )) === true;
        } catch { exited = false; }
      }
    }
    if (!exited) {
      try { handle.terminate?.(); } catch { /* ignore */ }
      try {
        exited = (await handle.waitForExit?.(AbortSignal.timeout(2000))) === true;
      } catch { exited = false; }
    }
    if (exited) {
      if (this.handle === handle) this.handle = null;
    } else {
      // 未确认退出：保留引用，标记 orphan，不丢弃
      this.state = "orphan";
    }
    return exited;
  }

  /** N7: 受控停止（启动失败/超时路径也调用），真正清理已 spawn 的句柄。 */
  async _controlledStop(handle) {
    const exited = await this._shutdownHandle(handle ?? this.handle);
    // R6: 确认退出后同步清 owned，避免 owned=true 但 handle=null 的不一致组合。
    if (exited && this.owned) this.owned = false;
  }

  /** disposer：只关闭 owned（自己 spawn）的后端；reuse 不动；Gaussian 子进程始终保留。 */
  async dispose() {
    // M11/N7: 先置卸载标志，使进行中的启动/轮询尽快退出；再等待在途启动 settle，
    // 避免"启动中卸载 → owned=false → 留下已 spawn 无人管的 backend"。
    this.disposed = true;
    try {
      if (this.startAttempt) await this.startAttempt.catch(() => {});
    } catch { /* ignore */ }
    const handle = this.handle;
    let exited = true;
    if (this.owned && handle) {
      // R6: 先关闭，仅确认退出后才清 owned；未确认退出形成 orphan 时保持 owned=true，
      // 使后续诊断/二次清理仍能识别这是本插件创建的进程。
      exited = await this._shutdownHandle(handle);
      if (exited) this.owned = false;
    }
    // R6: 仅确认退出才清空引用并置 stopped；未确认退出（orphan）保留 handle 与 owned，不丢弃。
    if (exited) {
      this.handle = null;
      this.state = "stopped";
    }
  }
}

// ============ 工具定义工厂 ============

// DSH dsh-tools 契约：每个工具必须声明 output { schema, render, presentationMeta? }。
// schema 走受支持 JSON Schema 子集；空对象 {} 表示不约束输出结构（任意可序列化 JSON）。
// render(args, value) 返回可无损 JSON 序列化的投影，标准形态为文本消息块数组。
function defaultRenderJson(_args, value) {
  return [{ type: "text", text: JSON.stringify(value) }];
}

// ---- R16: 工具 schema 编译（对齐 dsh-tools parameterSchemaSpecToJsonSchema / valueSchemaSpecToJsonSchema）----
// 作者侧参数表是扁平结构 { name: {type, description, required, default, items, enum} }，
// 必须编译成模型 function 要求的 object-root schema：{type:"object", properties, required?}。
// 扁平表顶层没有 type，会被模型网关判成 type:null 拒绝注册（R16 报错根因）。

// 编译单个值节点（参数 items、显式输出 schema 用），保留官方受支持子集关键字。
function compileValueNode(def) {
  if (!def || typeof def !== "object" || Array.isArray(def)) return {};
  const node = {};
  if (def.type !== undefined) node.type = def.type;
  if (typeof def.description === "string") node.description = def.description;
  if (Object.hasOwn(def, "default")) node.default = def.default;
  if (Array.isArray(def.enum)) node.enum = def.enum;
  if (def.type === "array" && def.items && typeof def.items === "object") {
    node.items = compileValueNode(def.items);
  }
  return node;
}

// 编译参数表为 object-root JSON Schema；required 仅在显式 required===true 时进入 required 数组。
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

// 编译输出 schema：未声明按"任意 JSON"（官方 type:"json" 的 annotation-only 产物）处理。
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
  const timeoutMs = options.timeoutMs ?? 30000;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error(`defineTool(${options.name}): timeoutMs must be a positive finite number`);
  }
  const userOutput = options.output ?? {};
  const parameters = compileParameterSchema(options.parameters);
  const output = {
    schema: compileOutputSchema(userOutput.schema),
    render: typeof userOutput.render === "function" ? userOutput.render : defaultRenderJson,
    ...(typeof userOutput.presentationMeta === "function"
      ? { presentationMeta: userOutput.presentationMeta }
      : {}),
  };
  return {
    name: options.name,
    description: options.description,
    parameters,
    output,
    timeoutMs,
    execute: options.execute,
  };
}

// ============ 系统提示 ============

function buildGuidance(sobkoConfigured) {
  const sobkoBullet = sobkoConfigured
    ? "\n- 方法/基组推荐前用 sobko_search 查思想家公社/Multiwfn 知识库证据"
    : "";
  const sobkoTools = sobkoConfigured ? "\nsobko_search, sobko_fetch, " : "\n";
  const diagnoseNote = sobkoConfigured
    ? "诊断，结合内置错误库和 Sobko 解决方案"
    : "诊断，结合内置错误库";
  return `## Gaussian 计算助手（gaussian-dsh 插件）

本插件辅助 Gaussian 16 计算，后端默认运行在本机 http://127.0.0.1:8765（具体端口与路径可通过环境变量或插件配置覆盖）。

### 工作流
1. **环境检查**：首次操作先调用 \`gaussian_status\`，获取当前机器实际的 \`work_dir\`、\`data_dir\`、\`gaussian_exe\`、\`default_mem\` 与 \`default_nproc\`。
2. **生成输入**：用 \`generate_gaussian_input\` 或 \`generate_gaussian_input_from_smiles\` 生成 \`.gjf\`（自动写入受控 \`work_dir\`）。
3. **提交任务**：先用 \`submit_gaussian_job(dry_run=true)\` 预检，或直接调用 \`submit_gaussian_job\` 触发预检与宿主人工审批闭环后提交（与调度器共享跨进程串行锁，禁止并行重计算）。
4. **监控状态**：用 \`get_gaussian_job\` 查看进度（当前优化步、最新能量、log 尾部）。
5. **解析结果**：任务完成后用 \`parse_gaussian_output\` 提取能量、HOMO-LUMO、偶极矩、收敛状态等。

### 硬件与执行约束
- 默认内存与核数以 \`gaussian_status\` 返回为准（环境变量 \`GAUSSIAN_DEFAULT_MEM\` / \`GAUSSIAN_DEFAULT_NPROC\` 可调）。
- Gaussian 可执行文件与工作目录可通过 \`GAUSSIAN_EXE\`、\`FORMCHK_EXE\`、\`GAUSSIAN_WORK_DIR\` 覆盖。
- 严禁并行多任务，重计算（Gaussian / Multiwfn / VMD / RDKit）全局串行。

### 重要提醒
- 大体系（>100原子）不要用 opt=calcfc，会内存爆炸
- 纯 opt 无 freq 不能确认是极小点，需补 freq 验证虚频${sobkoBullet}
- 基组用 get_basis_set 从 BSE 官方库获取（支持 Gaussian94 格式）
- 报错用 diagnose_gaussian_error ${diagnoseNote}

### 工具列表
gaussian_status, generate_gaussian_input, generate_gaussian_input_from_smiles,
parse_gaussian_output, submit_gaussian_job, get_gaussian_job, list_gaussian_jobs,
stop_gaussian_job, search_basis_sets, get_basis_set, search_gaussian_keywords,${sobkoTools}diagnose_gaussian_error,
postprocess_capabilities, create_postprocess_task, get_postprocess_task, list_postprocess_tasks,
extract_structure_from_file
`;
}

// ============ 工具定义 ============

function isApprovalGranted(res) {
  if (res === true) return true;
  const d = typeof res === "string" ? res : res?.decision;
  return d === "allowed-once" || d === "allowed-always" || d === "allow" || d === "approved";
}

function buildTools(client, opts = {}) {
  const { ctx = null, manager = null, sobkoConfigured = false } = opts;
  const tools = [];

  // 1. 服务状态
  tools.push(defineTool({
    name: "gaussian_status",
    description: "检查 Gaussian 插件后端服务状态：Gaussian 可执行文件是否存在、Sobko 知识库配置、工作目录、默认内存/核数、是否有任务在运行。",
    parameters: {},
    execute: (_args, exec) => client.get("/v1/status", exec.signal),
  }));

  // 2. 生成输入
  tools.push(defineTool({
    name: "generate_gaussian_input",
    description: "生成 Gaussian .gjf 输入文件并写入工作目录。需提供分子坐标（[[元素,x,y,z],...]）、电荷、自旋、方法/泛函、基组、任务类型（sp/opt/freq/opt+freq/td/irc/scan）。后端自动校验方法基组组合，返回内容、文件名、保存路径和警告。大体系不要加 calcfc。",
    parameters: {
      job_name: { type: "string", description: "任务名（用于文件名）", default: "gaussian_job" },
      job_type: { type: "string", description: "任务类型：sp, opt, freq, opt+freq, td, irc, scan", default: "opt" },
      method: { type: "string", description: "方法/泛函，如 B3LYP, wB97XD, M062X, PBE0, CAM-B3LYP, HF, MP2", default: "B3LYP" },
      basis: { type: "string", description: "基组，如 6-31G(d,p), 6-311+G(d,p), def2-SVP, def2-TZVP, cc-pVDZ", default: "6-31G(d,p)" },
      charge: { type: "integer", description: "分子电荷", default: 0 },
      multiplicity: { type: "integer", description: "自旋多重度（闭壳层=1，二重态=2）", default: 1 },
      atoms: { type: "array", description: "原子坐标 [[元素符号, x, y, z], ...]", items: { type: "array" } },
      extra_keywords: { type: "array", description: "额外关键词，如 ['scf=tight','empiricaldispersion=gd3bj','int=ultrafine']", items: { type: "string" } },
      mem: { type: "string", description: "内存，默认由后端配置（如 12GB），请勿超过宿主机可用物理内存" },
      nproc: { type: "integer", description: "核数，默认由后端配置（如 8）" },
    },
    execute: (args, exec) => client.post("/v1/gaussian-inputs", args, exec.signal),
  }));

  // 3. 解析输出
  tools.push(defineTool({
    name: "parse_gaussian_output",
    description: "解析 Gaussian .log/.out 输出文件，提取：正常结束标志、错误信息、方法基组、电荷自旋、原子数/基函数数、最终能量、优化收敛（驻点/力/位移）、HOMO-LUMO 能级和 gap、偶极矩、频率与虚频、热力学量、CPU/墙钟时间。传 file_path 或 content。",
    parameters: {
      file_path: { type: "string", description: "日志文件绝对路径（优先）" },
      content: { type: "string", description: "日志文本内容（若不传 file_path）" },
      filename: { type: "string", description: "文件名（用于显示）" },
    },
    execute: (args, exec) => client.post("/v1/gaussian-outputs/parse", args, exec.signal),
  }));

  // 4. 提交任务（支持 dry_run 预检 / mock_mode / 宿主审批闭环 + 三层执行授权）
  tools.push(defineTool({
    name: "submit_gaussian_job",
    description: "提交 Gaussian 计算任务（跨进程串行锁 + 三层执行授权边界）。传入 gjf_content，支持 dry_run 预检、mock_mode 模拟验证；真实计算支持自动预检并请求 DSH 人工审批闭环，或传入预检获得的 integrity_token / preflight_id / human_approval_token。",
    parameters: {
      job_name: { type: "string", description: "任务名", default: "gaussian_job" },
      gjf_content: { type: "string", description: "完整的 .gjf 文件内容（来自 generate_gaussian_input 的 content 字段）", required: true },
      mem: { type: "string", description: "显式申请内存上限（如 12GB），须与审批参数一致" },
      nproc: { type: "integer", description: "显式申请 CPU 核数（如 8），须与审批参数一致" },
      dry_run: { type: "boolean", description: "仅运行无副作用预检并签发 preflight_id 与 integrity_token", default: false },
      mock_mode: { type: "boolean", description: "是否运行无 g16.exe 的模拟执行路径", default: false },
      fail_scf: { type: "boolean", description: "mock_mode 下模拟 SCF 收敛失败（仅测试用）", default: false },
      mock_duration: { type: "number", description: "mock_mode 模拟耗时（秒）", default: 0.5 },
      preflight_id: { type: "string", description: "预检阶段返回的 preflight_id" },
      integrity_token: { type: "string", description: "第一层文件完整性令牌（来自 preflight）" },
      human_approval_token: { type: "string", description: "第二层单次人工授权令牌（来自 gp approve 或 /v1/admin/jobs/approve）" },
    },
    execute: async (args, exec) => {
      if (args.dry_run === true || args.mock_mode === true || args.human_approval_token) {
        return client.post("/v1/jobs", args, exec.signal);
      }

      // Closed-loop DSH flow: preflight -> host approval -> /v1/admin/jobs/approve -> submit
      let pre = null;
      if (args.preflight_id && args.integrity_token) {
        pre = {
          preflight_id: args.preflight_id,
          integrity_token: args.integrity_token,
          input_file: null,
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
          preflight: pre,
        };
      }
      if (!exec?.agent || !exec.agent.session) {
        return {
          ok: false,
          rejected_layer: "human_authorization",
          error: "DSH tool execution context missing exec.agent; pass dry_run=true, mock_mode=true, or approve out-of-band via `gp approve`.",
          preflight: pre,
        };
      }

      const decision = await approvalSvc.request({
        agent: exec.agent,
        toolName: "submit_gaussian_job",
        ...(exec.callId !== undefined ? { callId: exec.callId } : {}),
        reason: `Execute real Gaussian 16 job '${args.job_name || "gaussian_job"}' (${args.mem || "default mem"}, nproc=${args.nproc ?? "default"}, preflight=${pre.preflight_id}, sha256=${pre.input_file?.sha256 ?? "n/a"})`,
        ...(exec.signal ? { signal: exec.signal } : {}),
      });
      if (!isApprovalGranted(decision)) {
        return {
          ok: false,
          rejected_layer: "human_authorization",
          error: "Human operator denied Gaussian calculation approval.",
          preflight: pre,
        };
      }

      const adminToken = manager?.getAuthToken?.() || process.env.GAUSSIAN_MANAGED_TOKEN || process.env.GAUSSIAN_ADMIN_TOKEN || null;
      if (!adminToken || !pre.input_file?.path) {
        return {
          ok: false,
          rejected_layer: "human_authorization",
          error: "Host approval requires managed/admin Bearer token and preflight input_file path; approve via `gp approve`.",
          preflight: pre,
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
          save_receipt: false,
        },
        exec.signal,
      );

      return client.post(
        "/v1/jobs",
        {
          ...args,
          preflight_id: pre.preflight_id,
          integrity_token: pre.integrity_token,
          human_approval_token: approved.human_approval_token,
        },
        exec.signal,
      );
    },
    timeoutMs: 120000,
  }));

  // 5. 任务状态
  tools.push(defineTool({
    name: "get_gaussian_job",
    description: "获取单个 Gaussian 任务的实时状态：状态（pending/running/completed/failed/stopped）、当前优化步数、最新能量、log 尾部、PID、输入输出路径。用于轮询监控任务进度。",
    parameters: {
      job_id: { type: "string", description: "任务 ID（来自 submit_gaussian_job）", required: true },
      log_tail_lines: { type: "integer", description: "返回 log 尾部行数", default: 30 },
    },
    execute: (args, exec) => client.get(`/v1/jobs/${encodeURIComponent(args.job_id)}?log_tail_lines=${args.log_tail_lines ?? 30}`, exec.signal),
  }));

  // 6. 列出任务
  tools.push(defineTool({
    name: "list_gaussian_jobs",
    description: "列出所有 Gaussian 历史任务（按时间倒序），返回 job_id、名称、状态、时间等。用于重新打开之前的工作。",
    parameters: {
      limit: { type: "integer", description: "返回数量", default: 50 },
    },
    execute: (args, exec) => client.get(`/v1/jobs?limit=${args.limit ?? 50}`, exec.signal),
  }));

  // 7. 停止任务
  tools.push(defineTool({
    name: "stop_gaussian_job",
    description: "停止正在运行的 Gaussian 任务（终止进程树，包括 l101.exe 等子进程）。仅对 running 状态任务有效。",
    parameters: {
      job_id: { type: "string", description: "任务 ID", required: true },
    },
    execute: (args, exec) => client.post(`/v1/jobs/${encodeURIComponent(args.job_id)}/stop`, {}, exec.signal),
  }));

  // 8. 搜索基组
  tools.push(defineTool({
    name: "search_basis_sets",
    description: "搜索 Basis Set Exchange (BSE) 官方基组库。按名称/描述/族模糊匹配，返回基组名、显示名、族、支持元素、最新版本。BSE 是基组标准来源（basissetexchange.org）。",
    parameters: {
      query: { type: "string", description: "搜索关键词，如 def2, cc-pv, 6-31, lanl2", required: true },
      limit: { type: "integer", description: "返回数量", default: 20 },
    },
    execute: (args, exec) => client.get(`/v1/basis-sets?query=${encodeURIComponent(args.query)}&limit=${args.limit ?? 20}`, exec.signal),
  }));

  // 9. 获取基组
  tools.push(defineTool({
    name: "get_basis_set",
    description: "从 BSE 官方库获取指定基组的完整内容（默认 Gaussian94 格式，可直接嵌入 .gjf 的 gen 段）。需提供基组名（用 search_basis_sets 确认准确名称）和原子序数列表。返回 content 字段为基组文本。",
    parameters: {
      name: { type: "string", description: "基组名（BSE 标准名，如 def2-svp, cc-pvdz, 6-31g_st_）", required: true },
      elements: { type: "string", description: "原子序数逗号分隔，如 6,7,8,16", default: "1,6,7,8" },
      format: { type: "string", description: "输出格式：gaussian94, gaussian, nwchem, orca, psi4, qchem", default: "gaussian94" },
    },
    execute: (args, exec) => client.get(`/v1/basis-sets/${encodeURIComponent(args.name)}?elements=${encodeURIComponent(args.elements)}&fmt=${args.format ?? "gaussian94"}`, exec.signal),
  }));

  // 10. 关键词搜索
  tools.push(defineTool({
    name: "search_gaussian_keywords",
    description: "搜索 Gaussian 关键词参考库（基于 gaussian.com 官方文档整理）。覆盖：任务类型、方法泛函、SCF 控制、色散校正、积分格点、溶剂模型、布居分析、常见错误与解决方案。返回关键词、说明、用法、注意事项。",
    parameters: {
      query: { type: "string", description: "搜索关键词，如 scf, opt, freq, 色散, 溶剂, 收敛失败", required: true },
    },
    execute: (args, exec) => client.get(`/v1/keywords?query=${encodeURIComponent(args.query)}`, exec.signal),
  }));

  if (sobkoConfigured) {
    // 11. Sobko 检索（仅当配置了 SOBKO_PROJECT_DIR 时注册）
    tools.push(defineTool({
      name: "sobko_search",
      description: "检索 Sobko 计算化学知识库（思想家公社学术帖 + Multiwfn 用户手册 + OPV 论文）。返回可追溯证据片段（source_id、chunk_id、文本、权威等级）。用于方法选择、错误解决方案、Multiwfn 后处理等的文献证据支持。",
      parameters: {
        query: { type: "string", description: "检索问题，如 'B3LYP 优化 收敛失败 解决'、'Multiwfn 静电势 分析'、'OSC 给体 泛函 选择'", required: true },
        top_k: { type: "integer", description: "返回结果数", default: 8 },
        software: { type: "array", description: "按软件过滤，如 ['Gaussian','Multiwfn','ORCA']", items: { type: "string" } },
        authority_at_least: { type: "string", description: "最低权威等级：A（手册）或 B（帖子/论文）" },
      },
      execute: (args, exec) => client.post("/v1/sobko/search", args, exec.signal),
      timeoutMs: 200000,
    }));

    // 12. Sobko 展开上下文
    tools.push(defineTool({
      name: "sobko_fetch",
      description: "展开 Sobko 知识库中某个 source/chunk 的完整上下文（含相邻 chunk）。用于 sobko_search 返回片段后获取完整内容。",
      parameters: {
        chunk_id: { type: "string", description: "chunk ID（来自 sobko_search）" },
        source_id: { type: "string", description: "source ID（来自 sobko_search）" },
        expand_prev_next: { type: "integer", description: "展开前后各几个 chunk", default: 1 },
      },
      execute: (args, exec) => client.post("/v1/sobko/fetch", args, exec.signal),
    }));
  }

  // 13. 错误诊断
  tools.push(defineTool({
    name: "diagnose_gaussian_error",
    description: "诊断 Gaussian 计算错误：匹配内置错误库（SCF收敛失败、内存不足、优化失败、基组错误等）并在配置了 Sobko 时检索解决方案。传入错误文本（从 log 中提取的 Error termination 行或报错关键词）。",
    parameters: {
      error_text: { type: "string", description: "错误文本，如 'Convergence failure'、'Out-of-memory'、'Error termination in l101.exe'", required: true },
    },
    execute: (args, exec) => client.post("/v1/diagnose", args, exec.signal),
    timeoutMs: 200000,
  }));

  // 14. SMILES → Gaussian 输入
  tools.push(defineTool({
    name: "generate_gaussian_input_from_smiles",
    description: "从 SMILES 字符串自动生成 Gaussian .gjf 输入文件。后端用 RDKit ETKDGv3 生成 24 个构象，MMFF94s 优化后选能量最低构象，自动推断电荷和自旋多重度。适合有机小分子快速起步。注意：盐/多片段体系默认拒绝，过渡金属/多自由基需显式指定 multiplicity。",
    parameters: {
      smiles: { type: "string", description: "SMILES 字符串，如 CCO（乙醇）、c1ccccc1（苯）、[NH4+]（铵根）", required: true },
      num_conformers: { type: "integer", description: "生成构象数（默认 24，范围 1-64）", default: 24 },
      multiplicity: { type: "integer", description: "自旋多重度（不填则自动推断：闭壳层=1，单自由基=2）", default: null },
      allow_disconnected: { type: "boolean", description: "是否允许多片段体系（盐/共晶等，默认 false）", default: false },
    },
    execute: (args, exec) => client.post("/v1/gaussian-inputs/from-smiles", args, exec.signal),
    timeoutMs: 60000,
  }));

  // 15. 后处理能力探测（M3: 让 DSH 工作流能查到 formchk/Multiwfn/VMD 是否就绪）
  tools.push(defineTool({
    name: "postprocess_capabilities",
    description: "检测后处理环境：formchk、Multiwfn、VMD 可执行文件是否存在及 Multiwfn 版本、网格点上限。发起轨道/ESP/RDG/MO能级图任务前先调用。",
    parameters: {},
    execute: (_args, exec) => client.get("/v1/postprocess/capabilities", exec.signal),
  }));

  // 16. 创建后处理任务（M3）
  tools.push(defineTool({
    name: "create_postprocess_task",
    description: "创建后处理任务。kind=orbitals(轨道等值面), esp(静电势表面), rdg(NCI弱相互作用), mo_levels(MO能级图SVG)。输入源三选一：job_id(已有Gaussian任务的chk)、chk_path、fchk_path。后端异步调度 Multiwfn 生成 cube 并经网格上限核验后由 VMD 渲染 PNG（mo_levels 直接产出 SVG），请用 get_postprocess_task 轮询完成状态与产物。",
    parameters: {
      kind: { type: "string", description: "任务类型：orbitals / esp / rdg / mo_levels", required: true },
      job_id: { type: "string", description: "已有 Gaussian 任务 ID（从其 chk 后处理）" },
      chk_path: { type: "string", description: "直接指定 chk 文件路径（自动 formchk）" },
      fchk_path: { type: "string", description: "直接指定 fchk 文件路径" },
      orbitals: { type: "array", description: "轨道编号列表（orbitals 用），如 [87,88]", items: { type: "integer" } },
      orbital_labels: { type: "array", description: "轨道标签 HOMO/LUMO（自动解析为编号）", items: { type: "string" } },
      grid: { type: "string", description: "网格精度 coarse/medium/fine", default: "medium" },
      orbital_isovalue: { type: "number", description: "轨道等值面", default: 0.02 },
      density_isovalue: { type: "number", description: "电子密度等值面", default: 0.001 },
      render: { type: "boolean", description: "是否用 VMD 渲染图片", default: true },
    },
    execute: (args, exec) => client.post("/v1/postprocess/tasks", args, exec.signal),
    timeoutMs: 120000,
  }));

  // 17. 查询后处理任务状态（M3: 把任务状态与产物路径映射回工具结果）
  tools.push(defineTool({
    name: "get_postprocess_task",
    description: "按 task_id 查询后处理任务状态（pending/running/running_multiwfn/rendering_vmd/completed/failed）、错误信息与已生成产物路径。",
    parameters: {
      task_id: { type: "string", description: "后处理任务 ID", required: true },
    },
    execute: (args, exec) => client.get(`/v1/postprocess/tasks/${encodeURIComponent(args.task_id)}`, exec.signal),
  }));

  // 18. 列出后处理任务（M3）
  tools.push(defineTool({
    name: "list_postprocess_tasks",
    description: "列出最近的后处理任务及其状态。",
    parameters: {
      limit: { type: "integer", description: "返回条数", default: 50 },
    },
    execute: (args, exec) => client.get(`/v1/postprocess/tasks?limit=${args.limit ?? 50}`, exec.signal),
  }));

  // 19. 从结构文件识别 SMILES（ChemDraw/计算文件 → 直接开算）
  tools.push(defineTool({
    name: "extract_structure_from_file",
    description: "从结构文件或计算文件识别分子并返回 SMILES。支持 .mol/.sdf/.mol2/.pdb/.xyz/.cdxml（OpenBabel 直读，自动判键）、.gjf（Cartesian 坐标）、.out/.log（取最后一帧优化坐标）。拿到 SMILES 后可直接接 generate_gaussian_input_from_smiles 开算。注意：.cdx 二进制不支持，请在 ChemDraw 里另存为 cdxml 或 mol。",
    parameters: {
      file_path: { type: "string", description: "结构/计算文件的绝对路径", required: true },
    },
    execute: (args, exec) => client.post("/v1/structure/extract", args, exec.signal),
  }));

  return tools;
}

// ============ 注册工具 ============

function registerTools(ctx, config, resolveBaseUrl, manager = null) {
  const sobkoConfigured = Boolean(config?.sobkoProjectDir || process.env.SOBKO_PROJECT_DIR);
  const client = new GaussianClient(
    resolveBaseUrl || (async () => config?.baseUrl || "http://127.0.0.1:8765"),
    config?.requestTimeoutMs ?? 30000,
    config?.maxResponseBytes ?? 1048576,
    () => manager?.getAuthToken?.() || process.env.GAUSSIAN_MANAGED_TOKEN || process.env.GAUSSIAN_ADMIN_TOKEN || null,
  );

  const disposers = [];
  for (const tool of buildTools(client, { ctx, manager, sobkoConfigured })) {
    disposers.push(ctx.tools.register(tool));
  }

  // 系统提示注入
  ctx.effect(() => ctx.systemPrompt.section({
    name: "gaussian:guidance",
    order: 85,
    text: buildGuidance(sobkoConfigured),
  }));

  return () => { for (const d of disposers) d(); };
}

// ============ Cordis 插件入口 ============

export const name = "gaussian-dsh";

// Cordis 插件依赖声明：必须显式列出 tools/systemPrompt，Cordis 才会把它们注入到 ctx，
// 否则在 apply/effect 里访问 ctx.tools 会报 "cannot get property tools without inject"。
export const inject = ["tools", "systemPrompt"];

export function apply(ctx, userConfig = {}) {
  const cfg = userConfig && typeof userConfig === "object" ? userConfig : {};
  const config = {
    backendMode: cfg.backendMode ?? process.env.GAUSSIAN_BACKEND_MODE ?? "managed",
    baseUrl: cfg.baseUrl ?? process.env.GAUSSIAN_BACKEND_URL ?? "http://127.0.0.1:8765",
    requestTimeoutMs: Number(cfg.requestTimeoutMs ?? 30000),
    maxResponseBytes: Number(cfg.maxResponseBytes ?? 1048576),
    startupTimeoutMs: Number(cfg.startupTimeoutMs ?? process.env.GAUSSIAN_STARTUP_TIMEOUT_MS ?? 30000),
    shutdownTimeoutMs: Number(cfg.shutdownTimeoutMs ?? process.env.GAUSSIAN_SHUTDOWN_TIMEOUT_MS ?? 5000),
    backendExe: cfg.backendExe || process.env.GAUSSIAN_BACKEND_EXE || null,
    dataDir: cfg.dataDir || process.env.GAUSSIAN_DATA_DIR || null,
    sobkoProjectDir: cfg.sobkoProjectDir || process.env.SOBKO_PROJECT_DIR || null,
  };

  const manager = new BackendManager(config);

  // 工具注册：每次调用时通过 manager 解析 baseUrl（managed 等就绪，external 直连）
  ctx.effect(() => registerTools(ctx, config, (signal) => manager.getBaseUrl(signal), manager));

  // managed 生命周期：external 模式直连不 spawn；
  // managed 模式注入 subprocess 能力启动后端，disposer 只关 owned 进程。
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

  // R15: 同源状态代理（对齐 aifs 官方架构）。renderer 只访问 /api/gaussian/*，
  // 不直连后端端口；状态来自 host manager 快照，retry 在 host 侧触发幂等 start。
  ctx.inject(["connection"], (child) => {
    child.effect(() => {
      const disposeStatus = child.connection.fetch.register({
        path: "/api/gaussian/status",
        methods: ["GET"],
        requestBody: "buffered",
        fetch: async () => Response.json(await manager.snapshot()),
      });
      let disposeRetry = () => {};
      if (config.backendMode !== "external") {
        disposeRetry = child.connection.fetch.register({
          path: "/api/gaussian/retry",
          methods: ["POST"],
          requestBody: "buffered",
          fetch: async () => {
            if (subprocessService) await manager.start(subprocessService);
            return Response.json(await manager.snapshot());
          },
        });
      }
      return async () => {
        await disposeRetry();
        await disposeStatus();
      };
    });
  });
}

// 注意：DSH loader 的 unwrapExports 优先取 module.default 作为插件对象，
// Cordis 再从该对象读取 plugin.inject；因此 inject 必须同时挂在 default 对象上，
// 仅作为 named export 会被忽略，导致 ctx.tools 报 "without inject"。
export default { name, inject, apply };

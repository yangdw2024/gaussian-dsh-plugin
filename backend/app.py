"""Gaussian DSH 插件后端 — FastAPI 主应用。

提供 REST API：输入生成、输出解析、任务管理、BSE 基组、Sobko 检索、关键词参考、错误诊断。
默认监听 127.0.0.1:8765。
"""
from __future__ import annotations

import hmac
import logging
import os
import platform
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse

from fastapi import FastAPI, HTTPException, Header, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, PlainTextResponse
from pydantic import BaseModel, Field

from .audit_log import export_audit_report, read_audit_entries
from .basis_set import basis_set_client
from .config import SERVICE_VERSION, settings
from .doctor import run_doctor
from .encoding_utils import read_text_smart
from .gaussian_input import GaussianInputRequest, generate_gjf, validate_gjf
from .gaussian_output import output_to_dict, parse_gaussian_log
from .job_manager import job_manager
from .keywords import diagnose_error_text, get_all_categories, get_category, search_keywords
from .memory_guard import memory_guard
from .process_utils import kill_process_tree
from .resource_scheduler import chem_scheduler, ResourceBusyError
from .security import validate_safe_path
from .postprocess.manager import postprocess_manager
from .postprocess.models import PostprocessRequest
from .smiles.models import (
    AmbiguousSpinError,
    DisconnectedMoleculeError,
    MMFFParamError,
    Smiles3DRequest,
)
from .smiles.rdkit_builder import smiles_to_3d
from .sobko_client import sobko_client


@asynccontextmanager
async def _lifespan(_app: FastAPI):
    _on_startup()
    yield


app = FastAPI(
    title="Gaussian DSH Plugin Backend",
    description="辅助 Gaussian 计算的本地后端：输入生成、输出解析、任务管理、基组获取、知识库检索。",
    version=SERVICE_VERSION,
    lifespan=_lifespan,
)

# 实例 ID（启动时生成，用于 health 端点确认服务身份）
INSTANCE_ID = uuid.uuid4().hex[:12]
STARTED_AT = time.time()

# B5: 使用标准库 logger，不依赖 app.logger（不同 Starlette 版本行为不一致，
# 避免 startup 异常路径上 AttributeError）。
logger = logging.getLogger("gaussian-dsh-backend")

_CORS_ORIGINS = [
    o.strip()
    for o in os.environ.get("GAUSSIAN_CORS_ORIGINS", "").split(",")
    if o.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "Content-Type"],
)


_LOOPBACK_HOSTS = {"127.0.0.1", "::1", "localhost", "0:0:0:0:0:0:0:1"}


def _active_managed_token() -> Optional[str]:
    return (
        os.environ.get("GAUSSIAN_MANAGED_TOKEN")
        or settings.managed_token
        or None
    )


def _bearer_matches(authorization: Optional[str], expected_token: str) -> bool:
    if not authorization or not expected_token:
        return False
    expected = f"Bearer {expected_token}"
    return hmac.compare_digest(authorization, expected)


def _header_host_is_loopback(value: str, *, allow_scheme: bool) -> bool:
    raw = value.strip()
    if not raw:
        return False
    try:
        if allow_scheme:
            parsed = urlparse(raw)
            if parsed.scheme not in {"http", "https"}:
                return False
            host = (parsed.hostname or "").lower()
        else:
            parsed = urlparse(f"http://{raw}")
            host = (parsed.hostname or "").lower()
    except ValueError:
        return False
    return host in _LOOPBACK_HOSTS


def _is_trusted_loopback_request(request: Request) -> bool:
    """In unauthenticated external mode, restrict non-health /v1/* routes to loopback + local Host/Origin."""
    client_host = ((request.client.host if request.client else "") or "").lower()
    if client_host not in _LOOPBACK_HOSTS:
        return False
    host_header = request.headers.get("host")
    if host_header is not None and not _header_host_is_loopback(host_header, allow_scheme=False):
        return False
    origin_header = request.headers.get("origin")
    if origin_header is not None and not _header_host_is_loopback(origin_header, allow_scheme=True):
        return False
    return True


@app.middleware("http")
async def _enforce_managed_bearer_token(request: Request, call_next):
    """Require Bearer auth when GAUSSIAN_MANAGED_TOKEN is set; otherwise fail closed outside loopback/local Origin."""
    path = request.scope.get("path") or ""
    if path.startswith("/v1/") and path != "/v1/health":
        token = _active_managed_token()
        if token:
            if not _bearer_matches(request.headers.get("authorization"), token):
                return JSONResponse(status_code=403, content={"detail": "无效的 managed token"})
        elif not _is_trusted_loopback_request(request):
            return JSONResponse(
                status_code=403,
                content={"detail": "外部模式未配置 GAUSSIAN_MANAGED_TOKEN，非回环或跨源请求已被拒绝。"},
            )
    try:
        _ = request.url.path
    except ValueError:
        return JSONResponse(status_code=400, content={"detail": "Invalid Host header"})
    return await call_next(request)


def _on_startup():
    """后端启动时 reconcile：接管存活的 Gaussian 进程，清理已死的遗留任务。

    managed 模式热重载关闭后端时，正在跑的 Gaussian 子进程会被保留；
    下次启动时通过 PID 检查决定 adopt 还是标记 failed/completed。
    """
    try:
        stats = job_manager.reconcile()
        if any(stats.values()):
            logger.info("Reconcile: %s", stats)
    except Exception as exc:
        logger.warning("Reconcile failed: %s", exc)

    # M6: 启动内存 RSS 守卫（后台线程，不阻塞）
    try:
        memory_guard.start()
    except Exception as exc:
        logger.warning("Memory guard start failed: %s", exc)

    # M6: 启动时静默回收过期产物（受 GC_ON_STARTUP 开关）
    if settings.gc_on_startup:
        try:
            from .artifact_gc import sweep as gc_sweep
            result = gc_sweep(dry_run=False)
            if result["deleted"]:
                logger.info(
                    "GC startup: deleted %d files, freed %d bytes",
                    result["deleted"], result["freed_bytes"],
                )
        except Exception as exc:
            logger.warning("GC startup failed: %s", exc)

    # 向 stdout 打印一行 ready record，供 DSH managed 模式 readReady 解析。
    # 格式与 DSH 生态一致：{"event":"ready","service":...,"version":...,"baseUrl":...}
    import json as _json
    ready = {
        "event": "ready",
        "service": "gaussian-dsh-backend",
        "version": SERVICE_VERSION,
        "baseUrl": f"http://{settings.host}:{settings.port}",
        "pid": os.getpid(),
    }
    try:
        print(_json.dumps(ready), flush=True)
    except Exception:
        pass


# ============ 请求模型 ============

class GenerateInputRequest(BaseModel):
    job_name: str = "gaussian_job"
    job_type: str = "opt"
    method: str = "B3LYP"
    basis: str = "6-31G(d,p)"
    charge: int = 0
    multiplicity: int = 1
    atoms: List[List[Any]] = Field(default_factory=list, description="[[元素, x, y, z], ...]")
    mem: Optional[str] = None
    nproc: Optional[int] = None
    chk: Optional[str] = None
    extra_keywords: List[str] = Field(default_factory=list)
    title: Optional[str] = None
    custom_route: Optional[str] = None
    append_text: Optional[str] = None


class ParseOutputRequest(BaseModel):
    content: Optional[str] = None
    file_path: Optional[str] = None
    filename: Optional[str] = None


class SubmitJobRequest(BaseModel):
    job_name: str = "gaussian_job"
    gjf_content: str
    mem: Optional[str] = None
    nproc: Optional[int] = None
    mock_mode: bool = False
    fail_scf: bool = False
    mock_duration: float = 0.5
    dry_run: bool = False
    integrity_token: Optional[str] = None
    auth_token: Optional[str] = None
    human_approval_token: Optional[str] = None
    preflight_id: Optional[str] = None


class SobkoSearchRequest(BaseModel):
    query: str
    top_k: int = 8
    source_types: Optional[List[str]] = None
    software: Optional[List[str]] = None
    topics: Optional[List[str]] = None
    authority_at_least: Optional[str] = None
    include_images: bool = True


class SobkoFetchRequest(BaseModel):
    chunk_id: Optional[str] = None
    source_id: Optional[str] = None
    expand_prev_next: int = 1


class DiagnoseRequest(BaseModel):
    error_text: str
    log_tail: Optional[str] = None


# ============ 健康检查 ============

@app.get("/v1/health")
def health():
    """健康检查：DSH 插件 managed 模式用此端点确认后端身份。

    返回 service 名称和 instance_id，避免仅凭 200 状态码误认成其他服务。
    """
    lease = chem_scheduler.current_lease()
    return {
        "ok": True,
        "service": "gaussian-dsh-backend",
        "version": SERVICE_VERSION,
        "pid": os.getpid(),
        "instance_id": INSTANCE_ID,
        "uptime_seconds": round(time.time() - STARTED_AT, 1),
        "compute_lease": {
            "held": lease is not None,
            "kind": lease.kind if lease else None,
            "owner_id": lease.owner_id if lease else None,
            "held_seconds": round(time.time() - lease.acquired_at, 1) if lease else 0,
        },
        "memory": memory_guard.snapshot(),
    }


# ============ 状态 ============

@app.get("/v1/status")
def status():
    """服务状态：Gaussian 可执行文件、Sobko、工作目录。"""
    gaussian_exists = bool(settings.gaussian_exe) and Path(settings.gaussian_exe).is_file()
    sobko_info = sobko_client.is_available()
    lease = chem_scheduler.current_lease()
    return {
        "status": "ok",
        "version": SERVICE_VERSION,
        "gaussian": {
            "exe": settings.gaussian_exe,
            "exists": gaussian_exists,
        },
        "work_dir": str(settings.work_dir),
        "data_dir": str(settings.data_dir),
        "default_mem": settings.default_mem,
        "default_nproc": settings.default_nproc,
        "sobko": sobko_info,
        "running_job": job_manager.has_running(),
        "compute_lease": {
            "held": lease is not None,
            "kind": lease.kind if lease else None,
        },
    }


# ============ Managed 模式关闭 ============

def _require_admin(
    request: Request,
    authorization: Optional[str],
    *,
    require_token: bool = False,
) -> None:
    """B6: 管理端点统一鉴权。

    - 配置了 GAUSSIAN_MANAGED_TOKEN / GAUSSIAN_ADMIN_TOKEN：必须带匹配的 Bearer token；
    - 未配置 token：若 require_token=True（如 /v1/admin/jobs/approve），fail-closed 返回 403；
      否则（如 shutdown/gc）仅放行本机回环来源。
    """
    token = _active_managed_token() or os.environ.get("GAUSSIAN_ADMIN_TOKEN") or None
    if token:
        if not _bearer_matches(authorization, token):
            raise HTTPException(status_code=403, detail="无效的 managed token")
        return
    if require_token:
        raise HTTPException(
            status_code=403,
            detail="管理员审批端点未配置 GAUSSIAN_MANAGED_TOKEN 或 GAUSSIAN_ADMIN_TOKEN，已拒绝匿名调用。",
        )
    client_host = (request.client.host if request.client else "") or ""
    if client_host not in _LOOPBACK_HOSTS:
        raise HTTPException(
            status_code=403,
            detail="管理端点仅允许本机回环调用；managed 模式请配置 GAUSSIAN_MANAGED_TOKEN。",
        )


@app.post("/v1/admin/shutdown")
def admin_shutdown(request: Request, authorization: Optional[str] = Header(None)):
    """Managed 模式下，DSH 插件卸载时关闭后端。

    重要：只关闭 FastAPI 进程和 Sobko 子进程，不杀正在运行的 Gaussian 子进程。
    Gaussian 子进程由 job_manager 的 PID 持久化记录，下次启动时 reconcile。

    配置 token 时校验 Bearer；未配置时仅允许回环。
    """
    _require_admin(request, authorization)

    # 记录当前状态
    lease = chem_scheduler.current_lease()
    gaussian_running = job_manager.has_running()

    # 关闭 Sobko 子进程
    sobko_client._kill()

    # 注意：不杀 Gaussian 子进程！它由用户的 stop_gaussian_job 显式停止。
    # 下次后端启动时，job_manager.reconcile() 会扫描 PID 状态。

    # 延迟退出，让响应返回
    import threading
    def _exit():
        time.sleep(0.5)
        os._exit(0)
    threading.Thread(target=_exit, daemon=True).start()

    return {
        "ok": True,
        "message": "后端正在关闭",
        "gaussian_running_preserved": gaussian_running,
        "compute_lease_released": lease is None,
    }


@app.post("/v1/admin/gc")
def admin_gc(request: Request, dry_run: bool = False, authorization: Optional[str] = Header(None)):
    """手动触发 artifact GC。统一走 _require_admin 鉴权。

    只删 data_dir 下过期的 cube/图片/日志，绝不删 chk/fchk/gjf/json。
    """
    _require_admin(request, authorization)
    from .artifact_gc import sweep
    return {"ok": True, "result": sweep(dry_run=dry_run)}


class AdminJobApproveRequest(BaseModel):
    gjf_path: str = Field(..., description="受控工作目录内待授权的 .gjf 文件路径")
    preflight_id: str = Field(..., description="预检返回的 preflight_id")
    expected_sha256: Optional[str] = Field(None, description="待授权文件的预期 SHA-256 摘要")
    job_name: Optional[str] = Field(None, description="任务名")
    mem: Optional[str] = Field(None, description="显式申请的内存上限")
    nproc: Optional[int] = Field(None, description="显式申请的 CPU 核数")
    approved_by: str = Field("host_admin_operator", description="批准人标识")
    ttl_seconds: int = Field(600, ge=30, le=3600, description="一次性授权有效期（秒）")
    save_receipt: bool = Field(True, description="是否保存受信任宿主机授权凭据")


@app.post("/v1/admin/jobs/approve")
def admin_approve_gaussian_job(
    req: AdminJobApproveRequest,
    request: Request,
    authorization: Optional[str] = Header(None),
):
    """宿主管理员接口：为精确 SHA-256 与资源上限的 Gaussian 任务签发一次性人工执行授权。

    严格受 _require_admin 鉴权保护，仅供宿主 UI/管理员调用，绝不通过 MCP 暴露给 Agent。
    """
    _require_admin(request, authorization, require_token=True)
    from .execution_policy import authorize_calculation_as_human

    try:
        return authorize_calculation_as_human(
            gjf_path=Path(req.gjf_path),
            preflight_id=req.preflight_id,
            expected_sha256=req.expected_sha256,
            job_name=req.job_name,
            mem=req.mem,
            nproc=req.nproc,
            approved_by=req.approved_by,
            ttl_seconds=req.ttl_seconds,
            save_receipt=req.save_receipt,
        )
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


# ============ 输入生成 ============

def _check_atom_count(n: int) -> None:
    """M6c: 原子数提前预检，超过 max_atoms 直接 422 拒绝，避免大体系占满 15GB 内存。"""
    if n > settings.max_atoms:
        raise HTTPException(
            status_code=422,
            detail=(
                f"体系含 {n} 个原子，超过本机上限 {settings.max_atoms}；"
                "在 15GB 物理内存与 12GB Gaussian 预算下请勿提交此规模，"
                "如需放宽请设置 GAUSSIAN_MAX_ATOMS 环境变量。"
            ),
        )


@app.post("/v1/gaussian-inputs")
def api_generate_input(req: GenerateInputRequest):
    """生成 Gaussian .gjf 输入文件。"""
    atoms = [(a[0], float(a[1]), float(a[2]), float(a[3])) for a in req.atoms if len(a) >= 4]
    _check_atom_count(len(atoms))
    ginput = GaussianInputRequest(
        job_name=req.job_name,
        job_type=req.job_type,
        method=req.method,
        basis=req.basis,
        charge=req.charge,
        multiplicity=req.multiplicity,
        atoms=atoms,
        mem=req.mem or settings.default_mem,
        nproc=req.nproc or settings.default_nproc,
        chk=req.chk,
        extra_keywords=req.extra_keywords,
        title=req.title,
        custom_route=req.custom_route,
        append_text=req.append_text,
    )
    result = generate_gjf(ginput)
    # 同时写入工作目录
    out_path = settings.work_dir / result["filename"]
    with open(out_path, "w", encoding="utf-8") as f:
        f.write(result["content"])
    result["saved_path"] = str(out_path)
    return result


# ============ SMILES → 3D → Gaussian ============

@app.post("/v1/molecules/from-smiles")
def api_smiles_to_3d(req: Smiles3DRequest):
    """从 SMILES 生成 3D 结构（RDKit ETKDGv3 + MMFF94s 优化）。

    返回规范化 SMILES、电荷、自旋多重度、原子坐标、构象统计。
    多片段体系（盐）默认拒绝，需 allow_disconnected=true。
    过渡金属/多自由基不自动推断自旋，需显式指定 multiplicity。
    """
    # N6: 重计算前先过内存 hard guard，避免巨大 SMILES 先耗内存/时间再被拒。
    if not memory_guard.can_accept_compute():
        snap = memory_guard.snapshot()
        raise HTTPException(
            status_code=503,
            detail=f"后端内存已达 hard 阈值（RSS {snap['rss_mb']}MB >= {snap['hard_mb']}MB），暂不接受新重计算，请稍后重试。",
        )
    # B1: RDKit 构象优化属重计算，短时占用 rdkit lease，与 Gaussian/Multiwfn/VMD 互斥
    owner = uuid.uuid4().hex[:12]
    try:
        chem_scheduler.acquire(owner, "rdkit")
    except ResourceBusyError as e:
        raise HTTPException(status_code=409, detail=f"计算资源忙，稍后重试：{e}")
    try:
        try:
            result = smiles_to_3d(req)
            return {"ok": True, "result": result.model_dump()}
        except ValueError as e:
            raise HTTPException(status_code=422, detail=str(e))
        except DisconnectedMoleculeError as e:
            raise HTTPException(status_code=422, detail=str(e))
        except AmbiguousSpinError as e:
            raise HTTPException(status_code=422, detail=str(e))
        except MMFFParamError as e:
            raise HTTPException(status_code=422, detail=str(e))
    finally:
        chem_scheduler.release(owner)


@app.post("/v1/gaussian-inputs/from-smiles")
def api_gaussian_input_from_smiles(req: Smiles3DRequest):
    """从 SMILES 直接生成 Gaussian .gjf 输入文件。

    流程：SMILES → RDKit 3D 优化 → Gaussian 输入生成。
    默认任务类型 opt，方法 B3LYP，基组 6-31G(d,p)。
    """
    # N6: 重计算前先过内存 hard guard，避免巨大 SMILES 先耗内存/时间再被拒。
    if not memory_guard.can_accept_compute():
        snap = memory_guard.snapshot()
        raise HTTPException(
            status_code=503,
            detail=f"后端内存已达 hard 阈值（RSS {snap['rss_mb']}MB >= {snap['hard_mb']}MB），暂不接受新重计算，请稍后重试。",
        )
    owner = uuid.uuid4().hex[:12]
    try:
        chem_scheduler.acquire(owner, "rdkit")
    except ResourceBusyError as e:
        raise HTTPException(status_code=409, detail=f"计算资源忙，稍后重试：{e}")
    # 仅对占用 CPU 的 smiles_to_3d 持有 rdkit lease；纯文本生成阶段即释放
    try:
        try:
            mol3d = smiles_to_3d(req)
        except ValueError as e:
            raise HTTPException(status_code=422, detail=str(e))
        except DisconnectedMoleculeError as e:
            raise HTTPException(status_code=422, detail=str(e))
        except AmbiguousSpinError as e:
            raise HTTPException(status_code=422, detail=str(e))
        except MMFFParamError as e:
            raise HTTPException(status_code=422, detail=str(e))
    finally:
        chem_scheduler.release(owner)

    # 转换坐标格式
    atoms = [(a.element, a.x, a.y, a.z) for a in mol3d.atoms]
    _check_atom_count(len(atoms))

    ginput = GaussianInputRequest(
        job_name=req.smiles[:20].replace("/", "_").replace("\\", "_") or "smiles_mol",
        job_type="opt",
        method="B3LYP",
        basis="6-31G(d,p)",
        charge=mol3d.charge,
        multiplicity=mol3d.multiplicity,
        atoms=atoms,
    )
    result = generate_gjf(ginput)
    result["smiles_info"] = {
        "canonical_smiles": mol3d.canonical_smiles,
        "charge": mol3d.charge,
        "multiplicity": mol3d.multiplicity,
        "spin_inference": mol3d.spin_inference,
        "converged_conformers": mol3d.converged_conformers,
        "mmff_energy": mol3d.mmff_energy,
        "warnings": mol3d.warnings,
    }
    # 写入工作目录
    out_path = settings.work_dir / result["filename"]
    with open(out_path, "w", encoding="utf-8") as f:
        f.write(result["content"])
    result["saved_path"] = str(out_path)
    return result


# ============ 从文件识别结构 → SMILES ============

class StructureExtractRequest(BaseModel):
    file_path: str


@app.post("/v1/structure/extract")
def api_extract_structure(req: StructureExtractRequest):
    """从结构/计算文件识别分子并返回 SMILES。

    支持：.mol .sdf .mol2 .pdb .xyz .cdxml（OpenBabel 直读）、
    .gjf（Cartesian 坐标）、.out/.log（最后一帧 orientation 坐标）。
    """
    from .structure_reader import extract_smiles_from_file
    safe_p = _guard_http_read_path(req.file_path)
    try:
        return extract_smiles_from_file(str(safe_p))
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except (ValueError, RuntimeError) as e:
        raise HTTPException(status_code=422, detail=str(e))


# ============ 输出解析 ============

def _guard_http_read_path(raw_path: str) -> Path:
    """Enforce validate_safe_path() and approvals isolation on HTTP read routes."""
    try:
        resolved = validate_safe_path(raw_path, must_exist=True, mode="read")
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=f"文件不存在：{raw_path}") from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    data_base = (Path(os.environ.get("GAUSSIAN_DATA_DIR") or settings.data_dir)).expanduser().resolve()
    for restricted in {(data_base / "approvals").resolve(), (settings.data_dir / "approvals").resolve()}:
        try:
            resolved.relative_to(restricted)
            raise HTTPException(status_code=403, detail="禁止通过 HTTP 接口读取人工授权密钥与凭证目录")
        except ValueError:
            continue
    return resolved


@app.post("/v1/gaussian-outputs/parse")
def api_parse_output(req: ParseOutputRequest):
    """解析 Gaussian .log/.out 输出。"""
    content = req.content
    filename = req.filename or "gaussian.log"
    max_log_mb = int(os.environ.get("GAUSSIAN_MAX_LOG_SIZE_MB", "100"))
    max_bytes = max_log_mb * 1024 * 1024

    if not content and req.file_path:
        path = _guard_http_read_path(req.file_path)
        if not path.exists():
            raise HTTPException(status_code=404, detail=f"文件不存在：{req.file_path}")
        if path.stat().st_size > max_bytes:
            raise HTTPException(
                status_code=413,
                detail=f"日志文件过大，超过限制 {max_log_mb} MB（防止 OOM）",
            )
        content, _ = read_text_smart(path)
        filename = path.name

    if not content:
        raise HTTPException(status_code=400, detail="必须提供 content 或 file_path")

    if len(content.encode("utf-8", errors="ignore")) > max_bytes:
        raise HTTPException(
            status_code=413,
            detail=f"日志文本过大，超过限制 {max_log_mb} MB（防止 OOM）",
        )

    result = parse_gaussian_log(content, filename=filename)
    return output_to_dict(result)


# ============ 任务管理 ============

@app.post("/v1/jobs")
def api_submit_job(req: SubmitJobRequest):
    """提交 Gaussian 任务（与 MCP 共用跨进程调度锁与三层执行授权校验）。"""
    try:
        validate_gjf(req.gjf_content, max_atoms=settings.max_atoms)
    except ValueError as exc:
        return {"ok": False, "error": f"GJF 校验未通过：{exc}"}

    use_mock = bool(
        req.mock_mode
        or os.environ.get("GAUSSIAN_MOCK_MODE", "").lower() in {"1", "true", "yes"}
    )
    if use_mock:
        return job_manager.submit(
            job_name=req.job_name,
            gjf_content=req.gjf_content,
            mem=req.mem,
            nproc=req.nproc,
            mock_mode=True,
            fail_scf=req.fail_scf,
            mock_duration=req.mock_duration,
        )

    from .execution_policy import (
        evaluate_real_content_authorization,
        run_preflight_check_content,
    )

    if req.dry_run:
        preflight = run_preflight_check_content(
            content=req.gjf_content,
            job_name=req.job_name,
            mem=req.mem,
            nproc=req.nproc,
        )
        return {
            "ok": bool(preflight.get("preflight_passed")),
            "dry_run": True,
            "preflight": preflight,
        }

    auth_eval = evaluate_real_content_authorization(
        content=req.gjf_content,
        integrity_token=req.integrity_token or req.auth_token,
        human_approval_token=req.human_approval_token,
        job_name=req.job_name,
        mem=req.mem,
        nproc=req.nproc,
        preflight_id=req.preflight_id,
        consume_human_token=True,
    )
    if not auth_eval.get("ok"):
        return {
            "ok": False,
            "rejected_layer": auth_eval.get("rejected_layer"),
            "error": auth_eval.get("error"),
            "authorization_audit": auth_eval.get("authorization_audit"),
        }

    return job_manager.submit(
        job_name=req.job_name,
        gjf_content=req.gjf_content,
        mem=req.mem,
        nproc=req.nproc,
        mock_mode=False,
        authorization_summary=auth_eval.get("authorization_audit"),
    )


@app.get("/v1/jobs")
def api_list_jobs(limit: int = 50):
    """列出所有任务。"""
    return {"jobs": job_manager.list_jobs(limit=limit)}


@app.get("/v1/jobs/{job_id}")
def api_get_job(job_id: str, log_tail_lines: int = 30):
    """获取任务状态（含实时进度）。"""
    job = job_manager.get_job(job_id, log_tail_lines=log_tail_lines)
    if not job:
        raise HTTPException(status_code=404, detail="任务不存在")
    return job


@app.post("/v1/jobs/{job_id}/stop")
def api_stop_job(job_id: str):
    """停止任务。"""
    return job_manager.stop_job(job_id)


# ============ BSE 基组 ============

@app.get("/v1/basis-sets")
def api_list_basis_sets(query: Optional[str] = None, family: Optional[str] = None,
                        elements: Optional[str] = None, limit: int = 50):
    """搜索/列出 BSE 基组。elements 为逗号分隔原子序数，如 6,7,8。"""
    try:
        elem_list = [int(e) for e in elements.split(",")] if elements else None
    except ValueError:
        raise HTTPException(status_code=400, detail="elements 必须为逗号分隔的整数")

    if query:
        results = basis_set_client.search(query, limit=limit)
    else:
        results = basis_set_client.list_basis_sets(family=family, elements=elem_list)
        results = results[:limit]
    return {"count": len(results), "basis_sets": results}


@app.get("/v1/basis-sets/{name}")
def api_get_basis(name: str, elements: str = "1,6,7,8", fmt: str = "gaussian94",
                  version: Optional[str] = None):
    """获取指定基组内容。elements 为逗号分隔原子序数。"""
    try:
        elem_list = [int(e) for e in elements.split(",")]
    except ValueError:
        raise HTTPException(status_code=400, detail="elements 必须为逗号分隔的整数")
    result = basis_set_client.get_basis(name, elem_list, fmt=fmt, version=version)
    if not result.get("ok"):
        raise HTTPException(status_code=404, detail=result.get("error", "获取失败"))
    return result


# ============ Sobko 知识库 ============

@app.get("/v1/sobko/status")
def api_sobko_status():
    """Sobko 知识库状态。"""
    return sobko_client.is_available()


@app.post("/v1/sobko/search")
def api_sobko_search(req: SobkoSearchRequest):
    """检索 Sobko 知识库（思想家公社 + Multiwfn 手册 + OPV 论文）。"""
    return sobko_client.search(
        query=req.query,
        top_k=req.top_k,
        source_types=req.source_types,
        software=req.software,
        topics=req.topics,
        authority_at_least=req.authority_at_least,
        include_images=req.include_images,
    )


@app.post("/v1/sobko/fetch")
def api_sobko_fetch(req: SobkoFetchRequest):
    """展开 Sobko source/chunk 上下文。"""
    return sobko_client.fetch(
        chunk_id=req.chunk_id,
        source_id=req.source_id,
        expand_prev_next=req.expand_prev_next,
    )


# ============ 后处理（Multiwfn + VMD） ============

@app.get("/v1/postprocess/capabilities")
def api_postprocess_capabilities():
    """检测后处理能力：formchk / Multiwfn / VMD 是否可用。

    M4: Multiwfn 版本由 probe_version() 真实抓 banner，抓不到返回 None，
    不再按 exe 存在硬报 "3.8"；并与 expected 主版本比对给出 matched 标记。
    """
    from .postprocess.multiwfn import probe_version as mwfn_probe_version

    formchk_ok = bool(settings.formchk_exe and Path(settings.formchk_exe).exists())
    multiwfn_ok = bool(settings.multiwfn_exe and Path(settings.multiwfn_exe).exists())
    vmd_ok = bool(settings.vmd_exe and Path(settings.vmd_exe).exists())

    detected_version = mwfn_probe_version() if multiwfn_ok else None
    expected_main = str(settings.expected_multiwfn_version or "3.8").split(".")[0]
    detected_main = detected_version.split(".")[0] if detected_version else None
    version_matched = detected_main == expected_main if detected_version else False

    return {
        "formchk": {
            "exists": formchk_ok,
            "path": str(settings.formchk_exe) if settings.formchk_exe else None,
        },
        "multiwfn": {
            "exists": multiwfn_ok,
            "path": str(settings.multiwfn_exe) if settings.multiwfn_exe else None,
            "version": detected_version,
            "expected_version": settings.expected_multiwfn_version,
            "version_matched": version_matched,
        },
        "vmd": {
            "exists": vmd_ok,
            "path": str(settings.vmd_exe) if settings.vmd_exe else None,
        },
        "max_grid_points": settings.postprocess_max_grid_points,
    }


@app.post("/v1/postprocess/tasks")
def api_create_postprocess_task(req: PostprocessRequest):
    """创建后处理任务（orbitals / esp / rdg / mo_levels）。

    输入源三选一：
    - job_id: 从已有 Gaussian 任务的 chk 后处理
    - chk_path: 直接指定 chk 文件
    - fchk_path: 直接指定 fchk 文件
    """
    if req.fchk_path:
        _guard_http_read_path(req.fchk_path)
    if req.chk_path:
        _guard_http_read_path(req.chk_path)
    try:
        task = postprocess_manager.create_task(req)
        # 异步执行：后台线程跑 run_task，立即返回 task_id 供前端轮询。
        # 大体系(如 ITIC fine grid) Multiwfn+VMD 可能数分钟，同步会超前端 30s 超时。
        import threading

        def _runner(tid: str, request):
            try:
                postprocess_manager.run_task(tid, request, enforce_sandbox=True)
            except Exception as e:  # 兜底：run_task 内部已设 failed，这里仅防线程崩溃
                try:
                    t = postprocess_manager._load(tid)
                    if t and t.status not in ("completed", "failed"):
                        t.status = "failed"
                        t.error = f"后台执行未捕获异常: {e}"
                        t.finished_at = time.time()
                        postprocess_manager._save(t)
                except Exception:
                    pass

        threading.Thread(
            target=_runner, args=(task.task_id, req), daemon=True, name=f"pp-{task.task_id}"
        ).start()
        return {
            "ok": True,
            "task_id": task.task_id,
            "status": task.status,
            "poll": f"GET /v1/postprocess/tasks/{task.task_id}",
            "message": "任务已提交，后台执行中；请轮询 GET /v1/postprocess/tasks/{task_id} 查看进度与产物。",
        }
    except (FileNotFoundError, ValueError) as e:
        raise HTTPException(status_code=422, detail=str(e))


@app.get("/v1/postprocess/tasks")
def api_list_postprocess_tasks(limit: int = 50):
    """列出后处理任务。"""
    return {"tasks": postprocess_manager.list_tasks(limit=limit)}


@app.get("/v1/postprocess/tasks/{task_id}")
def api_get_postprocess_task(task_id: str):
    """获取后处理任务状态。"""
    task = postprocess_manager.get_task(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="任务不存在")
    return task


# ============ 关键词参考 ============

@app.get("/v1/keywords")
def api_keywords(query: Optional[str] = None, category: Optional[str] = None):
    """Gaussian 关键词参考。query 搜索，category 按分类列出。"""
    if query:
        return {"results": search_keywords(query)}
    if category:
        return {"category": category, "results": get_category(category)}
    return {"categories": get_all_categories()}


@app.get("/v1/doctor")
def api_doctor(check_path: Optional[str] = None):
    """只读环境自检诊断端点（等价于 `gp doctor --json`）。"""
    return run_doctor(check_path=check_path)


@app.get("/v1/audit/export")
def api_audit_export(
    format: str = "json",
    limit: int = 100,
    event_type: Optional[str] = None,
    verify_chain: bool = True,
):
    """只读脱敏执行审计日志导出（含 SHA-256 哈希链校验；绝不返回密钥或明文授权令牌）。"""
    fmt = (format or "json").strip().lower()
    if fmt not in {"json", "jsonl", "csv"}:
        raise HTTPException(status_code=400, detail="format 必须为 json、jsonl 或 csv")
    if fmt == "json":
        return read_audit_entries(limit=limit, event_type=event_type, verify_chain=verify_chain)
    text = export_audit_report(fmt=fmt, limit=limit, event_type=event_type, verify_chain=verify_chain)
    media = "text/csv; charset=utf-8" if fmt == "csv" else "application/x-ndjson; charset=utf-8"
    return PlainTextResponse(content=text, media_type=media)


# ============ 错误诊断 ============

@app.post("/v1/diagnose")
def api_diagnose(req: DiagnoseRequest):
    """错误诊断：匹配内置错误库 + Sobko 检索解决方案。"""
    diagnoses = [
        {**item, "type": item.get("source", "builtin")}
        for item in diagnose_error_text(req.error_text, log_tail=req.log_tail)
    ]

    # Sobko 检索相关解决方案
    sobko_results = []
    try:
        sobko_resp = sobko_client.search(
            query=f"Gaussian 错误 {req.error_text[:100]} 解决方案",
            top_k=5,
        )
        if sobko_resp.get("ok"):
            sobko_results = sobko_resp.get("results", [])
    except Exception:
        pass

    return {
        "error_text": req.error_text,
        "diagnoses": diagnoses,
        "sobko_evidence": sobko_results,
    }


# ============ 启动 ============

def main():
    """启动 FastAPI 后端。

    必须 workers=1：ChemComputeScheduler 是进程内单例，
    多 worker 会各自有一份 scheduler，互斥约束直接失效。
    """
    import uvicorn
    uvicorn.run(
        "backend.app:app",
        host=settings.host,
        port=settings.port,
        workers=1,
        log_level="info",
    )


if __name__ == "__main__":
    main()

"""Gaussian 任务管理器：提交、监控、停止、串行队列。

用户硬约束：严禁并行多任务，必须串行。提交时若有任务在运行则拒绝。
任务信息持久化到 data_dir/jobs/<job_id>.json。
"""
from __future__ import annotations

import json
import logging
import os
import signal
import subprocess
import time
import uuid
from collections import deque
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Dict, List, Optional

logger = logging.getLogger("gaussian-dsh-backend")

from .audit_log import record_audit_event
from .config import settings
from .encoding_utils import decode_bytes_smart
from .gaussian_output import parse_gaussian_log
from .process_utils import pid_alive, kill_process_tree, pid_is_same_instance, pid_create_time
from .resource_scheduler import chem_scheduler, ResourceBusyError


@dataclass
class GaussianJob:
    """一个 Gaussian 计算任务。"""
    job_id: str
    job_name: str
    status: str = "pending"  # pending/running/completed/failed/stopped
    gjf_path: str = ""
    log_path: str = ""
    chk_path: str = ""
    pid: Optional[int] = None
    pid_start_time: Optional[float] = None  # B9: 提交时记录进程创建时间，防 PID 复用误杀
    created_at: float = field(default_factory=time.time)
    started_at: Optional[float] = None
    finished_at: Optional[float] = None
    error: Optional[str] = None
    # 运行时解析
    current_step: Optional[int] = None
    last_energy: Optional[float] = None
    log_tail: str = ""
    # V5.1: 明确区分模拟计算与真实 Gaussian 计算 + 授权审计摘要
    is_simulated: bool = False
    execution_mode: str = "gaussian16"  # "gaussian16" | "mock_simulation"
    simulated_energy: Optional[float] = None
    simulation_warning: Optional[str] = None
    authorization_summary: Optional[Dict] = None
    exit_code: Optional[int] = None
    input_sha256: Optional[str] = None


class JobManager:
    """任务管理器（单例，支持跨进程状态协调与原子落盘）。"""

    def __init__(self) -> None:
        self._explicit_jobs_dir: Optional[Path] = None
        self.jobs_dir.mkdir(parents=True, exist_ok=True)
        self._processes: Dict[str, subprocess.Popen] = {}
        # R5a: Popen 成功后的运行态 job 对象（磁盘主记录可能因写盘失败仍停在 pending/pid=None），
        # 用于当前进程内进程退出时统一 finalize、释放 lease，不依赖磁盘记录。
        self._running_jobs: Dict[str, GaussianJob] = {}

    @property
    def jobs_dir(self) -> Path:
        if self._explicit_jobs_dir is not None:
            d = self._explicit_jobs_dir
        else:
            env_dir = os.environ.get("GAUSSIAN_DATA_DIR")
            d = (Path(env_dir) if env_dir else settings.data_dir) / "jobs"
        d.mkdir(parents=True, exist_ok=True)
        return d

    @jobs_dir.setter
    def jobs_dir(self, value: Path) -> None:
        self._explicit_jobs_dir = Path(value)

    @staticmethod
    def _work_dir() -> Path:
        env_w = os.environ.get("GAUSSIAN_WORK_DIR")
        w = Path(env_w) if env_w else settings.work_dir
        w.mkdir(parents=True, exist_ok=True)
        return w

    def _job_file(self, job_id: str) -> Path:
        return self.jobs_dir / f"{job_id}.json"

    def _save(self, job: GaussianJob) -> None:
        """原子写盘，防止跨进程并发读取到半截 JSON。"""
        target = self._job_file(job.job_id)
        target.parent.mkdir(parents=True, exist_ok=True)
        tmp = target.with_name(f".{job.job_id}.{os.getpid()}.tmp")
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(asdict(job), f, ensure_ascii=False, indent=2)
        os.replace(tmp, target)

    def _recover_file(self, job_id: str) -> Path:
        return self.jobs_dir / f"{job_id}.recover.json"

    def _write_pid_recover(self, job: GaussianJob) -> bool:
        """R5/R5c: Popen 成功但完整 _save 失败时，落一份最小 pid 恢复记录。
        返回是否成功建立 pid 持久化凭据；失败时调用方应明确标注不可重启恢复，不能假装可恢复。"""
        try:
            data = {
                "job_id": job.job_id,
                "job_name": job.job_name,
                "status": "running",
                "pid": job.pid,
                "pid_start_time": job.pid_start_time,
                "gjf_path": job.gjf_path,
                "log_path": job.log_path,
                "chk_path": job.chk_path,
                "started_at": job.started_at,
                "is_simulated": job.is_simulated,
                "execution_mode": job.execution_mode,
                "recover": True,
            }
            target = self._recover_file(job.job_id)
            tmp = target.with_name(f".{job.job_id}.{os.getpid()}.recover.tmp")
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False, indent=2)
            os.replace(tmp, target)
            return True
        except Exception:
            return False

    def _clear_pid_recover(self, job_id: str) -> None:
        try:
            p = self._recover_file(job_id)
            if p.exists():
                p.unlink()
        except Exception:
            pass

    def _load_recover(self, job_id: str) -> Optional[Dict]:
        try:
            p = self._recover_file(job_id)
            if not p.exists():
                return None
            with open(p, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return None

    def _load(self, job_id: str) -> Optional[GaussianJob]:
        path = self._job_file(job_id)
        if not path.exists():
            return None
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        valid_keys = GaussianJob.__dataclass_fields__.keys()
        filtered = {k: v for k, v in data.items() if k in valid_keys}
        return GaussianJob(**filtered)

    def list_jobs(self, limit: int = 50) -> List[Dict]:
        """列出所有任务（按创建时间倒序）。R5b: 排除 *.recover.json，避免同一 job 重复出现。"""
        files = [
            p for p in self.jobs_dir.glob("*.json")
            if not p.name.endswith(".recover.json")
        ]
        files = sorted(files, key=lambda p: p.stat().st_mtime, reverse=True)
        jobs = []
        for f in files[:limit]:
            try:
                with open(f, "r", encoding="utf-8") as fh:
                    jobs.append(json.load(fh))
            except Exception:
                continue
        return jobs

    @staticmethod
    def _tail_lines(path: Path, n: int) -> List[str]:
        """N11: 有界尾读，只保留最后 n 行，并自动兼容 UTF-8 / GB18030。"""
        try:
            with open(path, "rb") as f:
                raw_lines = list(deque(f, maxlen=n))
            return [decode_bytes_smart(ln)[0].rstrip("\r\n") for ln in raw_lines]
        except Exception:
            return []

    @staticmethod
    def _log_normal_termination(log_path: str) -> bool:
        """R4: 判断任务是否最终成功。

        不能用"整份日志含 Normal termination 子串"——链式任务前段 Link1 成功、后段 Error
        时仍会误报 completed。改为有界尾读最后一段，取【最后一个】termination event：
        只有最后一个是 Normal termination、且其后没有 Error termination 才算成功。
        """
        try:
            p = Path(log_path)
            if not p.exists():
                return False
            with open(p, "rb") as f:
                tail_bytes = list(deque(f, maxlen=400))
            text = "\n".join(decode_bytes_smart(b)[0] for b in tail_bytes)
            # 按出现位置取最后一个终止标记
            norm_pos = text.rfind("Normal termination of Gaussian")
            err_pos = text.rfind("Error termination")
            if norm_pos == -1:
                return False
            # Error 出现在最后一个 Normal 之后 → 最终失败
            if err_pos != -1 and err_pos > norm_pos:
                return False
            return True
        except Exception:
            return False

    def _finalize_if_dead(self, job: GaussianJob, trust_handle: bool = False) -> bool:
        """若 running 任务的进程已退出，按日志落为 completed/failed 并释放 lease。

        V5.1 跨进程一致性保护：回写终态前先复查磁盘主记录，若另一进程（如 DSH UI 与 MCP Server）
        已将其标记为 stopped/completed/failed，直接采纳磁盘终态而不覆写。
        """
        # 优先检查磁盘是否已由其他进程落终态
        try:
            disk_job = self._load(job.job_id)
            if disk_job and disk_job.status in {"stopped", "completed", "failed"}:
                job.status = disk_job.status
                job.finished_at = disk_job.finished_at
                job.error = disk_job.error
                self._release_lease(job.job_id)
                proc = self._processes.pop(job.job_id, None)
                if proc is not None:
                    try:
                        proc.wait(timeout=0.5)
                    except Exception:
                        pass
                return True
        except Exception:
            pass

        if job.status != "running":
            return False
        if not trust_handle and job.pid and self._pid_alive(job.pid):
            # PID 存活时再做实例校验：明确不匹配(False)说明原 Gaussian 已退出、PID 被复用，
            # 落到下面 finalize；True 或 None(不可判定)都保守视为仍在运行，不终结、不释放 lease。
            inst = pid_is_same_instance(job.pid, job.pid_start_time)
            if inst is not False:
                return False
        # 进程已退出：以日志 Normal termination 为准，而不是无条件判 failed（M1）
        proc = self._processes.pop(job.job_id, None)
        if proc is not None:
            try:
                rc = proc.wait(timeout=0.5)
            except Exception:
                rc = proc.poll()
            job.exit_code = int(rc) if isinstance(rc, int) and not isinstance(rc, bool) else None
        job.finished_at = time.time()
        if self._log_normal_termination(job.log_path):
            job.status = "completed"
            job.error = None
        else:
            job.status = "failed"
            job.error = "进程已退出但日志未检测到 Normal termination"
        self._release_lease(job.job_id)
        self._save(job)
        record_audit_event(
            "job_finalized",
            job_id=job.job_id,
            job_name=job.job_name,
            input_sha256=job.input_sha256,
            approved_by=(job.authorization_summary or {}).get("approved_by") if isinstance(job.authorization_summary, dict) else None,
            execution_mode=job.execution_mode,
            exit_code=job.exit_code,
            status=job.status,
            detail=job.error,
        )
        return True

    def _reap_ram_jobs(self) -> None:
        """R5a: 磁盘主记录写盘失败仍停在 pending/pid=None 时，用内存运行态 job 在进程退出时
        统一终态回收：判 completed/failed、释放 lease、清 recover，避免当前进程内 lease 永久 busy。"""
        done: List[str] = []
        for job_id, job in list(self._running_jobs.items()):
            proc = self._processes.get(job_id)
            try:
                exited = proc is not None and proc.poll() is not None
            except Exception:
                exited = job.pid is not None and not self._pid_alive(job.pid)
            if exited:
                # Popen handle 已确认退出：信任句柄，不用裸 PID 复存活检测否决；
                # 只有真正落终态才清 recover/移出内存，避免 lease 丢失。
                finalized = self._finalize_if_dead(job, trust_handle=True)
                if finalized:
                    self._clear_pid_recover(job_id)
                    done.append(job_id)
        for job_id in done:
            self._running_jobs.pop(job_id, None)
            self._processes.pop(job_id, None)

    def _release_lease(self, owner_id: str) -> None:
        """安全释放本 owner 持有的计算 lease（无持有则无副作用）。"""
        try:
            chem_scheduler.release(owner_id)
        except Exception:
            pass

    @staticmethod
    def _normalize_chk(content: str, chk_path: Path) -> str:
        """R1/N4/R1b: 按每个 --Link1-- 段局部规范化 chk，只调整 %chk 与 %nosave 的相对顺序，
        绝不搬动 %mem/%nproc/%rwf 等其他 Link0 指令（避免改变别的 scratch 文件相对 nosave 的保留语义）。

        - 大小写不敏感替换该段【所有】%chk 行为任务 chk_path；
        - %NoSave 删除其之前命名的 scratch/chk，因此段内保证 %nosave 在 %chk 前；
        - 仅主段（第一段）在缺 chk 时插入，插到最后一个 nosave 之后；其他段不新增 chk。
        """
        chk_line = f"%chk={chk_path}"
        chk_re = re.compile(r"^\s*%chk\s*=", re.IGNORECASE)
        nosave_re = re.compile(r"^\s*%nosave\b", re.IGNORECASE)
        link1_re = re.compile(r"^\s*--link1--\s*$", re.IGNORECASE)

        def fix_seg(seg: List[str], allow_insert: bool) -> List[str]:
            # 1) 替换本段所有 chk 行
            chk_idx = [i for i, l in enumerate(seg) if chk_re.match(l)]
            for i in chk_idx:
                seg[i] = chk_line
            nosave_idx = [i for i, l in enumerate(seg) if nosave_re.match(l)]

            # 2) 仅主段缺 chk 时插入：最后一个 nosave 之后；无 nosave 放到首个 % 指令前
            if not chk_idx and allow_insert:
                if nosave_idx:
                    insert_at = nosave_idx[-1] + 1
                else:
                    insert_at = next(
                        (i for i, l in enumerate(seg) if l.strip().startswith("%")), 0
                    )
                seg.insert(insert_at, chk_line)
                chk_idx = [insert_at]

            # 3) 局部保证 nosave 在 chk 前：若 chk 落在最后一个 nosave 之前，仅把 chk 行移到其后，
            #    其他行（%mem/%nproc/%rwf…）原位不动。
            if nosave_idx and chk_idx:
                last_n = nosave_idx[-1]
                if any(c < last_n for c in chk_idx):
                    moved = [seg[i] for i in chk_idx]
                    for i in sorted(chk_idx, reverse=True):
                        del seg[i]
                    nn = [i for i, l in enumerate(seg) if nosave_re.match(l)]
                    anchor = nn[-1] + 1 if nn else 0
                    for j, cl in enumerate(moved):
                        seg.insert(anchor + j, cl)
            return seg

        # 按 --Link1-- 切块，保留分隔行
        blocks: List[tuple] = []
        cur: List[str] = []
        for ln in content.splitlines():
            if link1_re.match(ln.strip()):
                blocks.append(("seg", cur))
                blocks.append(("sep", [ln]))
                cur = []
            else:
                cur.append(ln)
        blocks.append(("seg", cur))

        out_lines: List[str] = []
        first = True
        for kind, seg in blocks:
            if kind == "sep":
                out_lines.extend(seg)
            else:
                out_lines.extend(fix_seg(seg, allow_insert=first))
                first = False
        return "\n".join(out_lines)

    def has_running(self) -> bool:
        """是否有任务在运行（检查进程存活；顺带把已死任务落终态）。"""
        # R5a: 先用内存运行态回收已退出但磁盘记录写失败的任务，释放 lease
        self._reap_ram_jobs()
        # R5: 内存句柄兜底——磁盘记录因写盘失败停在 pending 时，只要 Popen 句柄仍存活就算占用，
        # 避免第二个 Gaussian 并发提交。
        for proc in self._processes.values():
            try:
                if proc is not None and proc.poll() is None:
                    return True
            except Exception:
                continue
        for job in self.list_jobs():
            if job["status"] != "running" or not job.get("pid"):
                continue
            j = self._load(job["job_id"])
            if not j:
                continue
            # R9: 不再用裸 pid_alive() 短路——那样 PID 被其他程序复用时会永久判 running、
            # 队列卡死，且与 get_job() 路径状态不一致。统一走带实例三态的 _finalize_if_dead：
            # 它返回 False(仍在运行/不可判定) 才算占用；明确 PID 复用或已退出则落终态释放 lease。
            if not self._finalize_if_dead(j):
                return True
        return False

    @staticmethod
    def _pid_alive(pid: int) -> bool:
        """检查进程是否存活（委托给统一的 process_utils.pid_alive）。"""
        return pid_alive(pid)

    def reconcile(self) -> Dict[str, int]:
        """后端启动时调用：扫描持久化的 running 任务，接管或清理。

        - PID 存活：adopt 为 running（不重复启动，保留原进程）
        - PID 已死：读 log 判断 completed / failed

        Returns:
            {"adopted": n, "completed": n, "failed": n}
        """
        stats = {"adopted": 0, "completed": 0, "failed": 0}
        seen: set = set()

        def _adopt_or_finalize(job: GaussianJob, pid: Optional[int]) -> None:
            # R5a/R9: PID 实例三态，不能把 None(不可判定) 当成"不匹配"：
            #   same_instance is False → 明确 PID 被复用，按原进程已结束 finalize；
            #   same_instance is True  → 确属原 Gaussian，adopt + 重新占 lease；
            #   same_instance is None  → 创建时间缺失/取不到，不可判定，【保守视为仍运行】，
            #                            同样 adopt + 占 lease，只记 warning，绝不误判结束放行第二个 Gaussian。
            alive = bool(pid and self._pid_alive(pid))
            same_instance = (
                pid_is_same_instance(pid, job.pid_start_time) if alive else False
            )
            if alive and same_instance is not False:
                # 进程还活着（实例确认或不可判定）：接管，不重复启动
                job.status = "running"
                self._processes[job.job_id] = None  # 无 Popen 句柄，但标记为被接管
                # 重启后内存 lease 丢失，重新为该任务占用 gaussian lease（B1）；
                # 若已被别的任务占用则不抢占，仅保留任务记录。
                try:
                    chem_scheduler.acquire(job.job_id, "gaussian")
                except ResourceBusyError:
                    pass
                stats["adopted"] += 1
                if same_instance is None:
                    logger.warning(
                        "Job %s: PID %d 存活但创建时间不可校验，保守视为原 Gaussian 仍在运行并保留 lease",
                        job.job_id, pid,
                    )
            else:
                # 不存活，或明确 PID 复用：按原进程已结束，统一终态判据（最后一个 Normal/Error），
                # 不把前序 Link1 的正常结束误当成整任务成功。
                job.finished_at = time.time()
                if self._log_normal_termination(job.log_path):
                    job.status = "completed"
                    job.error = None
                    stats["completed"] += 1
                else:
                    job.status = "failed"
                    job.error = "后端重启时进程已终止/疑似PID复用，日志未检测到完整 Normal termination"
                    stats["failed"] += 1
            self._save(job)
            self._clear_pid_recover(job.job_id)

        # 主 JSON 记录：非 running/缺 pid 时用 R5 最小恢复文件补齐
        for job_data in self.list_jobs():
            job_id = job_data["job_id"]
            seen.add(job_id)
            job = self._load(job_id)
            rec = self._load_recover(job_id)
            if job is None:
                # 主记录缺失但有 recover：用 recover 重建一个可接管的 job
                if rec:
                    job = GaussianJob(
                        job_id=job_id,
                        job_name=rec.get("job_name", "recovered"),
                        status="running",
                        gjf_path=rec.get("gjf_path", ""),
                        log_path=rec.get("log_path", ""),
                        chk_path=rec.get("chk_path", ""),
                        pid=rec.get("pid"),
                        pid_start_time=rec.get("pid_start_time"),
                        started_at=rec.get("started_at"),
                    )
                else:
                    continue
            else:
                # R5: recover 只补 pending 或 running+缺 pid；终态（completed/failed/stopped）
                # 主记录永远优先，绝不用 stale recover 把已结束任务复活成 running、重新占 lease。
                if rec and job.status == "pending" and not job.pid:
                    job.pid = rec.get("pid") or job.pid
                    job.pid_start_time = rec.get("pid_start_time") or job.pid_start_time
                    job.log_path = rec.get("log_path") or job.log_path
                    job.gjf_path = rec.get("gjf_path") or job.gjf_path
                    job.chk_path = rec.get("chk_path") or job.chk_path
                    job.status = "running"
                elif rec and job.status == "running" and not job.pid:
                    job.pid = rec.get("pid") or job.pid
                    job.pid_start_time = rec.get("pid_start_time") or job.pid_start_time
                elif rec:
                    # 终态主记录 + 残留 recover：清掉残留，不复活
                    self._clear_pid_recover(job_id)
            if job.status != "running" or not job.pid:
                continue
            _adopt_or_finalize(job, job.pid)

        # 仅有 recover 文件、主 JSON 都不存在的极端孤儿
        for p in self.jobs_dir.glob("*.recover.json"):
            rid = p.name[: -len(".recover.json")]
            if rid in seen:
                continue
            rec = self._load_recover(rid)
            if not rec or not rec.get("pid"):
                continue
            job = GaussianJob(
                job_id=rid,
                job_name=rec.get("job_name", "recovered"),
                status="running",
                gjf_path=rec.get("gjf_path", ""),
                log_path=rec.get("log_path", ""),
                chk_path=rec.get("chk_path", ""),
                pid=rec.get("pid"),
                pid_start_time=rec.get("pid_start_time"),
                started_at=rec.get("started_at"),
            )
            _adopt_or_finalize(job, job.pid)
        return stats

    def submit(self, job_name: str, gjf_content: str, mem: Optional[str] = None,
               nproc: Optional[int] = None, mock_mode: bool = False,
               fail_scf: bool = False, mock_duration: float = 0.5,
               authorization_summary: Optional[Dict] = None) -> Dict:
        """提交一个 Gaussian 任务（跨进程串行：统一 lease 互斥，若有运行中任务则拒绝）。

        支持 mock_mode 模拟运行，用于自动化生命周期测试和安全校验；
        真实 g16.exe 计算必须满足 GAUSSIAN_ALLOW_REAL_EXECUTION 显式授权。
        返回任务信息字典。
        """
        # M6: 内存 hard 阈值时拒绝新任务（不杀已有进程）
        from .memory_guard import memory_guard
        if not memory_guard.can_accept_compute():
            snap = memory_guard.snapshot()
            return {
                "ok": False,
                "error": (
                    f"后端内存已达 hard 阈值（RSS {snap['rss_mb']}MB >= {snap['hard_mb']}MB），"
                    "为保护运行中的计算与系统内存，暂不接受新 Gaussian 任务。"
                    "请等待后端释放或重启后端（正在运行的任务会被 reconcile 接管）。"
                ),
            }

        # 重启孤儿兜底：快速预检是否有运行中任务
        if self.has_running():
            return {"ok": False, "error": "已有 Gaussian 任务在运行，必须串行执行。请等待当前任务完成后再提交。"}

        job_id = uuid.uuid4().hex[:12]
        safe_name = re.sub(r"[^\w\-.]", "_", job_name.strip()) or "gaussian_job"
        work_dir = self._work_dir()
        gjf_path = work_dir / f"{safe_name}_{job_id}.gjf"
        log_path = work_dir / f"{safe_name}_{job_id}.log"
        chk_path = work_dir / f"{safe_name}_{job_id}.chk"

        # B7: 提交边界校验 GJF（原子数 / 资源 / 电荷多重度），禁止原文绕过
        from .gaussian_input import validate_gjf
        try:
            validate_gjf(gjf_content, max_atoms=settings.max_atoms)
        except ValueError as e:
            return {"ok": False, "error": f"GJF 校验未通过：{e}"}

        # 选择命令：mock 进程还是真实 g16.exe
        use_mock = mock_mode or os.environ.get("GAUSSIAN_MOCK_MODE", "").lower() in {"1", "true", "yes"}
        exec_mode = "mock_simulation" if use_mock else "gaussian16"

        # B1 / V5.1: 跨进程原子获取 gaussian lease（内核文件锁串行，杜绝 DSH 与 MCP 双客户端并发竞争）
        try:
            chem_scheduler.acquire(job_id, "gaussian")
        except ResourceBusyError as e:
            return {"ok": False, "error": f"计算资源被占用，无法提交：{e}"}

        # 二次核查（持跨进程 lease 后）：防止孤儿残留任务未持有 lease 时发生竞态
        if self.has_running():
            self._release_lease(job_id)
            return {"ok": False, "error": "已有 Gaussian 任务在运行，必须串行执行。请等待当前任务完成后再提交。"}

        import hashlib
        content_sha = hashlib.sha256(gjf_content.encode("utf-8")).hexdigest()
        job = GaussianJob(
            job_id=job_id,
            job_name=safe_name,
            status="pending",
            gjf_path=str(gjf_path),
            log_path=str(log_path),
            chk_path=str(chk_path),
            is_simulated=bool(use_mock),
            execution_mode=exec_mode,
            simulation_warning=(
                "MOCK SIMULATION ONLY: Executed via backend.mock_worker (NOT real g16.exe). "
                "Do NOT treat simulated energies as real Gaussian calculation results."
                if use_mock
                else None
            ),
            authorization_summary=authorization_summary,
            input_sha256=content_sha,
        )

        proc_started = False
        try:
            self._save(job)
            # R1/N4: 规范化 %Chk 路径并保证 %NoSave 在 %Chk 前
            content = self._normalize_chk(gjf_content, chk_path)
            # R11: splitlines()+join 会吞掉 GJF 末尾空行；Gaussian 要求坐标块后留一个空行结束，
            # 否则 L101 报 "End of file in ZSymb"。统一规范为坐标行后恰好一个空行。
            content = content.rstrip("\n") + "\n\n"
            with open(gjf_path, "w", encoding="utf-8", newline="\n") as f:
                f.write(content)

            if use_mock:
                import sys
                if getattr(sys, "frozen", False):
                    cmd = [
                        sys.executable,
                        "--mock-worker",
                        str(gjf_path),
                        str(log_path),
                        "--duration",
                        str(mock_duration),
                    ]
                else:
                    cmd = [
                        sys.executable,
                        "-m",
                        "backend.mock_worker",
                        str(gjf_path),
                        str(log_path),
                        "--duration",
                        str(mock_duration),
                    ]
                if fail_scf:
                    cmd.append("--fail-scf")
            else:
                from .execution_policy import is_real_execution_authorized
                if not is_real_execution_authorized():
                    raise PermissionError(
                        "真实 Gaussian 计算（g16.exe）被安全策略拦截：宿主未开启 GAUSSIAN_ALLOW_REAL_EXECUTION=true 显式物理授权。"
                        "当前环境仅支持预检检查 (preflight)、dry-run 或模拟测试 (mock_mode=True)。"
                    )
                cmd = [settings.gaussian_exe, str(gjf_path), str(log_path)]

            # 构建子进程环境变量，确保 mock_worker 与 Python 依赖在任意工作目录下均可正确导入
            sub_env = os.environ.copy()
            repo_root = str(Path(__file__).resolve().parent.parent)
            existing_pp = sub_env.get("PYTHONPATH", "")
            sub_env["PYTHONPATH"] = f"{repo_root}{os.pathsep}{existing_pp}" if existing_pp else repo_root

            creationflags = 0
            if os.name == "nt":
                # CREATE_NO_WINDOW；CREATE_NEW_PROCESS_GROUP 只用于与后端控制台解耦
                creationflags = subprocess.CREATE_NO_WINDOW | 0x00000200
            proc = subprocess.Popen(
                cmd,
                cwd=str(work_dir),
                env=sub_env,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                close_fds=True,
                creationflags=creationflags,
            )
            proc_started = True
            job.pid = proc.pid
            job.pid_start_time = pid_create_time(proc.pid)
            job.status = "running"
            job.started_at = time.time()
            self._processes[job_id] = proc
            self._running_jobs[job_id] = job
            try:
                self._save(job)
                self._clear_pid_recover(job_id)
            except Exception:
                if not self._write_pid_recover(job):
                    job.error = "运行状态与恢复凭据均写盘失败：进程仍在运行，但重启后可能无法接管"
            record_audit_event(
                "job_submitted",
                job_id=job.job_id,
                job_name=job.job_name,
                input_sha256=job.input_sha256,
                token_fingerprint=(authorization_summary or {}).get("human_token_fingerprint") if isinstance(authorization_summary, dict) else None,
                approved_by=(authorization_summary or {}).get("approved_by") if isinstance(authorization_summary, dict) else None,
                execution_mode=job.execution_mode,
                command=cmd,
                status=job.status,
                detail=f"pid={job.pid}",
            )
            return {"ok": True, "job": asdict(job)}
        except Exception as exc:
            if proc_started:
                job.status = "running"
                self._running_jobs[job_id] = job
                try:
                    self._save(job)
                    self._clear_pid_recover(job_id)
                except Exception:
                    if not self._write_pid_recover(job):
                        job.error = f"启动后状态与恢复凭据写盘失败（进程仍在运行，重启后可能丢失）：{exc}"
                return {"ok": True, "job": asdict(job)}
            self._release_lease(job_id)
            job.status = "failed"
            job.error = f"启动失败：{exc}"
            try:
                self._save(job)
            except Exception:
                pass
            return {"ok": False, "error": job.error, "job": asdict(job)}

    def get_job(self, job_id: str, log_tail_lines: int = 30) -> Optional[Dict]:
        """获取任务状态（含实时解析与跨进程状态同步）。"""
        # R5a: 先回收已退出的内存运行态任务，再读取
        self._reap_ram_jobs()
        job = self._load(job_id)
        # V5.1: 若磁盘主记录已进入终态（stopped/completed/failed），绝不用本地内存副本覆盖
        if job and job.status in {"stopped", "completed", "failed"}:
            self._running_jobs.pop(job_id, None)
            self._processes.pop(job_id, None)
        elif job_id in self._running_jobs:
            # R5a: 磁盘主记录写盘失败停在 pending 时，用内存运行态对象返回真实状态
            job = self._running_jobs[job_id]
        if not job:
            return None

        # 若标记 running 但进程已死，用统一判据落终态（M1，含 lease 释放）
        if job.status == "running":
            self._finalize_if_dead(job)

        # N11: log_tail_lines<=0 表示调用方不要日志尾部，直接返回空、不读整份日志；
        # >0 时用有界尾读，只取最后 n 行做进度/能量解析，避免大日志整份加载。
        if log_tail_lines and log_tail_lines > 0 and Path(job.log_path).exists():
            try:
                tail = self._tail_lines(Path(job.log_path), log_tail_lines)
                job.log_tail = "\n".join(tail)
                window = "\n".join(tail)
                if "[MOCK_" in window or "MOCK_WORKER_SIMULATION" in window:
                    job.is_simulated = True
                    job.execution_mode = "mock_simulation"
                # 当前优化步数（尾部窗口内最新值）
                step_matches = re.findall(r"Optimization cycle\s+(\d+)", window)
                if step_matches:
                    job.current_step = int(step_matches[-1])
                # 最新能量（尾部窗口内最新值）：模拟计算严格隔离至 simulated_energy，不得填入 last_energy
                energy_matches = re.findall(r"SCF Done:\s+E\(\S+\)\s*=\s*(-?[\d.]+)", window)
                if energy_matches:
                    val = float(energy_matches[-1])
                    if job.is_simulated:
                        job.simulated_energy = val
                        job.last_energy = None
                        if not job.simulation_warning:
                            job.simulation_warning = (
                                "MOCK SIMULATION ONLY: Simulated energy is isolated in 'simulated_energy'; "
                                "'last_energy' is withheld (None)."
                            )
                    else:
                        job.last_energy = val
            except Exception:
                pass
        else:
            job.log_tail = ""

        data = asdict(job)
        data["real_gaussian_result"] = not job.is_simulated
        return data

    def stop_job(self, job_id: str) -> Dict:
        """停止任务（支持跨进程停止与重复终止保护）。"""
        job = self._load(job_id)
        ram_job = self._running_jobs.get(job_id)
        if job and job.status in {"stopped", "completed", "failed"}:
            self._running_jobs.pop(job_id, None)
            self._processes.pop(job_id, None)
        elif ram_job is not None:
            # R5a: 主记录写盘失败仍停在 pending/pid=None 时，用内存运行态对象接管停止；
            # 内存对象才是真实的 running+pid 来源。
            job = ram_job
        if not job:
            return {"ok": False, "error": "任务不存在"}
        if job.status != "running":
            return {
                "ok": False,
                "error": f"任务当前状态为 {job.status}，无法重复停止或终止非运行中任务。",
                "job": asdict(job),
            }

        # B9: 终止进程树（g16.exe 可能有子进程 l101.exe 等），并复核进程确实消失，
        # 未确认结束不得写入 stopped，避免 taskkill 失败/PID 复用时误报成功。
        # N8: 统一初始化错误信息变量，杜绝回退路径引用未赋值的 result 造成 UnboundLocalError。
        target_pid = job.pid
        kill_detail = "未执行终止"
        kill_ok = False
        if target_pid:
            # B9: 先做 PID 实例身份核对；创建时间不符说明 PID 已被复用，拒绝终止以免误杀
            identity = pid_is_same_instance(target_pid, job.pid_start_time)
            if identity is False:
                return {
                    "ok": False,
                    "error": (
                        f"PID {target_pid} 的创建时间与提交记录不符，疑似 PID 已被其他程序复用，"
                        "为避免误杀已跳过终止，请人工核对该进程。"
                    ),
                    "job": asdict(job),
                }
            if os.name == "nt":
                try:
                    result = subprocess.run(
                        ["taskkill", "/F", "/T", "/PID", str(target_pid)],
                        capture_output=True, timeout=10,
                    )
                    kill_ok = (result.returncode == 0)
                    err_txt, _ = decode_bytes_smart(result.stderr or b"")
                    out_txt, _ = decode_bytes_smart(result.stdout or b"")
                    kill_detail = (err_txt or out_txt or "taskkill").strip()
                except Exception as tk_exc:
                    try:
                        os.kill(target_pid, signal.SIGTERM)
                        kill_ok = True
                        kill_detail = f"taskkill 不可用，已尝试 os.kill：{tk_exc}"
                    except Exception as kill_exc:
                        kill_ok = False
                        kill_detail = f"taskkill 与 os.kill 均失败：{tk_exc}; {kill_exc}"
            else:
                try:
                    os.kill(target_pid, signal.SIGTERM)
                    kill_ok = True
                    kill_detail = "SIGTERM"
                except ProcessLookupError:
                    kill_ok = True
                    kill_detail = "process already exited"
                except Exception as kill_exc:
                    kill_ok = False
                    kill_detail = f"os.kill(SIGTERM) 失败：{kill_exc}"

            # 轮询最多 5 秒，确认目标 PID 已退出；若拥有 Popen 句柄则及时 poll 回收僵尸
            tracked_proc = self._processes.get(job_id)
            gone = False
            for attempt in range(10):
                if tracked_proc is not None:
                    try:
                        tracked_proc.poll()
                    except Exception:
                        pass
                if not self._pid_alive(target_pid):
                    gone = True
                    break
                if os.name != "nt" and attempt == 4:
                    # POSIX 下 2 秒后仍存活则升级至 SIGKILL，确保能终止阻塞子进程
                    try:
                        os.kill(target_pid, getattr(signal, "SIGKILL", signal.SIGTERM))
                        kill_detail = f"{kill_detail} -> SIGKILL"
                    except ProcessLookupError:
                        gone = True
                        break
                    except Exception:
                        pass
                time.sleep(0.5)
            if not gone:
                # 进程仍存活：不谎报 stopped，保留 running 并返回失败
                return {
                    "ok": False,
                    "error": (
                        f"停止未确认：PID {target_pid} 在{kill_detail or '终止操作'}后仍存活，"
                        "请人工检查该进程，避免误杀其他程序。"
                    ),
                    "job": asdict(job),
                }

        self._release_lease(job_id)
        job.status = "stopped"
        job.finished_at = time.time()
        self._save(job)
        # R5a: 停止成功后同步清理内存跟踪与 recover，避免 get_job 用残留的内存 running
        # 对象覆盖磁盘 stopped 状态、并再次 finalize 成 failed/completed。
        proc = self._processes.pop(job_id, None)
        if proc:
            try:
                rc = proc.wait(timeout=1)
            except Exception:
                rc = proc.poll()
            job.exit_code = int(rc) if isinstance(rc, int) and not isinstance(rc, bool) else None
        self._running_jobs.pop(job_id, None)
        self._clear_pid_recover(job_id)
        record_audit_event(
            "job_stopped",
            job_id=job.job_id,
            job_name=job.job_name,
            input_sha256=job.input_sha256,
            execution_mode=job.execution_mode,
            exit_code=job.exit_code,
            status=job.status,
            detail=kill_detail,
        )
        return {"ok": True, "job": asdict(job)}


# 延迟 import re（在文件顶部更规范，但这里保持简洁）
import re  # noqa: E402

job_manager = JobManager()

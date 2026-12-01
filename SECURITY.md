# Security Policy

## 1. Threat Model & Authorization Boundaries

`gaussian-dsh-plugin` executes computational chemistry tooling on a user's workstation or HPC login/compute node and exposes interfaces to AI Agents via DSH Cordis tools and MCP `stdio`. The architecture enforces the following boundaries:

### 1.1 Three-Layer Real Execution Gate
1. **File Integrity (`file_integrity`)**: `.gjf` file bytes and resource budgets (`mem`, `nproc`, `job_name`) are hashed (`SHA-256`) at dry-run preflight.
2. **Out-of-Band Human Authorization (`human_authorization`)**: Real `g16` execution requires a single-use HMAC-SHA256 token and grant receipt created by a human running `scripts/approve_gaussian_job.py` (`gp approve`) outside the Agent tool boundary. Agent-supplied `confirmed=True` or dry-run `integrity_token` values are explicitly rejected.
3. **Host Gate (`host_execution_gate`)**: `GAUSSIAN_ALLOW_REAL_EXECUTION` defaults to `false`. Unless explicitly enabled by the host owner **and** paired with valid single-use human grant artifacts, real `g16` / `g16.exe` binaries are never invoked.

### 1.2 Path & Input Sandboxing
- Read/write tools enforce canonical `resolve()` containment under `GAUSSIAN_ALLOWED_READ_ROOTS` and `GAUSSIAN_ALLOWED_WRITE_ROOTS`.
- `<data_dir>/approvals/` (containing `.human_signing_key`, single-use `grants/`, `consumed/`, and `execution_audit.jsonl`) is strictly blocked from MCP path tools and HTTP log/structure readers (`403`).
- Windows Alternate Data Streams (`:` except valid drive letter), UNC SMB paths (`\\...`), DOS reserved device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1`..`LPT9`), symlinks, and NTFS junctions outside allowed roots are rejected.
- `.gjf` Link0 directives reject CR/LF control characters, `%chk` directory traversal, and non-positive core counts.

### 1.3 Same-User OS Shell Isolation (Hardening Against Arbitrary Shell Agents)
MCP-level sandboxing cannot defend against an AI Agent that is ALSO granted unrestricted OS shell execution (`bash` / `powershell`) under the **exact same OS UID/user account** that owns `<data_dir>/approvals/.human_signing_key`. When running an unrestricted coding/shell Agent on the same machine, apply OS privilege separation:

- **Linux / HPC Clusters**:
  - Run the approval/execution daemon under a dedicated service user (`gaussian-svc`) or separate account from the interactive AI Agent session (`sudo -u gaussian-svc ...`).
  - Enforce strict POSIX permissions (automatically applied by `execution_policy.py` and verified by `gp doctor`):
    ```bash
    chmod 700 ~/.gaussian-dsh/approvals
    chmod 600 ~/.gaussian-dsh/approvals/.human_signing_key
    chmod 600 ~/.gaussian-dsh/approvals/execution_audit.jsonl
    ```
  - Prefer passing `GAUSSIAN_HUMAN_APPROVAL_SECRET` into the trusted approval/runner process environment via a root/Slurm-protected secret store instead of persisting `.human_signing_key` in user-readable paths, or isolate the Agent inside an unprivileged container (`--read-only` / separate home mount).

- **Windows Workstations**:
  - Do not run untrusted shell-enabled Agents under an Administrator account that owns `.gaussian-dsh\approvals`. Run the Agent under a separate local standard user account, and lock down NTFS ACLs on the approvals directory using the bundled script:
    ```powershell
    powershell -ExecutionPolicy Bypass -File .\scripts\harden_windows_acl.ps1
    ```
  - Run `gp doctor` (`python -m backend.doctor`) to verify same-user ACL posture and environment gates before enabling `GAUSSIAN_ALLOW_REAL_EXECUTION=true`.

### 1.4 Tamper-Evident Read-Only Audit Log Export
Every preflight check, human authorization grant, authorization evaluation (allowed or rejected), job submission (with input `SHA-256` and exact `argv` command), and process finalization (`exit_code` and `status`) is appended to `<data_dir>/approvals/execution_audit.jsonl`:
- Raw HMAC signing secrets and raw single-use `human_approval_token` strings are **never** written to the ledger; only non-reversible SHA-256 token fingerprints (`sha256:<16hex>`) are recorded.
- Records are hash-chained (`prev_hash` -> `entry_hash`) for tamper detection.
- Export or verify without write access via CLI or read-only HTTP endpoint:
  ```bash
  gp audit-export --format json --limit 100
  python -m backend.audit_log --format csv --limit 200 > audit.csv
  # HTTP read-only: GET /v1/audit/export?format=json&verify_chain=true
  ```

## 2. Reporting a Vulnerability

Please do **not** open public GitHub issues containing exploit payloads targeting active user environments or secret material.

- Report security issues privately via GitHub Security Advisories (`Security -> Advisories -> Report a vulnerability`) on `https://github.com/yangdw2024/gaussian-dsh-plugin`.
- Please include: affected component (`backend/security.py`, `execution_policy.py`, `audit_log.py`, `mcp_server.py`, `app.py`, or packaging), reproduction steps, and impact assessment.

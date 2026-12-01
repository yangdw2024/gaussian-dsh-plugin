@echo off
REM Gaussian DSH Plugin 后端启动脚本
REM 启动 Python FastAPI 后端，默认监听 http://127.0.0.1:8765

setlocal
cd /d "%~dp0"

REM 可通过外部环境变量 PYTHON_EXE 覆盖 Python 解释器路径，默认使用 PATH 中的 python
if not defined PYTHON_EXE (
    set PYTHON_EXE=python
)

echo ========================================
echo  Gaussian DSH Plugin Backend
echo  URL: http://127.0.0.1:8765
echo  API docs: http://127.0.0.1:8765/docs
echo ========================================
echo.

set PYTHONPATH=%~dp0
"%PYTHON_EXE%" -m backend.app

endlocal

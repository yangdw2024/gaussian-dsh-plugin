@echo off
setlocal
set "TARGET=%USERPROFILE%\.gemini\config\plugins\agy-quantchem-suite"
if exist "%TARGET%" (
  rmdir /s /q "%TARGET%"
  echo [agy-quantchem-suite] Uninstalled from %TARGET%
) else (
  echo [agy-quantchem-suite] Not installed at %TARGET%
)
endlocal

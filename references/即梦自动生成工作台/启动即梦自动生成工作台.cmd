@echo off
setlocal
cd /d "%~dp0"
if not exist "runtime\python\pythonw.exe" goto incomplete
if not exist "app\launcher.py" goto incomplete
if not exist "tmp" mkdir "tmp"
set "TEMP=%~dp0tmp"
set "TMP=%~dp0tmp"
set "JIMENG_AUTO_PORT=18766"
start "" "%~dp0runtime\python\pythonw.exe" -s -B "%~dp0app\launcher.py"
exit /b
:incomplete
echo Extract the entire ZIP before launching.
pause
exit /b 1

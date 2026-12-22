@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在检查本机服务和程序文件，请稍候。不会新建账号或生成视频。
start "" /wait "%~dp0无限画布.exe" --self-test
if exist "%~dp0自检结果.txt" type "%~dp0自检结果.txt"
echo.
pause

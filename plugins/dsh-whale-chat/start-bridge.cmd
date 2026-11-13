@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist "bridge.env" (
  echo 还没有 bridge.env，先复制 bridge.env.example 成 bridge.env 并填 DEEPSEEK_API_KEY。
  pause
  exit /b 1
)
echo 启动鲸聊 <-> DSH 桥……
node bridge.mjs
pause

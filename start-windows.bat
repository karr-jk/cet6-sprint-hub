@echo off
chcp 65001 >nul
title CET-6 Sprint Hub
echo ============================================
echo   CET-6 词汇冲刺 Hub - 本地双端同步服务
echo ============================================
where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 未检测到 Node.js，请先安装 Node 18+ : https://nodejs.org/
  pause
  exit /b 1
)
echo 正在启动服务 http://localhost:3456 ...
start "" http://localhost:3456
node "%~dp0server.js"
pause

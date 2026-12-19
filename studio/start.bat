@echo off
chcp 65001 >nul
rem 双击这个文件启动工作台（Windows）
cd /d "%~dp0"
title 企业成片工作台
echo.
echo   企业成片工作台 · 正在启动…
echo.
where node >nul 2>nul
if errorlevel 1 (
  echo   没找到 Node.js。正在打开下载页，请下载安装 LTS 版本，装好后再双击本文件。
  start "" "https://nodejs.org/zh-cn/download"
  pause
  exit /b 1
)
where ffmpeg >nul 2>nul
if errorlevel 1 (
  echo   没找到 FFmpeg（合成视频要用），正在自动安装，需要几分钟…
  winget install -e --id Gyan.FFmpeg --accept-source-agreements --accept-package-agreements
  echo.
  echo   FFmpeg 装好了。请关掉这个窗口，再双击一次 start.bat。
  echo   （如果上面安装失败：到 https://www.gyan.dev/ffmpeg/builds/ 下载 full 版，解压后把 bin 文件夹加到系统 PATH）
  pause
  exit /b 1
)
rem 如果之前的工作台还在运行（比如旧版本的窗口没关），先把它停掉
for /f "tokens=5" %%p in ('netstat -ano ^| findstr /r /c:":8686 .*LISTENING"') do (
  echo   发现之前的工作台还在运行，先把它停掉…
  taskkill /f /pid %%p >nul 2>nul
)
start "" cmd /c "timeout /t 2 >nul & start http://localhost:8686"
node server.js
echo.
echo   工作台已停止。
pause

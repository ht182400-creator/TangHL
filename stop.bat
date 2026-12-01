@echo off
chcp 65001 >nul 2>&1
title 糖葫芦 Tanghulu - 停止服务
setlocal enabledelayedexpansion

set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"

echo.
echo  [停止] 关闭占用 8787 / 5178 / 8899 端口的进程 ...
call :killport 8787
call :killport 5178
call :killport 8899
call :waitfree 8787
call :waitfree 5178
call :waitfree 8899
call :killwrapper
echo  已停止。
echo.
ping -n 3 127.0.0.1 >nul
exit /b 0


rem ==================== 子程序 ====================

rem 按端口结束监听进程（只杀占用本项目端口的进程，不会误伤其它 node 应用）
:killport
setlocal enabledelayedexpansion
set "P=%~1"
for /f "tokens=5" %%p in ('netstat -ano -p tcp ^| findstr /C:":%P% " ^| findstr /C:"LISTENING"') do (
  echo     - 停止占用端口 %P% 的进程  PID=%%p
  taskkill /F /PID %%p >nul 2>&1
)
endlocal
exit /b 0

rem 关闭遗留的「糖葫芦服务」控制台窗口
rem 匹配条件只认本项目专属的 server/index.mjs 与 npm run dev，
rem 不会碰到其它项目的 node / vite
:killwrapper
for /f "usebackq delims=" %%p in (`powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'cmd.exe' -and ($_.CommandLine -like '*server/index.mjs*' -or $_.CommandLine -like '*npm run dev*' -or $_.CommandLine -like '*server.py --port 8899*') } | Select-Object -ExpandProperty ProcessId"`) do (
  echo     - 关闭残留的服务窗口  PID=%%p
  taskkill /F /PID %%p >nul 2>&1
)
exit /b 0

rem 等待端口释放
:waitfree
setlocal enabledelayedexpansion
set "P=%~1"
set /a I=0
:wf_loop
netstat -ano -p tcp | findstr /C:":%P% " | findstr /C:"LISTENING" >nul
if errorlevel 1 goto wf_done
set /a I+=1
if !I! gtr 15 goto wf_done
ping -n 2 127.0.0.1 >nul
goto wf_loop
:wf_done
endlocal
exit /b 0

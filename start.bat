@echo off
chcp 65001 >nul 2>&1
title 糖葫芦 Tanghulu - Web 启动器
setlocal enabledelayedexpansion

rem %~dp0 自带结尾反斜杠，直接 cd 会把引号转义掉，这里先去掉
set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"

set "PORT=8787"
set "DEVPORT=5178"
set "MODE=prod"
set "FORCEBUILD=0"

rem 深度分析引擎（deepthinkcomp_stock）：默认与本项目同级的目录，Python 可用 DTPYTHON 覆盖
set "DTROOT=%~dp0..\deepthinkcomp_stock"
set "DTPORT=8899"
if "%DTPYTHON%"=="" set "DTPYTHON=python"

rem ==================== 参数解析 ====================
:parse_args
if "%~1"=="" goto args_done
if /i "%~1"=="--build" (
  set "FORCEBUILD=1"
  shift
  goto parse_args
)
if /i "%~1"=="--dev" (
  set "MODE=dev"
  shift
  goto parse_args
)
if /i "%~1"=="--help" goto usage
echo  [提示] 忽略未知参数：%~1
shift
goto parse_args
:args_done

if "%MODE%"=="dev" set "PORT=%DEVPORT%"

echo.
echo  ============================================================
echo    糖葫芦 Tanghulu · A 股行情分析软件  (Web 版)
echo  ============================================================
echo    模式: %MODE%    端口: %PORT%    目录: %ROOT%
echo.

rem ==================== 依赖检查 ====================
where node >nul 2>&1
if errorlevel 1 (
  echo  [错误] 未找到 node，请先安装 Node.js 20+ 并加入 PATH
  pause
  exit /b 1
)

rem ==================== 1. 关闭已运行的旧实例 ====================
echo  [1/4] 关闭已运行的旧实例 ...
call :killport %PORT%
call :killport %DEVPORT%
call :waitfree %PORT%
call :waitfree %DEVPORT%
call :killwrapper
call :checkfree %PORT%
echo.

rem ==================== 2. 构建 ====================
set "NEEDBUILD=0"
if "%FORCEBUILD%"=="1" set "NEEDBUILD=1"
if not exist "%ROOT%\dist\index.html" set "NEEDBUILD=1"
if "%MODE%"=="dev" set "NEEDBUILD=0"

if "%NEEDBUILD%"=="1" (
  echo  [2/4] 构建前端 npm run build ...
  pushd "%ROOT%"
  call npm run build
  set "BUILDERR=!errorlevel!"
  popd
  if not "!BUILDERR!"=="0" (
    echo  [错误] 构建失败，已中止启动
    pause
    exit /b 1
  )
  echo  [2/4] 构建完成
) else (
  echo  [2/4] 跳过构建（dist 已存在；需要重建请用 start.bat --build）
)
echo.

rem ==================== 3. 启动服务 ====================
echo  [3/4] 启动服务 ...

rem 3a. 深度分析引擎（Python FastAPI，供「深度分析」页使用）
if exist "%DTROOT%\server.py" (
  netstat -ano -p tcp | findstr /C:":%DTPORT% " | findstr /C:"LISTENING" >nul
  if errorlevel 1 (
    echo     - 启动深度分析引擎（端口 %DTPORT%）...
    start "深度分析引擎" cmd /k "cd /d ""%DTROOT%"" && ""%DTPYTHON%"" server.py --port %DTPORT%"
  ) else (
    echo     - 深度分析引擎端口 %DTPORT% 已被占用，跳过启动
  )
) else (
  echo     - [提示] 未找到 %DTROOT%，跳过深度分析引擎（可在 start.bat 顶部修改 DTROOT）
)

rem 3b. 主服务
if "%MODE%"=="dev" (
  start "糖葫芦服务" cmd /k "cd /d ""%ROOT%"" && npm run dev"
) else (
  start "糖葫芦服务" cmd /k "cd /d ""%ROOT%"" && node server/index.mjs --serve-dist"
)

rem ==================== 4. 等待就绪并打开页面 ====================
echo  [4/4] 等待端口 %PORT% 就绪 ...
call :waitport %PORT%
if errorlevel 1 (
  echo  [警告] 端口 %PORT% 未在 45 秒内就绪，请查看「糖葫芦服务」窗口里的日志
) else (
  echo  服务已就绪，正在打开浏览器 ...
  start "" "http://127.0.0.1:%PORT%/"
)

echo.
echo  ============================================================
echo    访问地址: http://127.0.0.1:%PORT%/
echo    登录方式: 任意 11 位手机号 + 验证码 8888
echo    停止服务: 关闭「糖葫芦服务」窗口，或双击 stop.bat
echo  ============================================================
echo.
ping -n 6 127.0.0.1 >nul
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
rem 不会碰到其它项目的 node / vite，也不会匹配到启动器自身
:killwrapper
for /f "usebackq delims=" %%p in (`powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'cmd.exe' -and ($_.CommandLine -like '*server/index.mjs*' -or $_.CommandLine -like '*npm run dev*') } | Select-Object -ExpandProperty ProcessId"`) do (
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

rem 端口仍被占用时给出提示
:checkfree
setlocal enabledelayedexpansion
set "P=%~1"
netstat -ano -p tcp | findstr /C:":%P% " | findstr /C:"LISTENING" >nul
if errorlevel 1 goto cf_done
echo  [警告] 端口 %P% 仍被占用，可能是权限不足；请以管理员身份运行本脚本
:cf_done
endlocal
exit /b 0

rem 等待端口就绪
:waitport
setlocal enabledelayedexpansion
set "P=%~1"
set /a I=0
:wp_loop
netstat -ano -p tcp | findstr /C:":%P% " | findstr /C:"LISTENING" >nul
if not errorlevel 1 goto wp_ok
set /a I+=1
if !I! gtr 45 goto wp_fail
ping -n 2 127.0.0.1 >nul
goto wp_loop
:wp_ok
endlocal
exit /b 0
:wp_fail
endlocal
exit /b 1

:usage
echo.
echo  用法: start.bat [--build] [--dev]
echo.
echo    --build   启动前强制重新构建前端
echo    --dev     开发模式（Vite 5178 + API 8787）
echo.
pause
exit /b 0

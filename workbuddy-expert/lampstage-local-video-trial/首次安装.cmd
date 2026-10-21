@echo off
setlocal
if "%~1"=="" if "%~2"=="" goto check
if /i "%~1"=="--check" if "%~2"=="" goto check
if /i "%~1"=="--install-hypit" if "%~2"=="" goto install
if /i "%~1"=="--help" if "%~2"=="" goto help
echo [Lampstage] Invalid option. Use --check, --install-hypit, or --help.
exit /b 2

:check
where node.exe >nul 2>nul
if errorlevel 1 (
  echo [Lampstage] Node.js not found. Install Node.js 22.15 or newer, then retry.
  echo [Lampstage] WorkBuddy managed Node 22 is for MCP; this manual helper needs a local Node.js.
  exit /b 1
)
node "%~dp0scripts\install-trial.mjs" --check
exit /b %errorlevel%

:install
where node.exe >nul 2>nul
if errorlevel 1 (
  echo [Lampstage] Node.js not found. Install Node.js 22.15 or newer, then retry.
  exit /b 1
)
node "%~dp0scripts\install-trial.mjs" --install-hypit
exit /b %errorlevel%

:help
echo Usage: First Install [--check ^| --install-hypit ^| --help]
exit /b 0

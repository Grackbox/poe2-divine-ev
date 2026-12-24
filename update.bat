@echo off
rem Updates the extension in this folder to the latest version on GitHub.
rem The extension notices the new version on disk within a minute and reloads itself;
rem then refresh the trade page.
setlocal
cd /d "%~dp0"

if exist ".git" (
  echo Git copy: git pull
  git pull --ff-only || goto :fail
  goto :done
)

set "TMPD=%TEMP%\poe2-divine-ev-update"
if exist "%TMPD%" rmdir /s /q "%TMPD%"
mkdir "%TMPD%" || goto :fail
echo Downloading...
curl -fsSL -o "%TMPD%\main.zip" https://github.com/Grackbox/poe2-divine-ev/archive/refs/heads/main.zip || goto :fail
tar -xf "%TMPD%\main.zip" -C "%TMPD%" || goto :fail
rem update.bat itself is left alone: cmd reads a running batch file as it goes.
robocopy "%TMPD%\poe2-divine-ev-main" "%~dp0." /E /XF update.bat /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 goto :fail
rmdir /s /q "%TMPD%"

:done
for /f %%v in ('powershell -NoProfile -Command "(Get-Content -Raw manifest.json | ConvertFrom-Json).version"') do echo Version on disk: %%v
echo Done. The extension reloads itself within a minute; then refresh the trade page.
pause
exit /b 0

:fail
echo Update failed.
pause
exit /b 1

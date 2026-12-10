@echo off
rem =====================================================================
rem  GNF Launcher - copy portable data into an installed GNF
rem
rem  Put this file in the folder of a portable GNF Launcher (the folder
rem  that holds the portable exe and GNF-Portable-Data). Start it and
rem  give it the folder of the installed GNF Launcher. It copies the
rem  portable profile (settings, sources, accounts, sessions, library,
rem  themes, screenshots, backups and downloads) into the installed
rem  profile under %APPDATA%.
rem
rem  It never changes or deletes the portable folder. Start it with
rem  --dry-run to list what would be copied, without copying.
rem
rem  No admin rights are needed. Plain batch, ASCII only.
rem =====================================================================
setlocal EnableExtensions
title GNF portable data to installed GNF

rem --- Optional dry run. Nothing is written when DRY is set. -----------
set "DRY="
if /I "%~1"=="--dry-run" set "DRY=1"

rem --- This file's own folder. %~dp0 ends with a backslash. ------------
set "HERE=%~dp0"
if "%HERE:~-1%"=="\" set "HERE=%HERE:~0,-1%"

rem --- Find the portable data folder. It is either this folder or a
rem     GNF-Portable-Data (or old Hydra-Portable-Data) folder in it.
set "SRC="
for %%D in ("%HERE%") do (
  if /I "%%~nxD"=="GNF-Portable-Data" set "SRC=%HERE%"
  if /I "%%~nxD"=="Hydra-Portable-Data" set "SRC=%HERE%"
)
if not defined SRC if exist "%HERE%\GNF-Portable-Data\" set "SRC=%HERE%\GNF-Portable-Data"
if not defined SRC if exist "%HERE%\Hydra-Portable-Data\" set "SRC=%HERE%\Hydra-Portable-Data"
if not defined SRC goto :no_source

rem --- Timestamp for the backup folder, for example 2026-12-10_14-05-33.1
rem     Every non-digit separator is replaced, so any system locale works.
set "STAMP=%DATE%"
set "STAMP=%STAMP:/=-%"
set "STAMP=%STAMP::=-%"
set "STAMP=%STAMP:.=-%"
set "STAMP=%STAMP:,=-%"
set "STAMP=%STAMP: =_%"
set "CLOCK=%TIME: =0%"
set "CLOCK=%CLOCK::=-%"
set "CLOCK=%CLOCK:.=-%"
set "CLOCK=%CLOCK:,=-%"
set "STAMP=%STAMP%_%CLOCK%"

rem --- Ask for the installed GNF folder. One prompt only. -------------
rem     The installer puts the app in %LOCALAPPDATA%\Programs by default.
set "DEFAULT=%LOCALAPPDATA%\Programs\GNF Launcher"
if not exist "%DEFAULT%\GNF Launcher.exe" if exist "%ProgramFiles%\GNF Launcher\GNF Launcher.exe" set "DEFAULT=%ProgramFiles%\GNF Launcher"

echo.
echo Installed GNF data goes to: %APPDATA%\GNFLauncher
echo.
echo Type the folder of the installed GNF Launcher.
echo Press Enter to use the likely default:
echo   %DEFAULT%
echo.
set "INSTALL="
set /p "INSTALL=Folder: "
if not defined INSTALL set "INSTALL=%DEFAULT%"

rem --- Clean the answer: drop quotes, trailing spaces and a pasted exe. -
set INSTALL=%INSTALL:"=%
:trim_tail
if "%INSTALL:~-1%"==" " (
  set "INSTALL=%INSTALL:~0,-1%"
  goto :trim_tail
)
for %%A in ("%INSTALL%") do if /I "%%~xA"==".exe" set "INSTALL=%%~dpA"
if "%INSTALL:~-1%"=="\" set "INSTALL=%INSTALL:~0,-1%"

rem --- The folder must hold the installed launcher. --------------------
if not exist "%INSTALL%\GNF Launcher.exe" if not exist "%INSTALL%\gnf-launcher.exe" goto :not_gnf

rem --- Work out the installed profile folder. The app uses
rem     %APPDATA%\GNFLauncher. An old profile folder is used only when
rem     it holds the database and the new folder is empty, same as the app.
set "DST=%APPDATA%\GNFLauncher"
set "DST_EXISTS="
if exist "%DST%\*" set "DST_EXISTS=1"
if defined DST_EXISTS goto :dst_ready
for %%L in (HydraMoreIntegrations hydralauncher Hydra) do (
  if not defined DST_EXISTS if exist "%APPDATA%\%%L\hydra-db\" (
    set "DST=%APPDATA%\%%L"
    set "DST_EXISTS=1"
  )
)
:dst_ready

rem --- Show both paths and ask one Y/N question. -----------------------
echo.
echo Source (portable data, stays as it is):
echo   %SRC%
echo Destination (installed data, files there are backed up first):
echo   %DST%
echo.
if defined DRY echo Dry run: no file is copied.
echo.
choice /c YN /m "Copy now (Y/N)"
if errorlevel 2 goto :cancelled

rem --- Refuse to run while either launcher is open. --------------------
if defined DRY goto :after_running_check
:check_running
tasklist /fi "imagename eq GNF Launcher.exe" 2>nul | find /i "GNF Launcher.exe" >nul
if not errorlevel 1 goto :is_running
tasklist /fi "imagename eq gnf-launcher.exe" 2>nul | find /i "gnf-launcher.exe" >nul
if not errorlevel 1 goto :is_running
goto :after_running_check

:is_running
echo.
echo GNF is still open. Close it, then press any key to check again.
pause >nul
goto :check_running

:after_running_check

rem --- Folder names and files that are not user state. -----------------
rem     Caches, logs, crash dumps, temp files and re-downloadable
rem     redistributables stay behind. Downloads are kept.
set XD_FLAGS=/XD Cache "Code Cache" GPUCache DawnGraphiteCache DawnWebGPUCache Crashpad logs logs-staging Temp temp CommonRedist backup-*
set XF_FLAGS=/XF *.log SingletonLock SingletonCookie SingletonSocket

rem --- Create the destination profile folder when it does not exist. ---
if not exist "%DST%\" mkdir "%DST%"
if not exist "%DST%\" goto :fail_mkdir

rem --- Back up the current installed profile before overwriting it. ----
set "BACKUP="
if not exist "%DST%\*" goto :do_copy
set "BACKUP=%DST%\backup-%STAMP%"
if defined DRY goto :show_backup
mkdir "%BACKUP%"
if not exist "%BACKUP%\" goto :fail_backup
robocopy "%DST%" "%BACKUP%" /E /R:1 /W:1 %XD_FLAGS% /XD "%BACKUP%" %XF_FLAGS% /NFL /NDL /NP >nul
set "BRC=%ERRORLEVEL%"
if %BRC% GEQ 8 goto :fail_backup

:show_backup
if defined DRY echo Backup would be created at: %BACKUP%
if not defined DRY echo Backup of the old installed data: %BACKUP%

rem --- List only, or copy. The source is read and never deleted. ------
:do_copy
if defined DRY goto :dry_list
set "LOG=%TEMP%\gnf-move-portable-data.log"
echo Copying, please wait...
robocopy "%SRC%" "%DST%" /E /R:2 /W:1 %XD_FLAGS% %XF_FLAGS% /NFL /NDL /NP > "%LOG%" 2>&1
set "RC=%ERRORLEVEL%"
if %RC% GEQ 8 goto :fail_copy

rem --- Read the "Files :" line of the robocopy summary. ----------------
set "FCOUNT="
for /f "tokens=3,4" %%A in ('findstr /c:"Files :" "%LOG%"') do set "FCOUNT=%%B"

echo.
if not defined FCOUNT set "FCOUNT=unknown, see the log"
echo Done. Files copied: %FCOUNT%
echo Exit code: %RC%  (0 to 7 means success)
if defined BACKUP echo Backup: %BACKUP%
if not defined BACKUP echo Backup: none needed, the installed profile was empty
echo Log: %LOG%
goto :end_ok

:dry_list
echo.
echo Command that would run:
echo   robocopy "%SRC%" "%DST%" /E /R:2 /W:1 %XD_FLAGS% %XF_FLAGS%
echo.
robocopy "%SRC%" "%DST%" /E /L /NP %XD_FLAGS% %XF_FLAGS%
echo.
echo Dry run done. No file was copied.
goto :end_ok

:end_ok
echo.
echo Next: start the installed GNF Launcher. Your settings, sources,
echo accounts and library should be there. The portable folder was not changed.
echo.
pause
exit /b 0

:no_source
echo.
echo No portable data folder found beside this file.
echo Put this file in the portable folder that holds the portable exe and
echo GNF-Portable-Data, then start it again.
echo.
pause
exit /b 1

:not_gnf
echo.
echo That folder does not hold an installed GNF Launcher
echo (no "GNF Launcher.exe" in it):
echo   %INSTALL%
echo.
pause
exit /b 1

:cancelled
echo.
echo Nothing was copied.
echo.
pause
exit /b 1

:fail_mkdir
echo.
echo Could not create the destination folder:
echo   %DST%
echo.
pause
exit /b 1

:fail_backup
echo.
echo Could not back up the installed data. Nothing was copied.
echo Backup folder: %BACKUP%
echo.
pause
exit /b 1

:fail_copy
echo.
echo robocopy reported a problem (exit code %RC%). Some files may not be
echo copied. The portable folder was not changed.
echo Log: %LOG%
echo.
pause
exit /b 1

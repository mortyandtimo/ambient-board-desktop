@echo off
setlocal
set "AMBIENT_BOARD_DATA_DIR=%~dp0preview-data"
start "" "%~dp0AmbientBoard.exe"
endlocal

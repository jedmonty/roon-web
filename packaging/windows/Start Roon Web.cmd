@echo off
rem Starts Roon Web from this folder, until this window is closed. Its data and settings go in the folder "data".
title Roon Web
"%~dp0node\node.exe" "%~dp0launch.js"
pause

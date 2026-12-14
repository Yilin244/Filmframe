@echo off
setlocal
node "%~dp0filmframe.mjs" %*
exit /b %errorlevel%

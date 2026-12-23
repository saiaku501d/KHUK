@echo off
rem Starts the site, the editing panel and the page with buttons (scripts/start.mjs). Close this window to stop them all.
cd /d "%~dp0"
title KHUK
where node >nul 2>nul || (echo Node.js is not installed: https://nodejs.org/ & pause & exit /b 1)
call npm start
if errorlevel 1 pause

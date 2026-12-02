@echo off
rem SPDX-License-Identifier: MPL-2.0
setlocal
chcp 65001 >nul
title Criador de Figurinhas do Pilas
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\iniciar.ps1" %*
if errorlevel 1 pause

@echo off
rem Lance My Studio : double-clic sur ce fichier. Ferme la fenetre noire pour arreter.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0lancer.ps1"
if errorlevel 1 (
  echo.
  echo Probleme au lancement. Fais une capture de cette fenetre et envoie-la a Claude.
  pause
)

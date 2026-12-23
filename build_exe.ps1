$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

Write-Host "1. Building React frontend..." -ForegroundColor Cyan
Set-Location "$PSScriptRoot\frontend"
npm run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Set-Location $PSScriptRoot
Write-Host "2. Packaging Windows .exe with PyInstaller (lightweight)..." -ForegroundColor Cyan
pyinstaller `
  --noconfirm `
  --onefile `
  --windowed `
  --name "MISA_Invoice_Importer" `
  --add-data "frontend/dist;frontend/dist" `
  --collect-data certifi `
  --exclude-module torch `
  --exclude-module torchvision `
  --exclude-module torchaudio `
  --exclude-module onnxruntime `
  --exclude-module pandas `
  --exclude-module numpy `
  --exclude-module scipy `
  --exclude-module matplotlib `
  --exclude-module PIL `
  --exclude-module cv2 `
  --exclude-module transformers `
  --exclude-module tensorflow `
  --exclude-module PyQt5 `
  --exclude-module PyQt6 `
  --exclude-module PySide6 `
  --exclude-module tkinter `
  main.py

if ($LASTEXITCODE -eq 0) {
  Write-Host "Build completed: $PSScriptRoot\dist\MISA_Invoice_Importer.exe" -ForegroundColor Green
}

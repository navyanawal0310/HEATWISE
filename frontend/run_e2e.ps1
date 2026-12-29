$ErrorActionPreference = "Stop"
$root = (Get-Location).Path
$apiProc = $null
$webProc = $null

try {
  Write-Host "Starting FastAPI backend on :8000..."
  $apiProc = Start-Process -FilePath "$root\.venv\Scripts\uvicorn.exe" `
    -ArgumentList "api.main:app","--host","127.0.0.1","--port","8000" `
    -WorkingDirectory $root -PassThru -WindowStyle Hidden

  Write-Host "Starting Vite preview server on :4173..."
  $webProc = Start-Process -FilePath "npm.cmd" `
    -ArgumentList "run","preview","--","--host","127.0.0.1","--port","4173" `
    -WorkingDirectory "$root\frontend" -PassThru -WindowStyle Hidden

  # Wait for both endpoints to be healthy
  $readyApi = $false
  for ($i = 0; $i -lt 30; $i++) {
    try {
      $r = Invoke-WebRequest -Uri "http://127.0.0.1:8000/api/v1/health" -UseBasicParsing -TimeoutSec 2
      if ($r.StatusCode -eq 200) { $readyApi = $true; break }
    } catch { Start-Sleep -Seconds 1 }
  }
  if (-not $readyApi) { throw "FastAPI did not become ready on :8000" }

  $readyWeb = $false
  for ($i = 0; $i -lt 30; $i++) {
    try {
      $r = Invoke-WebRequest -Uri "http://127.0.0.1:4173/" -UseBasicParsing -TimeoutSec 2
      if ($r.StatusCode -eq 200) { $readyWeb = $true; break }
    } catch { Start-Sleep -Seconds 1 }
  }
  if (-not $readyWeb) { throw "Vite preview did not become ready on :4173" }

  Write-Host "Both servers ready! Running Playwright E2E..."
  Set-Location "$root\frontend"
  $pwShell = Get-ChildItem "$env:LOCALAPPDATA\ms-playwright\chromium-*\chrome-win*\chrome.exe" -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
  if ($pwShell) {
    Write-Host "Using local Chromium binary: $pwShell"
    $env:PLAYWRIGHT_CHROME_PATH = $pwShell
  }
  npx.cmd playwright test
  exit $LASTEXITCODE
}
finally {
  if ($apiProc -and -not $apiProc.HasExited) { Stop-Process -Id $apiProc.Id -Force -ErrorAction SilentlyContinue }
  if ($webProc -and -not $webProc.HasExited) { Stop-Process -Id $webProc.Id -Force -ErrorAction SilentlyContinue }
  Get-Process -Name "uvicorn","node" -ErrorAction SilentlyContinue | Where-Object { $_.StartTime -gt (Get-Date).AddMinutes(-5) } | Stop-Process -Force -ErrorAction SilentlyContinue
}

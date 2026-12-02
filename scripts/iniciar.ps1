# SPDX-License-Identifier: MPL-2.0
param([switch]$SoPreparar)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$projectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$toolRoot = Join-Path $projectRoot '.ferramentas'
function Refresh-ToolsPath {
  $folders = @()
  if (Test-Node) { $folders += Split-Path (Get-Command node.exe).Source }
  if (Test-Path -LiteralPath $toolRoot) {
    $folders += @(Get-ChildItem -LiteralPath $toolRoot -Filter node.exe -Recurse -File -ErrorAction SilentlyContinue | Select-Object -ExpandProperty DirectoryName)
    $folders += @(Get-ChildItem -LiteralPath $toolRoot -Filter ffmpeg.exe -Recurse -File -ErrorAction SilentlyContinue | Select-Object -ExpandProperty DirectoryName)
  }
  $folders += Join-Path $env:ProgramFiles 'nodejs'
  $packages = Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages'
  foreach ($root in @($packages)) {
    if (Test-Path -LiteralPath $root) {
      $folders += @(Get-ChildItem -LiteralPath $root -Filter node.exe -Recurse -File -ErrorAction SilentlyContinue | Select-Object -ExpandProperty DirectoryName)
      $folders += @(Get-ChildItem -LiteralPath $root -Filter ffmpeg.exe -Recurse -File -ErrorAction SilentlyContinue | Select-Object -ExpandProperty DirectoryName)
    }
  }
  # O cmd.exe usado pelos scripts npm ignora PATHs maiores que seu limite.
  # Nao duplicar os PATHs de maquina/usuario a cada instalacao.
  $seen = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
  $clean = @()
  foreach ($part in ($folders + @($env:PATH -split ';'))) {
    if ($part -and $seen.Add($part.Trim().TrimEnd('\'))) { $clean += $part.Trim() }
  }
  $env:PATH = $clean -join ';'
}
function Test-Node {
  if (-not (Get-Command node.exe -ErrorAction SilentlyContinue) -or -not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) { return $false }
  $nodeVersion = & node.exe -p 'process.versions.node'
  return $LASTEXITCODE -eq 0 -and ([version]$nodeVersion -ge [version]'22.12.0')
}
function Test-FFmpeg {
  $script:ffmpegCommand = Get-Command ffmpeg.exe -ErrorAction SilentlyContinue
  $script:ffprobeCommand = Get-Command ffprobe.exe -ErrorAction SilentlyContinue
  if (-not $script:ffmpegCommand -or -not $script:ffprobeCommand) { return $false }
  $encoders = & $script:ffmpegCommand.Source -hide_banner -encoders 2>&1 | Out-String
  foreach ($codec in @('libwebp_anim','libwebp','libopus','libx264')) { if ($encoders -notmatch "\s$codec\s") { return $false } }
  $demuxers = & $script:ffmpegCommand.Source -hide_banner -demuxers 2>&1 | Out-String
  if ($demuxers -notmatch '\swebp_anim\s') { return $false }
  & $script:ffprobeCommand.Source -version 2>$null | Out-Null
  return $LASTEXITCODE -eq 0
}
function Install-WingetPackage([string]$Id) {
  if (Get-Command winget.exe -ErrorAction SilentlyContinue) {
    Write-Host "Instalando $Id pelo WinGet..."
    & winget.exe install --id $Id --exact --source winget --silent --accept-package-agreements --accept-source-agreements --disable-interactivity
    Refresh-ToolsPath
  }
}
function Get-VerifiedZip([string]$Url, [string]$ExpectedHash, [string]$Name) {
  $archive = Join-Path $toolRoot $Name
  Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $archive
  if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $ExpectedHash) { throw 'O arquivo baixado falhou na verificacao SHA256.' }
  Expand-Archive -LiteralPath $archive -DestinationPath $toolRoot -Force
  Remove-Item -LiteralPath $archive -Force
}
function Install-PortableNode {
  $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
  $base = 'https://nodejs.org/dist/latest-v24.x'
  $checksums = (Invoke-WebRequest -UseBasicParsing -Uri "$base/SHASUMS256.txt").Content
  $match = [regex]::Match($checksums, "(?m)^([a-f0-9]{64})\s+(node-v24\.[0-9.]+-win-$arch\.zip)\s*$")
  if (-not $match.Success) { throw 'Nao encontrei o pacote oficial do Node.js.' }
  Write-Host 'Instalando Node.js localmente, sem alterar o Windows...'
  Get-VerifiedZip "$base/$($match.Groups[2].Value)" $match.Groups[1].Value $match.Groups[2].Value
  Refresh-ToolsPath
}
function Install-PortableFFmpeg {
  $base = 'https://www.gyan.dev/ffmpeg/builds'
  $hashText = (Invoke-WebRequest -UseBasicParsing -Uri "$base/ffmpeg-release-essentials.zip.sha256").Content
  $hash = [regex]::Match($hashText, '[a-fA-F0-9]{64}').Value
  if (-not $hash) { throw 'Nao encontrei a verificacao do FFmpeg.' }
  Write-Host 'Instalando FFmpeg localmente...'
  Get-VerifiedZip "$base/ffmpeg-release-essentials.zip" $hash 'ffmpeg.zip'
  Refresh-ToolsPath
}
Push-Location -LiteralPath $projectRoot
try {
  New-Item -ItemType Directory -Force -Path $toolRoot | Out-Null
  Refresh-ToolsPath
  if (-not (Test-Node)) {
    Install-WingetPackage 'OpenJS.NodeJS.LTS'
    if (-not (Test-Node)) { Install-PortableNode }
    if (-not (Test-Node)) { throw 'Nao consegui preparar Node.js e npm.' }
  }
  if (-not (Test-FFmpeg)) {
    Install-WingetPackage 'Gyan.FFmpeg'
    if (-not (Test-FFmpeg)) { Install-PortableFFmpeg }
    if (-not (Test-FFmpeg)) { throw 'O FFmpeg instalado nao oferece todos os recursos necessarios.' }
  }
  $env:FFMPEG_PATH = $script:ffmpegCommand.Source
  $env:FFPROBE_PATH = $script:ffprobeCommand.Source
  if ($env:GITHUB_PATH) {
    Add-Content -LiteralPath $env:GITHUB_PATH -Value $script:ffmpegCommand.Path.Replace('\ffmpeg.exe','')
    Add-Content -LiteralPath $env:GITHUB_PATH -Value (Split-Path (Get-Command node.exe).Source)
  }
  if (-not (Test-Path -LiteralPath '.env')) { Copy-Item -LiteralPath '.env.example' -Destination '.env' }
  $lockHash = (Get-FileHash -LiteralPath 'package-lock.json' -Algorithm SHA256).Hash
  $marker = Join-Path $toolRoot 'dependencias.sha256'
  $installed = Test-Path -LiteralPath 'node_modules\tsx\package.json'
  $previousHash = if (Test-Path -LiteralPath $marker) { (Get-Content -LiteralPath $marker -Raw).Trim() } else { '' }
  if ($installed -and -not $previousHash) {
    & npm.cmd ls --depth=0 --silent *> $null
    $installed = $LASTEXITCODE -eq 0
    if ($installed) { $previousHash = $lockHash }
  }
  if (-not $installed -or $previousHash -ne $lockHash) {
    Write-Host 'Preparando as dependencias do criador...'
    & npm.cmd ci --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw 'Falha ao instalar dependencias. Feche outras janelas do criador, confira a internet e tente novamente.' }
  }
  [IO.File]::WriteAllText($marker, $lockHash)
  Write-Host 'Node.js, npm, FFmpeg e ffprobe verificados.'
  if ($SoPreparar) { Write-Host 'Preparacao concluida.'; exit 0 }
  Write-Host 'Abrindo o Criador de Figurinhas do Pilas. Para fechar: Ctrl+C.'
  & node.exe --import tsx estudio/start.ts
  exit $LASTEXITCODE
} catch {
  Write-Host "Erro: $($_.Exception.Message)" -ForegroundColor Red
  exit 1
} finally { Pop-Location }

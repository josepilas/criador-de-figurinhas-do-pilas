#!/usr/bin/env bash
# SPDX-License-Identifier: MPL-2.0
set -euo pipefail
ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
TOOLS="$ROOT/.ferramentas"
mkdir -p "$TOOLS"
export PATH="$TOOLS/node/bin:$TOOLS/ffmpeg/bin:$PATH"
PREPARE=0
case "${1:-}" in --so-preparar) PREPARE=1 ;; '') ;; *) echo "Opcao desconhecida: $1" >&2; exit 1 ;; esac
fail() { printf 'Erro: %s\n' "$*" >&2; exit 1; }
admin() { if [ "$(id -u)" -eq 0 ]; then "$@"; else sudo "$@"; fi; }
download() { curl --fail --location --retry 3 --proto '=https' --tlsv1.2 "$1" -o "$2"; }
hash_file() { if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d ' ' -f1; else shasum -a 256 "$1" | cut -d ' ' -f1; fi; }
node_ok() { command -v node >/dev/null 2>&1 && command -v npm >/dev/null 2>&1 && node -e 'const v=process.versions.node.split(".").map(Number);process.exit(v[0]>22||(v[0]===22&&v[1]>=12)?0:1)'; }
ffmpeg_ok() {
  command -v ffmpeg >/dev/null 2>&1 && command -v ffprobe >/dev/null 2>&1 || return 1
  local encoders demuxers codec
  encoders="$(ffmpeg -hide_banner -encoders 2>/dev/null)" || return 1
  for codec in libwebp_anim libwebp libopus libx264; do
    printf '%s\n' "$encoders" | grep -Eq "[[:space:]]$codec[[:space:]]" || return 1
  done
  demuxers="$(ffmpeg -hide_banner -demuxers 2>/dev/null)" || return 1
  printf '%s\n' "$demuxers" | grep -Eq '[[:space:]]webp_anim[[:space:]]' || return 1
  ffprobe -version >/dev/null 2>&1
}
linux_packages() {
  if command -v apt-get >/dev/null 2>&1; then admin apt-get update; admin apt-get install -y "$@"
  elif command -v dnf >/dev/null 2>&1; then admin dnf install -y "$@"
  elif command -v pacman >/dev/null 2>&1; then admin pacman -S --needed --noconfirm "$@"
  elif command -v zypper >/dev/null 2>&1; then admin zypper --non-interactive install "$@"
  else fail 'Gerenciador de pacotes nao reconhecido. Instale curl, tar, xz, Node.js >=22.12 e FFmpeg recente.'; fi
}
install_linux_node() {
  local arch manifest filename expected archive
  case "$(uname -m)" in x86_64) arch=x64 ;; aarch64|arm64) arch=arm64 ;; *) fail 'Arquitetura sem pacote automatico do Node.js.' ;; esac
  manifest="$TOOLS/node-shasums.txt"
  download 'https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt' "$manifest"
  filename="$(awk -v a="$arch" '$2 ~ ("^node-v24\\.[0-9.]+-linux-" a "\\.tar\\.xz$") {print $2; exit}' "$manifest")"
  [ -n "$filename" ] || fail 'Pacote oficial do Node.js nao encontrado.'
  expected="$(awk -v f="$filename" '$2==f {print $1}' "$manifest")"
  archive="$TOOLS/$filename"
  download "https://nodejs.org/dist/latest-v24.x/$filename" "$archive"
  [ "$(hash_file "$archive")" = "$expected" ] || fail 'Verificacao SHA256 do Node.js falhou.'
  mkdir -p "$TOOLS/node"
  tar -xJf "$archive" --strip-components=1 -C "$TOOLS/node"
  hash -r
}
install_linux_ffmpeg() {
  local arch filename base expected archive
  case "$(uname -m)" in x86_64) arch=linux64 ;; aarch64|arm64) arch=linuxarm64 ;; *) fail 'Arquitetura sem pacote automatico do FFmpeg.' ;; esac
  base='https://github.com/BtbN/FFmpeg-Builds/releases/download/latest'
  filename="ffmpeg-master-latest-$arch-gpl.tar.xz"
  download "$base/checksums.sha256" "$TOOLS/ffmpeg-shasums.txt"
  expected="$(awk -v f="$filename" '$2==f || $2==("*" f) {print $1; exit}' "$TOOLS/ffmpeg-shasums.txt")"
  [ -n "$expected" ] || fail 'Verificacao do pacote FFmpeg nao encontrada.'
  archive="$TOOLS/$filename"
  download "$base/$filename" "$archive"
  [ "$(hash_file "$archive")" = "$expected" ] || fail 'Verificacao SHA256 do FFmpeg falhou.'
  mkdir -p "$TOOLS/ffmpeg"
  tar -xJf "$archive" --strip-components=1 -C "$TOOLS/ffmpeg"
  hash -r
}
OS="$(uname -s)"
if [ "$OS" = Darwin ]; then
  for ffmpeg_path in /opt/homebrew/opt/ffmpeg-full/bin /usr/local/opt/ffmpeg-full/bin; do
    if [ -x "$ffmpeg_path/ffmpeg" ]; then export PATH="$ffmpeg_path:$PATH"; break; fi
  done
  for node_path in /opt/homebrew/opt/node@24/bin /usr/local/opt/node@24/bin; do
    if [ -x "$node_path/node" ]; then export PATH="$node_path:$PATH"; break; fi
  done
  for brew_path in /opt/homebrew/bin/brew /usr/local/bin/brew; do
    if [ -x "$brew_path" ]; then eval "$("$brew_path" shellenv)"; break; fi
  done
  if ! node_ok || ! ffmpeg_ok; then
    if ! command -v brew >/dev/null 2>&1; then
      echo 'Instalando Homebrew. O macOS pode pedir senha ou ferramentas de desenvolvimento.'
      download 'https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh' "$TOOLS/install-homebrew.sh"
      /bin/bash "$TOOLS/install-homebrew.sh"
      for brew_path in /opt/homebrew/bin/brew /usr/local/bin/brew; do
        if [ -x "$brew_path" ]; then eval "$("$brew_path" shellenv)"; break; fi
      done
    fi
    command -v brew >/dev/null 2>&1 || fail 'A instalacao do Homebrew nao terminou.'
    if ! node_ok; then brew install node@24; export PATH="$(brew --prefix node@24)/bin:$PATH"; fi
    if ! ffmpeg_ok; then
      brew install ffmpeg-full
      brew upgrade ffmpeg-full
      export PATH="$(brew --prefix ffmpeg-full)/bin:$PATH"
    fi
  fi
elif [ "$OS" = Linux ]; then
  if ! command -v curl >/dev/null 2>&1; then linux_packages curl; fi
  if ! command -v xz >/dev/null 2>&1; then
    if command -v apt-get >/dev/null 2>&1; then linux_packages xz-utils; else linux_packages xz; fi
  fi
  if ! node_ok; then echo 'Instalando Node.js LTS nesta pasta...'; install_linux_node; fi
  if ! ffmpeg_ok; then echo 'Instalando FFmpeg completo nesta pasta...'; install_linux_ffmpeg; fi
else
  fail 'Use o inicializador .bat no Windows; estes scripts atendem macOS e Linux.'
fi
node_ok || fail 'Node.js/npm indisponivel ou antigo. O pacote local Linux exige glibc compativel.'
ffmpeg_ok || fail 'FFmpeg/ffprobe sem os encoders e leitor WebP animado necessarios.'
export FFMPEG_PATH="$(command -v ffmpeg)" FFPROBE_PATH="$(command -v ffprobe)"
if [ -n "${GITHUB_PATH:-}" ]; then
  dirname "$(command -v node)" >> "$GITHUB_PATH"
  dirname "$FFMPEG_PATH" >> "$GITHUB_PATH"
fi
[ -e .env ] || cp .env.example .env
LOCK_HASH="$(hash_file package-lock.json)"
OLD_HASH=''
[ ! -f "$TOOLS/dependencias.sha256" ] || OLD_HASH="$(cat "$TOOLS/dependencias.sha256")"
if [ -d node_modules/tsx ] && [ -z "$OLD_HASH" ] && npm ls --depth=0 --silent >/dev/null 2>&1; then OLD_HASH="$LOCK_HASH"; fi
if [ ! -d node_modules/tsx ] || [ "$LOCK_HASH" != "$OLD_HASH" ]; then
  echo 'Preparando as dependencias do criador...'
  npm ci --no-audit --no-fund
fi
printf '%s' "$LOCK_HASH" > "$TOOLS/dependencias.sha256"
echo 'Node.js, npm, FFmpeg e ffprobe verificados.'
if [ "$PREPARE" -eq 1 ]; then echo 'Preparacao concluida.'; exit 0; fi
echo 'Abrindo o Criador de Figurinhas do Pilas. Para fechar: Ctrl+C.'
exec node --import tsx estudio/start.ts

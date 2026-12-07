#!/bin/sh
set -eu

release='https://github.com/markush0f/note-fast/releases/latest'
fail() { printf '%s\n' "$*" >&2; exit 1; }
usage() { printf 'Uso: sh %s [--appimage] [carpeta]\n' "$0"; }

if [ "${1:-}" = --help ]; then usage; exit 0; fi
appimage=false
if [ "${1:-}" = --appimage ]; then appimage=true; shift; fi
if [ "$#" -gt 1 ]; then usage >&2; exit 1; fi

system=$(uname -s)
arch=$(uname -m)
case "$system:$arch" in
  Linux:x86_64|Linux:amd64)
    if ! "$appimage" && command -v dpkg >/dev/null 2>&1; then
      file=ntbk-linux-amd64.deb
    else
      file=ntbk-linux-amd64.AppImage
    fi ;;
  Darwin:arm64|Darwin:aarch64) file=ntbk-darwin-aarch64.dmg ;;
  Darwin:x86_64) file=ntbk-darwin-x64.dmg ;;
  *) fail "No hay instalador para $system ($arch). Consulta $release" ;;
esac
command -v curl >/dev/null 2>&1 || fail 'Este script necesita curl.'

folder=${1:-.}
case "$folder" in /*) ;; *) folder="$PWD/$folder" ;; esac
mkdir -p "$folder"
destination="$folder/$file"
if [ -e "$destination" ] || [ -L "$destination" ]; then
  fail "El archivo ya existe: $destination"
fi

partial=$(mktemp "$folder/.ntbk-download.XXXXXXXX")
trap 'rm -f "$partial"' EXIT
trap 'exit 1' HUP INT TERM
curl -fLSs --proto '=https' --proto-redir '=https' --connect-timeout 15 --output "$partial" "$release/download/$file"
[ -s "$partial" ] || fail 'La descarga está vacía.'
# Reserve the destination without replacing an existing file.
(set -C; : > "$destination") 2>/dev/null || fail "El archivo ya existe: $destination"
if ! mv -f "$partial" "$destination"; then
  rm -f "$destination"
  fail "No se pudo guardar: $destination"
fi
printf 'Descargado: %s\n' "$destination"

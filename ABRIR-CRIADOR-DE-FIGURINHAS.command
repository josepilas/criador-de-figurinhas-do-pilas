#!/usr/bin/env bash
# SPDX-License-Identifier: MPL-2.0
ROOT="$(cd -- "$(dirname -- "$0")" && pwd)"
if /bin/bash "$ROOT/scripts/iniciar-unix.sh" "$@"; then exit 0; else
  code=$?
  read -r -p 'Pressione Enter para fechar...' _
  exit "$code"
fi

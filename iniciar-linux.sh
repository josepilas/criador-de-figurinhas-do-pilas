#!/usr/bin/env bash
# SPDX-License-Identifier: MPL-2.0
ROOT="$(cd -- "$(dirname -- "$0")" && pwd)"
exec bash "$ROOT/scripts/iniciar-unix.sh" "$@"

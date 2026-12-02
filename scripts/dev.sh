#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
if [[ -n "${PYTHON_BIN:-}" ]]; then
  exec "$PYTHON_BIN" "$SCRIPT_DIR/dev.py" "$@"
fi
LOCAL_PYTHON="$SCRIPT_DIR/../.local-test/venv/bin/python"
if [[ -x "$LOCAL_PYTHON" ]] && "$LOCAL_PYTHON" -c 'import sys; sys.exit(sys.version_info < (3, 12))' 2>/dev/null; then
  exec "$LOCAL_PYTHON" "$SCRIPT_DIR/dev.py" "$@"
fi
for candidate in python3.13 python3.12 python3; do
  if command -v "$candidate" >/dev/null 2>&1 && "$candidate" -c 'import sys; sys.exit(sys.version_info < (3, 12))' 2>/dev/null; then
    exec "$candidate" "$SCRIPT_DIR/dev.py" "$@"
  fi
done
printf '%s\n' 'Python 3.12+ is required. Set PYTHON_BIN to its executable and retry.' >&2
exit 1

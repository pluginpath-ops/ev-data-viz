#!/bin/bash
# Run the cutout pipeline, creating its Python environment on first use (LocalDev/.cutout-venv).
#   scripts/cutout/cutout.sh scan [DIR]       cut out every front/side/rear image in DIR that has no alpha
#   scripts/cutout/cutout.sh one IMAGE [-o OUT]
# macOS only (Apple Vision). See docs/cutout-pipeline.md.
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"; VENV="$ROOT/LocalDev/.cutout-venv"
[ "$(uname)" = Darwin ] || { echo "cutout: needs macOS (Apple Vision)" >&2; exit 3; }
if [ ! -x "$VENV/bin/python" ] || [ "$HERE/requirements.txt" -nt "$VENV/.ok" ]; then
  echo "cutout: setting up $VENV (first run only)" >&2
  python3 -m venv "$VENV"
  "$VENV/bin/pip" install -q --disable-pip-version-check -r "$HERE/requirements.txt" >&2
  touch "$VENV/.ok"
fi
exec "$VENV/bin/python" "$HERE/cutout.py" "$@"

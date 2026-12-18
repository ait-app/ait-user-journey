#!/bin/sh
# The operator releases one Agent from the workspace terminal.
set -eu
case "${1:-}" in
    A|B) ;;
    *) echo "usage: sh wait.sh A|B" >&2; exit 2 ;;
esac
touch "started-$1"
elapsed=0
while [ "$elapsed" -lt 120 ]; do
    if [ -f "release-$1" ]; then
        echo "DONE-$1"
        exit 0
    fi
    sleep 1
    elapsed=$((elapsed + 1))
done
echo "TIMEOUT-$1" >&2
exit 1

#!/bin/sh
if printf 'ready\n' | cmp -s - status.txt; then
    echo PASS
else
    echo FAIL
    exit 1
fi

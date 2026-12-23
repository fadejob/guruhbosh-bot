#!/bin/bash
cd "$(dirname "$0")"; export PH=$(cygpath -m $PWD/../ph) ART=$(cygpath -m $PWD/../art) OUT=$(cygpath -m $PWD/../final)
venv/Scripts/python "$@" 2>&1 | grep -v "INFO\|^Fra\|Data are\|^Saved\|^Time\|^$" | tail -30

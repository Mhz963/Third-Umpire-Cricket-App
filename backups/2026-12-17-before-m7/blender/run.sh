#!/usr/bin/env bash
# Run a Blender pipeline script headless with the portable Blender on D: (temp files kept off C:).
export TEMP='D:\Tools\tmp' TMP='D:\Tools\tmp'
B="/d/Tools/blender-4.5.18-windows-x64/blender.exe"
script="$1"; shift
"$B" -b --python "D:/Stuff/github/umpires-call/tools/blender/$script" -- "$@" 2>&1 | grep -vE "^\[INFO|^\s*$|^OBJ import|took [0-9.]+ ms"

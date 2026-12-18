#!/usr/bin/env bash
# Reuse the pinned 3.4.0 source and the static libraries produced by ../build-dex.sh.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
src="$(cd "$1" && pwd)"
out="$(cd "$2" && pwd)"
web="$here/../../../../web/blog/roboui/hand"
test "$(git -C "$src" rev-parse HEAD)" = e55fff5dea6f1d5dd7963ca52eecc41d05ad0922
emcc -O3 -I"$src/include" -c "$here/kernel.c" -o "$out/exam.o"
em++ -O3 -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=web,worker,node \
  -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=33554432 -sEXPORTED_RUNTIME_METHODS=HEAPU8,HEAPF64 \
  -sEXPORTED_FUNCTIONS=_malloc,_free -sFILESYSTEM=0 "$out/exam.o" \
  -Wl,--start-group "$out"/lib/*.a -Wl,--end-group -o "$out/exam.js"
python3 - "$out" "$web" <<'PY'
import gzip,sys
from pathlib import Path
build,web = map(Path,sys.argv[1:])
js = (build/"exam.js").read_text()
(web/"benchmarks/exam/mj.js").write_text(js.replace('new URL("exam.wasm",import.meta.url).href',
                                                   '"exam.wasm"').rstrip()+'\n')
(web/"media/benchmarks/exam/mj.wasm.gz").write_bytes(
    gzip.compress((build/"exam.wasm").read_bytes(),mtime=0))
PY

#!/usr/bin/env bash
# Reproduce the single-threaded browser build. Usage in README.md.
set -euo pipefail
src="$(cd "$1" && pwd)"
out="$2"
here="$(cd "$(dirname "$0")" && pwd)"
web="$here/../../../web/blog/roboui/hand"
test "$(git -C "$src" rev-parse HEAD)" = e55fff5dea6f1d5dd7963ca52eecc41d05ad0922
mkdir -p "$out"
shift 2
emcmake cmake -S "$src" -B "$out" -G Ninja -DCMAKE_BUILD_TYPE=Release \
  -DMUJOCO_BUILD_TESTS_WASM=OFF -DMUJOCO_ENABLE_AVX_INTRINSICS=OFF "$@"
cmake --build "$out" --target mujoco -j6
emcc -O3 -I"$src/include" -c "$here/dex.c" -o "$out/dex.o"
em++ -O3 -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=web,worker,node \
  -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=33554432 -sEXPORTED_RUNTIME_METHODS=HEAPU8,HEAPF64 \
  -sEXPORTED_FUNCTIONS=_malloc,_free -sFILESYSTEM=0 "$out/dex.o" \
  -Wl,--start-group "$out"/lib/*.a -Wl,--end-group -o "$out/dex340.js"
python3 - "$out" "$web" <<'PY'
import gzip,sys
from pathlib import Path
build,web = map(Path,sys.argv[1:])
js = (build/"dex340.js").read_text()
# The loader is always given the decompressed bytes from asset().
(web/"benchmarks/dex340.js").write_text(js.replace('new URL("dex340.wasm",import.meta.url).href',
                                                   '"dex340.wasm"').rstrip()+'\n')
(web/"media/benchmarks/dex340.wasm.gz").write_bytes(
    gzip.compress((build/"dex340.wasm").read_bytes(),mtime=0))
PY

#!/bin/bash
# Post-process every generated model as it appears in /workspace/out: normalise to game size + Blender turntable (all), rig + animate (characters).
# /workspace/final/<id>/<id>-s<seed>.glb (+ -tt.png), characters also <kind>-s<seed>-rigged.glb (+ -rig.png).
source /workspace/env.sh
B=/workspace/blender/blender; J=/workspace/jobs; mkdir -p /workspace/final
declare -A SIZE=( [r01-hero-3d]=h1.85 [r02-vishasura]=h2.15 [r03-yama]=h2.75 [r04-chitragupta]=h1.85 [r05-mayasura]=h2.05 [r10-lohapala]=h3.2
  [r13a-spear]=h1.95 [r13b-brute]=h2.5 [r13c-dancer]=h1.85
  [h-throne]=h3.4 [h-desk]=m2.4 [h-pool]=m4.2 [h-forge]=h3.2 [h-gate]=h6.5 [h-wheel]=h4.2 [h-lamp]=h3.0 [h-pillar]=h6.0
  [r-shrine]=h1.6 [r-door]=h5.5 [r-ruin]=h3.5 [r-crystal]=h2.5 [r-brazier]=h1.1 [r-statue]=h3.0
  [w-khadga]=m1.05 [w-gada]=m1.0 [w-dhanush]=m1.6 [w-chakra]=m0.36 [w-urumi]=m1.6 [w-katar]=m0.45 )
declare -A FAM=( [r01-hero-3d]=hero:prince [r02-vishasura]=vishasura:vishasura [r03-yama]=yama:yama [r04-chitragupta]=chitra:chitragupta
  [r05-mayasura]=vishasura:mayasura [r10-lohapala]=brute:lohapala [r13a-spear]=spear:spear [r13b-brute]=brute:brute [r13c-dancer]=dancer:dancer )
while true; do
  did=0
  for g in /workspace/out/*/*-s[0-9].glb; do
    [ -e "$g" ] || continue
    id=$(basename $(dirname "$g")); base=$(basename "$g" .glb); d=/workspace/final/$id; mkdir -p $d
    [ -e "$d/$base.done" ] && continue
    sz=${SIZE[$id]:-h1.85}
    $B -b -P $J/bl_process.py -- "$g" "$d/$base.glb" "$d/$base-tt.png" $sz > "$d/$base.log" 2>&1
    if [ -n "${FAM[$id]}" ]; then
      fam=${FAM[$id]%%:*}; kind=${FAM[$id]##*:}; seed=${base##*-}
      $B -b -P $J/bl_rig.py -- "$d/$base.glb" $J/clips.json $fam "$d/$kind-$seed-rigged.glb" "$d/$kind-$seed-rig.png" >> "$d/$base.log" 2>&1
    fi
    touch "$d/$base.done"; echo "post $base $(grep -hoE "STATS.*|WEIGHTS.*" $d/$base.log | tr '\n' ' ')"; did=1
  done
  [ $did = 0 ] && { [ -e /workspace/inputs/STOP ] && [ -z "$(ls /workspace/inputs/*.png 2>/dev/null)" ] && ! pgrep -f gen.py >/dev/null && break; sleep 10; }
done
echo POST_DONE

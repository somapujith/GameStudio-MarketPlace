#!/bin/bash
# On the GPU pod: normalise + turntable (Cycles, GPU) + rig + bake the game's clips for every seed of one high-detail TRELLIS.2 take.
#   bash hq.sh <out2 id> <kind> <family> <height: h<m>> [clips.json]
# /workspace/out2/<id>/<id>-s<n>.glb -> /workspace/final2/<kind>-hq/<kind>-s<n>.glb (+ -tt.png), <kind>-s<n>-rigged.glb (+ -rig.png)
source /workspace/env.sh 2>/dev/null
ID=$1; KIND=$2; FAM=$3; SIZE=$4; CLIPS=${5:-/workspace/jobs/clips.json}
B=/workspace/blender/blender; J=/workspace/jobs; D=/workspace/final2/$KIND-hq; mkdir -p $D
for g in /workspace/out2/$ID/$ID-s[0-9].glb; do
  s=$(basename "$g" .glb); s=${s##*-}
  $B -b -P $J/bl_process.py -- "$g" "$D/$KIND-$s.glb" "$D/$KIND-$s-tt.png" $SIZE > "$D/$KIND-$s.log" 2>&1
  $B -b -P $J/bl_rig.py -- "$D/$KIND-$s.glb" $CLIPS $FAM "$D/$KIND-$s-rigged.glb" "$D/$KIND-$s-rig.png" >> "$D/$KIND-$s.log" 2>&1
  echo "$KIND $s $(grep -hoE 'STATS.*|LANDMARKS.*|WEIGHTS.*' $D/$KIND-$s.log | tr '\n' ' ')"
done
echo "HQ_DONE $KIND"

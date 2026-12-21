#!/usr/bin/env bash
# usage: run-codex.sh <prompt-id>   (prompts next to this script; runs land in the scratchpad; the PNGs are copied into the run dir)
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
W="C:/Users/somap/AppData/Local/Temp/claude/s/882143502314/scratchpad/ambient/codex"
CX="C:/Program Files/WindowsApps/OpenAI.Codex_26.1215.8310.0_x64__2p2nqsd0c76g0/app/resources/codex.exe"
ID="$1"; RUN="$W/runs/$ID-$(date +%H%M%S)"; mkdir -p "$RUN"
{
  echo "You are generating game art for a studio. Use your built-in image generation tool to create exactly ONE image that follows the IMAGE brief below. Do not run shell commands and do not read or edit any files."
  echo
  cat "$HERE/$ID.txt"
  echo
  echo "When the image is done, reply with one short line saying what you made."
} > "$RUN/prompt.txt"
"$CX" exec -s read-only --skip-git-repo-check -C "$W" --json -o "$RUN/last.txt" < "$RUN/prompt.txt" > "$RUN/events.jsonl" 2> "$RUN/stderr.txt"
echo "exit=$?" > "$RUN/exit.txt"
TID=$(grep -o '"thread_id":"[^"]*"' "$RUN/events.jsonl" | head -1 | cut -d'"' -f4)
echo "thread=$TID" >> "$RUN/exit.txt"
if [ -n "$TID" ] && [ -d "C:/Users/somap/.codex/generated_images/$TID" ]; then
  n=0; for f in "C:/Users/somap/.codex/generated_images/$TID"/*; do n=$((n+1)); cp "$f" "$RUN/$ID-$n.${f##*.}"; done
  echo "images=$n" >> "$RUN/exit.txt"
else
  echo "images=0" >> "$RUN/exit.txt"
fi
cat "$RUN/exit.txt"; echo "run=$RUN"

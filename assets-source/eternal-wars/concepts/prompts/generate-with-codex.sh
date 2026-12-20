#!/usr/bin/env bash
# usage: run-one.sh <prompt-id> [extra-note-file]
set -u
W="C:/Users/somap/AppData/Local/Temp/claude/s/922191086435/scratchpad/eternal-war-codex"
CX="C:/Program Files/WindowsApps/OpenAI.Codex_26.1215.2850.0_x64__2p2nqsd0c76g0/app/resources/codex.exe"
ID="$1"; RUN="$W/runs/$ID-$(date +%H%M%S)"; mkdir -p "$RUN"
{
  echo "You are generating concept art for a game studio. Use your built-in image generation tool to create exactly ONE image that follows the ART DIRECTION and the IMAGE brief below. Do not run shell commands and do not read or edit any files. The first attached image is a style reference only. If a second image is attached, it is the character model sheet for the warrior prince: match his design exactly."
  echo
  cat "$W/style.txt"; echo
  cat "$W/prompts/$ID.txt"
  if [ -n "${2:-}" ]; then echo; echo "REVISION NOTES (fix these from the previous attempt):"; cat "$2"; fi
  echo
  echo "When the image is done, reply with one short line saying what you made."
} > "$RUN/prompt.txt"
"$CX" exec -s read-only --skip-git-repo-check -C "$W" -i "$W/style-ref.jpg" ${EXTRA_IMG:+-i "$EXTRA_IMG"} --json -o "$RUN/last.txt" < "$RUN/prompt.txt" > "$RUN/events.jsonl" 2> "$RUN/stderr.txt"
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

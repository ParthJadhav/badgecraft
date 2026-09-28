#!/bin/sh
# Side-by-side of the reference "Ring in the New Year" badge and our render.
set -e
cd "$(dirname "$0")/.."
node scripts/shot.mjs "/?only=rainbow&size=520${1:+&opts=$1}" artifacts/cmp-ours.png 700 800 1 | grep -E "ready|error|pageerror" || true
python3 - <<'PY'
from PIL import Image
ref = Image.open('/Users/parthjadhav/.t3/userdata/attachments/52b0cee4-9c1c-49a9-a3e0-93ebcbb89b4d-aeb60a20-07eb-4835-b7f2-139938766415.png').convert('RGB')
ref = ref.crop((60, 60, 620, 660)).resize((460, 493))
ours = Image.open('artifacts/cmp-ours.png').convert('RGB')
# Locate the badge card in our page: grid starts ~ y=240
ours = ours.crop((0, 230, ours.width, ours.height))
ours = ours.crop(ours.point(lambda v: 255 if v > 24 else 0).convert('L').getbbox()).resize((460, 493))
out = Image.new('RGB', (940, 500), 'black')
out.paste(ref, (0, 0)); out.paste(ours, (480, 0))
out.save('artifacts/compare.png')
PY

#!/bin/sh
# Builds the 2.16 mockups: the generator writes project/*.dc.html and boards.json, plain previews strip the
# dc wrapper (as mockgen/build.sh did), Playwright screenshots each to shots/, and a second pass sizes the
# artboards and canvas.json from the measured heights, and check.mjs checks every board. Stale boards are removed first.
set -e
cd "$(dirname "$0")"
mkdir -p preview shots
previews() {
  rm -f preview/*.html
  for f in project/*.dc.html; do b=$(basename "$f" .dc.html); node -e '
const fs=require("fs");let s=fs.readFileSync(process.argv[1],"utf8");
s=s.replace(/<script src="\.\/support\.js"><\/script>/,"").replace(/<script type="text\/x-dc"[\s\S]*?<\/script>/,"").replace(/<\/?x-dc>/g,"").replace(/<\/?helmet>/g,"");
fs.writeFileSync(process.argv[2],s);' "$f" "preview/$b.html"; done
}
rm -f project/*.dc.html shots/*.png
node gen.mjs "$PWD/project"
previews
node shoot.mjs "$PWD"
# Second pass: the artboards and canvas.json take the measured heights.
node gen.mjs "$PWD/project"
node canvas.mjs "$PWD"
previews
# Board checks: contrast (HTML and SVG text), SVG text 11 px or more on screen, no markup in visible text, canvas.json heights.
node check.mjs "$PWD"
echo built

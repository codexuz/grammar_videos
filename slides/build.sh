#!/usr/bin/env bash
# usage: ./build.sh 001   -> out/001_<title>_slides.pptx (animated)
set -euo pipefail
cd "$(dirname "$0")"
deck=$(node build_deck.js "${1:-001}" | tail -1)
python3 animate.py "$deck"
echo "built $deck"

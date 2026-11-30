#!/usr/bin/env bash
# Generates small synthetic test streams for the simulator (no copyrighted content).
set -euo pipefail
cd "$(dirname "$0")/media"
enc=(-c:v libx264 -preset veryfast -profile:v main -pix_fmt yuv420p -b:v 600k -g 50 -c:a aac -b:a 64k)
i=0
for src in testsrc2 smptehdbars yuvtestsrc; do
  i=$((i+1))
  [ -f "live$i.ts" ] && continue
  ffmpeg -loglevel error -y -f lavfi -i "$src=size=640x360:rate=25" -f lavfi -i "sine=frequency=$((300+i*120)):sample_rate=48000" \
    -t 120 "${enc[@]}" -f mpegts "live$i.ts"
  mkdir -p "hls$i"
  ffmpeg -loglevel error -y -i "live$i.ts" -c copy -f hls -hls_time 4 -hls_list_size 0 -hls_segment_filename "hls$i/seg%03d.ts" "hls$i/index.m3u8"
done
if [ ! -f movie.mp4 ]; then
  ffmpeg -loglevel error -y -f lavfi -i "testsrc=size=640x360:rate=25" -f lavfi -i "sine=frequency=440:sample_rate=48000" \
    -t 300 "${enc[@]}" -movflags +faststart movie.mp4
fi
ls -la

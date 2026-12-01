#!/bin/sh
# Ouvre Planning+ (une seule instance).
EXT=/mnt/us/extensions/planningplus
if [ -f /tmp/planningplus.pid ] && kill -0 "$(cat /tmp/planningplus.pid)" 2>/dev/null; then
  kill -USR1 "$(cat /tmp/planningplus.pid)"
  exit 0
fi
cd "$EXT" || exit 1
export LD_LIBRARY_PATH="$EXT/lib:$LD_LIBRARY_PATH"
exec "$EXT/bin/planningplus" >> /mnt/us/planningplus/app.log 2>&1

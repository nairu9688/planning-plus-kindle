#!/bin/sh
# service.sh start|stop|status — service de veille/réveil sans toucher au système.
EXT=/mnt/us/extensions/planningplus
case "$1" in
  start)
    if [ -f /tmp/planningplus-ppd.pid ] && kill -0 "$(cat /tmp/planningplus-ppd.pid)" 2>/dev/null; then echo "déjà lancé"; exit 0; fi
    nohup "$EXT/bin/ppd.sh" >/dev/null 2>&1 &
    echo "service lancé" ;;
  stop)
    [ -f /tmp/planningplus-ppd.pid ] && kill "$(cat /tmp/planningplus-ppd.pid)" 2>/dev/null
    killall lipc-wait-event 2>/dev/null
    rm -f /tmp/planningplus-ppd.pid
    echo "service arrêté" ;;
  *)
    if [ -f /tmp/planningplus-ppd.pid ] && kill -0 "$(cat /tmp/planningplus-ppd.pid)" 2>/dev/null; then echo "actif"; else echo "inactif"; fi ;;
esac

#!/bin/sh
# Planning+ — service de fond : écran de veille dashboard + retour sur Planning+ au réveil.
# Écoute les événements lipc de powerd (cf. kindlemodding.org « Kindle Apps & Services »).
# Arrêt d'urgence : créer /mnt/us/PLANNINGPLUS_STOP (par USB) puis redémarrer la Kindle.

EXT=/mnt/us/extensions/planningplus
DATA=/mnt/us/planningplus
LOG=$DATA/ppd.log
PNG=$DATA/sleep.png
mkdir -p "$DATA"
[ -f /mnt/us/PLANNINGPLUS_STOP ] && exit 0

log() { echo "$(date '+%F %T') $*" >> "$LOG"; }
app_pid() { [ -f /tmp/planningplus.pid ] && cat /tmp/planningplus.pid; }
app_alive() { p=$(app_pid); [ -n "$p" ] && kill -0 "$p" 2>/dev/null; }
pref() { grep -q "\"$1\": *false" "$DATA/prefs.json" 2>/dev/null && return 1; return 0; }

echo $$ > /tmp/planningplus-ppd.pid
log "service démarré"

on_sleep() {
  pref sleepScreen || return
  if app_alive; then
    before=$(stat -c %Y "$PNG" 2>/dev/null || echo 0)
    kill -USR2 "$(app_pid)"
    # Attendre la nouvelle capture (2 s max).
    i=0; while [ $i -lt 20 ]; do
      now=$(stat -c %Y "$PNG" 2>/dev/null || echo 0)
      [ "$now" != "$before" ] && break
      usleep 100000; i=$((i+1))
    done
  fi
  [ -f "$PNG" ] || return
  # Laisser Amazon dessiner son écran de veille, puis peindre le nôtre par-dessus (deux fois, au cas où
  # Amazon repeint après nous). FBInk seulement s'il est fourni avec Planning+ : celui de KOReader est
  # compilé sans prise en charge des images. Sinon eips, présent sur toutes les Kindle.
  for wait in 700000 1800000; do
    usleep $wait
    if [ -x "$EXT/bin/fbink" ]; then "$EXT/bin/fbink" -q -c -f -g file="$PNG" >/dev/null 2>&1 || log "fbink a échoué"
    else eips -f -g "$PNG" >/dev/null 2>&1 || log "eips a échoué"; fi
  done
  log "veille dessinée"
}

on_wake() {
  pref openOnWake || return
  if app_alive; then kill -USR1 "$(app_pid)"; else "$EXT/bin/launch.sh" & fi
  log "réveil"
}

lipc-wait-event -m com.lab126.powerd goingToScreenSaver,outOfScreenSaver 2>>"$LOG" | while read -r ev rest; do
  case "$ev" in
    goingToScreenSaver) on_sleep ;;
    outOfScreenSaver) on_wake ;;
  esac
done
log "service arrêté"

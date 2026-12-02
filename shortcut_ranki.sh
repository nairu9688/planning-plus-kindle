#!/bin/sh
# Name: RAnki
# Author: CrazyElectron
# DontUseFBInk
# Lancement depuis la bibliothèque : la Kindle ne fournit pas l écran à ce processus, on le donne explicitement.
# RAnki s'ouvre sous la bibliothèque : on ramène sa fenêtre au premier plan après le démarrage.
export DISPLAY=:0
cd /mnt/us/extensions/ranki || exit 1
./ranki-armhf -c /mnt/us/extensions/ranki/config.ini &
APP=$!
for t in 2 4 7; do
  sleep $t
  ./raise-window "application_ID:ranki" >/dev/null 2>&1
done
wait $APP

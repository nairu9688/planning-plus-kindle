#!/bin/sh
# autostart.sh on|off — lancement de Planning+ et du service au démarrage de la Kindle.
# Installe une tâche upstart dans /etc/upstart (partition système : remontée en écriture le temps de la copie).
# Interrupteur sans risque : le fichier /mnt/us/PLANNINGPLUS_AUTOSTART (supprimable par USB).
EXT=/mnt/us/extensions/planningplus
CONF=/etc/upstart/planningplus.conf
case "$1" in
  on)
    touch /mnt/us/PLANNINGPLUS_AUTOSTART
    if [ ! -f "$CONF" ] || ! cmp -s "$EXT/upstart/planningplus.conf" "$CONF"; then
      mntroot rw && cp "$EXT/upstart/planningplus.conf" "$CONF"; mntroot ro
    fi
    echo "Démarrage auto : activé" ;;
  off)
    rm -f /mnt/us/PLANNINGPLUS_AUTOSTART
    echo "Démarrage auto : désactivé (la tâche reste inactive tant que le fichier interrupteur est absent)" ;;
  uninstall)
    rm -f /mnt/us/PLANNINGPLUS_AUTOSTART
    mntroot rw && rm -f "$CONF"; mntroot ro
    echo "Tâche de démarrage supprimée" ;;
esac

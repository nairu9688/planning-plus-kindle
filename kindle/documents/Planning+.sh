#!/bin/sh
# Name: Planning+
# Author: Planning+
# DontUseFBInk
# Scriptlet : apparaît comme un livre dans la bibliothèque Kindle et ouvre Planning+.
/mnt/us/extensions/planningplus/bin/service.sh start
exec /mnt/us/extensions/planningplus/bin/launch.sh

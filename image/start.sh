#!/bin/sh
# PID 1 of the server image. Prepares the data folder, starts the three programs as three different users and ends the
# container when one of them ends. Root is only used for the folders and to pass signals on; it needs exactly the
# capabilities CHOWN, SETUID, SETGID and KILL. The three programs have none, and none can gain any (no_new_privs).
set -eu
umask 022

NGINX_UID=101
PRUEFER_UID=10001
DATEN=/daten
Z= P= N=

sag() { echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) $*"; }
abbruch() { echo "Die Projektseite startet nicht:
- $*" >&2; exit 1; }

# nginx, run without root, opens /dev/stdout and /dev/stderr again by name; the pipes belong to root
chmod a+w "/proc/$$/fd/1" "/proc/$$/fd/2" || true

# Value of a setting, from <NAME> or the file named in <NAME>_FILE; only PUID and PGID are needed here.
wert() {
  eval "v=\${$1-}; f=\${$1_FILE-}"
  if [ -z "$v" ] && [ -n "$f" ]; then v=$(cat "$f" 2>/dev/null || true); fi
  v=$(printf %s "$v" | tr -d ' \t\r\n')
  printf %s "${v:-$2}"
}
nummer() { case $1 in ''|*[!0-9]*) return 1 ;; esac; [ "${#1}" -le 9 ] && [ "$1" -gt 0 ]; }

PUID=$(wert PUID 99)
PGID=$(wert PGID 100)
# an unusable number is reported by the check below, which needs some user to run as
pruef_uid=$PUID; nummer "$pruef_uid" || pruef_uid=99
pruef_gid=$PGID; nummer "$pruef_gid" || pruef_gid=100

# ---- the settings, checked as the user of the Zentrale, before anything is touched
rm -f /tmp/namen.conf 2>/dev/null || true
setpriv --reuid="$pruef_uid" --regid="$pruef_gid" --clear-groups --inh-caps=-all --no-new-privs \
  sh -c 'rm -f /tmp/namen.conf; exec node /app/zentrale/src/nginx-namen.mjs > /tmp/namen.conf' || exit 1

nummer "$PUID" && nummer "$PGID" || abbruch "PUID und PGID müssen Zahlen über 0 sein. Als root (0) läuft die Seite nicht."
if [ "$PUID" -eq "$NGINX_UID" ] || [ "$PUID" -eq "$PRUEFER_UID" ]; then
  abbruch "PUID=$PUID ist schon für einen anderen Teil der Seite vergeben. Bitte eine andere Zahl nehmen (Unraid: 99)."
fi

# a secret in a file that everyone in the container may read is not kept from the other two programs
for n in GITHUB_SCHLUESSEL_FILE PC_SCHLUESSEL_FILE; do
  eval "f=\${$n-}"
  if [ -n "$f" ]; then
    rechte=$(stat -L -c %a "$f" 2>/dev/null || echo 0)
    case $rechte in *0) ;; *) sag "Hinweis: Die Datei aus $n ist für alle lesbar (Rechte $rechte). Besser: nur für PUID $PUID (chmod 600)." ;; esac
  fi
done

# ---- the data folder
grep -q " $DATEN " /proc/self/mountinfo || sag "Hinweis: Für $DATEN ist kein Ordner eingebunden. Konto und Projekte gehen beim nächsten Update verloren."

KEINE_RECHTE="Die Rechte unter $DATEN ließen sich nicht setzen. Ist der Ordner beschreibbar, und hat der Container CHOWN, SETUID, SETGID und KILL?"

# A folder with exactly these rights and this owner. Root owns it while the rights are set, so no further capability is
# needed; a folder that belonged to somebody else is handed over with everything in it, deepest entries first.
ordner() {
  [ ! -L "$1" ] || abbruch "$1 ist eine Verknüpfung, erwartet wird ein Ordner."
  neu=0
  if [ ! -d "$1" ]; then mkdir "$1" || abbruch "$KEINE_RECHTE"; neu=1; fi
  war=$(stat -c %u:%g "$1")
  chown 0:0 "$1" && chmod "$2" "$1" || abbruch "$KEINE_RECHTE"
  if [ "$neu" = 0 ] && [ "$war" != "$3" ]; then
    # top down to root first (each folder before it is read), then bottom up to the new owner
    find "$1" -mindepth 1 -type d -exec chown 0:0 {} \; && find "$1" -mindepth 1 -depth -exec chown -h "$3" {} + || abbruch "$KEINE_RECHTE"
  fi
  chown "$3" "$1" || abbruch "$KEINE_RECHTE"
}

[ -d "$DATEN" ] || abbruch "Der Ordner $DATEN fehlt."
chown 0:0 "$DATEN" && chmod 755 "$DATEN" || abbruch "$KEINE_RECHTE"
ordner "$DATEN/zentrale" 700 "$PUID:$PGID"                # account, sessions: only the Zentrale
ordner "$DATEN/projekte" 2750 "$PUID:$PGID"               # written by the Zentrale, read by the other two through the group
ordner "$DATEN/ergebnis" 2750 "$PRUEFER_UID:$PGID"        # written by the checker, read by the web server
ordner "$DATEN/datenbank" 700 "$PRUEFER_UID:$PRUEFER_UID" # databases of the checker, may be deleted
chown "$PUID:$PGID" "$DATEN" || abbruch "$KEINE_RECHTE"

# ---- the three programs
alle() { for p in $Z $P $N; do kill "-$1" "$p" 2>/dev/null || true; done; }
ENDE=0
trap 'ENDE=1; alle TERM' TERM INT QUIT HUP

# The socket of the inner server answers without a sign-in, so it lies in a folder only nginx can enter. Made before the
# other programs run; a socket left by the last run (when /tmp is not a fresh tmpfs) is removed.
setpriv --reuid="$NGINX_UID" --regid="$PGID" --clear-groups --inh-caps=-all --no-new-privs \
  sh -c 'mkdir -p /tmp/innen && chmod 700 /tmp/innen && rm -f /tmp/innen/innen.sock' || abbruch "Der Ordner /tmp/innen ließ sich nicht anlegen."

# The Zentrale alone gets the environment with the keys; the other two start with an empty one.
ZENTRALE_PROJEKTE="$DATEN/projekte" ZENTRALE_DATEN="$DATEN/zentrale" ZENTRALE_PORT=8090 NODE_ENV=production HOME=/tmp \
  setpriv --reuid="$PUID" --regid="$PGID" --clear-groups --inh-caps=-all --no-new-privs \
  node --max-old-space-size=256 /app/zentrale/src/dienst.mjs &
Z=$!

env -i PATH="$PATH" TZ="${TZ-}" NODE_ENV=production PRUEFER_ADRESSE=127.0.0.1 PRUEFER_PORT=8091 PRUEFER_GITLEAKS= \
  PRUEFER_PROJEKTE="$DATEN/projekte" PRUEFER_ERGEBNIS="$DATEN/ergebnis" PRUEFER_DATENBANK="$DATEN/datenbank" \
  setpriv --reuid="$PRUEFER_UID" --regid="$PGID" --clear-groups --inh-caps=-all --no-new-privs \
  node --max-old-space-size=384 /app/pruefer/src/dienst.mjs &
P=$!

env -i PATH="$PATH" TZ="${TZ-}" \
  setpriv --reuid="$NGINX_UID" --regid="$PGID" --clear-groups --inh-caps=-all --no-new-privs \
  nginx -e stderr -c /image/nginx.conf -g 'daemon off;' &
N=$!

# Looked at every second: "wait" also collects processes whose parent is gone.
while [ "$ENDE" = 0 ] && kill -0 "$Z" 2>/dev/null && kill -0 "$P" 2>/dev/null && kill -0 "$N" 2>/dev/null; do
  sleep 1 &
  wait $! || true
done

code=0
if [ "$ENDE" = 0 ]; then
  for teil in "$Z:Die Zentrale (Anmeldung und Quellen)" "$P:Der Prüfer" "$N:Der Webserver"; do
    kill -0 "${teil%%:*}" 2>/dev/null || sag "${teil#*:} hat sich unerwartet beendet. Der Container endet mit Fehler, damit er neu gestartet wird."
  done
  code=1
  alle TERM
fi
# whatever does not end by itself is ended well within Docker's ten seconds
( sleep 7; alle KILL ) &
W=$!
for p in $Z $P $N; do wait "$p" 2>/dev/null || true; done
kill "$W" 2>/dev/null || true
exit "$code"

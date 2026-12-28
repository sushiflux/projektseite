#!/bin/sh
# Collects the licence texts of everything bundled in the image. Runs in a build stage of the Dockerfile:
#   lizenzen.sh <target folder> <apk database of the runtime> <name>=<Go program> ...
# The texts of the programs themselves are put into the target folder by the Dockerfile before this runs.
# A Go program carries the list of its modules; their licence files come from the Go module proxy, checked against the
# checksum database. Anything that cannot be fetched stops the build.
set -eu
ZIEL=$1; PAKETE=$2; shift 2
SPDX=https://raw.githubusercontent.com/spdx/license-list-data/v3.27.0/text
export GOFLAGS=-mod=mod GOTOOLCHAIN=local
mkdir -p "$ZIEL/spdx" /tmp/modul && cd /tmp/modul
[ -f go.mod ] || go mod init lizenzen >/dev/null 2>&1

cp /usr/local/go/LICENSE "$ZIEL/go-standardbibliothek.txt"

for paar in "$@"; do
  name=${paar%%=*}; programm=${paar#*=}
  # "dep path version [sum]", a following "=>" line replaces it
  go version -m "$programm" | awk '
    $1 == "dep" { if (p != "") print p "@" v; p = $2; v = $3 }
    $1 == "=>" { p = $2; v = $3 }
    END { if (p != "") print p "@" v }' | sort -u > /tmp/$name.module
  aus="$ZIEL/$name-bestandteile.txt"
  printf 'Licence texts of the Go modules built into %s (%s modules).\n' "$name" "$(wc -l < /tmp/$name.module)" > "$aus"
  # local replacements have no version and belong to the program itself
  grep -E '@v[0-9]' /tmp/$name.module > /tmp/holen || true
  xargs -n 40 go mod download -json < /tmp/holen > /tmp/$name.json || { grep -B3 '"Error"' /tmp/$name.json >&2; exit 1; }
  awk -F'"' '$2 == "Path" { p = $4 } $2 == "Version" { v = $4 } $2 == "Dir" { print p "@" v " " $4 }' /tmp/$name.json > /tmp/$name.orte
  [ "$(wc -l < /tmp/$name.orte)" -eq "$(wc -l < /tmp/holen)" ] || { echo "Module fehlen bei $name" >&2; exit 1; }
  while read -r modul ort; do
    printf '\n\n================================================================================\n%s\n' "$modul" >> "$aus"
    find "$ort" -maxdepth 3 -type f \( -iname 'license*' -o -iname 'licence*' -o -iname 'copying*' -o -iname 'notice*' -o -iname 'copyright*' \) ! -name '*.go' | sort > /tmp/dateien
    if [ ! -s /tmp/dateien ]; then echo '(no licence file in this module)' >> "$aus"; fi
    while read -r datei; do printf -- '---- %s\n' "${datei#"$ort"/}" >> "$aus"; cat "$datei" >> "$aus"; echo >> "$aus"; done < /tmp/dateien
  done < /tmp/$name.orte
done

# Packages of the Linux base: name, version, licence and source, plus the text of every licence named
{
  echo 'Packages of the Alpine base of this image. Sources: https://gitlab.alpinelinux.org/alpine/aports and the address per package.'
  awk -F: '$1 == "P" { p = $2 } $1 == "V" { v = $2 } $1 == "L" { l = substr($0, 3) } $1 == "U" { u = substr($0, 3) } /^$/ { if (p != "") print p " " v " | " l " | " u; p = l = u = "" }' "$PAKETE"
} > "$ZIEL/alpine-pakete.txt"
awk -F: '$1 == "L" { print substr($0, 3) }' "$PAKETE" | tr ' ()' '\n\n\n' | sort -u | grep -v -E '^(AND|OR|WITH|and|or)?$' | while read -r id; do
  wget -q -O "$ZIEL/spdx/$id.txt" "$SPDX/$id.txt" 2>/dev/null || { rm -f "$ZIEL/spdx/$id.txt"; echo "No SPDX text for \"$id\", see the source of the package." >> "$ZIEL/alpine-pakete.txt"; }
done

{
  echo 'Lizenzen aller Bestandteile dieses Images / licences of everything bundled in this image.'
  echo
  cd "$ZIEL" && find . -type f ! -name LIESMICH.txt | sed 's|^\./||' | sort
} > "$ZIEL/LIESMICH.txt"

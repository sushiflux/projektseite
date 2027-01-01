# Projuvo as one image for a server: nginx (pages and sign-in gate), the Zentrale (account and sources) and the
# checker, each as its own user. Start and rights: image/start.sh. Build from the root of the repository.
# Everything is pinned to version and digest; a new version is entered here on purpose.
# The two scanners, same pins as pruefer/Dockerfile. Gitleaks is left out: there is no source code to search on a server.
FROM ghcr.io/google/osv-scanner:v2.8.1@sha256:d643fe87a1690564aad3675d994a2b602b03ac8284f54ee832b2222d0c0c2612 AS osv
FROM ghcr.io/aquasecurity/trivy:0.77.0@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36 AS trivy
# same Alpine series as the nginx image below, because its program file is copied there
FROM node:26.15.1-alpine3.24@sha256:dd6f241b9c59c6b93629e3b597f4581a834bce342b9834a68cd6cb264abe113f AS node

# nginx with njs from the official packages, as on the PC. Its other modules and curl are not needed.
FROM nginx:1.31.11-alpine@sha256:25a0ee122bb000ec1286aa01f6dd34c8e01fb1a2c730e723398c513093cdc2c8 AS basis
# The named packages are upgraded because the base image above still carries versions with fixed flaws; drop this with a
# newer base image.
RUN apk add --no-cache libatomic libstdc++ libgcc setpriv \
 && apk upgrade --no-cache busybox busybox-binsh ssl_client zlib \
 && apk del --no-cache nginx-module-acme nginx-module-geoip nginx-module-image-filter nginx-module-xslt curl \
 && rm -rf /docker-entrypoint.sh /docker-entrypoint.d /etc/nginx/conf.d

# Licence texts, collected in a stage of its own so that nothing but the texts gets into the image
FROM golang:1.27.5-alpine@sha256:8a75a689dd0c842764e6df05ff6d8a06fd2c2824f3668352f747bef28e6b39fa AS lizenzen
ADD https://raw.githubusercontent.com/nodejs/node/v26.15.1/LICENSE /aus/node.txt
ADD https://raw.githubusercontent.com/nginx/nginx/release-1.31.11/LICENSE /aus/nginx.txt
ADD https://raw.githubusercontent.com/nginx/njs/1.0.2/LICENSE /aus/njs.txt
ADD https://raw.githubusercontent.com/bellard/quickjs/master/LICENSE /aus/quickjs.txt
ADD https://raw.githubusercontent.com/google/osv-scanner/v2.8.1/LICENSE /aus/osv-scanner.txt
ADD https://raw.githubusercontent.com/aquasecurity/trivy/v0.77.0/LICENSE /aus/trivy.txt
ADD https://raw.githubusercontent.com/aquasecurity/trivy/v0.77.0/NOTICE /aus/trivy-notice.txt
COPY web/anmelden/schrift-lizenz.txt /aus/schrift-red-hat-display.txt
COPY web/kachel/fonts/LICENSE /aus/schrift-sofia-sans.txt
COPY --from=osv /osv-scanner /programme/osv-scanner
COPY --from=trivy /usr/local/bin/trivy /programme/trivy
COPY --from=basis /lib/apk/db/installed /pakete
COPY image/lizenzen.sh /lizenzen.sh
RUN --mount=type=cache,target=/go/pkg/mod sed -i 's/\r$//' /lizenzen.sh && sh /lizenzen.sh /aus /pakete osv-scanner=/programme/osv-scanner trivy=/programme/trivy && chmod -R a+rX /aus

# The version the about page shows: line 2 of version.txt plus the mark of the channel
FROM basis AS stempel
ARG KANAL=dev
COPY version.txt /tmp/version.txt
RUN case "$KANAL" in release) zeichen='' ;; beta) zeichen=' (β)' ;; nightly) zeichen=' (α)' ;; dev) zeichen=' (</>)' ;; *) echo "unbekannter KANAL $KANAL" >&2; exit 1 ;; esac \
 && printf '{"version":"%s%s"}\n' "$(sed -n 2p /tmp/version.txt | tr -d '\r')" "$zeichen" > /version.json

FROM basis
ARG VERSION=dev
ARG REVISION=unbekannt
ARG CREATED=unbekannt
LABEL org.opencontainers.image.title="Projuvo" \
      org.opencontainers.image.description="Projuvo: Mockups, Changelogs, Roadmaps und Sicherheitsstand aller Projekte, mit Anmeldung." \
      org.opencontainers.image.version="$VERSION" \
      org.opencontainers.image.revision="$REVISION" \
      org.opencontainers.image.created="$CREATED" \
      org.opencontainers.image.source="https://github.com/sushiflux/projektseite"
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=osv /osv-scanner /usr/local/bin/osv-scanner
COPY --from=trivy /usr/local/bin/trivy /usr/local/bin/trivy
# laid out as in the repository, the parts import each other
COPY package.json /app/package.json
COPY zentrale/src /app/zentrale/src
COPY pruefer/src /app/pruefer/src
COPY server /app/server
COPY image/nginx.conf image/konto.conf image/start.sh /app/image/
COPY web /app/web
COPY --from=stempel /version.json /app/web/version.json
COPY --from=lizenzen /aus /lizenzen
# the places the configuration and the scripts of the web server name
RUN sed -i 's/\r$//' /app/image/start.sh \
 && chmod -R a+rX,go-w /app \
 && ln -s /app/server /server && ln -s /app/image /image && ln -s /app/web /web \
 && mkdir /daten && ln -s /daten/projekte /projekte && ln -s /daten/ergebnis /ergebnis
ENV NODE_ENV=production
EXPOSE 8080
STOPSIGNAL SIGTERM
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --start-interval=1s --retries=3 CMD ["wget", "-q", "-T", "3", "-O", "/dev/null", "http://127.0.0.1:8080/_api/lebt"]
ENTRYPOINT ["/bin/sh", "/image/start.sh"]
CMD []

# Checker of the Projektseite: a small Node program with three scanners taken from their official images (OSV-Scanner and
# Trivy: Apache-2.0, Gitleaks: MIT).
# Pinned to version and digest, because they read foreign files; a new version is entered here on purpose.
FROM ghcr.io/google/osv-scanner:v2.8.1@sha256:d643fe87a1690564aad3675d994a2b602b03ac8284f54ee832b2222d0c0c2612 AS osv
FROM ghcr.io/aquasecurity/trivy:0.77.0@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36 AS trivy
FROM ghcr.io/gitleaks/gitleaks:v8.30.1@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f AS gitleaks

FROM node:26-alpine
LABEL org.opencontainers.image.description="Prüfer der Projektseite: sucht Sicherheitslücken und Updates in allen Projekten, ändert nichts an ihnen."
# No package manager is needed in here. The result folder belongs to the group of the web server (101), nobody else can read it.
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /opt/yarn* /usr/local/bin/yarn /usr/local/bin/yarnpkg \
 && adduser -D -H -u 10001 -s /sbin/nologin pruefer \
 && mkdir /ergebnis /datenbank && chown 10001:101 /ergebnis && chmod 2750 /ergebnis && chown 10001:10001 /datenbank && chmod 700 /datenbank
COPY --from=osv /osv-scanner /usr/local/bin/osv-scanner
COPY --from=trivy /usr/local/bin/trivy /usr/local/bin/trivy
COPY --from=gitleaks /usr/bin/gitleaks /usr/local/bin/gitleaks
COPY src /pruefer
ENV NODE_ENV=production
USER 10001:10001
CMD ["node", "--max-old-space-size=384", "/pruefer/dienst.mjs"]

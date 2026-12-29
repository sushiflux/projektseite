# Projektseite

Eine lokale Webseite für alle Projekte in einem Projekte-Ordner: je Projekt eine Kachel, dahinter die Mockups und die
Changelogs, immer unter derselben Adresse. Ein zweiter Dienst, der Prüfer, sucht täglich nach bekannten Sicherheitslücken und
neueren Versionen. Beides ist nur an diesem PC erreichbar.

## Adressen

| Adresse | Inhalt |
|---|---|
| `http://projekte/` | alle Projekte |
| `http://projekte/<projekt>/` | ein Projekt |
| `http://projekte/<projekt>/mockups/` | die Mockup-Seite des Projekts |
| `http://projekte/<projekt>/changelog/` | die offene Liste zum Bestätigen, sonst die bisherigen Changelogs |
| `http://projekte/<projekt>/sicherheit/` | Lücken, Updates und Support-Ende des Projekts |
| `http://projekte/sicherheit/` | dasselbe über alle Projekte, nach Programm |

`<projekt>` ist der Ordnername in Kleinbuchstaben. Dieselben Seiten gibt es unter `http://projekte.localhost/`.

## Voraussetzungen

- Windows mit PowerShell
- Docker mit Docker Compose
- ein freier Port 80 (sonst ein anderer, siehe unten)
- für den Prüfer rund 3 GB Platz in Docker und eine Internetverbindung

## Start

Im Ordner der Projektseite:

```powershell
.\projektseite.ps1 start
```

| Befehl | Wirkung |
|---|---|
| `start` | startet Webserver und Prüfer; läuft der Webserver schon, lädt er die Einstellungen neu. Ohne Befehl gilt `start`. |
| `stop` | hält beide an, bis sie wieder gestartet werden |
| `restart` | hält an und startet neu |
| `status` | zeigt Zustand, Port, Speicher, ob der Webserver antwortet und was der Prüfer zuletzt tat |
| `logs` | zeigt die letzten 100 Meldungen von allen |
| `verbinden <Adresse> <PC-Code>` | sendet den Stand dieses PCs an eine Projektseite auf Unraid, siehe unten |
| `trennen` | beendet das Senden |

| Schalter | Wirkung |
|---|---|
| `-Ausweichport` | nimmt für diesen einen Lauf den nächsten freien Port, wenn ein anderes Programm den festen belegt |
| `-Folgen` | bei `logs`: zeigt neue Meldungen fortlaufend |

Lässt sich der Prüfer nicht bauen oder starten, läuft die Seite ohne ihn weiter und sagt es.

Nach einem Neustart von Docker läuft die Seite von selbst wieder, außer sie wurde mit `stop` angehalten.

## Einstellungen (`.env`)

`projektseite.ps1` legt die Datei selbst an; `.env.example` erklärt die Werte.

| Wert | Bedeutung | Vorgabe |
|---|---|---|
| `PROJEKTE_ORDNER` | Ordner mit allen Projekten, nur lesend eingebunden | der Ordner über der Projektseite |
| `LISTEN_ORDNER` | Ordner für die Anmeldungen offener Listen | `.projektseite/offen` im Benutzerordner |
| `PROJEKTSEITE_PORT` | Port auf `127.0.0.1` | 80 |
| `ABGLEICH_ADRESSE` | Adresse der Projektseite auf Unraid, setzt `verbinden` | leer (aus) |
| `PORTLISTE` | optional: JSON-Datei `{ "projektseite": { "web": 80 } }`, hat Vorrang vor dem Port | leer |

## Abgleich mit Unraid (optional)

Läuft die Projektseite auch auf einem Unraid-Server, sendet dieser PC ihr seinen Stand:

```powershell
.\projektseite.ps1 verbinden http://192.0.2.10:8080 ABCD-EFGH-IJKL-MNOP
```

Adresse ist die IP-Adresse des Servers mit dem Webport. Der PC-Code steht im Log des Containers; fehlt er im Befehl, wird danach gefragt.
Ein Lauf genügt: Der PC ist verbunden und sendet, sonst steht da, was nicht stimmt. `start` und `stop` nehmen den Abgleich künftig mit.

- Der PC-Code gilt nur einmal. Aus ihm handeln PC und Server einen dauerhaften Schlüssel aus, der nie über die Leitung geht und in keinem Log
  steht. Am PC liegt er in `.secrets/abgleich-schluessel`.
- Bricht das Verbinden ab, den Befehl einfach wiederholen. Ist der PC schon verbunden, geht er auch ohne Code, zum Beispiel nach `trennen`
  oder mit einer neuen Adresse.

- Roadmaps, Changelogs und offene Listen sind nach höchstens einer Minute da, neue Mockups nach wenigen Minuten. Mockups erscheinen erst,
  wenn sie vollständig sind.
- Gesendet werden nur Mockups, Roadmap, Changelogs, Logos, Paketlisten und wann zuletzt gearbeitet wurde. Nie Quellcode, Punkt-Dateien oder
  Schlüssel; Zugangsdaten in einer `nuget.config` werden vorher entfernt. In den Mockups zählen nur Webseiten, Bilder, Schriften, Medien und Texte.
- Alles ist mit dem Schlüssel verschlüsselt, auch über `http`. Die Projekte werden nur gelesen, ein Port wird nicht geöffnet.
- Ist der PC oder Unraid aus, geht es danach von selbst weiter. Unraid behält den letzten Stand, auch nach `trennen`.
- Mit der IP-Adresse des Servers geht es immer. Ein Name muss auf Unraid unter `ADRESSEN` stehen.
- Anderer oder verlorener PC: siehe unten bei Unraid.

## Die Adresse `http://projekte/` (optional)

Dafür braucht die hosts-Datei von Windows (`C:\Windows\System32\drivers\etc\hosts`) diese Zeile. Ändern kann sie nur ein
Administrator:

```text
127.0.0.1 projekte
```

`http://projekte.localhost/` funktioniert ohne diesen Eintrag.

## Wann ein Projekt erscheint

Von selbst, sobald sein Ordner direkt im Projekte-Ordner eine Mockup-Seite oder eine Datei `CHANGELOG*.md` hat.
Gelesen werden `CHANGELOG.md`, `CHANGELOG.beta.md` und `CHANGELOG.nightly.md`, jeweils der Teil unter `# Deutsch` oder
`## Deutsch`. Ordner, deren Name mit `.` oder `_` beginnt, und verlinkte Ordner zählen nicht.

## Was die Seite zeigt

Jedes Projekt hat vier Bereiche, alle gleich gebaut: ein Balken mit Zahlen. Offen ist grau, in Arbeit gelb, fertig
grün; eine Null tritt zurück.

| Bereich | Zahlen | als Notiz |
|---|---|---|
| Mockups | offen, in Arbeit, fertig | „N gesamt“ |
| Changelog | offen (eine Liste wartet), fertig (Versionen mit Nummer) | die neueste Version |
| Roadmap | offen, in Arbeit, fertig | „N gesamt“ |
| Sicherheit | dringend, Lücken, Updates | wann geprüft |

- „–“ steht da, wenn es den Bereich nicht gibt, „keine Zahlen“, wenn sich nichts zählen lässt.
- Ältere Mockup-Seiten nennen nur offen und gesamt.
- Wartet etwas auf dich, steht „wartet auf dich“ statt der Zahl oder Version.
- Jeder Bereich führt auf seine Seite, die Roadmap auf `/<projekt>/roadmap/`: erst offen, dann in Arbeit, dann fertig.

### Ansichten, Filter, Sortieren

Über den Projekten steht eine Zeile mit vier Wahlen. Sie gelten sofort, stehen in der Adresse (zum Beispiel
`/?ansicht=kacheln&anzeige=ziffern&sortiert=roadmap&zeige=offen`) und bleiben im Browser gemerkt.

| Wahl | Möglichkeiten |
|---|---|
| Ansicht | Zeilen (eine Zeile je Projekt, die Bereiche in Spalten), Kacheln (zwei je Reihe, Logo groß), Wichtiges zuerst |
| Zahlen als | Balken (Standard), Ziffern (jede Zahl als kleine Karte), Ring (Anteil des Fertigen und was offen ist) |
| Filter | Alle, Wartet auf dich, Mit Lücken, Offenes (offene Roadmap oder offene Mockups) |
| Sortiert | Name, Zuletzt bearbeitet, Offene Mockups, Offene Roadmap, Sicherheitslücken, Updates |

- In den Zeilen sortiert auch ein Klick auf die Spaltenüberschrift.
- Bei „Ring“ zeigt das Zeigen oder der Tastaturfokus auf einen Bereich alle seine Zahlen (nicht bei den kleinen Karten
  in „Wichtiges zuerst“, die sie selbst nennen). Ein gestrichelter brauner Ring heißt: Prüfung gescheitert oder veraltet.
- „Wichtiges zuerst“ zeigt oben groß, was auf dich wartet, ergänzt um das zuletzt Bearbeitete; das Sortieren gilt dort für
  die übrigen.
- Die Reihenfolge ändert sich nur durch deine Wahl oder beim neuen Laden, nie während du hinschaust.

Im Kopf der Übersicht stehen offene Listen und offene Mockups als direkte Links. Damit nichts springt, behält der Kopf die
Höhe, die er beim Laden hatte (höchstens zwei Zeilen, am Handy vier). Was später dazukommt und nicht passt, liegt hinter
„weitere“.

## Roadmap

Die Kachel zählt den Stand aus `intern/ROADMAP.md`. Eine Roadmap allein erzeugt keine Kachel. Gezählt werden die
Unterphasen, also Zeilen mit Kästchen und Nummer:

```text
- [x] 1.1 fertig
- [~] 1.2 in Arbeit
- [ ] 1.3 offen
```

Die Roadmap-Seite zeigt genau diese Unterphasen: Name, Phase, Datum und den eingerückten Text darunter, bis 2.000 Zeichen
je Punkt. Durchgestrichenes und Text in Code-Blöcken fehlt. Über 1 MB wird die Datei nicht gelesen.

Die Zeile darf auch mit `*`, `+`, `#` oder `|` beginnen. Die Nummer braucht mindestens einen Punkt. Nicht gezählt werden
Kästchen ohne Nummer, durchgestrichene Einträge und Zeilen in Code-Blöcken; eine doppelte Nummer zählt einmal.
Hat eine Überschrift wie `### 1.4 Titel` nirgends ein Kästchen, zeigt die Kachel „keine Zahlen“ statt einer halben Zählung.
Dateien über 1 MB werden nicht gelesen.

## Sicherheitsprüfung

Der Prüfer sieht jeden Tag von selbst nach, dazu auf „Jetzt prüfen“. War der PC aus, holt er es beim nächsten Start nach. Er
liest die Projekte nur, führt nichts aus ihnen aus und aktualisiert nie etwas.

| Was | Woher |
|---|---|
| Lücken und Schadpakete in npm-, .NET-, Go-, Python- und weiteren Paketen | OSV-Scanner mit heruntergeladener Datenbank von osv.dev |
| Lücken in C++-Bibliotheken aus `third_party/manifest.json` | Einträge mit Git-Adresse aus der Datenbank von osv.dev (rund 250 MB) |
| Lücken in Docker-Images (Dockerfile, Compose) | Trivy, liest die Images direkt aus der Registry |
| wird eine Lücke schon ausgenutzt, wie wahrscheinlich ist das | CISA KEV und EPSS, beide als ganze Liste geladen |
| deutsche Warnung zur selben CVE-Nummer | Warn- und Informationsdienst des BSI (CERT-Bund), nur frei weitergebbare Meldungen |
| neuere Versionen der direkt benutzten Pakete und der Images | npm, NuGet, PyPI, Go-Proxy, Maven Central und Google Maven, Image-Registry |
| vergessene Passwörter und Schlüssel | Gitleaks, nur in Dateien, die Git kennt |
| Lizenzen mit Folgen (Copyleft, eigene Bedingungen, unbekannt) | Sperrdateien, NuGet, PyPI |
| Ende der Unterstützung | endoflife.date |

**Reihenfolge:** Dringend ist ein Schadpaket, eine ausgenutzte Lücke oder „kritisch“ mit einer reparierten Version. Was nur beim Entwickeln
oder Testen benutzt wird, ist durch „kritisch“ allein nicht dringend. Ein Image zählt als ein Programm und nur mit ernsten Lücken, für die es
eine Reparatur gibt.

**Passwörter und Schlüssel:** Gezeigt werden nur Art, Datei und Zeile. Der Wert selbst steht nie im Ergebnis, im Log oder in einer Datei des
Prüfers. Verdächtiges in Test- und Beispieldateien und Stellen, die das Projekt selbst ausnimmt, stehen nur als Anzahl in den Hinweisen. Die
Git-Vergangenheit wird nicht durchsucht.

**Indirekte .NET-Pakete** kommen aus `packages.lock.json`, sonst aus der Liste vom letzten Bauen (`obj/project.assets.json`), wenn sie noch zur
Projektdatei passt. Der Prüfer baut selbst nichts.

**Was den PC verlässt:** die Namen der direkt benutzten öffentlichen Pakete (an npm, NuGet, PyPI, Go-Proxy, Maven Central, Google Maven), die Namen der öffentlichen
Images samt Tag (an ihre Registry) und Produktnamen wie „nodejs“ (an endoflife.date). Nicht dabei: indirekte Pakete, Versionen von
Paketen, Funde, Projektnamen, eigene Pakete und Images, Paketlisten.

**Was nicht geprüft wird,** steht auf der Seite des Projekts. Dazu gehören indirekte .NET-Pakete, wenn
beide Listen fehlen oder veraltet sind, indirekte Android-Pakete ohne `gradle.lockfile`, C++-Bibliotheken ohne Eintrag in der Datenbank und
die Lizenzen indirekter .NET-Pakete sowie von Go, Java und C++. Bei C++ nennt die Datenbank oft nur grobe Versionsbereiche, einzelne
Meldungen können also Fehlalarme sein. Ausgelassen werden Ordner wie `node_modules`, `bin`, `dist`, `build`, `intern` und
Testdaten (`fixtures`, `testdata`, `examples`, `spikes`).

Gelingt eine Prüfung nicht, bleibt der letzte Stand mit seinem Datum stehen und ist als gescheitert gekennzeichnet. Der Prüfer
versucht es nach 30 Minuten wieder, danach in wachsenden Abständen.

OSV-Scanner und Trivy stehen unter Apache-2.0, Gitleaks unter MIT. Sie sind in `pruefer/Dockerfile` und `Dockerfile` auf Version und Prüfsumme festgelegt; das Unraid-Image enthält Gitleaks nicht.

## Sicherheit

- Ausgeliefert werden nur die Seiten selbst, Dateien aus den Mockup-Ordnern und die Inhalte der Changelogs. Punkt-Dateien
  und Verknüpfungen nicht.
- Von der Roadmap gehen nur die gezählten Unterphasen als reiner Text hinaus, nie die Datei selbst.
- Aus `.git` liest der Webserver nur, wann zuletzt etwas eingetragen wurde (für „Zuletzt bearbeitet“). Name, Mailadresse, Nachricht und
  Kennung gehen nie hinaus, und jede Anfrage nach `.git` gibt 404.
- Der Webserver hört nur auf `127.0.0.1`, weist fremde Hostnamen ab und bindet alle Ordner nur lesend ein.
- Mockup-Seiten laufen abgeschottet: Sie können nichts absenden, nichts von außen laden und keine neuen Fenster öffnen.
- Der Prüfer hat keinen offenen Port, keinen Zugriff auf Docker, läuft ohne Root und kann nur in seine zwei Volumes schreiben. Sein Ergebnis
  liegt nicht als Datei auf der Seite, starten lässt er sich nur von der Seite selbst.
- Es gibt keine Anmeldung. Wer an diesem Windows-Konto sitzt, sieht die Seite.

## Unraid

Ein einziges Image mit Webserver, Anmeldung und Prüfer: `ghcr.io/sushiflux/projektseite`. Vorlage: `unraid/projektseite.xml`. Anders als
am PC gibt es dort eine Anmeldung, weil die Seite im Heimnetz erreichbar ist. Die Seite ist nur auf Deutsch.

### Einstellungen

Nichts davon muss ausgefüllt werden. Alles steht in der Vorlage, eine Einstellungsseite gibt es nicht. Jeder Wert geht auch als `<NAME>_FILE` (Pfad zu einer Datei mit dem Wert;
nur für den PUID lesbar machen, `chmod 600`).

| Wert | Bedeutung | Vorgabe |
|---|---|---|
| `ADRESSEN` | eigene Namen, unter denen die Seite aufgerufen wird, durch Komma, ohne `http://`; über die IP-Adresse geht es immer | leer |
| `GITHUB_SCHLUESSEL` | Schlüssel mit Leserecht; leer: keine Quelle GitHub | leer |
| `GITHUB_KONTO`, `GITHUB_PROJEKTE` | Konto und Repos (`repo-eins,repo-zwei=Ordnername`), nötig mit GitHub-Schlüssel | leer |
| `GITHUB_PRIVAT` | Repo mit den privaten Ordnern | `intern` |
| `PUID`, `PGID` | Eigentümer der Daten, nicht 0, 101 oder 10001 | 99, 100 |
| `TZ` | Zeitzone, Unraid setzt sie selbst | UTC |
| Webport | Port auf dem Server (im Container fest 8080) | 8080 |
| Daten (`/daten`) | Konto, Schlüssel des PCs, Projekte, Datenbanken des Prüfers (`datenbank` darf gelöscht werden) | `/mnt/cache/appdata/projektseite` |

Die Vorlage startet den Container nur lesend, mit `/tmp` im Speicher und ohne Rechte außer `CHOWN`, `SETUID`, `SETGID` und `KILL`.
Root bleibt nur ein kleines Startskript, das die Ordner anlegt, die drei Programme startet und beendet. Webserver, Anmeldung und
Prüfer laufen als drei verschiedene Benutzer ohne Rechte; Schlüssel und Konto kann nur die Anmeldung lesen. Fällt eines der drei
aus, endet der Container mit Fehler und wird neu gestartet. Der Prüfer lädt rund 1 GB Datenbanken aus dem Internet.

### Zugang zum Image

Das Image ist privat. Der Server braucht deshalb einmal einen Zugang, der nur lesen darf:

1. Auf GitHub unter Settings, Developer settings, Personal access tokens, Tokens (classic) einen Schlüssel anlegen, nur mit dem Recht
   `read:packages`. Die neueren Schlüssel („fine-grained“) nimmt das Image-Lager von GitHub nicht an.
2. Im Terminal von Unraid anmelden und den Schlüssel als Passwort einfügen:

```sh
docker login ghcr.io -u sushiflux
```

Unraid hebt die Anmeldung auf dem USB-Stick auf, sie gilt auch nach einem Neustart. Sie liegt dort lesbar, deshalb nur dieses eine Recht
vergeben. Läuft der Schlüssel ab, gibt es keine neuen Versionen mehr; die Seite selbst läuft weiter.

### Erster Start

1. Den Container installieren und starten. Es ist nichts einzutragen.
2. Im Docker-Tab das Log des Containers öffnen. Dort stehen zwei Codes, beide gelten nur einmal:
   - **Einrichtungscode:** Seite öffnen, den Code und ein Passwort mit mindestens 12 Zeichen eingeben. Ein zweiter Faktor ist freiwillig.
   - **PC-Code:** am PC den Befehl ausführen, der im Log daneben steht, mit der IP-Adresse des Servers. Danach kommen die Projekte von selbst.

Solange ein Code gebraucht wird, steht er nach jedem Start wieder im Log. Ohne PC geht es auch, dann mit GitHub als Quelle.

**Passwort vergessen:** Container anhalten, `/mnt/cache/appdata/projektseite/zentrale/konto.json` löschen, starten. Im Log steht ein neuer
Code. Die Projekte bleiben.

**Anderer oder verlorener PC:** Container anhalten, `/mnt/cache/appdata/projektseite/zentrale/pc-schluessel` löschen, starten. Der alte PC ist
damit ausgesperrt, und im Log steht ein neuer PC-Code. Konto und Projekte bleiben. Es sendet immer nur ein PC.

**Hinter einem Reverse Proxy:** Er muss den Kopf `Host` unverändert weitergeben und mindestens 9 MB große Anfragen durchlassen. Der
Name, unter dem die Seite dann aufgerufen wird, gehört in `ADRESSEN`. Mit HTTPS kommt das Anmeldecookie nur verschlüsselt zurück.

Nach Passwörtern und Schlüsseln im Code wird auf Unraid nicht gesucht, weil dort kein Quellcode liegt; die Seite sagt „wird am PC geprüft“.

Die Lizenztexte aller Bestandteile liegen im Image unter `/lizenzen`.

## Tests

```powershell
node --test --test-timeout=180000 "tests/server/*.test.js"   # oder: npm run test:server
```

Die Servertests brauchen Docker und starten eigene Test-Container mit erfundenen Projekten.

```powershell
node --test --test-timeout=240000 "tests/pruefer/*.test.js"   # oder: npm run test:pruefer
```

Die Tests des Prüfers bauen sein Image, benutzen den echten OSV-Scanner und eigene kleine Quellen auf diesem PC; aus dem Internet laden sie nur
fehlende Images. Beide Gruppen dürfen gleichzeitig laufen und räumen nur Eigenes weg.

| Variable | Bedeutung |
|---|---|
| `PROJEKTSEITE_PLAYWRIGHT` | Ordner des Pakets `playwright-core`, für die Browser-Tests des Servers |
| `PROJEKTSEITE_BROWSER` | Programmdatei eines Chromium-Browsers, ebenfalls dafür |
| `PROJEKTSEITE_NAMENSKOPIE` | optional: eine Kopie von `server/njs/name.js`, die Byte für Byte gleich sein soll |

Ohne diese Variablen werden die betreffenden Tests übersprungen.

```powershell
node --test --test-timeout=150000 "tests/quellen/*.test.js"   # oder: npm run test:quellen
```

Die Tests für GitHub und den Abgleich benutzen erfundene Projekte und ein nachgebautes GitHub auf diesem PC. Einer davon braucht Docker.

```powershell
npm run test:image
```

Die Tests des Unraid-Images bauen es aus dem Arbeitsstand (beim ersten Mal einige Minuten, lädt die Lizenztexte), starten Wegwerf-Container
`pspt-img-…` in einem Netz ohne Internet und räumen sie wieder weg.

Seitentests (ohne Webserver, unsichtbarer Browser):

```powershell
cd tests/web
npm install
npm test
```

| Variable | Bedeutung |
|---|---|
| `PLAYWRIGHT_FROM` | Ordner, der `playwright-core` schon hat (dann ohne `npm install`: `node check.mjs`) |
| `PLAYWRIGHT_CHANNEL` | installierter Browser; ohne eigenen Playwright-Browser wird Edge genommen |
| `PROJEKTSEITE_SHOTS` | Ordner für Bildschirmfotos |

---

© 2026 SushiFlux

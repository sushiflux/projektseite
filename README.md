<h1>
  <picture><source media="(prefers-color-scheme: dark)" srcset="branding/logo-mark-dark-bg.svg"><img src="branding/logo-mark-light-bg.svg" alt="" width="60" height="60"></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="branding/wordmark-dark-bg.svg"><img src="branding/wordmark-light-bg.svg" alt="Projuvo" width="196" height="56"></picture>
</h1>

Projuvo hieß früher Projektseite; Repo, Image und Befehle heißen weiter `projektseite`.

Eine lokale Webseite für alle Projekte in einem Projekte-Ordner: je Projekt eine Kachel, dahinter die Mockups und die
Changelogs, immer unter derselben Adresse. Ein zweiter Dienst, der Prüfer, sucht täglich nach bekannten Sicherheitslücken und
neueren Versionen. Ein dritter steht hinter der Einstellungsseite. Alles ist nur an diesem PC erreichbar.

## Adressen

| Adresse | Inhalt |
|---|---|
| `http://projekte/` | alle Projekte |
| `http://projekte/<projekt>/` | ein Projekt |
| `http://projekte/<projekt>/mockups/` | führt zur Mockup-Seite des Projekts unter seiner eigenen Adresse, siehe unten |
| `http://projekte/<projekt>/changelog/` | die offene Liste zum Bestätigen, sonst die bisherigen Changelogs |
| `http://projekte/<projekt>/sicherheit/` | Lücken, Updates und Support-Ende des Projekts |
| `http://projekte/sicherheit/` | dasselbe über alle Projekte, nach Programm |
| `http://projekte/einstellungen/` | Design, Projekte-Ordner, Verbindung zu Unraid, GitHub |

`<projekt>` ist der Ordnername in Kleinbuchstaben. Dieselben Seiten gibt es unter `http://projekte.localhost/`.

**Mockups haben je Projekt eine eigene Adresse**, zum Beispiel `http://mein-projekt.projekte.localhost/mein-projekt/mockups/`. So
trennt der Browser, was Mockups speichern: Kein Mockup liest oder ändert Antworten und Notizen eines anderen Projekts. Die Adressen
oben, auch gespeicherte Lesezeichen, leiten von selbst dorthin; einen Eintrag in der hosts-Datei braucht es dafür nicht.

- Der Name vorn ist der Ordnername. Umlaute kodiert der Browser; enthält er andere Zeichen wie Leerzeichen oder Punkte, steht
  dahinter eine kurze Prüfsumme.
- Antworten und Notizen aus der Zeit davor ziehen beim ersten Öffnen der Mockup-Seite einmal um. Was einzelne Mockups selbst
  gespeichert haben, etwa Favoriten, zieht nicht mit. Nennen zwei Projekte in ihrer Mockup-Seite dieselbe Kennung, bleiben deren Antworten, wo sie sind.
- Auf Unraid gibt es das nicht: Dort liegen alle Mockups unter der Adresse der Seite.

## Voraussetzungen

- Windows mit PowerShell
- Docker mit Docker Compose
- ein freier Port 80 (sonst ein anderer, siehe unten)
- für den Prüfer rund 3 GB Platz in Docker und eine Internetverbindung

## Start

Im Ordner von Projuvo:

```powershell
.\projektseite.ps1 start
```

| Befehl | Wirkung |
|---|---|
| `start` | startet alles und richtet das Hilfsprogramm ein; läuft der Webserver schon, lädt er die Einstellungen neu. Ohne Befehl gilt `start`. |
| `stop` | hält alles an, auch das Hilfsprogramm, bis es wieder gestartet wird |
| `restart` | hält an und startet neu |
| `status` | zeigt Zustand, Port, Speicher, ob der Webserver antwortet und was der Prüfer zuletzt tat |
| `logs` | zeigt die letzten 100 Meldungen von allen |
| `verbinden <Adresse> <PC-Code>` | sendet den Stand dieses PCs an Projuvo auf Unraid, siehe unten |
| `trennen` | beendet das Senden |
| `helfer-entfernen` | beendet das Hilfsprogramm und nimmt es aus dem Autostart von Windows; der nächste `start` richtet es wieder ein |

| Schalter | Wirkung |
|---|---|
| `-Ausweichport` | nimmt für diesen einen Lauf den nächsten freien Port, wenn ein anderes Programm den festen belegt |
| `-Folgen` | bei `logs`: zeigt neue Meldungen fortlaufend |

Lässt sich der Prüfer nicht bauen oder starten, läuft die Seite ohne ihn weiter und sagt es.

Nach einem Neustart von Docker läuft die Seite von selbst wieder, außer sie wurde mit `stop` angehalten.

## Einstellungsseite

`http://projekte/einstellungen/` hat vier Karten.

**Design:** „Modern“ (Vorgabe: Liste links, große Bühne, Cover) oder „Kachel“ (Kopfleiste oben, Kacheln darunter). Die Seite wechselt
sofort, auch die Mockup-Seiten. Die Wahl liegt als Cookie im Browser, gilt also je Browser; die Anmeldeseite sieht immer gleich aus. Was weiter unten unter
[Aufbau](#aufbau) und bei der Ansicht „Regal“ steht, beschreibt „Modern“.

**Projekte-Ordner:** Ein Klick öffnet das gewohnte Windows-Fenster. Danach zeigt die Seite, welche Projekte sie dort findet. Erst mit
„Übernehmen“ wechselt sie, das dauert einige Sekunden. Startet sie mit dem neuen Ordner nicht, gilt der alte wieder, und der Grund steht da.
Nicht möglich sind ganze Laufwerke, Ordner von Windows, von Programmen oder dem Benutzerkonto selbst, Netzlaufwerke und Verknüpfungen.

- Dafür läuft auf dem PC ein kleines Hilfsprogramm (`windows/helfer.ps1`): unsichtbar, mit den Rechten des angemeldeten Benutzers, ohne
  offenen Port. Es startet mit Windows über die Verknüpfung „Projektseite Helfer“ im Autostart-Ordner. Läuft es nicht, sagt es die Seite;
  `start` bringt es zurück.
- **Der Ordner ist verschoben oder das Laufwerk fehlt:** Die Seite startet trotzdem und bietet den Wechsel an. Ist der Ordner wieder da, bindet das
  Hilfsprogramm ihn nach etwa einer halben Minute selbst wieder ein.
- **Projuvo selbst ist umgezogen:** in seinem neuen Ordner einmal `.\projektseite.ps1 start` ausführen. Liegt der Projekte-Ordner jetzt woanders,
  danach auf der Seite neu wählen.

**Unraid:** Adresse und PC-Code eingeben, siehe [Abgleich mit Unraid](#abgleich-mit-unraid-optional).

**GitHub:** Projekte, die nur auf GitHub liegen, erscheinen neben denen vom PC. Ein Ordner auf dem PC gilt immer. Siehe [GitHub](#github-optional).

## GitHub (optional)

Geht am PC und auf Unraid gleich. Die Seite benutzt eine eigene GitHub-App, die nur lesen darf. Die App legst du einmal an:

1. Auf der Einstellungsseite „GitHub“ öffnen und dem Link folgen. Er führt zu *Settings → Developer settings → GitHub Apps → New GitHub App*, das
   meiste ist ausgefüllt. Der Name muss bei GitHub einmalig sein, höchstens 34 Zeichen.
2. **Enable Device Flow** ankreuzen, das kann der Link nicht. *Webhook → Active* bleibt aus. Unter *Repository permissions* steht *Contents: Read-only*, *Metadata: Read-only* kommt
   von selbst dazu. *Only on this account*, dann *Create GitHub App*.
3. Die **Client ID** (nicht die App ID) kopieren und auf der Einstellungsseite eintragen. Ein Client Secret oder ein privater Schlüssel wird nicht gebraucht.
4. In der App links *Install App → Install*, dann *Only select repositories* und die Repos auswählen. Wer Mockups und Roadmaps in einem
   privaten Repo `intern` hält (je Projekt ein Ordner mit dem Namen des Repos), wählt es mit aus.
5. Auf der Einstellungsseite „Verbinden“, den gezeigten Code auf <https://github.com/login/device> eingeben und bestätigen.

Dieselbe App reicht für PC und Unraid, verbunden wird an jedem Ort einmal. Andere Repos auswählen: bei GitHub unter *Settings → Applications → Installed GitHub Apps → Configure*.

- Geholt werden nur Changelogs, Roadmap, Mockups, Logos und Paketlisten, alle zehn Minuten das Geänderte. Gesprochen wird nur mit `github.com` und `api.github.com`.
- Der Zugang gilt acht Stunden und wird von selbst erneuert. War die Seite sechs Monate aus, einmal neu verbinden.
- „Trennen“ löscht den Zugang hier und alle Projekte, die nur von GitHub kamen. Ganz zurücknehmen: bei GitHub unter *Settings → Applications → Authorized GitHub Apps → Revoke*.
- Am PC ist der Zugang verschlüsselt gespeichert, der Schlüssel dazu liegt getrennt in `.secrets`. Auf Unraid liegt er unverschlüsselt im Datenordner, nur für die
  Anmeldung lesbar: Dort gibt es keinen zweiten Ort für einen Schlüssel. Wer den Datenordner sichert oder freigibt, sollte das wissen.

## Einstellungen (`.env`)

`projektseite.ps1` legt die Datei selbst an; `.env.example` erklärt die Werte.

| Wert | Bedeutung | Vorgabe |
|---|---|---|
| `PROJEKTE_ORDNER` | Ordner mit allen Projekten, nur lesend eingebunden; wechseln geht auf der Einstellungsseite | der Ordner über dem von Projuvo |
| `LISTEN_ORDNER` | Ordner für die Anmeldungen offener Listen | `.projektseite/offen` im Benutzerordner |
| `PROJEKTSEITE_PORT` | Port auf `127.0.0.1` | 80 |
| `ABGLEICH_ADRESSE` | Adresse von Projuvo auf Unraid, setzt `verbinden` | leer (aus) |
| `PORTLISTE` | optional: JSON-Datei `{ "projektseite": { "web": 80 } }`, hat Vorrang vor dem Port | leer |

## Abgleich mit Unraid (optional)

Läuft Projuvo auch auf einem Unraid-Server, sendet dieser PC ihm seinen Stand. Verbunden wird auf der Einstellungsseite oder mit diesem Befehl:

```powershell
.\projektseite.ps1 verbinden http://192.0.2.10:8080 ABCD-EFGH-IJKL-MNOP
```

Adresse ist die IP-Adresse des Servers mit dem Webport. Der PC-Code steht im Log des Containers und dort auf der Einstellungsseite; fehlt er im Befehl, wird danach gefragt.
Ein Lauf genügt: Der PC ist verbunden und sendet, sonst steht da, was nicht stimmt. `start` und `stop` nehmen den Abgleich künftig mit.

- Der PC-Code gilt nur einmal. Aus ihm handeln PC und Server einen dauerhaften Schlüssel aus, der nie über die Leitung geht und in keinem Log
  steht. Am PC liegt er in `.secrets/abgleich-schluessel`.
- Bricht das Verbinden ab, mit demselben Code noch einmal verbinden. Ist der PC schon verbunden, geht er auch ohne Code, zum Beispiel nach `trennen`
  oder mit einer neuen Adresse.

- Roadmaps, Changelogs und offene Listen sind nach höchstens einer Minute da, neue Mockups nach wenigen Minuten. Mockups erscheinen erst,
  wenn sie vollständig sind.
- Gesendet werden nur Mockups, Roadmap, Changelogs, Logos, Paketlisten, wann zuletzt und an welchen der letzten 14 Tage gearbeitet wurde. Nie Quellcode, Punkt-Dateien oder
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

Wahlweise fasst `intern/CHANGELOG.kurz.md` jede Version für Projuvo in ein, zwei Sätzen zusammen (höchstens 400
Zeichen, die Datei selbst wird nie ausgeliefert):

```text
## v2026.1.3
Gäste können die Seiten jetzt auf Englisch lesen.
```

Die Überschrift gilt für alle Kanäle dieser Version; bei fünfteiligen Nummern reichen die ersten drei Teile. Steht oben
`## vNEXT`, gilt der Text für die neueste Version, solange die keinen eigenen Eintrag hat.

## Was die Seite zeigt

Jedes Projekt hat vier Bereiche, alle gleich gebaut: ein Balken mit Zahlen. Offen ist blau, in Arbeit gelb, fertig
grün; eine Null tritt zurück. Bei der Sicherheit ist Dringendes rot, eine Lücke orange, ein Update violett, „beim
Hersteller“ grau und „Support endet“ petrol. Zu jeder Farbe steht immer auch ein Wort.

| Bereich | Zahlen | als Notiz |
|---|---|---|
| Mockups | offen, in Arbeit, fertig | „N gesamt“ |
| Changelog | offen (eine Liste wartet), fertig (Versionen mit Nummer) | die neueste Version |
| Roadmap | offen, in Arbeit, fertig | „N gesamt“ |
| Sicherheit | dringend, Lücken, Updates | wann geprüft, oder wie viele Lücken beim Hersteller liegen |

- „–“ steht da, wenn es den Bereich nicht gibt, „keine Zahlen“, wenn sich nichts zählen lässt.
- Ältere Mockup-Seiten nennen nur offen und gesamt.
- Wartet etwas auf dich, steht „wartet auf dich“ statt der Zahl oder Version.
- Jeder Bereich führt auf seine Seite, die Roadmap auf `/<projekt>/roadmap/`: erst offen, dann in Arbeit, dann fertig.
- Auf der Seite eines Projekts sind die Zahlen über den Listen von Sicherheit, Mockups und Roadmap zugleich Filter: Ein
  Klick zeigt nur diese Art, ein zweiter wieder alles. Die Wahl steht in der Adresse und geht beim Öffnen mit auf die Seite
  dahinter. Auf der Roadmap- und der Sicherheitsseite filtern die Zahlen genauso. Die Kopierknöpfe nehmen immer die ganze
  Liste.
- Bei Mockups und Roadmap steht Offenes und in Arbeit groß, Fertiges darunter in kleinen Zeilen, das Neueste zuerst. Auf der
  Roadmap-Seite klappt ein Klick auf eine fertige Zeile ihren Text auf.
- Hinter dem Namen eines Roadmap-Punkts steht kurz, was dort gemacht wird. Das kommt aus der Zeile „Ziel: …“ unter der
  Unterphase, sonst aus dem ersten passenden Satz. Namen wie „Abschluss“ bekommen ihre Phase dazu. Ohne Text steht nur der Name.
- Die Mockup-Seite zeigt alle Mockups als Kacheln ohne Vorschaubild, auch die fertigen, diese kleiner. Ältere Mockup-Seiten
  behalten ihre eigene Liste.
- Unterhalb eines Projekts führt der Schriftzug oben zurück zum Projekt, die Reiter darunter zu den anderen Bereichen.

### Aufbau

Links steht auf jeder Seite die Liste aller Projekte, mit Suche (Enter öffnet den ersten Treffer) und den Filtern Alle,
Aktiv (in den letzten 14 Tagen bearbeitet) und Wartet. Je Projekt steht dort, wann du zuletzt daran gearbeitet hast und was
es zu tun gibt: Dringendes, Lücken, was auf dich wartet, Updates. Am Handy öffnet der Knopf oben links diese Liste.

Die Übersicht zeigt oben groß das Projekt, an dem du am meisten arbeitest, mit seinem nächsten Schritt aus der Roadmap,
darunter, was auf dich wartet. Die Farben der großen Fläche kommen von selbst aus dem Logo des Projekts.

Die Mockup-Seite bekommt Liste, große Fläche und Reiter erst beim Ausliefern; ihre Dateien bleiben unverändert, direkt
geöffnet sieht sie aus wie bisher. Stehen Varianten nebeneinander oder eine groß, schrumpft alles auf eine schmale Leiste,
damit der Entwurf das ganze Fenster hat. Die Zahlen in der Liste sind dort die vom Laden der Seite.

### Ansichten, Filter, Sortieren

Über den Projekten stehen die Wahlen. Die Ansicht „Regal“ braucht keine weitere, bei den anderen kommen Zahlen, Filter und
Sortieren dazu. Sie gelten sofort, stehen in der Adresse (zum Beispiel
`/?ansicht=kacheln&anzeige=ziffern&sortiert=roadmap&zeige=offen`) und bleiben im Browser gemerkt.

| Wahl | Möglichkeiten |
|---|---|
| Ansicht | Regal (Standard), Zeilen (eine je Projekt, Bereiche in Spalten), Kacheln (zwei je Reihe), Wichtiges zuerst |
| Zahlen als | Balken (Standard), Ziffern (jede Zahl als kleine Karte), Ring (Anteil des Fertigen und was offen ist) |
| Filter | Alle, Wartet auf dich, Mit Lücken (die du schließen kannst), Offenes (offene Roadmap oder offene Mockups) |
| Sortiert | Name, Zuletzt bearbeitet, Oft bearbeitet, Offene Mockups, Offene Roadmap, Sicherheitslücken, Updates |

- In den Zeilen sortiert auch ein Klick auf die Spaltenüberschrift.
- Bei „Ring“ zeigt das Zeigen oder der Tastaturfokus auf einen Bereich alle seine Zahlen (nicht bei den kleinen Karten
  in „Wichtiges zuerst“, die sie selbst nennen). Ein gestrichelter brauner Ring heißt: Prüfung gescheitert oder veraltet.
- „Wichtiges zuerst“ zeigt oben groß unter „Daran arbeitest du“ bis zu vier Projekte, an denen du in den letzten 14 Tagen
  am meisten gearbeitet hast (neuere Tage zählen mehr). Was auf dich wartet, hebt ein Projekt nicht nach oben; es ist an
  seiner Karte markiert und steht unter „Wartet auf dich“. Das Sortieren gilt
  für die übrigen, ohne eigene Wahl nach „Oft bearbeitet“.
- Ein Arbeitstag ist ein Tag mit einem Commit (nicht Klonen, Holen oder Zweig wechseln) oder der Tag, an dem die Roadmap
  zuletzt geändert wurde.
- Die Reihenfolge ändert sich nur durch deine Wahl oder beim neuen Laden, nie während du hinschaust.

Unter „Wartet auf dich“ stehen offene Listen, offene Mockups und Lücken als direkte Links. Was nicht in die Zeile passt,
liegt hinter „weitere“.

## Roadmap

Die Kachel zählt den Stand aus `intern/ROADMAP.md`. Eine Roadmap allein erzeugt keine Kachel. Gezählt werden die
Unterphasen, also Zeilen mit Kästchen und Nummer:

```text
- [x] 1.1 fertig
- [~] 1.2 in Arbeit
- [ ] 1.3 offen
```

Die Roadmap-Seite zeigt genau diese Unterphasen: Name, Phase, Datum und den eingerückten Text darunter, bis 2.000 Zeichen
je Punkt. Hat eine Phase nur eine Unterphase, gehört ihr der ganze Text unter der Überschrift, auch nicht eingerückt. Sagt
die Überschrift dasselbe wie der Name, wird sie nicht wiederholt. Durchgestrichenes und Text in Code-Blöcken fehlt.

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

**Wartet auf den Hersteller:** Als Lücke zählt nur, was du schließen kannst. Gibt es noch keine Reparatur, steht der Eintrag grau am Ende der
Liste und rückt nach oben, sobald es eine gibt. Dringendes bleibt immer oben, auch ohne Reparatur.

**Alles kopieren, Lücken kopieren, Updates kopieren:** ergibt einen fertigen Auftrag. „Alles kopieren“ nimmt beides in einem, erst die Lücken, dann die Updates. Füge ihn in eine KI ein, die in dem Projekt geöffnet ist.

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
- Aus `.git` liest der Webserver nur, wann zuletzt etwas eingetragen wurde und an welchen der letzten 14 Tage ein Commit dazukam
  (für „Zuletzt“ und „Oft bearbeitet“). Name, Mailadresse, Nachricht und Kennung gehen nie hinaus, und jede Anfrage nach `.git` gibt 404.
- Der Webserver hört nur auf `127.0.0.1`, weist fremde Hostnamen ab und bindet alle Ordner nur lesend ein.
- Mockup-Seiten laufen eingeschränkt: Sie laden nur Dateien aus dem eigenen Mockup-Ordner, schicken keine Formulare und Anfragen ab und öffnen keine neuen Fenster.
  Die Liste links liegt dort in einem eigenen Rahmen, in den kein Skript eines Mockups hineinsehen kann: Namen, Zahlen und Arbeitstage
  anderer Projekte erfährt es nicht.
- Ganz dicht ist das nicht: Ein Skript in einem Mockup kann den eigenen Tab auf eine fremde Adresse schicken und dabei mitgeben, was es lesen
  kann. Das ist das eigene Projekt und was Mockup-Seiten im Browser ablegen: Alle Mockups teilen sich diesen Speicher, darin stehen der Name
  und die noch nicht abgeschickten Antworten und Notizen jeder Mockup-Seite, die du in diesem Browser geöffnet hast. Es kann sie
  mitlesen und auch ändern. Lies einen kopierten Text deshalb kurz durch, bevor du ihn weitergibst. Öffne nur Mockups, deren Herkunft du kennst.
- Der Prüfer hat keinen offenen Port, keinen Zugriff auf Docker, läuft ohne Root und kann nur in seine zwei Volumes schreiben. Sein Ergebnis
  liegt nicht als Datei auf der Seite, starten lässt er sich nur von der Seite selbst.
- Es gibt keine Anmeldung. Wer an diesem Windows-Konto sitzt, sieht die Seite und kann die Einstellungen ändern.
- Einstellungen ändert nur die Seite selbst: Fremde Webseiten und Mockups werden abgewiesen. Der Dienst dahinter hat keinen Port, sieht keine Projekte
  und hat keinen Zugriff auf Docker.
- Der neue Ordner kommt immer aus dem Windows-Fenster, nie aus dem Browser. Dienst und Hilfsprogramm sprechen über zwei Dateien in `.run/post`, die nur dieses
  Windows-Konto lesen darf; angenommen werden dort nur vier feste Aufträge.

## Unraid

Ein einziges Image mit Webserver, Anmeldung und Prüfer: `ghcr.io/sushiflux/projektseite`. Vorlage: `unraid/projektseite.xml`. Anders als
am PC gibt es dort eine Anmeldung, weil die Seite im Heimnetz erreichbar ist. Die Seite ist nur auf Deutsch.

### Einstellungen

Nichts davon muss ausgefüllt werden. GitHub verbindest du auf der Einstellungsseite, siehe [GitHub](#github-optional). Jeder Wert geht auch als `<NAME>_FILE` (Pfad zu einer Datei mit dem Wert;
nur für den PUID lesbar machen, `chmod 600`).

| Wert | Bedeutung | Vorgabe |
|---|---|---|
| `ADRESSEN` | eigene Namen, unter denen die Seite aufgerufen wird, durch Komma, ohne `http://`; über die IP-Adresse geht es immer | leer |
| `PUID`, `PGID` | Eigentümer der Daten, nicht 0, 101 oder 10001 | 99, 100 |
| `TZ` | Zeitzone, Unraid setzt sie selbst | UTC |
| Webport | Port auf dem Server (im Container fest 8080) | 8080 |
| Daten (`/daten`) | Konto, Schlüssel des PCs, Zugang zu GitHub, Projekte, Datenbanken des Prüfers (`datenbank` darf gelöscht werden) | `/mnt/cache/appdata/projektseite` |

Die Vorlage startet den Container nur lesend, mit `/tmp` im Speicher und ohne Rechte außer `CHOWN`, `SETUID`, `SETGID` und `KILL`.
Root bleibt nur ein kleines Startskript, das die Ordner anlegt, die drei Programme startet und beendet. Webserver, Anmeldung und
Prüfer laufen als drei verschiedene Benutzer ohne Rechte; Schlüssel und Konto kann nur die Anmeldung lesen. Fällt eines der drei
aus, endet der Container mit Fehler und wird neu gestartet. Der Prüfer lädt rund 1 GB Datenbanken aus dem Internet.

### Erster Start

1. Den Container installieren und starten. Es ist nichts einzutragen.
2. Im Docker-Tab das Log des Containers öffnen. Dort stehen zwei Codes, beide gelten nur einmal:
   - **Einrichtungscode:** Seite öffnen, den Code und ein Passwort mit mindestens 12 Zeichen eingeben. Ein zweiter Faktor ist freiwillig.
   - **PC-Code:** am PC auf der Einstellungsseite mit der IP-Adresse des Servers eingeben oder den Befehl ausführen, der im Log daneben steht. Danach kommen die Projekte von selbst.

Solange ein Code gebraucht wird, steht er nach jedem Start wieder im Log, der PC-Code auch auf der Einstellungsseite. Ohne PC geht es auch, dann mit GitHub als Quelle.

**Passwort vergessen:** Container anhalten, `/mnt/cache/appdata/projektseite/zentrale/konto.json` löschen, starten. Im Log steht ein neuer
Code. Die Projekte bleiben.

**Anderer oder verlorener PC:** Container anhalten, `/mnt/cache/appdata/projektseite/zentrale/pc-schluessel` löschen, starten. Der alte PC ist
damit ausgesperrt, und im Log steht ein neuer PC-Code. Konto und Projekte bleiben. Es sendet immer nur ein PC.

**Hinter einem Reverse Proxy:** Er muss den Kopf `Host` unverändert weitergeben und mindestens 9 MB große Anfragen durchlassen. Der
Name, unter dem die Seite dann aufgerufen wird, gehört in `ADRESSEN`. Steht eine IPv6-Adresse in der Adresszeile, gibt es keine
Mockups: Browser können sie dort nicht voneinander trennen. Mit HTTPS kommt das Anmeldecookie nur verschlüsselt zurück.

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
npm run test:zentrale
npm run test:helfer
```

Die ersten prüfen Anmeldung und Einstellungen, die zweiten das Hilfsprogramm unter Windows. Diese arbeiten in einer Kopie mit eigenen Namen `pspt-helf-…`; das
Windows-Fenster ist nachgestellt, der Autostart-Ordner auch.

```powershell
npm run test:image
```

Die Tests des Unraid-Images bauen es aus dem Arbeitsstand (beim ersten Mal einige Minuten, lädt die Lizenztexte), starten Wegwerf-Container
`pspt-img-…` in einem Netz ohne Internet und räumen sie wieder weg.

Seitentests (ohne Webserver, unsichtbarer Browser). `tests/web` prüft „Modern“ und den Wechsel, `tests/web-kachel` das Design „Kachel“
(danach im Ordner von Projuvo: `npm run test:kachel`):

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

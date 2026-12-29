# Start script of the Projektseite: the web server and its checker, which looks for vulnerabilities and updates.
# The web server never waits for the checker and also runs when the checker cannot be built or started.
#   .\projektseite.ps1 [start|stop|restart|status|logs] [-Ausweichport] [-Folgen]
#   .\projektseite.ps1 verbinden <Adresse> <PC-Code>   send the state of this PC to the Projektseite on an Unraid server;
#                                                       the code stands in the log there and is asked for when it is missing
#   .\projektseite.ps1 trennen               stop sending, the server keeps what it has
#   -Ausweichport   take the next free port for this run if a foreign program holds the fixed one
#   -Folgen         logs: keep showing new lines
# This file is saved with a BOM, otherwise Windows PowerShell 5.1 breaks the umlauts.
param(
    [Parameter(Position = 0)][ValidateSet('start', 'stop', 'restart', 'status', 'logs', 'verbinden', 'trennen')][string]$Befehl = 'start',
    [Parameter(Position = 1)][string]$Adresse = '',
    [Parameter(Position = 2)][string]$Code = '',
    [switch]$Ausweichport,
    [switch]$Folgen
)
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = New-Object Text.UTF8Encoding $false } catch { }

$root = $PSScriptRoot
$envFile = Join-Path $root '.env'
$container = 'projektseite-web'
$pruefer = 'projektseite-pruefer'
$abgleich = 'projektseite-abgleich'
$schluesselDatei = Join-Path $root '.secrets\abgleich-schluessel'
$listen = Join-Path $HOME '.projektseite\offen'
$standardPort = 80

function Sag([string]$text) { Write-Host "[Projektseite] $text" }
function Abbruch([string]$text) { Write-Host "[Projektseite] FEHLER: $text" -ForegroundColor Red; exit 1 }

# Runs docker and returns its lines; $eingabe goes to its standard input. Docker reports progress on stderr, which must not count as an error in PowerShell 5.1.
function Docker-Aufruf([string[]]$argumente, $eingabe = $null) {
    $ErrorActionPreference = 'Continue'
    if ($null -ne $eingabe) { $zeilen = @($eingabe | & docker @argumente 2>&1 | ForEach-Object { "$_" }) }
    else { $zeilen = @(& docker @argumente 2>&1 | ForEach-Object { "$_" }) }
    return [pscustomobject]@{ Ok = ($LASTEXITCODE -eq 0); Ende = $LASTEXITCODE; Zeilen = $zeilen }
}
function Compose([string[]]$argumente, $eingabe = $null) { return Docker-Aufruf (@('compose', '--project-directory', $root, '-f', (Join-Path $root 'docker-compose.yml'), '--env-file', $envFile) + $argumente) $eingabe }

function Pruefe-Docker {
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Abbruch 'Docker ist nicht installiert oder nicht im Suchpfad.' }
    if (-not (Docker-Aufruf @('version', '--format', '{{.Server.Version}}')).Ok) { Abbruch 'Docker läuft nicht. Bitte Docker Desktop starten und den Befehl wiederholen.' }
}

function Lies-Env {
    $werte = @{}
    if (Test-Path -LiteralPath $envFile) {
        foreach ($zeile in [IO.File]::ReadAllLines($envFile)) {
            if ($zeile -match '^\s*([A-Z_]+)\s*=\s*(.*?)\s*$') { $werte[$Matches[1]] = $Matches[2].Trim("'").Replace("\'", "'") }
        }
    }
    return $werte
}

# The fixed port: from the port list named in .env if there is one, else from .env itself, else 80.
function Fester-Port($werte) {
    if ($werte['PORTLISTE']) {
        try { $port = [int]((Get-Content -LiteralPath $werte['PORTLISTE'] -Raw -Encoding UTF8 | ConvertFrom-Json).projektseite.web) } catch { Abbruch "Die Portliste $($werte['PORTLISTE']) ist nicht lesbar: $($_.Exception.Message)" }
        if ($port -lt 1 -or $port -gt 65535) { Abbruch "In der Portliste $($werte['PORTLISTE']) fehlt der Eintrag projektseite.web." }
        return $port
    }
    if ($werte['PROJEKTSEITE_PORT']) { return [int]$werte['PROJEKTSEITE_PORT'] }
    return $standardPort
}

# $neueAdresse: $null keeps the stored address of the Unraid server, '' removes it
function Schreib-Env($neueAdresse = $null) {
    $werte = Lies-Env
    if ($null -ne $neueAdresse) { $werte['ABGLEICH_ADRESSE'] = $neueAdresse }
    $port = Fester-Port $werte
    if (-not $werte['PROJEKTE_ORDNER']) { $werte['PROJEKTE_ORDNER'] = (Split-Path $root -Parent).Replace('\', '/') }
    if (-not $werte['LISTEN_ORDNER']) { $werte['LISTEN_ORDNER'] = $listen.Replace('\', '/') }
    $zeilen = @('# Erzeugt von projektseite.ps1, nur für diesen PC.')
    foreach ($name in @('PROJEKTE_ORDNER', 'LISTEN_ORDNER', 'PORTLISTE', 'ABGLEICH_ADRESSE')) { if ($werte[$name]) { $zeilen += "$name='" + $werte[$name].Replace("'", "\'") + "'" } }
    $zeilen += "PROJEKTSEITE_PORT=$port"
    $text = ($zeilen -join "`n") + "`n"
    if (-not (Test-Path -LiteralPath $envFile) -or [IO.File]::ReadAllText($envFile) -ne $text) {
        [IO.File]::WriteAllText($envFile, $text, (New-Object Text.UTF8Encoding $false))
        Sag 'Einstellungen in .env geschrieben.'
    }
    # The folder must exist before the container mounts it
    foreach ($ordner in @($werte['LISTEN_ORDNER'])) { if (-not (Test-Path -LiteralPath $ordner)) { New-Item -ItemType Directory -Force -Path $ordner | Out-Null; Sag "Ordner für offene Listen angelegt: $ordner" } }
    if (-not (Test-Path -LiteralPath $werte['PROJEKTE_ORDNER'])) { Abbruch "Den Projektordner gibt es nicht: $($werte['PROJEKTE_ORDNER'])" }
    return $port
}

function Container-Stand([string]$name = $container) {
    $a = Docker-Aufruf @('inspect', '--type', 'container', $name)
    if (-not $a.Ok) { return $null }
    $c = ($a.Zeilen -join "`n" | ConvertFrom-Json)[0]
    $port = 0
    $belegung = $c.HostConfig.PortBindings.'80/tcp'
    if ($belegung) { $port = [int]$belegung[0].HostPort }
    return [pscustomobject]@{ Id = $c.Id; Laeuft = [bool]$c.State.Running; Zustand = $c.State.Status; Gesund = $(if ($c.State.Health) { $c.State.Health.Status } else { '' }); Seit = $c.State.StartedAt; Port = $port }
}

function Port-Frei([int]$port) {
    $l = New-Object Net.Sockets.TcpListener ([Net.IPAddress]::Loopback), $port
    $l.ExclusiveAddressUse = $true
    try { $l.Start(); return $true } catch { return $false } finally { $l.Stop() }
}

# Program, PID and path of whoever listens on the port
function Port-Halter([int]$port) {
    $v = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalAddress -in @('127.0.0.1', '0.0.0.0', '::', '::1') } | Select-Object -First 1
    if (-not $v) { return 'ein Programm, das Windows nicht nennt (der Port kann auch von Windows reserviert sein)' }
    if ($v.OwningProcess -eq 4) { return 'Windows selbst (PID 4, HTTP.sys), zum Beispiel IIS oder ein anderer Windows-Dienst' }
    $p = Get-Process -Id $v.OwningProcess -ErrorAction SilentlyContinue
    $text = "$(if ($p) { $p.ProcessName } else { 'unbekannt' }) (PID $($v.OwningProcess)$(if ($p -and $p.Path) { ', ' + $p.Path }))"
    $namen = (Docker-Aufruf @('ps', '--filter', "publish=$port", '--format', '{{.Names}}')).Zeilen
    if ($namen) { $text += ", Docker-Container: $($namen -join ', ')" }
    return $text
}

function Status-Antwort([int]$port) {
    try {
        $anfrage = [Net.WebRequest]::Create("http://127.0.0.1:$port/_api/status")
        $anfrage.Host = 'projekte'; $anfrage.Timeout = 3000; $anfrage.Proxy = $null
        $antwort = $anfrage.GetResponse()
        try { return (New-Object IO.StreamReader $antwort.GetResponseStream()).ReadToEnd() -match '"projektseite"' } finally { $antwort.Close() }
    } catch { return $false }
}

function Zeig-Adressen([int]$port) {
    $anhang = $(if ($port -ne 80) { ":$port" } else { '' })
    $bekannt = $false
    try { $bekannt = [bool](Get-Content -LiteralPath (Join-Path $env:SystemRoot 'System32\drivers\etc\hosts') | Where-Object { $_ -match '^\s*127\.0\.0\.1\s+([^#]*\s)?projekte(\s|#|$)' }) } catch { }
    if ($bekannt) { Sag "Adresse: http://projekte$anhang/" }
    else { Sag "Adresse: http://projekte.localhost$anhang/ (http://projekte$anhang/ geht erst mit einem Eintrag in der hosts-Datei)" }
}

# Git hooks (version.txt, dev changelog, backup of intern/) and the version the about page reads, from version.txt.
# Before the first commit there is no version.txt and so no version.json.
function Richte-Version-Ein {
    if ((Test-Path -LiteralPath (Join-Path $root '.git')) -and (Get-Command git -ErrorAction SilentlyContinue)) {
        & git -C $root config core.hooksPath scripts/git-hooks
        if ($LASTEXITCODE -ne 0) { Sag 'Warnung: Die Git-Hooks ließen sich nicht einrichten.' }
    }
    $quelle = Join-Path $root 'version.txt'
    $ziel = Join-Path $root 'web\version.json'
    $zeilen = @()
    if (Test-Path -LiteralPath $quelle) { $zeilen = @([IO.File]::ReadAllLines($quelle)) }
    if ($zeilen.Count -lt 2) {
        if (Test-Path -LiteralPath $ziel) { Remove-Item -LiteralPath $ziel }
        return
    }
    # The page only runs on this PC, so it is always a Dev build
    $text = '{"version":"' + $zeilen[1].Trim() + ' (</>)"}' + "`n"
    if (-not (Test-Path -LiteralPath $ziel) -or [IO.File]::ReadAllText($ziel) -ne $text) {
        [IO.File]::WriteAllText($ziel, $text, (New-Object Text.UTF8Encoding $false))
    }
}

# Built from this folder. "--pull" brings the base image with its fixes; without internet the last built image is used.
function Starte-Pruefer {
    Sag 'Starte den Prüfer (beim ersten Mal wird sein Image gebaut) ...'
    $bau = Compose @('build', '--pull', 'pruefer')
    if (-not $bau.Ok) { $bau = Compose @('build', 'pruefer') }
    if (-not $bau.Ok) {
        $bau.Zeilen | Select-Object -Last 5 | ForEach-Object { Write-Host "  $_" }
        if (-not (Docker-Aufruf @('image', 'inspect', $pruefer)).Ok) { Sag 'WARNUNG: Der Prüfer ließ sich nicht bauen. Die Projektseite läuft ohne neue Sicherheitsprüfungen.'; return }
        Sag 'WARNUNG: Der Prüfer ließ sich nicht neu bauen, das vorhandene Image wird benutzt.'
    }
    $a = Compose @('up', '-d', '--no-build', '--wait', '--wait-timeout', '60', 'pruefer')
    if (-not $a.Ok) {
        $a.Zeilen | Select-Object -Last 5 | ForEach-Object { Write-Host "  $_" }
        Sag 'WARNUNG: Der Prüfer ist nicht gestartet. Die Projektseite läuft ohne neue Sicherheitsprüfungen. Meldungen: .\projektseite.ps1 logs'
        return
    }
    Sag 'Der Prüfer läuft. Er prüft jeden Tag von selbst.'
}

# The folder of the key both sides share. Only this Windows account and Windows itself may read it; the key is never printed.
function Lege-Schluesselordner-An {
    $ordner = Split-Path $schluesselDatei -Parent
    # an existing folder too: it may have the wider rights of the folder above
    $neu = -not (Test-Path -LiteralPath $ordner)
    if ($neu) { New-Item -ItemType Directory -Path $ordner | Out-Null }
    $ich = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    & icacls $ordner /inheritance:r /grant:r "*${ich}:(OI)(CI)F" '*S-1-5-18:(OI)(CI)F' /Q | Out-Null
    if ($LASTEXITCODE -ne 0) { if ($neu) { Remove-Item -LiteralPath $ordner }; Abbruch "Die Rechte des Ordners $ordner ließen sich nicht setzen. Es wurde nichts verbunden." }
}

function Starte-Abgleich([switch]$Neu) {
    if (-not (Lies-Env)['ABGLEICH_ADRESSE']) { return }
    if (-not (Test-Path -LiteralPath $schluesselDatei)) { Sag "WARNUNG: Der Abgleich mit Unraid startet nicht, die Schlüsseldatei fehlt: $schluesselDatei. Bitte neu verbinden: .\projektseite.ps1 verbinden <Adresse>"; return }
    $argumente = @('up', '-d')
    if ($Neu) { $argumente += '--force-recreate' } # a running one still holds the key from before
    $a = Compose ($argumente + 'abgleich')
    if (-not $a.Ok) { $a.Zeilen | Select-Object -Last 5 | ForEach-Object { Write-Host "  $_" }; Sag 'WARNUNG: Der Abgleich mit Unraid ist nicht gestartet. Die Projektseite läuft ohne ihn.'; return }
    Sag 'Der Abgleich mit Unraid läuft.'
}

# Asks for the PC code; '' when nobody is there to type it, so that a script never waits
function Frage-Code {
    if ([Console]::IsInputRedirected -or -not [Environment]::UserInteractive) { return '' }
    Sag 'Der PC-Code steht im Log des Containers auf Unraid (Docker-Tab, Projektseite anklicken, Logs).'
    try { return [string](Read-Host '[Projektseite] PC-Code') } catch { return '' }
}

# The code goes through standard input, so it stands in no list of processes and no container settings
function Kopple([string]$pcCode) {
    $a = Compose @('run', '--rm', '--no-deps', '-T', 'kopplung') $pcCode
    # the program names its result in the last line, after the time
    $grund = ($a.Zeilen | Where-Object { $_ -match '^\d{4}-\d\d-\d\dT\S+Z ' } | Select-Object -Last 1) -replace '^\S+ ', ''
    if (-not $grund) { $a.Zeilen | Select-Object -Last 5 | ForEach-Object { Write-Host "  $_" }; $grund = 'Das Verbinden ließ sich nicht starten, die Meldungen stehen darüber.' }
    return [pscustomobject]@{ Ok = $a.Ok; CodeFehlt = ($a.Ende -eq 3); Grund = $grund }
}

function Verbinde {
    $ziel = $Adresse.Trim().TrimEnd('/')
    if ($ziel -and $ziel -notmatch '^[a-zA-Z][a-zA-Z0-9+.-]*://') { $ziel = "http://$ziel" }
    if ($ziel -notmatch '^https?://(\[[0-9a-fA-F:]+\]|[a-zA-Z0-9.-]+)(:[0-9]{1,5})?\z') { Abbruch 'Bitte die Adresse der Projektseite auf Unraid angeben, zum Beispiel: .\projektseite.ps1 verbinden http://192.0.2.10:8080 <PC-Code>' }
    Pruefe-Docker
    [void](Schreib-Env)
    Lege-Schluesselordner-An
    Sag "Verbinde mit $ziel ..."
    $env:ABGLEICH_ADRESSE = $ziel # wins over .env; stored only when the connection works
    $k = Kopple $Code
    if ($k.CodeFehlt -and -not $Code.Trim()) {
        $eingegeben = Frage-Code
        if (-not $eingegeben.Trim()) { Abbruch "Zum Verbinden fehlt der PC-Code. Er steht auf Unraid im Log des Containers:`n  .\projektseite.ps1 verbinden $ziel <PC-Code>" }
        $k = Kopple $eingegeben
    }
    if (-not $k.Ok) { Abbruch $k.Grund }
    Sag $k.Grund
    [void](Schreib-Env $ziel)
    Starte-Abgleich -Neu
    Sag 'Beenden: .\projektseite.ps1 trennen'
}

function Trenne {
    Pruefe-Docker
    if (Container-Stand $abgleich) {
        $a = Docker-Aufruf @('rm', '--force', $abgleich)
        if (-not $a.Ok) { $a.Zeilen | ForEach-Object { Write-Host "  $_" }; Abbruch 'Der Abgleich ließ sich nicht beenden.' }
        Sag 'Der Abgleich mit Unraid ist beendet.'
    } else { Sag 'Der Abgleich mit Unraid lief nicht.' }
    [void](Schreib-Env '')
    Sag 'Unraid behält den letzten Stand.'
    if (Test-Path -LiteralPath $schluesselDatei) { Sag "Der Schlüssel bleibt für das nächste Verbinden liegen: $schluesselDatei" }
}

function Starte {
    Richte-Version-Ein
    Pruefe-Docker
    $port = Schreib-Env
    $vorher = Container-Stand
    if (-not ($vorher -and $vorher.Laeuft -and $vorher.Port -eq $port) -and -not (Port-Frei $port)) {
        $halter = Port-Halter $port
        $frei = $port + 1
        while ($frei -lt 65535 -and -not (Port-Frei $frei)) { $frei++ }
        if (-not $Ausweichport) { Abbruch "Port $port ist belegt durch $halter.`nNächster freier Port: $frei. Nur für diesen Lauf dort starten:`n  .\projektseite.ps1 start -Ausweichport" }
        Sag "Port $port ist belegt durch $halter."
        Sag "AUSWEICHPORT für diesen Lauf: $frei"
        $port = $frei
    }
    $env:PROJEKTSEITE_PORT = "$port" # wins over .env, so an alternative port lasts for this run only
    Sag "Starte den Webserver auf 127.0.0.1:$port ..."
    $a = Compose @('up', '-d', '--wait', '--wait-timeout', '60', 'projektseite')
    if (-not $a.Ok) {
        $a.Zeilen | Select-Object -Last 10 | ForEach-Object { Write-Host "  $_" }
        (Docker-Aufruf @('logs', '--tail', '10', $container)).Zeilen | ForEach-Object { Write-Host "  $_" }
        Abbruch 'Der Webserver ist nicht gestartet, die Meldungen stehen darüber.'
    }
    $nachher = Container-Stand
    if ($vorher -and $vorher.Laeuft -and $nachher.Id -eq $vorher.Id -and $nachher.Seit -eq $vorher.Seit) {
        # It was running already: check the settings and scripts, then load them without a break
        $t = Docker-Aufruf @('exec', $container, 'nginx', '-t', '-c', '/server/nginx.conf')
        if (-not $t.Ok) { $t.Zeilen | ForEach-Object { Write-Host "  $_" }; Abbruch 'Der Webserver läuft mit den alten Einstellungen weiter, die neuen sind fehlerhaft.' }
        [void](Docker-Aufruf @('kill', '--signal', 'HUP', $container))
        Sag 'Er lief schon, die Einstellungen wurden neu geladen.'
    }
    if (-not (Status-Antwort $port)) { Abbruch "Der Container läuft, antwortet aber nicht auf Port $port. Meldungen: .\projektseite.ps1 logs" }
    Sag 'Der Webserver läuft und antwortet.'
    Starte-Pruefer
    Starte-Abgleich
    Zeig-Adressen $port
}

function Stoppe {
    Pruefe-Docker
    $u = Container-Stand $abgleich
    if ($u -and $u.Laeuft) {
        $a = Docker-Aufruf @('stop', $abgleich)
        if ($a.Ok) { Sag 'Der Abgleich mit Unraid ist angehalten.' } else { $a.Zeilen | ForEach-Object { Write-Host "  $_" }; Sag 'WARNUNG: Der Abgleich ließ sich nicht anhalten.' }
    }
    $p = Container-Stand $pruefer
    if ($p -and $p.Laeuft) {
        $a = Docker-Aufruf @('stop', $pruefer)
        if ($a.Ok) { Sag 'Der Prüfer ist beendet.' } else { $a.Zeilen | ForEach-Object { Write-Host "  $_" }; Sag 'WARNUNG: Der Prüfer ließ sich nicht beenden.' }
    }
    $c = Container-Stand
    if (-not $c -or -not $c.Laeuft) { Sag 'Der Webserver lief nicht.'; return }
    $a = Docker-Aufruf @('stop', $container)
    if (-not $a.Ok) { $a.Zeilen | ForEach-Object { Write-Host "  $_" }; Abbruch 'Der Webserver ließ sich nicht beenden.' }
    Sag 'Der Webserver ist beendet. Er startet erst wieder mit .\projektseite.ps1 start'
}

function Zeig-Pruefer {
    $p = Container-Stand $pruefer
    if (-not $p -or -not $p.Laeuft) { Sag "Prüfer: läuft NICHT$(if ($p) { " (Zustand: $($p.Zustand))" }), es gibt keine neuen Sicherheitsprüfungen"; return }
    $speicher = (Docker-Aufruf @('stats', '--no-stream', '--format', '{{.MemUsage}}', $pruefer)).Zeilen -join ''
    Sag "Prüfer: läuft, Zustand: $($p.Gesund), Speicher: $speicher"
    $letzte = (Docker-Aufruf @('logs', '--tail', '200', $pruefer)).Zeilen | Where-Object { $_ -match 'Prüfung (fertig|beginnt|gescheitert)|Prüfer bereit' } | Select-Object -Last 1
    if ($letzte) { Sag "Prüfer zuletzt: $letzte" }
}

function Zeig-Abgleich {
    $ziel = (Lies-Env)['ABGLEICH_ADRESSE']
    $p = Container-Stand $abgleich
    if (-not $ziel -and -not $p) { return }
    if (-not $p -or -not $p.Laeuft) { Sag "Abgleich mit Unraid: läuft NICHT$(if ($p) { " (Zustand: $($p.Zustand))" }), Unraid zeigt den letzten Stand"; return }
    $speicher = (Docker-Aufruf @('stats', '--no-stream', '--format', '{{.MemUsage}}', $abgleich)).Zeilen -join ''
    $verbunden = $(if ($p.Gesund -eq 'healthy') { 'Unraid antwortet' } elseif ($p.Gesund -eq 'starting') { 'Verbindung wird aufgebaut' } else { 'Unraid antwortet NICHT' })
    Sag "Abgleich mit Unraid ($ziel): läuft, $verbunden, Speicher: $speicher"
    $letzte = (Docker-Aufruf @('logs', '--tail', '1', $abgleich)).Zeilen | Select-Object -Last 1
    if ($letzte) { Sag "Abgleich zuletzt: $letzte" }
}

function Zeig-Status {
    Pruefe-Docker
    Zeig-Pruefer
    Zeig-Abgleich
    $c = Container-Stand
    if (-not $c -or -not $c.Laeuft) { Sag "Der Webserver läuft nicht$(if ($c) { " (Zustand: $($c.Zustand))" })."; exit 1 }
    $antwortet = Status-Antwort $c.Port
    $speicher = (Docker-Aufruf @('stats', '--no-stream', '--format', '{{.MemUsage}}', $container)).Zeilen -join ''
    Sag "Container: läuft, Zustand: $($c.Gesund), Port: 127.0.0.1:$($c.Port), Speicher: $speicher"
    Sag "Antwort: $(if ($antwortet) { 'ja' } else { 'NEIN' })"
    Zeig-Adressen $c.Port
    if (-not $antwortet) { exit 1 }
}

function Zeig-Logs {
    Pruefe-Docker
    if (-not (Container-Stand)) { Abbruch 'Es gibt noch keinen Container. Zuerst: .\projektseite.ps1 start' }
    # through Compose, because it shows all containers in one stream, each line with its name
    $ErrorActionPreference = 'Continue'
    $argumente = @('compose', '--project-directory', $root, '-f', (Join-Path $root 'docker-compose.yml'), '--env-file', $envFile, '--profile', 'abgleich', 'logs', '--no-color', '--tail', '100')
    if ($Folgen) { $argumente += '--follow' }
    & docker @argumente 2>&1 | ForEach-Object { "$_" }
}

switch ($Befehl) {
    'start' { Starte }
    'stop' { Stoppe }
    'restart' { Stoppe; Starte }
    'status' { Zeig-Status }
    'logs' { Zeig-Logs }
    'verbinden' { Verbinde }
    'trennen' { Trenne }
}

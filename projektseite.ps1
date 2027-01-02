# Start script of Projuvo: the web server and its checker, which looks for vulnerabilities and updates.
# The web server never waits for the checker and also runs when the checker cannot be built or started.
#   .\projektseite.ps1 [start|stop|restart|status|logs] [-Ausweichport] [-Folgen]
#   .\projektseite.ps1 verbinden <Adresse> <PC-Code>   send the state of this PC to Projuvo on an Unraid server;
#                                                       the code stands in the log there and is asked for when it is missing
#   .\projektseite.ps1 trennen               stop sending, the server keeps what it has
#   .\projektseite.ps1 helfer-entfernen      ends the helper of the settings page and takes it out of the start of Windows;
#                                             "start" sets it up again
#   -Ausweichport   take the next free port for this run if a foreign program holds the fixed one
#   -Folgen         logs: keep showing new lines
# This file is saved with a BOM, otherwise Windows PowerShell 5.1 breaks the umlauts.
param(
    [Parameter(Position = 0)][ValidateSet('start', 'stop', 'restart', 'status', 'logs', 'verbinden', 'trennen', 'helfer-entfernen', 'helfer-arbeit')][string]$Befehl = 'start',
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
$einstellungen = 'projektseite-einstellungen'
$run = Join-Path $root '.run'
$ersatz = Join-Path $run 'ersatz' # there while an empty folder stands in for the missing one
$autostart = [Environment]::GetFolderPath('Startup')
$verknuepfung = 'Projektseite Helfer.lnk'
$angehalten = Join-Path $run 'angehalten' # there after "stop": the helper then does not start the page again
$ergebnis = $null # set while the helper waits for a result in a file
$schluesselDatei = Join-Path $root '.secrets\abgleich-schluessel'
$listen = Join-Path $HOME '.projektseite\offen'
$standardPort = 80

function Sag([string]$text) { Write-Host "[Projuvo] $text" }
function Abbruch([string]$text, [string]$art = 'start') {
    Write-Host "[Projuvo] FEHLER: $text" -ForegroundColor Red
    if ($ergebnis) { Schreib-Json $ergebnis @{ ok = $false; art = $art; text = $text } }
    exit 1
}
. (Join-Path $root 'windows\gemeinsam.ps1')

# Runs docker and returns its lines; $eingabe goes to its standard input. Docker reports progress on stderr, which must not count as an error in PowerShell 5.1.
function Docker-Aufruf([string[]]$argumente, $eingabe = $null) {
    $ErrorActionPreference = 'Continue'
    if ($null -ne $eingabe) { $zeilen = @($eingabe | & docker @argumente 2>&1 | ForEach-Object { "$_" }) }
    else { $zeilen = @(& docker @argumente 2>&1 | ForEach-Object { "$_" }) }
    return [pscustomobject]@{ Ok = ($LASTEXITCODE -eq 0); Ende = $LASTEXITCODE; Zeilen = $zeilen }
}
function Compose([string[]]$argumente, $eingabe = $null) { return Docker-Aufruf (@('compose', '--project-directory', $root, '-f', (Join-Path $root 'docker-compose.yml'), '--env-file', $envFile) + $argumente) $eingabe }

function Pruefe-Docker {
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Abbruch 'Docker ist nicht installiert oder nicht im Suchpfad.' 'docker' }
    if (-not (Docker-Aufruf @('version', '--format', '{{.Server.Version}}')).Ok) { Abbruch 'Docker läuft nicht. Bitte Docker Desktop starten und es noch einmal versuchen.' 'docker' }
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

# $neueAdresse: $null keeps the stored address of the Unraid server, '' removes it; $neuerOrdner likewise for the projects
function Schreib-Env($neueAdresse = $null, $neuerOrdner = $null) {
    $werte = Lies-Env
    if ($neuerOrdner) { $werte['PROJEKTE_ORDNER'] = $neuerOrdner.Replace('\', '/') }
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
    # Without the folder the containers would not start, and with them the page on which another one can be chosen. An empty
    # one stands in; the web server knows it by the file in it, and the helper changes back when the real one returns.
    if (Test-Path -LiteralPath $werte['PROJEKTE_ORDNER'] -PathType Container) {
        Remove-Item Env:PROJEKTE_ORDNER -ErrorAction SilentlyContinue
        $script:ordnerFehlt = $false
    } else {
        $leer = Join-Path $run 'leer'
        New-Item -ItemType Directory -Force -Path $leer | Out-Null
        [IO.File]::WriteAllText((Join-Path $leer '.ordner-fehlt'), '')
        $env:PROJEKTE_ORDNER = $leer.Replace('\', '/') # wins over .env, which keeps the real one
        $script:ordnerFehlt = $true
    }
    return $port
}
# After the web server runs with it: what it has as its folder now
function Merke-Ersatz { if ($ordnerFehlt) { [IO.File]::WriteAllText($ersatz, '') } elseif (Test-Path -LiteralPath $ersatz) { Remove-Item -LiteralPath $ersatz } }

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
    Sag "Mockups: je Projekt unter einer eigenen Adresse (http://<projekt>.projekte.localhost$anhang/), dorthin führt die Seite von selbst."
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
        if (-not (Docker-Aufruf @('image', 'inspect', $pruefer)).Ok) { Sag 'WARNUNG: Der Prüfer ließ sich nicht bauen. Projuvo läuft ohne neue Sicherheitsprüfungen.'; return }
        Sag 'WARNUNG: Der Prüfer ließ sich nicht neu bauen, das vorhandene Image wird benutzt.'
    }
    $a = Compose @('up', '-d', '--no-build', '--wait', '--wait-timeout', '60', 'pruefer')
    if (-not $a.Ok) {
        $a.Zeilen | Select-Object -Last 5 | ForEach-Object { Write-Host "  $_" }
        Sag 'WARNUNG: Der Prüfer ist nicht gestartet. Projuvo läuft ohne neue Sicherheitsprüfungen. Meldungen: .\projektseite.ps1 logs'
        return
    }
    Sag 'Der Prüfer läuft. Er prüft jeden Tag von selbst.'
}

# A folder only this Windows account and Windows itself may read: the keys, and the mailbox of the helper. $false when that fails.
function Schuetze-Ordner([string]$ordner) {
    # an existing folder too: it may have the wider rights of the folder above
    $neu = -not (Test-Path -LiteralPath $ordner)
    if ($neu) { New-Item -ItemType Directory -Force -Path $ordner | Out-Null }
    $ich = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    & icacls $ordner /inheritance:r /grant:r "*${ich}:(OI)(CI)F" '*S-1-5-18:(OI)(CI)F' /Q | Out-Null
    if ($LASTEXITCODE -eq 0) { return $true }
    if ($neu) { Remove-Item -LiteralPath $ordner }
    return $false
}
function Lege-Schluesselordner-An {
    $ordner = Split-Path $schluesselDatei -Parent
    if (-not (Schuetze-Ordner $ordner)) { Abbruch "Die Rechte des Ordners $ordner ließen sich nicht setzen. Es wurde nichts verbunden." }
}

# The service behind the settings page. The page itself runs without it.
function Starte-Einstellungen {
    foreach ($o in @((Split-Path $schluesselDatei -Parent), (Join-Path $run 'post'))) {
        if (-not (Schuetze-Ordner $o)) { Sag "WARNUNG: Die Rechte des Ordners $o ließen sich nicht setzen. Die Seite läuft, aber ohne die Einstellungen."; return }
    }
    New-Item -ItemType Directory -Force -Path (Join-Path $run 'post\auftrag'), (Join-Path $run 'post\antwort') | Out-Null
    # anew each time: its program lies in this folder and may have changed
    $a = Compose @('up', '-d', '--force-recreate', '--wait', '--wait-timeout', '60', 'einstellungen')
    if (-not $a.Ok) { $a.Zeilen | Select-Object -Last 5 | ForEach-Object { Write-Host "  $_" }; Sag 'WARNUNG: Der Dienst für die Einstellungen ist nicht gestartet. Die Seite läuft ohne ihn.'; return }
    Sag 'Der Dienst für die Einstellungen läuft.'
}

# ---- the helper: a hidden program of this user, see windows\helfer.ps1
function Helfer-Marke {
    $sha = [Security.Cryptography.SHA256]::Create()
    return ([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($root.ToLowerInvariant()))) -replace '-', '').Substring(0, 24)
}
function Helfer-Laeuft {
    $m = $null
    if (-not [Threading.Mutex]::TryOpenExisting("Local\projektseite-helfer-$(Helfer-Marke)", [ref]$m)) { return $false }
    $m.Dispose()
    return $true
}
# Asks it to end and waits; a change it has begun is finished first
function Beende-Helfer {
    $e = $null
    if (-not [Threading.EventWaitHandle]::TryOpenExisting("Local\projektseite-helfer-ende-$(Helfer-Marke)", [ref]$e)) { return $true }
    try { [void]$e.Set() } finally { $e.Dispose() }
    for ($i = 0; $i -lt 480 -and (Helfer-Laeuft); $i++) { Start-Sleep -Milliseconds 250 }
    return -not (Helfer-Laeuft)
}
function Richte-Helfer-Ein {
    # conhost with --headless gives the program a console nobody sees, so no window appears, not even for a moment
    $programm = Join-Path $env:SystemRoot 'System32\conhost.exe'
    $argumente = '--headless "' + (Join-Path $PSHOME 'powershell.exe') + '" -NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $root 'windows\helfer.ps1') + '"'
    try {
        if (-not (Beende-Helfer)) { throw 'das alte beendet sich nicht' }
        $l = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $autostart $verknuepfung))
        $l.TargetPath = $programm; $l.Arguments = $argumente; $l.WorkingDirectory = $env:SystemRoot; $l.WindowStyle = 7
        $l.Description = 'Projuvo: wechselt den Projekte-Ordner, wenn du es auf der Einstellungsseite möchtest.'
        $l.Save()
        Start-Process -FilePath $programm -ArgumentList $argumente -WorkingDirectory $env:SystemRoot -WindowStyle Hidden
        for ($i = 0; $i -lt 60 -and -not (Helfer-Laeuft); $i++) { Start-Sleep -Milliseconds 250 }
        if (-not (Helfer-Laeuft)) { throw 'es ist nicht gestartet' }
        Sag 'Das Hilfsprogramm für die Einstellungen läuft unsichtbar und startet mit Windows. Entfernen: .\projektseite.ps1 helfer-entfernen'
    } catch { Sag "WARNUNG: Das Hilfsprogramm für die Einstellungen läuft nicht ($($_.Exception.Message)). Der Projekte-Ordner lässt sich auf der Seite so nicht wechseln." }
}
function Entferne-Helfer {
    $datei = Join-Path $autostart $verknuepfung
    if (Test-Path -LiteralPath $datei) { Remove-Item -LiteralPath $datei }
    if (-not (Beende-Helfer)) { Abbruch 'Das Hilfsprogramm beendet sich nicht. Nach dem nächsten Anmelden bei Windows ist es weg.' }
    Sag 'Das Hilfsprogramm ist beendet und startet nicht mehr mit Windows. Der nächste "start" richtet es wieder ein.'
}

# Runs the web server with the folder from .env, then the two others that read it. $null when it works, else the reason.
function Binde-Ordner-Ein([string]$probe = '', [switch]$Frisch) {
    $argumente = @('up', '-d')
    # the same path again, for example a drive that was gone: a running container would keep the dead one
    if ($Frisch) { $argumente += '--force-recreate' }
    $a = Compose ($argumente + @('--wait', '--wait-timeout', '60', 'projektseite'))
    if (-not $a.Ok) { return "Der Webserver ist nicht gestartet.`n" + (($a.Zeilen | Select-Object -Last 4) -join "`n") }
    if (-not (Status-Antwort (Container-Stand).Port)) { return 'Der Webserver antwortet nicht.' }
    # Docker mounts some drives as an empty folder without a word
    if ($probe -and -not (Docker-Aufruf @('exec', $container, 'test', '-d', "/projekte/$probe")).Ok) { return 'Docker sieht in diesem Ordner nichts. Vielleicht darf Docker Desktop auf dieses Laufwerk nicht zugreifen.' }
    Merke-Ersatz
    # an empty folder would make them forget what they know
    if ($ordnerFehlt) { return $null }
    $a = Compose ($argumente + @('--no-build', '--pull', 'never', 'pruefer'))
    if (-not $a.Ok) { Sag 'WARNUNG: Der Prüfer ist nicht gestartet.' }
    if ((Lies-Env)['ABGLEICH_ADRESSE'] -and (Test-Path -LiteralPath $schluesselDatei)) {
        $a = Compose ($argumente + 'abgleich')
        if (-not $a.Ok) { Sag 'WARNUNG: Der Abgleich mit Unraid ist nicht gestartet.' }
    }
    return $null
}

# Another folder with the projects. When the page does not start with it, the old one comes back.
function Wechsle-Ordner([string]$pfad) {
    Pruefe-Docker
    $p = Pruefe-Ordner $pfad
    if ($p.Art) { Abbruch $p.Text $p.Art }
    $alt = [IO.File]::ReadAllText($envFile)
    $c = Container-Stand
    if ($c -and $c.Port) { $env:PROJEKTSEITE_PORT = "$($c.Port)" } # also when it runs on another port for now
    [void](Schreib-Env $null $p.Pfad)
    $grund = Binde-Ordner-Ein $p.Projekte[0]
    if (-not $grund) { Sag "Der Projekte-Ordner ist jetzt: $($p.Pfad)"; return }
    [IO.File]::WriteAllText($envFile, $alt, (New-Object Text.UTF8Encoding $false))
    [void](Schreib-Env)
    $zurueck = Binde-Ordner-Ein
    if ($zurueck) { Abbruch "$grund`n`nAuch mit dem alten Ordner startet die Seite gerade nicht:`n$zurueck`n`nDieser Befehl im Ordner von Projuvo versucht es noch einmal: .\projektseite.ps1 start" }
    Abbruch "$grund`n`nDer alte Ordner gilt wieder."
}

# Work the helper has asked for: what to do stands in a file only this user can read, the result goes into another one
function Mache-Helferarbeit {
    $eigen = Join-Path $run 'helfer'
    $script:ergebnis = Join-Path $eigen 'ergebnis.json'
    try {
        $a = [IO.File]::ReadAllText((Join-Path $eigen 'arbeit.json')) | ConvertFrom-Json
        switch ($a.was) {
            'wechseln' { Wechsle-Ordner $a.pfad }
            'senden' {
                Pruefe-Docker
                [void](Schreib-Env $a.adresse)
                if (-not $ordnerFehlt) { Starte-Abgleich -Neu; if (-not $abgleichLaeuft) { Abbruch 'Unraid ist verbunden, aber der Abgleich ist nicht gestartet. Mehr zeigt dieser Befehl im Ordner von Projuvo: .\projektseite.ps1 status' } }
            }
            'beenden' { Trenne }
            'einbinden' {
                Pruefe-Docker
                $c = Container-Stand
                if ($c -and $c.Port) { $env:PROJEKTSEITE_PORT = "$($c.Port)" }
                [void](Schreib-Env)
                $grund = Binde-Ordner-Ein -Frisch
                if ($grund) { Abbruch $grund }
            }
            default { Abbruch 'Unbekannte Arbeit.' }
        }
    } catch { Abbruch $_.Exception.Message }
    Schreib-Json $ergebnis @{ ok = $true }
}

function Starte-Abgleich([switch]$Neu) {
    $script:abgleichLaeuft = $false
    if (-not (Lies-Env)['ABGLEICH_ADRESSE']) { return }
    if (-not (Test-Path -LiteralPath $schluesselDatei)) { Sag "WARNUNG: Der Abgleich mit Unraid startet nicht, die Schlüsseldatei fehlt: $schluesselDatei. Bitte neu verbinden: .\projektseite.ps1 verbinden <Adresse>"; return }
    $argumente = @('up', '-d')
    if ($Neu) { $argumente += '--force-recreate' } # a running one still holds the key from before
    $a = Compose ($argumente + 'abgleich')
    if (-not $a.Ok) { $a.Zeilen | Select-Object -Last 5 | ForEach-Object { Write-Host "  $_" }; Sag 'WARNUNG: Der Abgleich mit Unraid ist nicht gestartet. Projuvo läuft ohne ihn.'; return }
    $script:abgleichLaeuft = $true
    Sag 'Der Abgleich mit Unraid läuft.'
}

# Asks for the PC code; '' when nobody is there to type it, so that a script never waits
function Frage-Code {
    if ([Console]::IsInputRedirected -or -not [Environment]::UserInteractive) { return '' }
    Sag 'Der PC-Code steht im Log des Containers auf Unraid (Docker-Tab, Projuvo anklicken, Logs).'
    try { return [string](Read-Host '[Projuvo] PC-Code') } catch { return '' }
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
    if ($ziel -notmatch '^https?://(\[[0-9a-fA-F:]+\]|[a-zA-Z0-9.-]+)(:[0-9]{1,5})?\z') { Abbruch 'Bitte die Adresse von Projuvo auf Unraid angeben, zum Beispiel: .\projektseite.ps1 verbinden http://192.0.2.10:8080 <PC-Code>' }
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
    Merke-Ersatz
    if (Test-Path -LiteralPath $angehalten) { Remove-Item -LiteralPath $angehalten }
    Starte-Einstellungen
    Richte-Helfer-Ein
    if ($ordnerFehlt) { Sag "WARNUNG: Den Projekte-Ordner gibt es nicht: $((Lies-Env)['PROJEKTE_ORDNER']). Einen neuen wählst du auf der Seite in den Einstellungen." }
    else { Starte-Pruefer; Starte-Abgleich }
    Zeig-Adressen $port
}

function Stoppe {
    Pruefe-Docker
    New-Item -ItemType Directory -Force -Path $run | Out-Null
    [IO.File]::WriteAllText($angehalten, '')
    if (-not (Beende-Helfer)) { Sag 'WARNUNG: Das Hilfsprogramm beendet sich nicht.' }
    $e = Container-Stand $einstellungen
    if ($e -and $e.Laeuft) {
        $a = Docker-Aufruf @('stop', $einstellungen)
        if ($a.Ok) { Sag 'Der Dienst für die Einstellungen ist beendet.' } else { $a.Zeilen | ForEach-Object { Write-Host "  $_" }; Sag 'WARNUNG: Der Dienst für die Einstellungen ließ sich nicht beenden.' }
    }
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

function Zeig-Einstellungen {
    $p = Container-Stand $einstellungen
    Sag "Einstellungen: $(if ($p -and $p.Laeuft) { "Dienst läuft, Zustand: $($p.Gesund)" } else { 'Dienst läuft NICHT' }), Hilfsprogramm $(if (Helfer-Laeuft) { 'läuft' } else { 'läuft NICHT (es startet mit: .\projektseite.ps1 start)' })"
}

function Zeig-Status {
    Pruefe-Docker
    Zeig-Einstellungen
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
    'helfer-entfernen' { Entferne-Helfer }
    'helfer-arbeit' { Mache-Helferarbeit }
}

# The helper of the settings page: runs unseen as the signed-in user, without a window, a port or higher rights. It does the three
# things a container must not do: open the window for choosing a folder, change the folder, start and stop the sender.
# Requests come through one file in .run/post/auftrag. What counts there is only a known word, a fresh time, an id never seen
# before and, for a change, the mark this program itself gave to the folder chosen in its window. A path is never taken from there.
# Started by projektseite.ps1 and by a shortcut in the Startup folder. This file is saved with a BOM (Windows PowerShell 5.1).
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$envFile = Join-Path $root '.env'
$run = Join-Path $root '.run'
$eigen = Join-Path $run 'helfer' # not mounted anywhere
$auftragDatei = Join-Path $run 'post\auftrag\auftrag.json'
$standDatei = Join-Path $run 'post\antwort\stand.json'
$ergebnisDatei = Join-Path $eigen 'ergebnis.json'
$wahlDatei = Join-Path $eigen 'wahl.txt'
. (Join-Path $PSScriptRoot 'gemeinsam.ps1')

$HERZSCHLAG = 5; $SCHAU = 20; $GILT = 600 # seconds
$FRIST = @{ waehlen = 900; wechseln = 300; senden = 180; beenden = 120; einbinden = 300 } # seconds until a stuck program is ended

if (Test-Path -LiteralPath (Join-Path $run 'angehalten')) { exit 0 } # stopped on purpose, "start" takes this away
New-Item -ItemType Directory -Force -Path $eigen, (Split-Path $auftragDatei -Parent), (Split-Path $standDatei -Parent) | Out-Null

# One helper for each copy of the program
$sha = [Security.Cryptography.SHA256]::Create()
$marke = ([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($root.ToLowerInvariant()))) -replace '-', '').Substring(0, 24)
$einer = New-Object Threading.Mutex $false, "Local\projektseite-helfer-$marke"
try { $dran = $einer.WaitOne(0) } catch [Threading.AbandonedMutexException] { $dran = $true }
if (-not $dran) { exit 0 }
$ende = New-Object Threading.EventWaitHandle $false, 'ManualReset', "Local\projektseite-helfer-ende-$marke"
[void]$ende.Reset()

function Jetzt { return [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
function Merke([string]$text) {
    try {
        $log = Join-Path $eigen 'meldungen.log'
        if ((Test-Path -LiteralPath $log) -and (Get-Item -LiteralPath $log).Length -gt 200KB) { Move-Item -LiteralPath $log -Destination "$log.alt" -Force }
        [IO.File]::AppendAllText($log, (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + " $text`r`n", (New-Object Text.UTF8Encoding $false))
    } catch { }
}

$auftrag = $null       # what the page sees: the last request and how it stands
$wahl = $null          # { id, pfad, bis }, the folder chosen in the window
$laeuft = $null        # { was, prozess, bis }
$wartend = $null       # a request that waits until the folder is mounted again
$gesehen = New-Object Collections.Generic.Queue[string]
$ordner = $null; $adresse = $null; $naechsterBlick = [DateTime]::MinValue; $naechsterStand = [DateTime]::MinValue
$fehltSeit = $null; $naechsteReparatur = [DateTime]::MinValue; $pause = 1

# Starts one of the own scripts without a window
function Starte-Programm([string]$was, [string]$skript, [string[]]$argumente) {
    foreach ($d in @($ergebnisDatei, $wahlDatei)) { if (Test-Path -LiteralPath $d) { Remove-Item -LiteralPath $d -Force } }
    $i = New-Object Diagnostics.ProcessStartInfo
    $i.FileName = Join-Path $PSHOME 'powershell.exe'
    $i.Arguments = '-NoProfile -Sta -ExecutionPolicy Bypass -File "' + $skript + '" ' + (@($argumente | ForEach-Object { '"' + $_.TrimEnd('\') + '"' }) -join ' ')
    $i.UseShellExecute = $false; $i.CreateNoWindow = $true; $i.WorkingDirectory = $env:SystemRoot
    $script:laeuft = @{ was = $was; prozess = [Diagnostics.Process]::Start($i); bis = (Get-Date).AddSeconds($FRIST[$was]) }
}
# The rest is told in a file, so that nothing has to be quoted
function Starte-Arbeit([string]$was, $angaben) {
    Schreib-Json (Join-Path $eigen 'arbeit.json') $angaben
    Starte-Programm $was (Join-Path $root 'projektseite.ps1') @('helfer-arbeit')
}

function Neuer-Auftrag([string]$id, [string]$was) { $script:auftrag = [ordered]@{ id = $id; was = $was; stand = 'laeuft'; seit = Jetzt; wahl = $null; pfad = $null; abgebrochen = $false; vorschau = $null; fehler = $null } }
function Beende-Auftrag([string]$stand, $fehler = $null) { $script:auftrag.stand = $stand; $script:auftrag.fehler = $fehler; $script:naechsterStand = [DateTime]::MinValue }

# The one file in the mailbox, or $null. It is taken away whatever it is; anything not exactly as agreed is only noted.
function Lies-Auftrag {
    if (-not [IO.File]::Exists($auftragDatei)) {
        if ([IO.Directory]::Exists($auftragDatei)) { try { [IO.Directory]::Delete($auftragDatei) } catch { } }
        return $null
    }
    $bytes = $null
    try {
        $d = New-Object IO.FileInfo $auftragDatei
        if (-not ($d.Attributes -band [IO.FileAttributes]::ReparsePoint) -and $d.Length -gt 0 -and $d.Length -le 2048) {
            $strom = New-Object IO.FileStream $auftragDatei, 'Open', 'Read', 'None'
            try { $puffer = New-Object byte[] 2049; $n = $strom.Read($puffer, 0, 2049); if ($n -le 2048) { $bytes = New-Object byte[] $n; [Array]::Copy($puffer, $bytes, $n) } } finally { $strom.Dispose() }
        }
        [IO.File]::Delete($auftragDatei)
    } catch [IO.IOException] { return $null } # being written right now
    catch { Merke "Der Briefkasten ist nicht lesbar: $($_.Exception.Message)"; return $null }
    try {
        if (-not $bytes) { throw 'Form' }
        $a = (New-Object Text.UTF8Encoding $false, $true).GetString($bytes) | ConvertFrom-Json
        $erlaubt = @{ waehlen = ''; beenden = ''; wechseln = 'wahl'; senden = 'adresse' }
        if ($a -isnot [Management.Automation.PSCustomObject] -or $a.was -isnot [string] -or $a.was -cnotmatch '\A[a-z]+\z' -or -not $erlaubt.ContainsKey($a.was) -or $a.fassung -ne 1) { throw 'Form' }
        $soll = @(@('fassung', 'id', 'was', 'zeit') + @($erlaubt[$a.was] | Where-Object { $_ }) | Sort-Object)
        if ((@($a.PSObject.Properties.Name | Sort-Object) -join ' ') -cne ($soll -join ' ')) { throw 'Felder' }
        if ($a.id -isnot [string] -or $a.id -cnotmatch '\A[0-9a-f]{32}\z') { throw 'Kennung' }
        if ($a.was -eq 'wechseln' -and ($a.wahl -isnot [string] -or $a.wahl -cnotmatch '\A[0-9a-f]{32}\z')) { throw 'Wahl' }
        if ($a.was -eq 'senden' -and ($a.adresse -isnot [string] -or $a.adresse.Length -gt 300 -or $a.adresse -cnotmatch '\Ahttps?://(\[[0-9a-f:]+\]|[a-z0-9.-]+)(:[0-9]{1,5})?\z')) { throw 'Adresse' }
        if ([Math]::Abs((Jetzt) - [long]$a.zeit) -gt $GILT * 1000) { throw 'Zeit' }
        if ($gesehen.Contains($a.id)) { throw 'Wiederholung' }
        $gesehen.Enqueue($a.id); while ($gesehen.Count -gt 200) { [void]$gesehen.Dequeue() }
        return $a
    } catch { Merke "Ein Auftrag im Briefkasten wurde abgelehnt ($($_.Exception.Message))."; return $null }
}

function Beginne($a) {
    switch -CaseSensitive ($a.was) {
        'waehlen' {
            $script:wahl = $null
            $start = $(if ($ordner -and $ordner.da) { $ordner.pfad } else { [Environment]::GetFolderPath('MyComputer') })
            Starte-Programm 'waehlen' (Join-Path $PSScriptRoot 'ordner-dialog.ps1') @('-Ziel', $wahlDatei, '-Start', $start)
        }
        'wechseln' {
            $w = $script:wahl; $script:wahl = $null # each choice is good for one change
            if (-not $w -or $w.id -cne $a.wahl -or (Get-Date) -gt $w.bis) { Beende-Auftrag 'fehler' @{ art = 'vorschau'; text = 'Die Auswahl gilt nicht mehr. Bitte wähle den Ordner noch einmal.' }; return }
            $script:auftrag.pfad = $w.pfad
            Starte-Arbeit 'wechseln' @{ was = 'wechseln'; pfad = $w.pfad }
        }
        'senden' { Starte-Arbeit 'senden' @{ was = 'senden'; adresse = $a.adresse } }
        'beenden' { Starte-Arbeit 'beenden' @{ was = 'beenden' } }
    }
}

# What the window gave back
function Werte-Wahl {
    if (-not (Test-Path -LiteralPath $wahlDatei)) {
        if ($laeuft.prozess.ExitCode -ne 0) { Beende-Auftrag 'fehler' @{ art = 'start'; text = 'Das Fenster von Windows ließ sich nicht öffnen. Bitte versuche es noch einmal.' } }
        else { $script:auftrag.abgebrochen = $true; Beende-Auftrag 'fertig' }
        return
    }
    $p = Pruefe-Ordner ([IO.File]::ReadAllText($wahlDatei))
    $script:auftrag.pfad = $p.Pfad
    if ($p.Art) { Beende-Auftrag 'fehler' @{ art = $p.Art; text = $p.Text }; return }
    $gleich = [bool]($ordner -and $ordner.da -and $ordner.pfad -eq $p.Pfad)
    $script:auftrag.vorschau = @{ pfad = $p.Pfad; gleich = $gleich; projekte = $p.Projekte.Count; namen = @($p.Projekte | Select-Object -First 200) }
    if (-not $gleich) {
        $id = [Guid]::NewGuid().ToString('N')
        $script:wahl = @{ id = $id; pfad = $p.Pfad; bis = (Get-Date).AddSeconds($GILT) }
        $script:auftrag.wahl = $id
    }
    Beende-Auftrag 'fertig'
}
function Werte-Arbeit([string]$was) {
    $r = $null
    try { if (Test-Path -LiteralPath $ergebnisDatei) { $r = [IO.File]::ReadAllText($ergebnisDatei) | ConvertFrom-Json } } catch { }
    if ($was -eq 'einbinden') {
        if ($r -and $r.ok) { $script:pause = 1; Merke 'Der Projekte-Ordner wurde neu eingebunden.' }
        else { $script:pause = [Math]::Min($pause * 2, 30); Merke "Das Einbinden hat nicht geklappt: $(if ($r) { $r.text } else { 'ohne Meldung beendet' })" }
        $script:naechsteReparatur = (Get-Date).AddMinutes($pause)
        return
    }
    if ($r -and $r.ok) { Beende-Auftrag 'fertig' }
    else { Beende-Auftrag 'fehler' @{ art = $(if ($r -and $r.art) { $r.art } else { 'start' }); text = $(if ($r -and $r.text) { $r.text } else { 'Das Programm dafür ist ohne Meldung beendet worden. Mehr zeigt der Befehl .\projektseite.ps1 status' }) } }
}

# Ends only what this program started, with everything below it
function Brich-Ab {
    $p = $laeuft.prozess
    try { if (-not $p.HasExited) { & (Join-Path $env:SystemRoot 'System32\taskkill.exe') /PID $p.Id /T /F 2>&1 | Out-Null } } catch { }
}

# The folder and its projects, for the page and so that nothing is fetched from GitHub that lies here
function Sieh-Ordner {
    $werte = Lies-Env
    $script:adresse = $werte['ABGLEICH_ADRESSE']
    $pfad = [string]$werte['PROJEKTE_ORDNER']
    if (-not $pfad) { $script:ordner = $null; return }
    $pfad = $pfad.Replace('/', '\')
    $da = $false; $projekte = @(); $anzahl = 0
    try {
        if ([IO.Directory]::Exists($pfad)) {
            $alle = Finde-Projekte $pfad
            $da = $true
            $anzahl = @($alle | Where-Object { $_.Zeigt }).Count
            $projekte = @($alle | ForEach-Object { $h = Lies-Herkunft $_.Pfad; @{ name = $_.Name; repo = $h.repo; konto = $h.konto } })
        }
    } catch { $da = $false }
    $script:ordner = @{ pfad = $pfad; da = $da; anzahl = $anzahl; projekte = $projekte }
}

# The web server is started with an empty folder while the real one is missing (after a restart of Docker it would not start
# at all), and with the real one as soon as that is back.
function Repariere {
    if (-not $ordner -or (Get-Date) -lt $naechsteReparatur) { return }
    $ersatz = Test-Path -LiteralPath (Join-Path $run 'ersatz')
    if ($ordner.da -ne $ersatz) { $script:fehltSeit = $null; return }
    if (-not $fehltSeit) { $script:fehltSeit = Get-Date; return }
    if (((Get-Date) - $fehltSeit).TotalSeconds -lt 30) { return } # a drive that is just being plugged in or out
    $script:fehltSeit = $null
    Starte-Arbeit 'einbinden' @{ was = 'einbinden' }
}

function Schreib-Stand {
    try { Schreib-Json $standDatei ([ordered]@{ fassung = 1; zeit = Jetzt; ordner = $ordner; adresse = $adresse; auftrag = $auftrag }) } catch { Merke "Der Stand ließ sich nicht schreiben: $($_.Exception.Message)" }
}

try {
    if (Test-Path -LiteralPath $auftragDatei) { Remove-Item -LiteralPath $auftragDatei -Force -Recurse:$false -ErrorAction SilentlyContinue } # from before, nobody waits for it any more
    Merke 'Bereit.'
    while (-not $ende.WaitOne(500)) {
        try {
            if ($laeuft) {
                $zuLang = (Get-Date) -gt $laeuft.bis
                if ($laeuft.prozess.HasExited -or $zuLang) {
                    $was = $laeuft.was
                    if ($zuLang -and -not $laeuft.prozess.HasExited) {
                        Brich-Ab
                        if ($was -ne 'einbinden') { Beende-Auftrag 'fehler' @{ art = 'zeit'; text = $(if ($was -eq 'waehlen') { 'Das Fenster zum Auswählen war 15 Minuten offen und wurde geschlossen.' } else { 'Docker hat nicht rechtzeitig geantwortet. Mehr zeigt der Befehl .\projektseite.ps1 status' }) } }
                    } elseif ($was -eq 'waehlen') { Werte-Wahl } else { Werte-Arbeit $was }
                    $laeuft.prozess.Dispose()
                    $script:laeuft = $null
                    $naechsterBlick = [DateTime]::MinValue
                }
            }
            if ((Get-Date) -ge $naechsterBlick -and -not $laeuft -and -not $wartend) { Sieh-Ordner; $naechsterBlick = (Get-Date).AddSeconds($SCHAU); Repariere }
            $a = Lies-Auftrag
            if ($a) {
                if (($laeuft -and $laeuft.was -ne 'einbinden') -or $wartend) { Merke 'Ein Auftrag kam, während ein anderer lief, und wurde nicht angenommen.' }
                else { Neuer-Auftrag $a.id $a.was; $wartend = $a; $naechsterStand = [DateTime]::MinValue }
            }
            # repairing takes a moment, a request waits for it
            if ($wartend -and -not $laeuft) { $a = $wartend; $wartend = $null; Beginne $a }
        } catch {
            Merke "Fehler: $($_.Exception.Message)"
            if ($auftrag -and $auftrag.stand -eq 'laeuft' -and -not $laeuft) { Beende-Auftrag 'fehler' @{ art = 'start'; text = 'Das Hilfsprogramm ist über einen Fehler gestolpert. Er steht in .run\helfer\meldungen.log.' } }
        }
        if ((Get-Date) -ge $naechsterStand) { Schreib-Stand; $naechsterStand = (Get-Date).AddSeconds($HERZSCHLAG) }
    }
    # An open window goes; a change that has begun is finished, or the page could be left without a folder
    if ($laeuft) { if ($laeuft.was -eq 'waehlen') { Brich-Ab } else { [void]$laeuft.prozess.WaitForExit(90000) } }
    Merke 'Beendet.'
} finally { $einer.ReleaseMutex(); $einer.Dispose(); $ende.Dispose() }

# Shared by projektseite.ps1 and the helper: .env, and what makes a folder a folder with projects.
# This file is saved with a BOM, otherwise Windows PowerShell 5.1 breaks the umlauts.

function Lies-Env {
    $werte = @{}
    if (Test-Path -LiteralPath $envFile) {
        foreach ($zeile in [IO.File]::ReadAllLines($envFile)) {
            if ($zeile -match '^\s*([A-Z_]+)\s*=\s*(.*?)\s*$') { $werte[$Matches[1]] = $Matches[2].Trim("'").Replace("\'", "'") }
        }
    }
    return $werte
}

# Beside the target first, then renamed: whoever reads never sees half a file
function Schreib-Json([string]$ziel, $wert) {
    $neu = "$ziel.neu"
    [IO.File]::WriteAllText($neu, (ConvertTo-Json -InputObject $wert -Depth 8 -Compress), (New-Object Text.UTF8Encoding $false))
    if ([IO.File]::Exists($ziel)) { [IO.File]::Replace($neu, $ziel, [NullString]::Value) } else { [IO.File]::Move($neu, $ziel) }
}

# Junctions and symbolic links; a file of OneDrive that is only online also has the attribute, but it is no link
function Ist-Verknuepfung([IO.FileSystemInfo]$eintrag) {
    if (-not ($eintrag.Attributes -band [IO.FileAttributes]::ReparsePoint)) { return $false }
    return [bool](Get-Item -LiteralPath $eintrag.FullName -Force -ErrorAction SilentlyContinue).LinkType
}
function Echter-Ordner([string]$pfad) { $o = New-Object IO.DirectoryInfo $pfad; return $o.Exists -and -not (Ist-Verknuepfung $o) }

# Same rule as the web server (server/njs/projekte.js): folders directly below, no links, nothing hidden. One counts on the page
# when it has mockups or a changelog. Throws when the folder cannot be read.
function Finde-Projekte([string]$pfad) {
    $gefunden = New-Object Collections.ArrayList
    foreach ($o in (New-Object IO.DirectoryInfo $pfad).GetDirectories()) {
        if ($o.Name -match '^[._]' -or (Ist-Verknuepfung $o)) { continue }
        $zeigt = $false
        try {
            $seite = New-Object IO.FileInfo (Join-Path $o.FullName 'intern\mockups\index.html')
            $zeigt = $seite.Exists -and -not (Ist-Verknuepfung $seite) -and (Echter-Ordner (Join-Path $o.FullName 'intern')) -and (Echter-Ordner (Join-Path $o.FullName 'intern\mockups'))
            if (-not $zeigt) { foreach ($d in $o.GetFiles('CHANGELOG*.md')) { if ($d.Name -cmatch '^CHANGELOG.*\.md\z' -and -not (Ist-Verknuepfung $d)) { $zeigt = $true; break } } }
        } catch { } # not readable: a folder without anything to show
        [void]$gefunden.Add([pscustomobject]@{ Name = $o.Name; Pfad = $o.FullName; Zeigt = $zeigt })
    }
    return , $gefunden.ToArray()
}

# Account and repository from the address of "origin", nothing else of that file (same rule as abgleich/src/lesen.mjs)
function Lies-Herkunft([string]$ordner) {
    try {
        $d = New-Object IO.FileInfo (Join-Path $ordner '.git\config')
        if ($d.Exists -and $d.Length -le 65536 -and -not (Ist-Verknuepfung $d) -and [IO.File]::ReadAllText($d.FullName) -cmatch '(?m)^\s*url\s*=\s*(?:https://(?:[^@/\s]+@)?|git@|ssh://git@)[\w.-]+[/:]([\w.-]{1,100})/([\w.-]{1,100}?)(?:\.git)?\s*$') {
            return [pscustomobject]@{ konto = $Matches[1].ToLowerInvariant(); repo = $Matches[2] }
        }
    } catch { }
    return [pscustomobject]@{ konto = $null; repo = $null }
}

# Whether the page may take this folder: { Art, Text, Pfad, Projekte }. Art is $null when it may, else one of the words agreed for the page.
function Pruefe-Ordner([string]$pfad) {
    function Nein([string]$art, [string]$text) { return [pscustomobject]@{ Art = $art; Text = "$text`n`nOrdner: $pfad"; Pfad = $pfad; Projekte = @() } }
    if ($pfad -match '^\\\\') { return Nein 'fern' 'Die Seite kommt an Ordner im Netzwerk nicht heran. Nimm einen Ordner auf diesem PC.' }
    if ($pfad -notmatch '^[A-Za-z]:([\\/]|\z)' -or $pfad -match '[\x00-\x1f"<>|?*]') { return Nein 'gesperrt' 'Das ist kein Ordner auf einem Laufwerk dieses PCs.' }
    if ($pfad -match '^[A-Za-z]:[\\/]*\z') { return Nein 'gesperrt' 'Ein ganzes Laufwerk geht nicht. Wähle den Ordner, in dem deine Projektordner nebeneinander liegen.' }
    try { $pfad = [IO.Path]::GetFullPath($pfad).TrimEnd('\') } catch { return Nein 'gesperrt' 'Dieser Pfad ist nicht gültig.' }
    if ((New-Object IO.DriveInfo $pfad.Substring(0, 1)).DriveType -eq 'Network') { return Nein 'fern' 'Die Seite kommt an ein Netzlaufwerk nicht heran. Nimm einen Ordner auf diesem PC.' }
    if (-not [IO.Directory]::Exists($pfad)) { return Nein 'fehlt' 'Vielleicht ist er verschoben oder umbenannt, oder das Laufwerk ist nicht angeschlossen.' }
    for ($o = New-Object IO.DirectoryInfo $pfad; $o.Parent; $o = $o.Parent) {
        if (Ist-Verknuepfung $o) { return Nein 'verknuepfung' "$($o.FullName) führt an einen anderen Ort. Wähle den Ordner dort, wo er wirklich liegt." }
    }
    $hier = "$pfad\"
    $klein = [StringComparison]::OrdinalIgnoreCase
    foreach ($s in @($env:SystemRoot, $env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:ProgramData, $env:APPDATA, $env:LOCALAPPDATA)) {
        if ($s -and ($hier.StartsWith("$($s.TrimEnd('\'))\", $klein) -or "$($s.TrimEnd('\'))\".StartsWith($hier, $klein))) { return Nein 'gesperrt' 'Dieser Ordner gehört zu Windows, zu Programmen oder zu deinem Benutzerkonto. Wähle den Ordner, in dem deine Projektordner nebeneinander liegen.' }
    }
    try { $alle = Finde-Projekte $pfad } catch { return Nein 'rechte' 'Windows lässt diesen Ordner nicht lesen. Prüfe die Rechte oder nimm einen anderen Ordner.' }
    $projekte = @($alle | Where-Object { $_.Zeigt })
    if (-not $projekte.Count) { return Nein 'leer' 'Ein Projekt ist ein Unterordner mit Mockups oder einem Changelog. Wähle den Ordner, in dem deine Projektordner nebeneinander liegen.' }
    return [pscustomobject]@{ Art = $null; Text = $null; Pfad = $pfad; Projekte = @($projekte | ForEach-Object { $_.Name } | Sort-Object) }
}

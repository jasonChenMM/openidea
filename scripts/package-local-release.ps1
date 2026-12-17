param([Parameter(Mandatory)][string]$Destination,[Parameter(Mandatory)][string]$Analyzer)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$cfg = Get-Content -LiteralPath "$root\src-tauri\tauri.local-release.conf.json" -Raw | ConvertFrom-Json
$version = (Get-Content -LiteralPath "$root\src-tauri\tauri.conf.json" -Raw | ConvertFrom-Json).version
$exe = Get-Item -LiteralPath "$root\target\release\openidea.exe"
if ($exe.VersionInfo.ProductVersion -ne $version) { throw 'Build the local release with TAURI_CONFIG first' }
if ($cfg.plugins.updater.endpoints.Count -ne 0) { throw 'Upstream updates must be disabled' }
$Analyzer = (Get-Item -LiteralPath $Analyzer).FullName
if ((& $Analyzer --version) -ne 'java-analyzer 0.3.26') { throw 'Expected patched java-analyzer 0.3.26' }
$Destination = [IO.Path]::GetFullPath($Destination)
$zip = "$Destination-windows-x64.zip"
function Assert-ReleasePathFree([string]$Path) {
    if (Test-Path -LiteralPath $Path) { throw "Already exists: $Path" }
}
function Write-ReleaseText([string]$File,[string]$Body) {
    Assert-ReleasePathFree $File
    [IO.File]::WriteAllText($File,$Body,[Text.UTF8Encoding]::new($false))
}
foreach ($path in @($Destination,$zip,"$zip.sha256")) { Assert-ReleasePathFree $path }
$id = $cfg.identifier
$bin = "$Destination\local\$id\tools\java-analyzer\bin"
$conf = "$Destination\config\$id"
foreach ($dir in @($bin,$conf)) {
    Assert-ReleasePathFree $dir
    New-Item -ItemType Directory -Path $dir | Out-Null
}
foreach ($name in @('LICENSE','NOTICE','THIRD_PARTY_LICENSES.md')) {
    Assert-ReleasePathFree "$Destination\$name"
    [IO.File]::Copy("$root\$name","$Destination\$name")
}
Assert-ReleasePathFree "$bin\java-analyzer.exe"
[IO.File]::Copy($Analyzer,"$bin\java-analyzer.exe")
Assert-ReleasePathFree "$Destination\openidea.exe"
[IO.File]::Copy($exe.FullName,"$Destination\openidea.exe")
Write-ReleaseText "$Destination\openidea.properties" @"
OPENIDEA_LOCAL_DATA_DIR=local
OPENIDEA_CONFIG_DIR=config
OPENIDEA_DATA_DIR=data
OPENIDEA_LOG_DIR=logs
"@
Write-ReleaseText "$conf\settings.toml" @"
[appearance]
locale = "zh"
"@
Write-ReleaseText "$Destination\VERSION.txt" @"
OpenIDEA $($version) | Windows x64 | Release
Local build of https://github.com/l0ng-ai/openidea at $(git -C $root rev-parse HEAD) with local changes.
Bundled java-analyzer 0.3.26 (835ee7fdb2169d3ea95afad408076dd14b999b17, Apache-2.0)
https://github.com/l0ng-ai/java-analyzer
Modified Maven prerequisite resolution, POM cache, progress and notifications.
Desktop changes include resource monitoring, Java idle policy and Chinese translations.
Run openidea.exe from a writable folder. No upstream update endpoint is configured.
Keep the config, data and local directories when upgrading.
WebView2, Git and project JDK/Maven are external prerequisites.
"@
$lines = Get-ChildItem -LiteralPath $Destination -File -Recurse | Sort-Object FullName | ForEach-Object {
    (Get-FileHash -LiteralPath $_.FullName).Hash + '  ' + $_.FullName.Substring($Destination.Length+1).Replace('\','/')
}
Write-ReleaseText "$Destination\SHA256SUMS" ($lines -join [Environment]::NewLine)
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::CreateFromDirectory($Destination,$zip,[IO.Compression.CompressionLevel]::Fastest,$true)
Write-ReleaseText "$zip.sha256" ((Get-FileHash -LiteralPath $zip).Hash + '  ' + [IO.Path]::GetFileName($zip))
Write-Output $zip

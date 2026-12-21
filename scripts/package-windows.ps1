# Bundle the optimized Windows binary using the project's Tauri NSIS template.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Push-Location $root
try {
    $cfg = Get-Content src-tauri/tauri.local-release.conf.json -Raw | ConvertFrom-Json
    $version = (Get-Content src-tauri/tauri.conf.json -Raw | ConvertFrom-Json).version
    $exe = Get-Item target/release/openidea.exe
    if ($exe.VersionInfo.ProductVersion -ne $version) { throw "Build OpenIDEA $version in release mode first" }
    if ($cfg.plugins.updater.endpoints.Count) { throw 'Unexpected updater endpoint' }
    $dir = New-Item -ItemType Directory -Path "target/nsis-metadata/$version-$([guid]::NewGuid().ToString('N'))"
    $info = Join-Path $dir.FullName 'VERSION.txt'
    $sums = Join-Path $dir.FullName 'SHA256SUMS'
    $revision = git rev-parse HEAD
    if ($LASTEXITCODE) { throw 'Git revision unavailable' }
    "OpenIDEA $version | Windows x64 | Release", "Git commit $revision" | Set-Content $info -Encoding ascii
    # Tauri temporarily patches the EXE while makensis runs. Hash those exact bytes.
    New-Item -ItemType File -Path $sums | Out-Null
    $hashScript = Join-Path $dir.FullName 'hash.ps1'
    @'
$ErrorActionPreference = 'Stop'
$app = (Get-FileHash "$PSScriptRoot/../../release/openidea.exe").Hash
$info = (Get-FileHash "$PSScriptRoot/VERSION.txt").Hash
"$app  openidea.exe", "$info  VERSION.txt" | Set-Content "$PSScriptRoot/SHA256SUMS" -Encoding ascii
'@ | Set-Content $hashScript -Encoding ascii
    $template = Join-Path $dir.FullName 'installer.nsi'
    $hook = '!system ''pwsh.exe -NoProfile -File "{0}"'' = 0' -f $hashScript
    $hook, (Get-Content src-tauri/windows/installer.nsi -Raw) | Set-Content $template -Encoding utf8NoBOM
    $cfg.bundle.windows.nsis | Add-Member -NotePropertyName template -NotePropertyValue $template
    $resources = @{}
    foreach ($path in @($info, $sums, "$root/LICENSE", "$root/NOTICE", "$root/THIRD_PARTY_LICENSES.md")) {
        $resources[[IO.Path]::GetFullPath($path).Replace('\','/')] = Split-Path $path -Leaf
    }
    $cfg.bundle | Add-Member -NotePropertyName resources -NotePropertyValue $resources
    $bundle = Join-Path $dir.FullName 'bundle.json'
    $cfg | ConvertTo-Json -Depth 12 | Set-Content $bundle -Encoding utf8NoBOM
    & .\node_modules\.bin\tauri.cmd bundle --config $bundle --bundles nsis
    if ($LASTEXITCODE) { throw 'NSIS bundle failed' }
    if (!(Get-Item $sums).Length) { throw 'Missing NSIS checksums' }
} finally {
    Pop-Location
}

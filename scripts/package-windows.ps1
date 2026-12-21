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
    "$((Get-FileHash $exe.FullName).Hash)  openidea.exe", "$((Get-FileHash $info).Hash)  VERSION.txt" | Set-Content $sums -Encoding ascii
    $resources = @{}
    foreach ($path in @($info, $sums, "$root/LICENSE", "$root/NOTICE", "$root/THIRD_PARTY_LICENSES.md")) {
        $resources[[IO.Path]::GetFullPath($path).Replace('\','/')] = Split-Path $path -Leaf
    }
    $cfg.bundle | Add-Member -NotePropertyName resources -NotePropertyValue $resources
    $bundle = Join-Path $dir.FullName 'bundle.json'
    $cfg | ConvertTo-Json -Depth 12 | Set-Content $bundle -Encoding utf8NoBOM
    & .\node_modules\.bin\tauri.cmd bundle --config $bundle --bundles nsis
    if ($LASTEXITCODE) { throw 'NSIS bundle failed' }
} finally {
    Pop-Location
}

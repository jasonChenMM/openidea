# Builds the companion language server. Point Settings > Language Servers at
# the printed executable. Keep its name java-analyzer.exe for IDE detection.
param([string]$SourceDir = (Join-Path $PSScriptRoot '..\target\java-analyzer-src'))
$ErrorActionPreference = 'Stop'
$revision = '835ee7fdb2169d3ea95afad408076dd14b999b17'
$patch = Join-Path $PSScriptRoot 'java-analyzer-0.3.26.patch'
$SourceDir = [IO.Path]::GetFullPath($SourceDir)
if (!(Test-Path -LiteralPath $SourceDir)) {
    git clone --depth 1 --branch v0.3.26 https://github.com/l0ng-ai/java-analyzer.git $SourceDir
    if ($LASTEXITCODE) { throw 'Could not fetch java-analyzer' }
}
Push-Location -LiteralPath $SourceDir
try {
    if ((git rev-parse HEAD) -ne $revision) { throw 'Unexpected java-analyzer revision' }
    if (!(git status --porcelain)) {
        git apply --check $patch
        if ($LASTEXITCODE) { throw 'Patch check failed' }
        git apply $patch
        if ($LASTEXITCODE) { throw 'Patch failed' }
    } else {
        git apply --reverse --check $patch
        if ($LASTEXITCODE) { throw 'Existing changes do not match the import patch' }
        Write-Host 'Using the already patched local source, including any additional local changes.'
    }
    $env:CARGO_PROFILE_RELEASE_LTO = 'false'
    $env:CARGO_PROFILE_RELEASE_CODEGEN_UNITS = '16'
    $env:CARGO_PROFILE_RELEASE_DEBUG = '0'
    $env:CARGO_PROFILE_RELEASE_OPT_LEVEL = '1'
    $env:CARGO_PROFILE_RELEASE_INCREMENTAL = 'true'
    cargo test --locked --release -p project-model --lib maven::tests
    if ($LASTEXITCODE) { throw 'Maven tests failed' }
    cargo build --locked --release -p java-analyzer --bin java-analyzer
    if ($LASTEXITCODE) { throw 'Build failed' }
    (Get-Item -LiteralPath 'target\release\java-analyzer.exe').FullName
} finally {
    Pop-Location
}

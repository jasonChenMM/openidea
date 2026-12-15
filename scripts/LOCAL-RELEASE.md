# OpenIDEA 本地 Windows 版

同一发布目录只使用一次。更新时创建新目录，保留上一版用于回退。构建目录位于仓库的 target 下，运行目录放在仓库外。

在已准备好 Rust、MSVC、Node、pnpm、CMake 的 PowerShell 中进入仓库根目录。以下命令使用当前工作区源码并关闭上游更新端点。

```powershell
$ErrorActionPreference = 'Stop'
pnpm install --frozen-lockfile
if ($LASTEXITCODE) { throw 'Install failed' }
pnpm build
if ($LASTEXITCODE) { throw 'Frontend build failed' }
# 子进程隔离分析器使用的 Cargo 构建参数。
pwsh -NoProfile -File .\scripts\build-java-analyzer.ps1
if ($LASTEXITCODE) { throw 'Analyzer build failed' }
$env:TAURI_CONFIG = Get-Content .\src-tauri\tauri.local-release.conf.json -Raw
try {
    cargo build --release --locked -p openidea --bin openidea --features tauri/custom-protocol
    if ($LASTEXITCODE) { throw 'Desktop build failed' }
} finally {
    Remove-Item Env:TAURI_CONFIG -ErrorAction SilentlyContinue
}
.\scripts\package-local-release.ps1 -Destination D:\program\OpenIDEA\0.1.60+local.1 -Analyzer .\target\java-analyzer-src\target\release\java-analyzer.exe
```

发布前核对 Windows 文件版本、压缩包清单和 SHA-256。使用项目副本检查首次启动、Java 依赖解析、Git 历史、文件对比与重启。不要把运行后的配置、凭证、项目历史或索引重新打包。应用内部分版本信息来自 Cargo 的上游基础版本，以 VERSION.txt 和 Windows 产品版本标识本地构建。

# OpenIDEA Windows 发行版

使用三段式版本号，如 0.2.0，对应 Git 标签 v0.2.0。通过 `pnpm release:prepare 0.2.0` 同步 Rust、前端和 Tauri 的版本。后续发版时换成新的版本号。本地配置继承主配置中的版本号。

## Windows 安装向导

在已安装 Rust、MSVC、Node、pnpm、CMake 的 Windows 环境中，从仓库根目录执行以下命令。

```powershell
pnpm install --frozen-lockfile
if ($LASTEXITCODE) { throw 'Install failed' }
pnpm exec tauri build --config src-tauri/tauri.local-release.conf.json --no-bundle
if ($LASTEXITCODE) { throw 'Desktop build failed' }
pwsh -NoProfile -File .\scripts\package-windows.ps1
```

使用项目现有的 Tauri NSIS 安装向导。安装程序位于 `target/release/bundle/nsis`。本地版本关闭上游更新端点。安装程序升级桌面应用，已有便携版首次使用安装向导时需选择原安装目录，以沿用 openidea.properties 和现有工具。安装前退出应用，备份配置。应用数据、凭证、项目历史和索引不得打包。

## 可选的便携版归档

仅在需要独立便携包时执行。使用全新的归档路径，不要指向运行中的安装目录。

```powershell
pwsh -NoProfile -File .\scripts\build-java-analyzer.ps1
if ($LASTEXITCODE) { throw 'Analyzer build failed' }
$version = (Get-Content .\src-tauri\tauri.conf.json -Raw | ConvertFrom-Json).version
.\scripts\package-local-release.ps1 -Destination ".\target\portable\$version" -Analyzer .\target\java-analyzer-src\target\release\java-analyzer.exe
```

发布前核对 Windows 文件版本、文件清单和 SHA-256。使用隔离副本检查首次安装、原地更新、Java 依赖解析、Git 历史、文件对比和重启。

# Bundle the Roon Web connector into roon-web-deploy.tar.gz for copying to
# another machine (e.g. the Ubuntu box running the Roon Core).
#
#   powershell -ExecutionPolicy Bypass -File deploy\package.ps1
#
# Includes only what the server needs. Leaves out node_modules (reinstalled on
# the target) and this machine's pairing and history files.

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$out = Join-Path $root "roon-web-deploy.tar.gz"
$items = @("server.js", "history.js", "deeproon.js", "lib", "features", "package.json", "package-lock.json", ".npmrc",
           "public", "node-roon-api-master", "deploy")

foreach ($i in $items) {
  if (-not (Test-Path (Join-Path $root $i))) { throw "Missing $i in $root" }
}

# Fingerprint app.css and the scripts in index.html so browsers pick up new versions.
& (Join-Path $PSScriptRoot "stamp-site.ps1")

# Note the build number (shown on the Settings page): the target has no git history.
& node (Join-Path $root "lib\build.js")
if ($LASTEXITCODE -ne 0) { throw "Couldn't write lib/build.json" }

# The install script must keep Unix line endings to run under bash.
$sh = Join-Path $root "deploy\install-ubuntu.sh"
$text = [IO.File]::ReadAllText($sh)
if ($text.Contains("`r`n")) { [IO.File]::WriteAllText($sh, $text.Replace("`r`n", "`n")) }

if (Test-Path $out) { Remove-Item $out -Force }
# Windows 10+ ships bsdtar as tar.exe.
& tar.exe -czf $out -C $root --exclude "node-roon-api-master/docs" --exclude "node-roon-api-master/.git*" `
  --exclude "*.tar.gz" @items
if ($LASTEXITCODE -ne 0) { throw "tar failed" }

$size = [math]::Round((Get-Item $out).Length / 1KB)
Write-Host "Created $out ($size KB)"
Write-Host ""
Write-Host "Copy it to the Ubuntu machine and install:"
Write-Host "  scp `"$out`" you@jason-ubuntu:~/"
Write-Host "  ssh you@jason-ubuntu"
Write-Host "  mkdir -p roon-web && tar -xzf roon-web-deploy.tar.gz -C roon-web"
Write-Host "  sudo bash roon-web/deploy/install-ubuntu.sh"

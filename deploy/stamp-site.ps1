# Stamp public/index.html with a content fingerprint for app.css and each of
# the site's scripts (app.css?v=ab12cd34, js/core.js?v=…), so browsers and
# Cloudflare fetch the new files after every upload instead of serving cached
# old ones.
#
#   powershell -ExecutionPolicy Bypass -File deploy\stamp-site.ps1
#
# Run it before uploading public/ (deploy\package.ps1 runs it too).

$ErrorActionPreference = "Stop"
$public = Join-Path (Split-Path -Parent $PSScriptRoot) "public"
$index = Join-Path $public "index.html"
$html = [IO.File]::ReadAllText($index)

# Every local stylesheet and script the page links to: href="app.css",
# src="js/core.js", with or without an earlier ?v=… stamp.
$pattern = '(?<=(?:href|src)=")((?:js/)?[\w-]+\.(?:css|js))(?:\?v=[0-9a-f]+)?(?=")'
$found = [regex]::Matches($html, $pattern) | ForEach-Object { $_.Groups[1].Value } | Select-Object -Unique
if (-not ($found -contains "app.css") -or -not ($found | Where-Object { $_ -like "*.js" })) {
  throw "Couldn't find the app.css / script links in index.html; nothing was changed."
}
$html = [regex]::Replace($html, $pattern, {
  param($m)
  $f = $m.Groups[1].Value
  $file = Join-Path $public ($f -replace "/", "\")
  if (-not (Test-Path $file)) { throw "index.html links to $f, which isn't in public/" }
  $hash = (Get-FileHash $file -Algorithm SHA256).Hash.Substring(0, 10).ToLower()
  "$f`?v=$hash"
})
foreach ($f in $found) { Write-Host ("  {0}" -f $f) }

[IO.File]::WriteAllText($index, $html, (New-Object System.Text.UTF8Encoding $false))
Write-Host "Stamped $($found.Count) files in $index"

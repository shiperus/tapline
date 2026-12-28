// A PowerShell script that adds tapline:// links to Windows, so the page can open Chrome on that computer.
export const chromeSetup = (chromeArgs: string) => `
$name = 'tapline'
$dir = "$env:LOCALAPPDATA\\Tapline"
New-Item -ItemType Directory -Force $dir | Out-Null

@'
param([string]$link)
$url = [uri]::UnescapeDataString(($link -replace '^[^:]+://open/?\\?url=', ''))
if ($url -notmatch '^https?://[^\\s"]+$') { exit }
Start-Process chrome "--user-data-dir=$env:TEMP\\tapline-remote ${chromeArgs} $url"
'@ | Set-Content "$dir\\$name.ps1" -Encoding utf8

$key = "HKCU:\\Software\\Classes\\$name"
New-Item "$key\\shell\\open\\command" -Force | Out-Null
Set-ItemProperty $key '(default)' 'URL:Tapline'
Set-ItemProperty $key 'URL Protocol' ''
Set-ItemProperty "$key\\shell\\open\\command" '(default)' "powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File \`"$dir\\$name.ps1\`" \`"%1\`""
Write-Host 'Done. Go back to Tapline and click Launch Chrome.'
`;

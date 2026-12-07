# Downloads the latest installer without running it. Compatible with Windows PowerShell 5.1.
param([string]$OutputDirectory = '.')

$ErrorActionPreference = 'Stop'
$release = 'https://github.com/markush0f/note-fast/releases/latest'
if ($env:OS -ne 'Windows_NT') {
    throw 'Para Linux o macOS, usa download-ntbk.sh.'
}
$arch = $env:PROCESSOR_ARCHITEW6432
if (-not $arch) { $arch = $env:PROCESSOR_ARCHITECTURE }
if ($arch -ne 'AMD64') {
    throw "No hay instalador nativo para Windows ($arch). Consulta $release"
}

$file = 'ntbk-windows-x64-setup.exe'
$folder = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputDirectory)
[void][IO.Directory]::CreateDirectory($folder)
$destination = Join-Path $folder $file
if (Test-Path -LiteralPath $destination) { throw "El archivo ya existe: $destination" }

$partial = Join-Path $folder ('.ntbk-download-' + [Guid]::NewGuid().ToString('N'))
try {
    Invoke-WebRequest -UseBasicParsing -Uri "$release/download/$file" -OutFile $partial -TimeoutSec 120
    if ((Get-Item -LiteralPath $partial).Length -eq 0) { throw 'La descarga esta vacia.' }
    [IO.File]::Move($partial, $destination)
    Write-Output "Descargado: $destination"
} finally {
    Remove-Item -LiteralPath $partial -ErrorAction SilentlyContinue
}

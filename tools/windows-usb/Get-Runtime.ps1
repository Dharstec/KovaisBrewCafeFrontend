# With no switches this only checks the runtime. Only -Start may offer a download.
param([switch] $Start, [switch] $CheckGap)
$ErrorActionPreference = 'Stop'
$runtime = Join-Path $PSScriptRoot 'runtime'
$portable = Join-Path $runtime 'node.exe'

# https://nodejs.org/dist/v24.24.0/SHASUMS256.txt
$nodeFolder = 'node-v24.24.0-win-x64'
$zipHash = '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'
$exeHash = '48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e'

function Test-PrinterNode([string] $File) {
    try {
        if ($File -eq $portable -and (Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash -ne $exeHash) {
            Write-Host 'The portable runtime failed verification. It will not be run.'
            return $false
        }
        $version = & $File --version 2>$null
        if ($LASTEXITCODE -eq 0 -and "$version" -match '^v(\d+)\.' -and [int] $Matches[1] -ge 18) {
            Write-Host "Node.js $version"
            return $true
        }
    } catch {
        Write-Host "Could not start $File."
    }
    return $false
}

function Get-PrinterNode {
    if ((Test-Path -LiteralPath $portable -PathType Leaf) -and (Test-PrinterNode $portable)) {
        return $portable
    }
    foreach ($app in (Get-Command node.exe -CommandType Application -All -ErrorAction SilentlyContinue)) {
        if ($app.Path -ne $portable -and (Test-PrinterNode $app.Path)) { return $app.Path }
    }
}

function Save-PrinterNode {
    $arch = $env:PROCESSOR_ARCHITEW6432
    if (!$arch) { $arch = $env:PROCESSOR_ARCHITECTURE }
    if ($arch -ne 'AMD64') { throw 'Please install Node.js 18 or newer for this PC from https://nodejs.org/.' }
    Write-Host 'The printer needs Node.js 18 or newer. A portable copy works in this folder only.'
    $choice = Read-Host 'Download Node.js 24.24.0 for Windows x64 from nodejs.org (36 MB)? [y/N]'
    if ($choice -notmatch '^(y|yes)$') { throw 'Download skipped. Start Printer.bat can be opened again later.' }

    $temp = Join-Path $PSScriptRoot ([guid]::NewGuid().ToString())
    [void] [IO.Directory]::CreateDirectory($temp)
    try {
        $file = Join-Path $temp 'node.zip'
        Write-Host 'Downloading and verifying the portable runtime...'
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        Invoke-WebRequest -UseBasicParsing -Uri "https://nodejs.org/dist/v24.24.0/$nodeFolder.zip" -MaximumRedirection 0 -TimeoutSec 180 -OutFile $file
        if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $zipHash) {
            throw 'The Node.js download failed verification. Check the internet connection and try again.'
        }
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $archive = [IO.Compression.ZipFile]::OpenRead($file)
        try {
            foreach ($name in 'node.exe', 'LICENSE') {
                [IO.Compression.ZipFileExtensions]::ExtractToFile($archive.GetEntry("$nodeFolder/$name"), (Join-Path $temp $name))
            }
        } finally { $archive.Dispose() }
        [void] [IO.Directory]::CreateDirectory($runtime)
        foreach ($name in 'LICENSE', 'node.exe') {
            [IO.File]::Copy((Join-Path $temp $name), (Join-Path $runtime $name), $true)
        }
    } finally { Remove-Item -LiteralPath $temp -Recurse -Force }
}

try {
    if ($Start -and $CheckGap) { throw 'Use Start Printer.bat and Check Gap.bat separately.' }
    $node = Get-PrinterNode
    if (!$node -and $Start) {
        Save-PrinterNode
        if (!(Test-PrinterNode $portable)) { throw 'Cannot use this runtime. Install Node.js LTS from https://nodejs.org/.' }
        $node = $portable
    }
    if (!$node) { throw 'No working Node.js 18 or newer. Open Start Printer.bat to get a portable copy.' }
    if ($Start) { & $node (Join-Path $PSScriptRoot 'setup.js') }
    elseif ($CheckGap) { & $node (Join-Path $PSScriptRoot 'gap-check.js') }
    else { exit 0 }
    exit $LASTEXITCODE
} catch {
    Write-Host $_.Exception.Message
    exit 1
}

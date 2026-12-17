[CmdletBinding()]
param(
    [ValidateRange(1024, 65535)]
    [int]$Port = 8000,
    [switch]$NoBrowser
)

$ErrorActionPreference = "Stop"
$BackendDir = Join-Path $PSScriptRoot "backend"
$FrontendDir = Join-Path $PSScriptRoot "frontend"
$VenvPython = Join-Path $BackendDir ".venv\Scripts\python.exe"
$StudioUrl = "http://127.0.0.1:$Port"
$LogDir = Join-Path $BackendDir "data\launcher\$Port"

function Test-EditorReady {
    try {
        $health = Invoke-RestMethod -Uri "$StudioUrl/api/health" -TimeoutSec 2
        return $health.ok -eq $true -and $health.app -eq "editor-studio" -and $health.studio_ui -eq $true
    } catch {
        return $false
    }
}

function Test-LocalListener {
    $client = [System.Net.Sockets.TcpClient]::new()
    try {
        $client.Connect("127.0.0.1", $Port)
        return $true
    } catch [System.Net.Sockets.SocketException] {
        return $false
    } finally {
        $client.Dispose()
    }
}

function Update-EditorBuild {
    $index = Get-Item -LiteralPath (Join-Path $FrontendDir "dist\index.html") -ErrorAction SilentlyContinue
    $sources = Get-ChildItem -LiteralPath @(
        (Join-Path $FrontendDir "index.html"),
        (Join-Path $FrontendDir "vite.config.ts"),
        (Join-Path $FrontendDir "tsconfig.json"),
        (Join-Path $FrontendDir "package.json"),
        (Join-Path $FrontendDir "package-lock.json"),
        (Join-Path $FrontendDir "src"),
        (Join-Path $FrontendDir "public")
    ) -File -Recurse -ErrorAction SilentlyContinue
    $vite = Join-Path $FrontendDir "node_modules\.bin\vite.cmd"
    if ($index -and (Test-Path -LiteralPath $vite -PathType Leaf)) {
        $newerFiles = $sources | Where-Object LastWriteTimeUtc -GT $index.LastWriteTimeUtc | Select-Object -First 1
        if (-not $newerFiles) { return }
    }

    $npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
    if (-not $npm) { throw "Node.js is required to build Editor. Install Node.js, then reopen Editor." }
    Push-Location -LiteralPath $FrontendDir
    try {
        if (-not (Test-Path -LiteralPath $vite -PathType Leaf)) {
            Write-Host "Installing Editor's frontend dependencies..."
            & $npm.Source ci
            if ($LASTEXITCODE -ne 0) { throw "Could not install Editor's frontend dependencies." }
        }
        Write-Host "Building the Editor interface..."
        & $npm.Source run build
        if ($LASTEXITCODE -ne 0) { throw "Could not build the Editor interface." }
    } finally {
        Pop-Location
    }
}

function Initialize-EditorBackend {
    if (Test-Path -LiteralPath (Join-Path $BackendDir ".venv\Lib\site-packages\uvicorn") -PathType Container) {
        if (Test-Path -LiteralPath $VenvPython -PathType Leaf) { return }
    }

    if (-not (Test-Path -LiteralPath $VenvPython -PathType Leaf)) {
        $python = Get-Command python.exe -ErrorAction SilentlyContinue
        if (-not $python) { throw "Python is required to set up Editor. Install Python, then reopen Editor." }
        Write-Host "Setting up Editor's Python environment..."
        & $python.Source -m venv (Join-Path $BackendDir ".venv")
        if ($LASTEXITCODE -ne 0) { throw "Could not create Editor's Python environment." }
    }

    Write-Host "Installing Editor's Python dependencies..."
    & $VenvPython -m pip install -r (Join-Path $BackendDir "requirements.txt")
    if ($LASTEXITCODE -ne 0) { throw "Could not install Editor's Python dependencies." }
}

$mutex = [System.Threading.Mutex]::new($false, "Local\EditorStudio-$Port")
$locked = $false
$server = $null

try {
    try {
        $locked = $mutex.WaitOne([TimeSpan]::FromSeconds(90))
    } catch [System.Threading.AbandonedMutexException] {
        $locked = $true
    }
    if (-not $locked) { throw "Editor is still starting in another window. Wait for it to open." }

    $running = Test-EditorReady
    if (-not $running -and (Test-LocalListener)) {
        throw "Port $Port is already in use. If the older Editor session is open, close it and double-click Open Editor again."
    }

    Update-EditorBuild
    if (-not $running) {
        Initialize-EditorBackend
        [void](New-Item -Path $LogDir -ItemType Directory -Force)
        $errorLog = Join-Path $LogDir "server-error.log"
        $server = Start-Process -FilePath $VenvPython `
            -ArgumentList @("-B", "-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", $Port) `
            -WorkingDirectory $BackendDir `
            -WindowStyle Hidden `
            -RedirectStandardOutput (Join-Path $LogDir "server.log") `
            -RedirectStandardError $errorLog `
            -PassThru

        $deadline = [DateTime]::UtcNow.AddSeconds(40)
        do {
            if ($server.HasExited) { throw "Editor stopped while starting. See $errorLog." }
            $running = Test-EditorReady
            if (-not $running) { Start-Sleep -Milliseconds 250 }
        } until ($running -or [DateTime]::UtcNow -ge $deadline)
        if (-not $running) { throw "Editor did not become ready. See $errorLog." }
    }

    Write-Host "Editor is ready at $StudioUrl"
    if (-not $NoBrowser) { Start-Process "$StudioUrl/" }
} catch {
    if ($server -and -not $running -and -not $server.HasExited) {
        Stop-Process -InputObject $server -ErrorAction SilentlyContinue
    }
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
} finally {
    if ($locked) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}

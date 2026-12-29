param(
  [string]$CliPath
)

$ErrorActionPreference = 'Stop'
$homeDir = Join-Path $env:LOCALAPPDATA 'FreeryIDE'
$config = $null
$fqbn = 'esp32:esp32:esp32'

function Invoke-Cli {
  param([string[]]$Arguments)
  $all = @($Arguments)
  if ($config) { $all += @('--config-file', $config) }
  $start = New-Object Diagnostics.ProcessStartInfo
  $start.FileName = $CliPath
  $start.Arguments = ($all | ForEach-Object { '"' + ([string]$_).Replace('"', '\"') + '"' }) -join ' '
  $start.UseShellExecute = $false
  $start.CreateNoWindow = $true
  $start.RedirectStandardOutput = $true
  $start.RedirectStandardError = $true
  $process = [Diagnostics.Process]::Start($start)
  try {
    $stdout = $process.StandardOutput.ReadToEndAsync()
    $stderr = $process.StandardError.ReadToEndAsync()
    $process.WaitForExit()
    $output = $stdout.Result
    $errors = $stderr.Result
    if ($process.ExitCode -ne 0) { throw ($output + $errors) }
  } finally {
    $process.Dispose()
  }
  return $output
}

if (-not $CliPath) {
  New-Item -ItemType Directory -Path $homeDir -Force | Out-Null
  $CliPath = Join-Path $homeDir 'arduino-cli.exe'
  if (-not (Test-Path -LiteralPath $CliPath)) {
    $zip = Join-Path $homeDir 'arduino-cli.zip'
    Write-Host 'Downloading Arduino CLI...'
    Invoke-WebRequest -UseBasicParsing -Uri 'https://downloads.arduino.cc/arduino-cli/arduino-cli_latest_Windows_64bit.zip' -OutFile $zip
    Expand-Archive -LiteralPath $zip -DestinationPath $homeDir -Force
    Remove-Item -LiteralPath $zip
  }
  $config = Join-Path $homeDir 'arduino-cli.yaml'
  if (-not (Test-Path -LiteralPath $config)) {
    $data = (Join-Path $homeDir 'data') | ConvertTo-Json -Compress
    $downloads = (Join-Path $homeDir 'downloads') | ConvertTo-Json -Compress
    $user = (Join-Path $homeDir 'sketchbook') | ConvertTo-Json -Compress
    $yaml = "directories:`n  data: $data`n  downloads: $downloads`n  user: $user`nboard_manager:`n  additional_urls:`n    - https://espressif.github.io/arduino-esp32/package_esp32_index.json`n"
    [IO.File]::WriteAllText($config, $yaml, (New-Object Text.UTF8Encoding($false)))
  }
  $ready = Join-Path $homeDir 'setup-complete'
  if (-not (Test-Path -LiteralPath $ready)) {
    Write-Host 'Installing ESP32 tools and sketch libraries. This may take several minutes.'
    Invoke-Cli @('core', 'update-index') | Write-Host
    Invoke-Cli @('core', 'install', 'esp32:esp32@3.3.12') | Write-Host
    Invoke-Cli @('lib', 'update-index') | Write-Host
    Invoke-Cli @('lib', 'install', 'LoRa@0.8.0', 'TinyGPSPlus@1.0.3') | Write-Host
    [IO.File]::WriteAllText($ready, '1')
  }
}
if (-not (Test-Path -LiteralPath $CliPath)) { throw 'Arduino CLI was not found.' }

function Get-SerialPorts {
  $result = (Invoke-Cli @('board', 'list', '--format', 'json')) | ConvertFrom-Json
  return @($result.detected_ports | Where-Object { $_.port.protocol -eq 'serial' } | ForEach-Object {
    @{ address = [string]$_.port.address; label = [string]$_.port.label }
  })
}

function Send-Json {
  param($Response, [int]$Status, $Body)
  $bytes = [Text.Encoding]::UTF8.GetBytes(($Body | ConvertTo-Json -Depth 8 -Compress))
  $Response.StatusCode = $Status
  $Response.ContentType = 'application/json; charset=utf-8'
  $Response.ContentLength64 = $bytes.Length
  $Response.OutputStream.Write($bytes, 0, $bytes.Length)
}

$origins = @('https://freery-admin1.vercel.app', 'http://localhost:3001', 'http://127.0.0.1:3001')
$listener = New-Object Net.HttpListener
$listener.Prefixes.Add('http://127.0.0.1:18765/')
$listener.Start()
Write-Host 'Freery IDE companion is running. Keep this window open while using the IDE.'
try {
  while ($listener.IsListening) {
    $context = $listener.GetContext()
    $request = $context.Request
    $response = $context.Response
    try {
      $origin = $request.Headers['Origin']
      if ($origins -notcontains $origin) {
        Send-Json $response 403 @{ error = 'This page is not an allowed Freery origin.' }
        continue
      }
      $response.Headers['Access-Control-Allow-Origin'] = $origin
      $response.Headers['Vary'] = 'Origin'
      $response.Headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS'
      $response.Headers['Access-Control-Allow-Headers'] = 'Content-Type'
      $response.Headers['Access-Control-Allow-Private-Network'] = 'true'
      if ($request.HttpMethod -eq 'OPTIONS') { $response.StatusCode = 204; continue }
      if ($request.HttpMethod -eq 'GET' -and $request.Url.AbsolutePath -eq '/ports') {
        Send-Json $response 200 @{ ports = @(Get-SerialPorts); board = $fqbn }
        continue
      }
      $action = $request.Url.AbsolutePath
      if ($request.HttpMethod -ne 'POST' -or $action -notin @('/compile', '/upload')) {
        Send-Json $response 404 @{ error = 'Unknown operation.' }
        continue
      }
      if ($request.ContentLength64 -lt 1 -or $request.ContentLength64 -gt 2097152) { throw 'Invalid request size.' }
      $reader = New-Object IO.StreamReader($request.InputStream, [Text.Encoding]::UTF8)
      $body = $reader.ReadToEnd() | ConvertFrom-Json
      $files = @($body.files)
      if ($files.Count -lt 1 -or $files.Count -gt 32) { throw 'Provide between 1 and 32 source files.' }
      $primary = [string]$body.primary
      if ($primary -notmatch '^[A-Za-z][A-Za-z0-9_]*\.ino$') { throw 'Select a primary .ino file with a valid sketch name.' }
      $names = @{}
      foreach ($file in $files) {
        $name = [string]$file.name
        if ($name -notmatch '^[A-Za-z][A-Za-z0-9_.-]*\.(ino|h|hpp|cpp|c)$' -or $names.ContainsKey($name)) { throw 'Invalid or duplicate source file name.' }
        $names[$name] = $true
      }
      if (-not $names.ContainsKey($primary)) { throw 'The primary sketch was not included.' }
      $port = [string]$body.port
      if ($action -eq '/upload') {
        $available = @(Get-SerialPorts | ForEach-Object { $_.address })
        if ($port -notmatch '^COM[0-9]+$' -or $available -notcontains $port) { throw 'The selected COM port is no longer available.' }
      }
      $work = Join-Path ([IO.Path]::GetTempPath()) ('freery-ide-' + [Guid]::NewGuid().ToString('N'))
      try {
        $sketch = Join-Path $work ([IO.Path]::GetFileNameWithoutExtension($primary))
        $build = Join-Path $work 'build'
        New-Item -ItemType Directory -Path $sketch, $build -Force | Out-Null
        foreach ($file in $files) {
          [IO.File]::WriteAllText((Join-Path $sketch ([string]$file.name)), [string]$file.text, (New-Object Text.UTF8Encoding($false)))
        }
        $log = Invoke-Cli @('compile', '--fqbn', $fqbn, '--output-dir', $build, $sketch)
        if ($action -eq '/upload') {
          $log += Invoke-Cli @('upload', '--fqbn', $fqbn, '--port', $port, '--input-dir', $build, $sketch)
        }
        Send-Json $response 200 @{ log = $log }
      } finally {
        if ((Test-Path -LiteralPath $work) -and (Split-Path -Leaf $work) -match '^freery-ide-[0-9a-f]{32}$') {
          Remove-Item -LiteralPath $work -Recurse -Force
        }
      }
    } catch {
      Send-Json $response 400 @{ error = $_.Exception.Message }
    } finally {
      $response.Close()
    }
  }
} finally {
  $listener.Close()
}

# Installs the hematype command on Windows, in PowerShell:
#   irm https://coordinate-cat.github.io/hematype/install.ps1 | iex
# It downloads the newest release, checks its SHA-256, puts one file in %LOCALAPPDATA%\Programs\hematype,
# or in $env:HEMATYPE_DIR, and adds that folder to your PATH. It needs no administrator rights.
& {
    $ErrorActionPreference = 'Stop'
    $ProgressPreference = 'SilentlyContinue'
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    if (-not [Environment]::Is64BitOperatingSystem) { throw 'hematype needs 64-bit Windows.' }

    $dir = if ($env:HEMATYPE_DIR) { $env:HEMATYPE_DIR } else { Join-Path $env:LOCALAPPDATA 'Programs\hematype' }
    $base = 'https://github.com/Coordinate-Cat/hematype/releases/latest/download'
    $file = 'hematype-windows-x86_64.exe'
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ([Guid]::NewGuid())
    New-Item -ItemType Directory $tmp | Out-Null
    try {
        Invoke-WebRequest -UseBasicParsing "$base/$file" -OutFile "$tmp\$file"
        Invoke-WebRequest -UseBasicParsing "$base/SHA256SUMS" -OutFile "$tmp\SHA256SUMS"
        $want = (Select-String -Path "$tmp\SHA256SUMS" -Pattern "^(\w{64})  $([regex]::Escape($file))$").Matches[0].Groups[1].Value
        # Get-FileHash is missing when Windows PowerShell was started from a shell that PowerShell 7 started.
        $got = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([IO.File]::ReadAllBytes("$tmp\$file"))) -replace '-'
        if ($got -ne $want) { throw 'The download is damaged. Nothing was installed.' }
        New-Item -ItemType Directory -Force $dir | Out-Null
        Move-Item -Force "$tmp\$file" (Join-Path $dir 'hematype.exe')
    } finally { Remove-Item -Recurse -Force $tmp }
    Write-Host "Installed $dir\hematype.exe"

    # Read and written as it is stored, so that entries such as %USERPROFILE%\bin stay as they are.
    $key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
    $path = [string]$key.GetValue('Path', '', 'DoNotExpandEnvironmentNames')
    if (($path -split ';') -notcontains $dir) {
        $key.SetValue('Path', (@($path.TrimEnd(';'), $dir) | Where-Object { $_ }) -join ';', 'ExpandString')
        # Tells Windows that the variables changed, so that new windows see it.
        [Environment]::SetEnvironmentVariable('HEMATYPE_INSTALL', $null, 'User')
        Write-Host 'Added it to your PATH. Programs that are already open, such as Claude Code, see it after a restart.'
    }
    $key.Close()
    if (($env:Path -split ';') -notcontains $dir) { $env:Path += ";$dir" }
    Write-Host 'Try: hematype'
}

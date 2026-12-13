param(
    [string]$JavaHome = $env:JAVA_HOME,
    [string]$SdkRoot = $env:ANDROID_SDK_ROOT,
    [string]$Toolchain = (Join-Path $env:TEMP 'bill-android-toolchain')
)

$ErrorActionPreference = 'Stop'
$project = (Resolve-Path (Join-Path $PSScriptRoot '..')).ProviderPath
$android = $PSScriptRoot
if (-not $JavaHome) {
    $JavaHome = (Get-ChildItem -LiteralPath (Join-Path $Toolchain 'jdk-17') -Directory |
        Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'bin/javac.exe') } |
        Select-Object -First 1).FullName
}
if (-not $SdkRoot) { $SdkRoot = $env:ANDROID_HOME }
if ($SdkRoot) {
    $platform = Join-Path $SdkRoot 'platforms/android-35/android.jar'
    $tools = Join-Path $SdkRoot 'build-tools/35.0.0'
} else {
    $platform = Join-Path $Toolchain 'android-35/android-35/android.jar'
    $tools = Join-Path $Toolchain 'build-tools-35/android-15'
}
if (-not $JavaHome -or -not (Test-Path -LiteralPath $platform) -or
    -not (Test-Path -LiteralPath (Join-Path $tools 'aapt2.exe'))) {
    throw 'Provide JDK 17 and Android SDK platform 35 / build tools 35.0.0.'
}

function Invoke-BuildTool {
    param([string]$Program, [string[]]$ToolArguments)
    & $Program @ToolArguments
    if ($LASTEXITCODE -ne 0) {
        throw "$Program exited with code $LASTEXITCODE."
    }
}

function Write-OfflinePage {
    param([string]$Source, [string]$Destination)
    $utf8 = [Text.UTF8Encoding]::new($false)
    $markup = [IO.File]::ReadAllText((Join-Path $Source 'index.html'), $utf8)
    $markup = $markup.Replace("`r`n", "`n")
    $links = [regex]::Matches($markup, '<link rel="stylesheet" href="([a-z0-9.-]+)">')
    $icon = [regex]::Matches($markup, '<link rel="icon" type="image/png" sizes="32x32" href="(assets/[a-z0-9-]+\.png)">')
    $opening = [regex]::Matches($markup, '(?s)<script id="bill-opening-bootstrap">(.*?)</script>')
    $earlyTheme = [regex]::Matches($markup, '<script src="(ledger-theme\.js)"></script>')
    $scripts = [regex]::Matches($markup, '<script src="((?:vendor/)?[a-z0-9.-]+\.js)" defer></script>')
    if ($links.Count -ne 1 -or $icon.Count -ne 1 -or $opening.Count -ne 1 -or $earlyTheme.Count -ne 1 -or $scripts.Count -eq 0 -or -not $markup.Contains('</body>')) {
        throw 'Offline page entry points were not found.'
    }
    $style = [IO.File]::ReadAllText((Join-Path $Source $links[0].Groups[1].Value), $utf8)
    if ($style -match '(?i)</style|@import|url\(') { throw 'An offline stylesheet requires an external resource.' }
    $markup = $markup.Replace($links[0].Value, "<style>$style</style>")
    $iconPath = $icon[0].Groups[1].Value
    $iconData = [Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $Source $iconPath)))
    $markup = $markup.Replace($icon[0].Value, $icon[0].Value.Replace($iconPath, "data:image/png;base64,$iconData"))
    $hashes = [Collections.Generic.List[string]]::new()
    $sha = [Security.Cryptography.SHA256]::Create()
    $openingHash = [Convert]::ToBase64String($sha.ComputeHash($utf8.GetBytes($opening[0].Groups[1].Value)))
    $hashes.Add("'sha256-$openingHash'")
    $markup = $markup.Replace($opening[0].Value, '<!-- Bill opening bootstrap -->')
    $inline = [Text.StringBuilder]::new()
    foreach ($script in @($earlyTheme[0]) + @($scripts)) {
        $file = $script.Groups[1].Value
        $code = [IO.File]::ReadAllText((Join-Path $Source $file), $utf8).Replace("`r`n", "`n").Replace("`r", "`n")
        if ($code -match '(?i)</script|<!--') { throw "Inline-unsafe script content in $file." }
        $code = [regex]::Replace($code, '(?m)^\s*//[#@] sourceMappingURL=[^\n]*$', '')
        $hash = [Convert]::ToBase64String($sha.ComputeHash($utf8.GetBytes($code)))
        $hashes.Add("'sha256-$hash'")
        if ($script -eq $earlyTheme[0]) {
            $markup = $markup.Replace($script.Value, '<!-- Bill theme bootstrap -->')
            $themeCode = "<script>$code</script>"
        } else {
            [void]$inline.AppendLine("<script>$code</script>")
            $markup = $markup.Replace($script.Value, '')
        }
    }
    if ($markup -match '(?i)<script\b|srcset=|\bsrc=|rel="stylesheet"') {
        throw 'Unexpected resource reference in Android entry page.'
    }
    $sha.Dispose()
    $policy = "default-src 'none'; script-src $($hashes -join ' '); style-src 'unsafe-inline'; img-src data: blob:; base-uri 'none'; form-action 'none'"
    $meta = '<meta http-equiv="Content-Security-Policy" content="' + $policy + '">'
    $markup = $markup.Replace('<meta charset="utf-8">', '<meta charset="utf-8">' + $meta)
    $markup = $markup.Replace('<!-- Bill opening bootstrap -->', $opening[0].Value)
    $markup = $markup.Replace('<!-- Bill theme bootstrap -->', $themeCode)
    $markup = $markup.Replace('</body>', $inline.ToString() + '</body>')
    [IO.File]::WriteAllText($Destination, $markup, $utf8)
}

$java = Join-Path $JavaHome 'bin/java.exe'
$javac = Join-Path $JavaHome 'bin/javac.exe'
$jar = Join-Path $JavaHome 'bin/jar.exe'
$keytool = Join-Path $JavaHome 'bin/keytool.exe'
$aapt = Join-Path $tools 'aapt2.exe'
$zipalign = Join-Path $tools 'zipalign.exe'
$signer = Join-Path $tools 'lib/apksigner.jar'
$d8 = Join-Path $tools 'lib/d8.jar'
$builds = Join-Path $android '.build'
New-Item -ItemType Directory -Force -Path $builds | Out-Null
$workName = [Guid]::NewGuid().ToString('N')
$work = Join-Path $builds $workName
$relativeWork = Join-Path '.build' $workName
$assets = Join-Path $work 'assets'
$classes = Join-Path $work 'classes'
$dex = Join-Path $work 'dex'
if ((Get-Item -LiteralPath $android).Attributes -band [IO.FileAttributes]::ReparsePoint -or
    (Get-Item -LiteralPath $builds).Attributes -band [IO.FileAttributes]::ReparsePoint) {
    throw 'Build directories must be inside the project.'
}
New-Item -ItemType Directory -Path $assets,$classes,$dex | Out-Null
Push-Location -LiteralPath $android
try {
    Write-OfflinePage $project (Join-Path $assets 'index.html')
    foreach ($notice in @('CHART-LICENSE.txt','LUNAR-LICENSE.txt','LUCIDE-LICENSE.txt')) {
        Copy-Item -LiteralPath (Join-Path $project "vendor/$notice") -Destination $assets
    }
    Copy-Item -LiteralPath $platform -Destination (Join-Path $work 'android.jar')

    $manifest = Join-Path $android 'AndroidManifest.xml'
    $platformJar = Join-Path $relativeWork 'android.jar'
    $resources = Join-Path $relativeWork 'resources.zip'
    $unsigned = Join-Path $relativeWork 'unsigned.apk'
    $aligned = Join-Path $relativeWork 'aligned.apk'
    $signed = Join-Path $relativeWork 'signed.apk'
    $classJar = Join-Path $relativeWork 'classes.jar'
    $source = 'src/app/bill/ledger/MainActivity.java'
    $relativeClasses = Join-Path $relativeWork 'classes'
    $relativeDex = Join-Path $relativeWork 'dex'

    # The Windows build tools accept ASCII relative paths even when the project path contains Chinese characters.
    Invoke-BuildTool $aapt @('compile','--dir','res','-o',$resources)
    Invoke-BuildTool $aapt @('link','-I',$platformJar,'--manifest','AndroidManifest.xml','-A',(Join-Path $relativeWork 'assets'),'-o',$unsigned,$resources)
    Invoke-BuildTool $javac @('--release','8','-encoding','UTF-8','-classpath',$platformJar,'-d',$relativeClasses,$source)
    Invoke-BuildTool $jar @('--create','--file',$classJar,'-C',$relativeClasses,'.')
    Invoke-BuildTool $java @('-cp',$d8,'com.android.tools.r8.D8','--min-api','26','--lib',$platformJar,'--output',$relativeDex,$classJar)
    Invoke-BuildTool $jar @('--update','--file',$unsigned,'-C',$relativeDex,'classes.dex')
    Invoke-BuildTool $zipalign @('-f','4',$unsigned,$aligned)

    $signing = '.signing'
    New-Item -ItemType Directory -Force -Path $signing | Out-Null
    $key = Join-Path $signing 'bill.p12'
    $passFile = Join-Path $signing 'password.txt'
    if (-not (Test-Path -LiteralPath $passFile)) {
        if (Test-Path -LiteralPath $key) { throw 'Restore the password for the existing signing key.' }
        $bytes = New-Object byte[] 24
        $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
        try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
        Set-Content -LiteralPath $passFile -Value ([Convert]::ToBase64String($bytes)) -Encoding ascii -NoNewline
    }
    if (-not (Test-Path -LiteralPath $key)) {
        Invoke-BuildTool $keytool @('-genkeypair','-alias','bill','-keyalg','RSA','-keysize','3072',
            '-validity','12000','-dname','CN=Bill Android','-storetype','PKCS12','-keystore',$key,
            '-storepass:file',$passFile,'-keypass:file',$passFile)
    }
    Invoke-BuildTool $java @('-jar',$signer,'sign','--ks',$key,'--ks-key-alias','bill',
        '--ks-pass',"file:$passFile",'--v4-signing-enabled','false','--out',$signed,$aligned)
    Invoke-BuildTool $java @('-jar',$signer,'verify','--verbose','--print-certs',$signed)
    Invoke-BuildTool $zipalign @('-c','4',$signed)

    [xml]$metadata = Get-Content -LiteralPath $manifest -Raw
    $version = $metadata.DocumentElement.GetAttribute('versionName','http://schemas.android.com/apk/res/android')
    $dist = Join-Path $project 'dist'
    New-Item -ItemType Directory -Force -Path $dist | Out-Null
    $apk = Join-Path $dist "Bill-$version.apk"
    Copy-Item -LiteralPath $signed -Destination $apk -Force
    Get-FileHash -LiteralPath $apk -Algorithm SHA256
} finally {
    Pop-Location
    $staging = Get-Item -LiteralPath $work -ErrorAction SilentlyContinue
    if ($staging -and $staging.FullName -eq (Join-Path $builds $workName) -and
        -not ($staging.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        Remove-Item -LiteralPath $staging.FullName -Recurse -Force
    }
}

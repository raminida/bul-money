$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$bin = Join-Path $env:JAVA_HOME 'bin'
$tools = $env:BUL_BUILD_TOOLS
$platform = $env:BUL_ANDROID_JAR
$signer = $env:BUL_KEYSTORE
if (!$tools -or !$platform -or !$signer -or !$env:BUL_PASSWORD) {throw "Check build environment"}
function Invoke-BuildStep($ExePath, $StepArgs) {
    & $ExePath @StepArgs
    if ($LASTEXITCODE -ne 0) { throw "Build step failed: $ExePath" }
}
$out = Join-Path $root 'release'
New-Item -ItemType Directory -Force -Path $out | Out-Null
foreach ($name in 'app','capture') {
    $src=Join-Path $root "android/$name"
    $work=Join-Path $env:TEMP ("bulbuild-"+[guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path "$work/classes","$work/dex","$work/assets" -Force | Out-Null
    $apk=Join-Path $out "bul-money-$name.apk"
    $files=@(Get-ChildItem -LiteralPath $src -Filter '*.java' | ForEach-Object {$_.FullName})
    Invoke-BuildStep "$bin/javac.exe" (@('-encoding','UTF-8','--release','8','-classpath',$platform,'-d',"$work/classes")+$files)
    Invoke-BuildStep "$bin/jar.exe" @('cf',"$work/classes.jar",'-C',"$work/classes",'.')
    Invoke-BuildStep "$bin/java.exe" @('-cp',"$tools/lib/d8.jar",'com.android.tools.r8.D8','--release','--min-api','28','--lib',$platform,'--output',"$work/dex","$work/classes.jar")
    if ($name -eq 'app') { foreach ($file in 'app.js','index.html','mark.svg','style.css'){Copy-Item -LiteralPath "$root/docs/$file" -Destination "$work/assets"} }
    Copy-Item -LiteralPath "$src/res" -Destination "$work/res" -Recurse
    Copy-Item -LiteralPath "$src/AndroidManifest.xml" -Destination "$work/AndroidManifest.xml"
    Invoke-BuildStep "$tools/aapt2.exe" @('compile','--dir',"$work/res",'-o',"$work/res.zip")
    Invoke-BuildStep "$tools/aapt2.exe" @('link','-o',"$work/base.apk",'-I',$platform,'--manifest',"$work/AndroidManifest.xml",'-A',"$work/assets","$work/res.zip")
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip=[System.IO.Compression.ZipFile]::Open("$work/base.apk",'Update')
    try{[System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,"$work/dex/classes.dex",'classes.dex')|Out-Null}finally{$zip.Dispose()}
    Invoke-BuildStep "$tools/zipalign.exe" @('-f','4',"$work/base.apk","$work/aligned.apk")
    Invoke-BuildStep "$bin/java.exe" @('-jar',"$tools/lib/apksigner.jar",'sign','--ks',$signer,'--ks-pass','env:BUL_PASSWORD','--ks-key-alias','bulmoney','--out',$apk,"$work/aligned.apk")
    Invoke-BuildStep "$bin/java.exe" @('-jar',"$tools/lib/apksigner.jar",'verify','--verbose',$apk)
    Copy-Item -LiteralPath $apk -Destination "$work/test.apk"
    Invoke-BuildStep "$tools/aapt.exe" @('dump','permissions',"$work/test.apk")
}

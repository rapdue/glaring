# Builds android/build/glaring.apk with the Android SDK's own tools (no Gradle). Needs a JDK
# (JAVA_HOME) and an SDK with build-tools and a platform (-Sdk or ANDROID_HOME).
# The APK is signed with the debug key of this user (~/.android/debug.keystore): updates install
# over it only when built with the same key.
param([string]$Sdk = $(if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { 'C:\work\android\Sdk' }))
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$root = $PSScriptRoot
$out = Join-Path $root 'build'
$tools = (Get-ChildItem "$Sdk\build-tools" -Directory | Sort-Object { [version]$_.Name } | Select-Object -Last 1).FullName
$jar = "$Sdk\platforms\android-36\android.jar"
$java = "$env:JAVA_HOME\bin"
$version = (Get-Content "$root\..\package.json" -Raw | ConvertFrom-Json).version
$parts = $version.Split('.') | ForEach-Object { [int]$_ }
$code = $parts[0] * 10000 + $parts[1] * 100 + $parts[2]

if (Test-Path $out) { Remove-Item $out -Recurse -Force }
New-Item -ItemType Directory -Force "$out\res\drawable-nodpi", "$out\classes", "$out\dex" | Out-Null
Copy-Item "$root\..\electron\icon.png" "$out\res\drawable-nodpi\icon.png"

& "$tools\aapt2.exe" compile --dir "$out\res" -o "$out\res.zip"
& "$tools\aapt2.exe" link -I $jar --manifest "$root\AndroidManifest.xml" --min-sdk-version 26 --target-sdk-version 36 `
    --version-code $code --version-name $version -o "$out\unaligned.apk" "$out\res.zip"
& "$java\javac.exe" -encoding UTF-8 --release 11 -classpath $jar -d "$out\classes" (Get-ChildItem "$root\src" -Recurse -Filter *.java).FullName
$classes = (Get-ChildItem "$out\classes" -Recurse -Filter *.class).FullName
& "$java\java.exe" -cp "$tools\lib\d8.jar" com.android.tools.r8.D8 --release --min-api 26 --lib $jar --output "$out\dex" $classes
& "$java\jar.exe" uf "$out\unaligned.apk" -C "$out\dex" classes.dex
& "$tools\zipalign.exe" -f 4 "$out\unaligned.apk" "$out\aligned.apk"

$key = Join-Path $HOME '.android\debug.keystore'
if (!(Test-Path $key)) {
    New-Item -ItemType Directory -Force (Split-Path $key) | Out-Null
    & "$java\keytool.exe" -genkeypair -keystore $key -storepass android -keypass android -alias androiddebugkey `
        -keyalg RSA -keysize 2048 -validity 10000 -dname 'CN=Android Debug,O=Android,C=US'
}
& "$java\java.exe" -jar "$tools\lib\apksigner.jar" sign --ks $key --ks-pass pass:android --ks-key-alias androiddebugkey --key-pass pass:android --out "$out\glaring.apk" "$out\aligned.apk"
& "$java\java.exe" -jar "$tools\lib\apksigner.jar" verify "$out\glaring.apk"
Remove-Item "$out\unaligned.apk", "$out\aligned.apk"
"Built $out\glaring.apk ($version)"

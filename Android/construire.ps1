# Construit My Studio pour Android : APK à installer (et AAB pour Google Play).
# Utilisation : double-clic sur « Construire l'APK.cmd », ou dans PowerShell :  .\construire.ps1
# L'appli Android ouvre https://dongreengo.github.io/my-studio/ : une nouvelle version publiée sur GitHub
# arrive toute seule dans l'appli. Il ne faut reconstruire l'APK que si ce dossier Android change.
$ErrorActionPreference = 'Stop'
$ici     = Split-Path -Parent $MyInvocation.MyCommand.Path
$outils  = 'C:\Users\kriss\android-outils'
$studio  = Split-Path -Parent $ici
$projets = Split-Path -Parent $studio
$myfavs  = (Get-ChildItem $projets -Directory | Where-Object { $_.Name -like 'Myfav*' } | Select-Object -First 1).FullName

# 1) Icônes Android (toutes les tailles) à partir des icônes de l'appli
Add-Type -AssemblyName System.Drawing
function Save-Icon($source, $taille, $chemin) {
    $src = [System.Drawing.Image]::FromFile($source)
    New-Item -ItemType Directory -Force (Split-Path $chemin) | Out-Null
    $bmp = New-Object System.Drawing.Bitmap $taille, $taille
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.InterpolationMode = 'HighQualityBicubic'; $g.SmoothingMode = 'HighQuality'; $g.PixelOffsetMode = 'HighQuality'
    $g.DrawImage($src, 0, 0, $taille, $taille)
    $g.Dispose(); $bmp.Save($chemin, [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose(); $src.Dispose()
}
$icone   = Join-Path $studio 'icones\icon-512.png'
$iconeBg = Join-Path $studio 'icones\icon-maskable-512.png'    # pleine page : pour les icônes « adaptatives »
$res = Join-Path $ici 'app\src\main\res'
@{ 'mdpi' = 1; 'hdpi' = 1.5; 'xhdpi' = 2; 'xxhdpi' = 3; 'xxxhdpi' = 4 }.GetEnumerator() | ForEach-Object {
    Save-Icon $icone   ([int](48 * $_.Value))  (Join-Path $res "mipmap-$($_.Key)\ic_launcher.png")
    Save-Icon $iconeBg ([int](108 * $_.Value)) (Join-Path $res "mipmap-$($_.Key)\ic_launcher_fond.png")
}

# 2) Signature : la même clé que Myfav's (préparée par le construire.ps1 de Myfav's)
$sigProps = Join-Path $myfavs 'Android - signature.properties'
if (-not (Test-Path $sigProps)) { throw "Signature introuvable : lance d'abord une fois le construire.ps1 de Myfav's." }
Copy-Item $sigProps (Join-Path $ici 'signature.properties') -Force

# 3) Construction
"sdk.dir=$($outils.Replace('\','/'))/sdk" | Set-Content -Encoding ASCII (Join-Path $ici 'local.properties')
$env:JAVA_HOME = Join-Path $outils 'jdk'
$env:ANDROID_HOME = Join-Path $outils 'sdk'
Push-Location $ici
try {
    $ErrorActionPreference = 'Continue'      # les simples remarques de Java ne sont pas des erreurs
    & (Join-Path $outils 'gradle-8.14.3\bin\gradle.bat') --no-daemon --console=plain -q assembleRelease bundleRelease 2>&1 |
        Where-Object { "$_" -notmatch 'deprecated API|Recompile with -Xlint' } | ForEach-Object { "$_" }
    $ErrorActionPreference = 'Stop'
    if ($LASTEXITCODE -ne 0) { throw "La construction a échoué (code $LASTEXITCODE)." }
} finally {
    Pop-Location
    Remove-Item (Join-Path $ici 'signature.properties') -Force -ErrorAction SilentlyContinue
}

# 4) Résultat rangé dans un dossier clair
$sortie = Join-Path $studio 'Android - fichiers prêts'
New-Item -ItemType Directory -Force $sortie | Out-Null
$v = ([regex]::Match((Get-Content (Join-Path $ici 'app\build.gradle') -Raw), '(?m)^\s*versionCode\s+(\d+)')).Groups[1].Value
Copy-Item (Join-Path $ici 'app\build\outputs\apk\release\app-release.apk') (Join-Path $sortie "MyStudio-v$v-a-installer.apk") -Force
Copy-Item (Join-Path $ici 'app\build\outputs\bundle\release\app-release.aab') (Join-Path $sortie "MyStudio-v$v-pour-Google-Play.aab") -Force
Write-Host "Terminé : $sortie"

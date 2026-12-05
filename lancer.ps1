# Lance My Studio sur ce PC : petit serveur local + ouverture dans le navigateur.
# Utilisation : clic droit sur ce fichier > « Exécuter avec PowerShell ». Ferme la fenêtre bleue pour arrêter.
param([int]$Port = 8770)
$Racine = Split-Path -Parent $MyInvocation.MyCommand.Path
$types = @{
  '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.mjs' = 'text/javascript; charset=utf-8'
  '.css' = 'text/css; charset=utf-8'; '.json' = 'application/json'; '.webmanifest' = 'application/manifest+json'
  '.png' = 'image/png'; '.jpg' = 'image/jpeg'; '.webp' = 'image/webp'; '.svg' = 'image/svg+xml'
  '.woff2' = 'font/woff2'; '.wasm' = 'application/wasm'; '.onnx' = 'application/octet-stream'
}
$l = New-Object System.Net.HttpListener
$l.Prefixes.Add("http://localhost:$Port/")
try { $l.Start() } catch {
  # Déjà lancé (port occupé) : on ouvre simplement l'appli.
  Start-Process "http://localhost:$Port/"; exit
}
Write-Host "My Studio tourne sur http://localhost:$Port/  (ferme cette fenêtre pour l'arrêter)"
Start-Process "http://localhost:$Port/"
$racineComplete = [IO.Path]::GetFullPath($Racine)
while ($l.IsListening) {
  $c = $l.GetContext()
  try {
    $p = [Uri]::UnescapeDataString($c.Request.Url.AbsolutePath.TrimStart('/'))
    if ($p -eq '') { $p = 'index.html' }
    $f = [IO.Path]::GetFullPath((Join-Path $Racine $p))
    if ($f.StartsWith($racineComplete) -and (Test-Path $f -PathType Leaf)) {
      $b = [IO.File]::ReadAllBytes($f)
      $ext = [IO.Path]::GetExtension($f).ToLower()
      $c.Response.ContentType = if ($types.ContainsKey($ext)) { $types[$ext] } else { 'application/octet-stream' }
      $c.Response.Headers.Add('Cache-Control', 'no-cache')
      $c.Response.OutputStream.Write($b, 0, $b.Length)
    } else { $c.Response.StatusCode = 404 }
  } catch {} finally { $c.Response.Close() }
}

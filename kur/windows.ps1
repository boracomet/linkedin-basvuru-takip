# Başvuru İstatistik: Windows kurulumu ve güncellemesi.
# Dosyaları GitHub'dan indirir, kullanıcı klasörüne açar ve Chrome'u açar.
# Yönetici izni istemez, sistem ayarlarına dokunmaz.
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

  $url = if ($env:BASVURU_ZIP_URL) { $env:BASVURU_ZIP_URL } else { 'https://github.com/boracomet/linkedin-basvuru-takip/archive/refs/heads/main.zip' }
  $hedef = if ($env:BASVURU_HEDEF) { $env:BASVURU_HEDEF } else { Join-Path $HOME 'Basvuru-Istatistik' }
  $tmp = Join-Path ([IO.Path]::GetTempPath()) ('basvuru-' + [guid]::NewGuid().ToString('N'))

  function Test-Eklenti($klasor) {
    $m = Join-Path $klasor 'manifest.json'
    if (-not (Test-Path -LiteralPath $m)) { return $false }
    return ([IO.File]::ReadAllText($m) -match '"name":\s*"Ba.vuru istatistik"')
  }

  try {
    if ((Test-Path -LiteralPath $hedef) -and -not (Test-Eklenti $hedef)) {
      Write-Host "Durdum: $hedef klasörü var ama bu eklentiye ait görünmüyor. Klasörün adını değiştirip yeniden dene."
      return
    }
    New-Item -ItemType Directory -Path $tmp | Out-Null
    Write-Host 'İndiriliyor…'
    $zip = Join-Path $tmp 'eklenti.zip'
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $zip
    Expand-Archive -LiteralPath $zip -DestinationPath (Join-Path $tmp 'ac')
    $kaynak = Get-ChildItem -LiteralPath (Join-Path $tmp 'ac') -Recurse -Depth 2 -Filter manifest.json | Select-Object -First 1 | ForEach-Object { $_.DirectoryName }
    if (-not $kaynak -or -not (Test-Eklenti $kaynak)) {
      Write-Host 'Durdum: indirilen dosyada eklenti bulunamadı.'
      return
    }

    # Aynı klasörde kalması önemli: Chrome kayıtlı sonuçları klasörün yoluna göre tanır.
    if (Test-Path -LiteralPath $hedef) { Get-ChildItem -LiteralPath $hedef -Force | Remove-Item -Recurse -Force }
    else { New-Item -ItemType Directory -Path $hedef | Out-Null }
    Get-ChildItem -LiteralPath $kaynak -Force | Copy-Item -Destination $hedef -Recurse -Force
    $surum = (Get-Content -LiteralPath (Join-Path $hedef 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
    Write-Host "Hazır: $hedef (sürüm $surum)"

    if (-not $env:BASVURU_SESSIZ) {
      try { Set-Clipboard -Value 'chrome://extensions' } catch {}
      try { Start-Process chrome } catch { Write-Host 'Google Chrome bulunamadı. Önce Chrome''u kur.' }
      try { Start-Process explorer.exe $hedef } catch {}
    }
    Write-Host @"

Son adım sende (Chrome bunu dışarıdan yapmaya izin vermiyor):
  1. Chrome'un adres çubuğuna yapıştır ve Enter'a bas: chrome://extensions  (adres panoda)
  2. Sağ üstten "Geliştirici modu"nu aç.
  3. "Paketlenmemiş öğe yükle"ye bas ve şu klasörü seç:
     $hedef

Daha önce kurduysan yalnızca eklentinin yenile düğmesine bas, sonra LinkedIn sekmesini yenile.
"@
  }
  finally {
    if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Recurse -Force }
  }
}

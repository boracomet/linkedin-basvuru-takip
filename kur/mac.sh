#!/bin/bash
# Başvuru İstatistik: Mac kurulumu ve güncellemesi.
# Dosyaları GitHub'dan indirir, ev klasörüne açar ve Chrome'un eklentiler sayfasını açmayı dener.
# Yönetici parolası istemez, sistem ayarlarına dokunmaz.
main() {
  set -euo pipefail
  local url="${BASVURU_ZIP_URL:-https://github.com/boracomet/linkedin-basvuru-takip/archive/refs/heads/main.zip}"
  local hedef="${BASVURU_HEDEF:-$HOME/Basvuru-Istatistik}"
  local tmp kaynak
  tmp="$(mktemp -d)"
  trap 'rm -rf "'"$tmp"'"' EXIT

  if [ -e "$hedef" ] && ! grep -qs '"Başvuru istatistik"' "$hedef/manifest.json"; then
    echo "Durdum: $hedef klasörü var ama bu eklentiye ait görünmüyor. Klasörün adını değiştirip yeniden dene."
    exit 1
  fi

  echo "İndiriliyor…"
  curl -fsSL "$url" -o "$tmp/eklenti.zip"
  unzip -q "$tmp/eklenti.zip" -d "$tmp/ac"
  kaynak="$(dirname "$(find "$tmp/ac" -maxdepth 3 -name manifest.json | head -1)")"
  if ! grep -qs '"Başvuru istatistik"' "$kaynak/manifest.json"; then
    echo "Durdum: indirilen dosyada eklenti bulunamadı."
    exit 1
  fi

  # Aynı klasörde kalması önemli: Chrome kayıtlı sonuçları klasörün yoluna göre tanır.
  mkdir -p "$hedef"
  rsync -a --delete "$kaynak/" "$hedef/"
  echo "Hazır: $hedef (sürüm $(sed -n 's/.*"version": "\(.*\)".*/\1/p' "$hedef/manifest.json"))"

  if [ -z "${BASVURU_SESSIZ:-}" ]; then
    printf '%s' 'chrome://extensions' | pbcopy || true
    open -a "Google Chrome" "chrome://extensions" 2>/dev/null || echo "Google Chrome bulunamadı. Önce Chrome'u kur."
    open -R "$hedef/manifest.json" || true
  fi
  cat <<SON

Son adım sende (Chrome bunu dışarıdan yapmaya izin vermiyor):
  1. Chrome'da chrome://extensions sayfasına geç. Açılmadıysa adres çubuğuna yapıştır, adres panoda.
  2. Sağ üstten "Geliştirici modu"nu aç.
  3. "Paketlenmemiş öğe yükle"ye bas ve şu klasörü seç:
     $hedef

Daha önce kurduysan yalnızca eklentinin yenile (↻) düğmesine bas, sonra LinkedIn sekmesini yenile.
SON
}
main "$@"

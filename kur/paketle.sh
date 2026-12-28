#!/bin/bash
# İndirilecek ZIP'i hazırlar: bash kur/paketle.sh <çıktı.zip>
# Yalnızca Chrome'un kullandığı dosyalar girer. Dosyalar ZIP'in kökünde durur: Mac ve Windows
# açarken ZIP'in adıyla tek bir klasör oluşturur, seçilecek klasör odur.
set -euo pipefail
cikti="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
cd "$(dirname "$0")/.."
rm -f "$cikti"
zip -qX -r "$cikti" manifest.json ./*.js ./*.css ./*.html icons/icon*.png fonts
echo "$cikti"

#!/bin/bash
# Kurulum sayfasının yayınlanacak klasörünü (_site) hazırlar.
set -euo pipefail
cd "$(dirname "$0")/.."
node kur/konsol-olustur.mjs
rm -rf _site
mkdir -p _site
cp -R site/index.html site/anlatim.js site/sayac.js site/img fonts _site/
bash kur/paketle.sh _site/basvuru-istatistik.zip
cp icons/logo.svg icons/icon32.png assets/tanitim.mp4 assets/video-kapak.jpg kur/konsol.js _site/

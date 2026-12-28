#!/bin/bash
# Kurulum sayfasının yayınlanacak klasörünü (_site) hazırlar.
set -euo pipefail
cd "$(dirname "$0")/.."
node kur/konsol-olustur.mjs
rm -rf _site
mkdir -p _site
cp -R site/index.html site/img fonts _site/
cp icons/logo.svg icons/icon32.png assets/tanitim.mp4 kur/konsol.js _site/

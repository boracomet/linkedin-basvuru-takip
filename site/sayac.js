/* Siteye toplam kaç farklı kişi girdi? Çerez yok, hesap yok. Yalnızca bu sitede çalışır, eklentide yoktur.
   IP adresi tarayıcıda tek yönlü bir koda çevrilir, sayaç servisine (Abacus) adres değil bu kod gider.
   Servis kodu ilk kez görüyorsa toplam bir artar. Servise ulaşılamazsa satır hiç görünmez. */
{
  const API = 'https://abacus.jasoncameron.dev/';
  // Local copies count under their own name, so tests never change the real total.
  const SITE = location.hostname === 'boracomet.github.io' ? 'basvuru-istatistik-site' : 'basvuru-istatistik-deneme';

  const ask = async (path) => {
    const r = await fetch(API + path, { signal: AbortSignal.timeout(8000), referrerPolicy: 'no-referrer', cache: 'no-store' });
    if (!r.ok) throw new Error('sayaç ' + r.status);
    return (await r.json()).value;
  };

  // Slow on purpose: a plain hash of an IPv4 address could be reversed by trying them all.
  const code = async (ip) => {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode(ip), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(SITE), iterations: 600000 }, key, 128);
    return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
  };

  const isNew = async () => {
    const r = await fetch('https://api.ipify.org', { signal: AbortSignal.timeout(8000), referrerPolicy: 'no-referrer', cache: 'no-store' });
    const ip = (await r.text()).trim();
    if (!r.ok || !/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) throw new Error('IP okunamadı');
    return (await ask('hit/' + SITE + '/' + (await code(ip)))) === 1;
  };

  (async () => {
    // Without an IP the visit is not counted, but the total is still shown.
    const fresh = await isNew().catch(() => false);
    const total = await ask((fresh ? 'hit/' : 'get/') + SITE + '/toplam');
    const box = document.getElementById('ziyaret');
    box.querySelector('b').textContent = total.toLocaleString('tr-TR');
    box.hidden = false;
  })().catch(() => {});
}

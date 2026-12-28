/* Şu an sayfada kaç kişi var? Çerez yok, hesap yok.
   Açılan sayfa, herkese açık EMQX sunucusunda (MQTT 3.1.1) rastgele bir numarayla selam verir (h),
   açık olan diğer sayfalar "buradayım" (b) der. Sayfa kapanınca sunucu boş mesajla haber verir (MQTT "will").
   Sunucuda hiçbir şey saklanmaz. Sunucuya ulaşılamazsa satır hiç görünmez. */
{
  const URL_WS = 'wss://broker.emqx.io:8084/mqtt';
  const BASE = 'basvuru-istatistik/' + (location.hostname || 'yerel') + '/';
  const LIFE = 150; // seconds a page counts without a new sign of life
  const LIMIT = 200; // past this, stop listening: the free server is shared
  const id = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const box = document.getElementById('canli');
  const seen = new Map();
  let ws = null, timers = [], fails = 0, full = false, hideTimer = 0, answer = 0;

  const enc = new TextEncoder();
  const str = (s) => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
  const packet = (head, body) => {
    const len = [];
    let n = body.length;
    do { len.push((n & 127) | (n > 127 ? 128 : 0)); n >>= 7; } while (n);
    return new Uint8Array([head, ...len, ...body]);
  };
  const now = () => Math.floor(Date.now() / 1000);

  function show() {
    const t = now();
    for (const [k, end] of seen) if (end < t) seen.delete(k);
    seen.set(id, t + LIFE);
    full = full || seen.size > LIMIT;
    box.querySelector('b').textContent = full ? LIMIT + '+' : String(seen.size);
    box.hidden = false;
    if (full) stop();
  }

  function onPublish(body, say) {
    const end = 2 + ((body[0] << 8) | body[1]);
    const who = new TextDecoder().decode(body.subarray(2, end)).slice(BASE.length);
    if (!/^[0-9a-f]{16}$/.test(who) || who === id) return;
    const text = new TextDecoder().decode(body.subarray(end));
    if (!text) seen.delete(who);
    else if (text === 'h' || text === 'b') {
      seen.set(who, now() + LIFE);
      // One answer serves everyone who arrived meanwhile.
      if (text === 'h' && !answer) answer = setTimeout(() => { answer = 0; say('b'); }, Math.random() * 1000);
    } else return;
    show();
  }

  function stop() {
    timers.forEach(clearInterval);
    timers = [];
    const old = ws;
    ws = null;
    if (old) old.close(); // no DISCONNECT packet, so the server tells the others we left
  }

  function start() {
    if (ws || full || document.hidden) return;
    const sock = new WebSocket(URL_WS, 'mqtt');
    let buf = new Uint8Array(0);
    ws = sock;
    sock.binaryType = 'arraybuffer';
    const say = (what) => { if (ws === sock && sock.readyState === 1) sock.send(packet(0x30, [...str(BASE + id), ...enc.encode(what)])); };
    sock.onopen = () => sock.send(packet(0x10, [...str('MQTT'), 4, 0x06, 0, 60, ...str('bi-' + id), ...str(BASE + id), 0, 0]));
    sock.onmessage = (e) => {
      if (ws !== sock) return;
      const add = new Uint8Array(e.data);
      const all = new Uint8Array(buf.length + add.length);
      all.set(buf); all.set(add, buf.length);
      buf = all;
      for (;;) {
        let i = 1, len = 0, shift = 0, more = true;
        while (more && i < buf.length && i < 5) { len |= (buf[i] & 127) << shift; shift += 7; more = buf[i++] > 127; }
        if (more || buf.length < i + len) return;
        const head = buf[0], body = buf.slice(i, i + len);
        buf = buf.slice(i + len);
        if (head >> 4 === 2) {
          if (body[1] !== 0) { sock.close(); return; }
          sock.send(packet(0x82, [0, 1, ...str(BASE + '+'), 0]));
          timers.push(setInterval(() => sock.send(new Uint8Array([0xc0, 0])), 45000), setInterval(() => say('b'), 60000), setInterval(show, 30000));
        } else if (head >> 4 === 9) {
          fails = 0;
          say('h');
          setTimeout(() => { if (ws === sock) show(); }, 1600); // the answers arrive first
        } else if (head >> 4 === 3) onPublish(body, say);
        if (ws !== sock) return;
      }
    };
    sock.onclose = () => {
      if (ws !== sock) return;
      stop();
      seen.clear();
      box.hidden = true;
      if (++fails < 5) setTimeout(start, 5000 * 2 ** fails);
    };
  }

  // Only people who are looking at the page count.
  document.addEventListener('visibilitychange', () => {
    clearTimeout(hideTimer);
    if (document.hidden) hideTimer = setTimeout(() => { stop(); seen.clear(); }, 30000);
    else start();
  });
  addEventListener('pageshow', start);
  start();
}

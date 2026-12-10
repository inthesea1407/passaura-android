(function () {
  'use strict';
  var bridge = window.PassAuraQr;
  var mode = bridge && bridge.getMode ? bridge.getMode() : '';
  var $ = function (id) { return document.getElementById(id); };
  var msg = $('msg');
  function say(text, cls) { msg.textContent = text || ''; msg.className = cls || ''; }
  function close() { if (bridge && bridge.close) bridge.close(); }
  $('closeBtn').addEventListener('click', close);

  if (mode === 'show') {
    $('title').textContent = 'كود الاستقبال';
    $('showView').hidden = false;
    $('hint').textContent = 'على الهاتف الآخر افتح PassAura Transfer واختر «إرسال» ثم وجّه الكاميرا إلى هذا الكود. اترك هذه الشاشة مفتوحة حتى يبدأ الاتصال.';
    window.__qrUpdate = function (p, note) {
      try { window.PassAuraQR.draw($('qrCanvas'), p, { level: 'M', size: 760 }); say(note || 'جاهز للمسح', 'ok'); }
      catch (e) { say('تعذر تحديث الكود', 'err'); }
    };
    try {
      var payload = bridge.getPayload();
      if (!payload) throw new Error('no payload');
      window.PassAuraQR.draw($('qrCanvas'), payload, { level: 'M', size: 760 });
      say('جاهز للمسح', 'ok');
    } catch (e) { say('تعذر إنشاء الكود', 'err'); }
    return;
  }

  if (mode !== 'scan') { say('وضع غير معروف', 'err'); return; }
  var kind = bridge && bridge.getKind ? bridge.getKind() : '';
  $('title').textContent = kind === 'totp' ? 'مسح كود المصادقة (2FA)' : 'مسح كود الاستقبال';
  $('scanView').hidden = false;
  $('hint').textContent = kind === 'totp' ? 'افتح إعداد المصادقة الثنائية في الموقع، ثم وجّه الكاميرا إلى كود QR الذي يعرضه.' : 'وجّه الكاميرا إلى كود QR المعروض على هاتف الاستقبال، وقرّبها حتى يملأ الكود الإطار.';
  var video = $('video'), work = $('work'), ctx = work.getContext('2d', { willReadFrequently: true });
  var stream = null, done = false, last = 0;

  function stop() { done = true; if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); }
  function tick(ts) {
    if (done) return;
    requestAnimationFrame(tick);
    if (ts - last < 110 || video.readyState < 2 || !video.videoWidth) return;
    last = ts;
    var scale = Math.min(1, 720 / video.videoWidth);
    var w = Math.max(64, Math.round(video.videoWidth * scale)), h = Math.max(64, Math.round(video.videoHeight * scale));
    if (work.width !== w || work.height !== h) { work.width = w; work.height = h; }
    ctx.drawImage(video, 0, 0, w, h);
    var text = null;
    try { var img = ctx.getImageData(0, 0, w, h); text = window.PassAuraQR.decode(window.PassAuraQR.rgbaToGray(img.data, w, h), w, h); } catch (e) { text = null; }
    if (text && kind === 'totp') {
      if (/^otpauth:\/\/totp\//i.test(text)) { stop(); say('تم قراءة الكود ✓', 'ok'); if (bridge && bridge.onResult) bridge.onResult(text); }
      else say('هذا ليس كود مصادقة ثنائية (otpauth)', 'err');
    } else if (text && text.indexOf('PAQ2\n') === 0) {
      stop(); say('تم قراءة الكود ✓ جارٍ الاتصال…', 'ok');
      if (bridge && bridge.onResult) bridge.onResult(text);
    } else if (text) {
      say('هذا ليس كود PassAura Transfer', 'err');
    }
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { say('الكاميرا غير متاحة داخل هذا الجهاز.', 'err'); return; }
  navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
    .then(function (s) { stream = s; video.srcObject = s; return video.play(); })
    .then(function () { say('جارٍ البحث عن الكود…'); requestAnimationFrame(tick); })
    .catch(function () { say('لم يتم السماح باستخدام الكاميرا. امنح الصلاحية من إعدادات التطبيق ثم أعد المحاولة.', 'err'); });
  window.addEventListener('pagehide', stop);
})();

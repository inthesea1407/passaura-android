/* PassAura in-app purchase: pick an edition and a duration, then send the order on WhatsApp.
 *
 * The app never takes a payment: there is no gateway, no card and no wallet number inside the app.
 * This module turns "which edition + which duration" into one ready WhatsApp message to the official
 * InTheSea account; the activation code comes back there and is pasted into the activation screen
 * (license.js, Settings > Activation). It is the same route as the site's order form.
 *
 * Rules this file must keep:
 *  - no wallet number, card number or payment link anywhere in the app or in the message;
 *  - nothing is sent automatically: WhatsApp opens with the text ready, the buyer presses send;
 *  - prices are EGP, per device, and mirror the site's order form (passaura.vercel.app/pricing).
 *    The site is the reference: when a price changes there, change PLANS here in the same change.
 *
 * Exposes window.PassAuraPurchase { open, close, select, message, url, orderCode, prices, _state }.
 */
(function () {
  'use strict';

  var WHATSAPP = 'https://wa.me/InTheSea1407';
  // Per device, single device. Site order form: Plus 15/150/450, Premium 90/900/2700 EGP.
  var PLANS = {
    plus: { name: 'Plus', price: { month: 15, year: 150, life: 450 } },
    premium: { name: 'Premium', price: { month: 90, year: 900, life: 2700 } }
  };
  var DURS = ['month', 'year', 'life'];
  var state = { plan: 'plus', dur: 'year' };
  var code = null;          // one order code per app session: the same one until it is sent

  var TXT = {
    ar: {
      title: 'شراء كود PassAura',
      sub: 'اختر النسخة والمدة. الدفع والتسليم على واتساب الرسمي، ومفيش دفع ولا كارت جوه التطبيق.',
      durLabel: { month: 'شهر واحد', year: 'سنة واحدة', life: 'مدى الحياة' },
      total: 'الإجمالي',
      egp: 'ج.م',
      perDevice: 'السعر لكل جهاز.',
      code: 'كود الطلب',
      send: 'أرسل الطلب عبر واتساب',
      have: 'عندي كود بالفعل',
      after: 'بعد التحويل هيوصلك كود التفعيل على واتساب. الصقه في شاشة التفعيل: الترخيص ← تفعيل / تغيير الكود.',
      extra: 'الجهاز الثاني بخصم 30%، وباقات العيلة والشركة من الموقع.',
      note: 'السعر النهائي يتأكد على واتساب قبل التحويل.',
      msgPlan: 'السلام عليكم، أريد شراء PassAura {plan} (جهاز واحد، {dur}) بسعر {price} ج.م.',
      msgFrom: 'من داخل التطبيق — إصدار {ver}',
      msgCode: 'كود الطلب: {code}'
    },
    en: {
      title: 'Buy a PassAura code',
      sub: 'Pick the edition and the duration. Payment and delivery happen on the official WhatsApp. Nothing is paid inside the app.',
      durLabel: { month: 'One month', year: 'One year', life: 'Lifetime' },
      total: 'Total',
      egp: 'EGP',
      perDevice: 'Price per device.',
      code: 'Order code',
      send: 'Send the order on WhatsApp',
      have: 'I already have a code',
      after: 'After the transfer your activation code arrives on WhatsApp. Paste it in the activation screen: Activation > Activate / change code.',
      extra: 'The second device gets 30% off; family and company plans are on the site.',
      note: 'The final price is confirmed on WhatsApp before you transfer.',
      msgPlan: 'Hello, I would like to buy PassAura {plan} (single device, {dur}) for {price} EGP.',
      msgFrom: 'Sent from the Android app, version {ver}',
      msgCode: 'Order code: {code}'
    }
  };

  function en() { return !!(window.PassAuraI18n && window.PassAuraI18n.current === 'en'); }
  function t() { return TXT[en() ? 'en' : 'ar']; }
  function $ (id) { return document.getElementById(id); }

  function fmt(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function planName(p) { return (PLANS[p] || PLANS.plus).name; }
  function priceOf(plan, dur) {
    var p = PLANS[plan] || PLANS.plus;
    return p.price[dur] !== undefined ? p.price[dur] : p.price.year;
  }
  function durLabel(dur) { return t().durLabel[dur] || t().durLabel.year; }

  // PA-YYMMDD-XXXX, the same shape the site's order form prints.
  function newCode() {
    var d = new Date(), pad = function (n) { return (n < 10 ? '0' : '') + n; };
    var alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', r = '';
    for (var i = 0; i < 4; i++) r += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
    return 'PA-' + String(d.getFullYear()).slice(2) + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + r;
  }
  function orderCode() { if (!code) code = newCode(); return code; }

  function appVersion() {
    try {
      var b = window.PassAuraAndroid;
      if (b && typeof b.getAppVersion === 'function') {
        var j = JSON.parse(b.getAppVersion() || '{}');
        if (j && j.versionName) return String(j.versionName);
      }
    } catch (_) { }
    return '';
  }

  // The order text. Deliberately the same wording the site's order form sends, so the owner reads
  // one shape of message whichever way the buyer came in.
  function message(plan, dur) {
    var x = t(), p = (plan === 'premium' ? 'premium' : 'plus'), d = DURS.indexOf(dur) >= 0 ? dur : 'year';
    var head = x.msgPlan.replace('{plan}', planName(p)).replace('{dur}', durLabel(d)).replace('{price}', fmt(priceOf(p, d)));
    var lines = [head];
    var ver = appVersion();
    if (ver) lines.push(x.msgFrom.replace('{ver}', ver));
    lines.push(x.msgCode.replace('{code}', orderCode()));
    return lines.join('\n');
  }

  function url(plan, dur) { return WHATSAPP + '?text=' + encodeURIComponent(message(plan, dur)); }

  function openExternal(u) {
    try {
      if (window.PassAuraNative && window.PassAuraNative.isAndroid && window.PassAuraNative.openExternalUrl) {
        if (window.PassAuraNative.openExternalUrl(u)) return true;
      }
      if (window.PassAuraAndroid && typeof window.PassAuraAndroid.openExternalUrl === 'function') {
        window.PassAuraAndroid.openExternalUrl(u);
        return true;
      }
    } catch (_) { }
    var w = window.open(u, '_blank', 'noopener,noreferrer');
    if (!w) window.location.href = u;
    return true;
  }

  function send() {
    var u = url(state.plan, state.dur);
    openExternal(u);
    // A new code for the next order: this one is already on its way to the owner.
    code = null;
    render();
    return u;
  }

  function render() {
    var x = t(), plan = state.plan, dur = state.dur;
    var set = function (id, v) { var e = $(id); if (e) e.textContent = v; };
    set('buyTitle', x.title); set('buySub', x.sub);
    set('buyTotalLabel', x.total);
    set('buyPrice', fmt(priceOf(plan, dur)) + ' ' + x.egp);
    set('buyPerDevice', x.perDevice + ' ' + x.extra);
    set('buyCodeLine', x.code + ': ');
    set('buyCode', orderCode());
    set('buySendBtn', x.send);
    set('buyHaveCodeBtn', x.have);
    set('buyAfter', x.after);
    set('buyNote', x.note);
    ['month', 'year', 'life'].forEach(function (d) { set('buyDur-' + d, x.durLabel[d]); });
    var chips = document.querySelectorAll('[data-buy-plan]');
    for (var i = 0; i < chips.length; i++) chips[i].classList.toggle('is-on', chips[i].getAttribute('data-buy-plan') === plan);
    chips = document.querySelectorAll('[data-buy-dur]');
    for (i = 0; i < chips.length; i++) chips[i].classList.toggle('is-on', chips[i].getAttribute('data-buy-dur') === dur);
  }

  function open(plan) {
    if (plan === 'plus' || plan === 'premium') state.plan = plan;
    render();
    var s = $('buySheet');
    if (s) s.hidden = false;
    return state;
  }
  function close() { var s = $('buySheet'); if (s) s.hidden = true; }

  function select(plan, dur) {
    if (plan === 'plus' || plan === 'premium') state.plan = plan;
    if (DURS.indexOf(dur) >= 0) state.dur = dur;
    render();
    return state;
  }

  function init() {
    var sheet = $('buySheet');
    if (sheet) {
      sheet.addEventListener('click', function (e) {
        var b = e.target && e.target.closest ? e.target.closest('[data-buy-plan],[data-buy-dur],[data-buy-close]') : null;
        if (!b) return;
        if (b.hasAttribute('data-buy-close')) { close(); return; }
        var p = b.getAttribute('data-buy-plan'), d = b.getAttribute('data-buy-dur');
        if (p) select(p, state.dur);
        if (d) select(state.plan, d);
      });
    }
    $('buySendBtn') && $('buySendBtn').addEventListener('click', send);
    $('buyHaveCodeBtn') && $('buyHaveCodeBtn').addEventListener('click', function () {
      close();
      if (window.PassAuraLicense && window.PassAuraLicense.openGate) window.PassAuraLicense.openGate(state.plan);
    });
    // Entry points: the activation screen (no code yet) and Settings > Activation.
    $('licenseBuyBtn') && $('licenseBuyBtn').addEventListener('click', function () { open('premium'); });
    $('licenseBuySettingsBtn') && $('licenseBuySettingsBtn').addEventListener('click', function () { open('premium'); });
    document.addEventListener('passaura:langchange', render);
  }

  window.PassAuraPurchase = {
    open: open, close: close, select: select, send: send,
    message: message, url: url, orderCode: orderCode,
    prices: PLANS,
    _state: state
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();

/* PassAura link checker UI. Two stages:
 *  1) local (url-scanner.js): only an IMITATION of a known site is called "danger";
 *  2) anything else is opened in the background by the app (no page shown, no script run) and analysed on the device
 *     (page-analyzer.js): what the page sends, and where, and what it does not send. */
(() => {
  'use strict';
  const LABELS = {
    low: 'مخاطر منخفضة مبدئيًا',
    medium: 'مخاطر متوسطة — تحقق قبل الدخول',
    high: 'خطر — الرابط يقلّد موقعًا معروفًا، لا تفتحه'
  };
  const ADVICE = {
    low: 'لا توجد مؤشرات قوية، لكن هذا لا يضمن الأمان. لا تدخل بياناتك إلا إذا كنت واثقًا من النطاق.',
    medium: 'تأكد من النطاق الرسمي بنفسك، وافتح الموقع بكتابة عنوانه يدويًا أو من تطبيقه الرسمي.',
    high: 'لا تدخل أي بيانات. إذا وصلك الرابط في رسالة فتجاهله، وإذا أدخلت كلمة مرور غيّرها فورًا.'
  };
  function show(text, kind) {
    const out = document.getElementById('phishingCheckResult');
    if (!out) return;
    out.hidden = false; out.className = 'phishing-result ' + (kind || ''); out.textContent = text;
  }
  // Link-check allowance (Free 2 a day, Plus 50 a month, Premium unlimited): one check per scan.
  function quotaTake() { try { return window.PassAuraLinkQuota ? window.PassAuraLinkQuota.take() : { ok: true }; } catch (_) { return { ok: true }; } }
  function quotaBlocked() {
    const q = window.PassAuraLinkQuota;
    show('وصلت لحد فحص الروابط في نسختك.\nالمجاني: فحصان في اليوم — Plus: ٥٠ فحصًا في الشهر — Premium: بلا حدود.\n' +
      'يمكنك الترقية من الإعدادات > الترخيص.' + (q ? '\n' + q.text() : ''), 'phishing-medium');
  }
  function setEngine(text) {
    const el = document.getElementById('phishingEngineStatus');
    if (el) el.textContent = text;
  }
  function engineText(r) {
    if (r.engine === 'model+rules') return 'المحرك: النموذج المحلي + القواعد (يعمل بدون إنترنت)';
    return 'المحرك: القواعد المحلية فقط (النموذج غير مثبّت أو لم يعمل)';
  }
  async function check() {
    const input = document.getElementById('phishingUrlInput');
    const btn = document.getElementById('phishingCheckBtn');
    if (!input || !btn || !window.PassAuraUrlScanner) return;
    if (!quotaTake().ok) return quotaBlocked();
    btn.disabled = true; btn.textContent = '⏳ جارٍ الفحص محليًا…';
    show('جارٍ فحص الرابط على جهازك…', 'phishing-pending');
    try {
      let known = [];
      try { known = typeof window.PassAuraKnownDomains === 'function' ? window.PassAuraKnownDomains() : []; } catch (_) {}
      const r = await window.PassAuraUrlScanner.scan(input.value, { knownDomains: known });
      const bad = r.signals.filter(s => s.kind === 'bad').slice(0, 6).map(s => '• ' + s.t);
      const good = r.signals.filter(s => s.kind === 'good').slice(0, 2).map(s => '✓ ' + s.t);
      const info = r.signals.filter(s => s.kind === 'info').map(s => 'ℹ ' + s.t);
      const lines = [LABELS[r.risk] + '  (' + r.score + '/100)'];
      if (r.assumedScheme) lines.push('تم افتراض https:// لأنك لم تكتب البروتوكول.');
      const sig = bad.concat(good, info);
      if (sig.length) lines.push('\nالمؤشرات:\n' + sig.join('\n'));
      else lines.push('\nلم تظهر مؤشرات تصيّد واضحة.');
      lines.push('\nالنصيحة: ' + ADVICE[r.risk]);
      lines.push('\n' + engineText(r) + '\nتنبيه: تقدير آلي للرابط فقط، وليس فحصًا لسمعة الموقع.');
      if (r.impersonation) lines.push('\nلم يُفتح الرابط في الخلفية حرصًا عليك، لأنه يقلّد موقعًا معروفًا.');
      else if (r.needsDeepCheck && !r.official) lines.push(deepEnabled() && hasNative() ? '\n🔍 جارٍ فتح الرابط في الخلفية لمعرفة ما يرسله…' : (hasNative() ? '\nفتح الرابط في الخلفية متوقف من الإعداد أدناه.' : '\nفتح الرابط في الخلفية متاح في تطبيق أندرويد فقط.'));
      show(lines.join('\n'), 'phishing-' + r.risk);
      setEngine(engineText(r));
      const urlNow = r.url || input.value;
      if (r.needsDeepCheck && !r.official && deepEnabled() && hasNative()) deepCheck(urlNow, r);
    } catch (e) {
      show(e.message || 'تعذر فحص الرابط.', 'phishing-risk');
    } finally {
      btn.disabled = false; btn.textContent = '🔎 افحص الرابط';
    }
  }
  // ------------------------------------------------------------------ redirect trace (native, optional)
  const ERR = {
    ssl: 'شهادة HTTPS غير صالحة عند أحد المواقع في المسار — علامة خطر.',
    dns: 'النطاق غير موجود أو لا يمكن الوصول إليه الآن.',
    private: 'يحاول التحويل إلى عنوان شبكة داخلية — علامة خطر.',
    'too-many': 'سلسلة تحويلات أطول من 8 خطوات — علامة خطر.',
    timeout: 'انتهت مهلة الاتصال قبل اكتمال التتبّع.',
    network: 'تعذّر الاتصال بالموقع.',
    userinfo: 'الرابط يحتوي اسم مستخدم قبل النطاق (حيلة شائعة لإخفاء الوجهة) — لم يُفتح.',
    'non-web': 'انتهى التحويل إلى بروتوكول غير ويب.'
  };
  const BAD_ERR = new Set(['ssl', 'private', 'too-many', 'userinfo']);
  function hostOf(u) { try { return new URL(u).hostname; } catch (_) { return ''; } }
  function regOf(u) {
    const h = hostOf(u);
    try { const f = window.PassAuraUrlScanner._internals.registrable; return f ? f(h) : h.split('.').slice(-2).join('.'); } catch (_) { return h; }
  }
  function hasNative() { return !!(window.PassAuraNative && window.PassAuraNative.hasAsyncJobs); }
  function deepEnabled() { try { return localStorage.getItem('pa_deep_check') !== '0'; } catch (_) { return true; } }
  let runId = 0;
  function sendLine(x) {
    const sec = x.secret ? ' ⚠️' : '';
    if (x.kind === 'form') return '✉️ نموذج يرسل: ' + x.what + ' ← ' + x.to + (x.same ? ' (نفس الموقع)' : ' (موقع آخر!)') + (x.https ? '' : ' بدون تشفير') + sec;
    if (x.kind === 'script-form') return '⌨️ ' + x.what + ' — حقول خارج نموذج، يرسلها سكربت الصفحة' + sec;
    return '📡 سكربت الصفحة: ' + x.what + ' ← ' + x.to + (x.same ? ' (نفس الموقع)' : ' (جهة خارجية)');
  }
  // stage 2: open the link in the background (native), analyse the page it returns
  async function deepCheck(url, local) {
    const out = document.getElementById('phishingTraceResult');
    if (!out || !hasNative() || !window.PassAuraUrlScanner) return;
    const my = ++runId;
    out.hidden = false; out.className = 'phishing-result phishing-pending'; out.textContent = '🔍 يتم فتح الرابط في الخلفية وتحليل الصفحة (لا تُعرض الصفحة ولا تُنفَّذ سكربتاتها)…';
    try {
      const r = await window.PassAuraNative.traceRedirects(url);
      if (my !== runId) return;                                   // a newer check started
      const hops = Array.isArray(r.hops) ? r.hops : [];
      let known = []; try { known = typeof window.PassAuraKnownDomains === 'function' ? window.PassAuraKnownDomains() : []; } catch (_) { }
      const bad = [], info = [];
      for (let i = 0; i < hops.length; i++) {
        const h = hops[i];
        if (h.kind === 'meta' || h.kind === 'js') info.push('تحويل داخل الصفحة (' + (h.kind === 'meta' ? 'meta refresh' : 'JavaScript') + ').');
        if (h.kind === 'file') bad.push('الرابط يبدأ تنزيل ملف بدل فتح صفحة.');
      }
      if (r.note === 'upgraded') info.push('الرابط http:// — فُتح بصيغة https:// لأن التطبيق لا يتصل إلا بـ HTTPS.');
      if (r.error && ERR[r.error]) (BAD_ERR.has(r.error) ? bad : info).push(ERR[r.error]);
      if (hops.length > 4) bad.push('سلسلة تحويلات طويلة (' + (hops.length - 1) + ' تحويلات).');
      const finalUrl = r.finalUrl || (hops.length ? hops[hops.length - 1].url : url);
      let finalImitates = false;
      if (hops.length > 1 && regOf(finalUrl) !== regOf(url)) {
        try { const fr = await window.PassAuraUrlScanner.scan(finalUrl, { knownDomains: known }); if (fr.impersonation) { finalImitates = true; bad.push('ينتهي عند نطاق يقلّد موقعًا معروفًا: ' + hostOf(finalUrl)); } else info.push('حوّلك إلى نطاق مختلف: ' + hostOf(finalUrl) + '.'); } catch (_) { }
      }
      let an = null;
      if (r.page && r.page.html && window.PassAuraPageAnalyzer) { try { an = window.PassAuraPageAnalyzer.analyze(r.page.html, finalUrl, { truncated: r.page.truncated }); } catch (_) { an = null; } }
      const danger = finalImitates || (an && an.verdict === 'high') || bad.filter(x => /ينتهي|SSL|شهادة|شبكة داخلية/.test(x)).length > 0 || bad.length >= 2;
      const warn = !danger && (bad.length > 0 || (an && an.verdict === 'medium'));
      const lines = [danger ? '🔴 خطر — ' + (an && an.imitation ? 'الصفحة تقلّد موقعًا معروفًا' : 'لا تدخل بياناتك في هذا الرابط') : (warn ? '🟡 فيه ما يستدعي الحذر' : (an ? '🟢 لم نجد في الصفحة ما يرسل بيانات حساسة أو يخدعك' : (r.error ? 'ℹ️ تعذّر فتح الصفحة للتحليل' : '🟢 لا توجد تحويلات مريبة ظهرت')))];
      if (an && an.title) lines.push('عنوان الصفحة: ' + an.title);
      if (an) {
        lines.push('', 'ما يُرسل:');
        if (an.sends.length) an.sends.forEach(x => lines.push(sendLine(x))); else lines.push('• لم نجد ما يرسل بيانات.');
        if (an.trackers.length) lines.push('📊 أدوات تتبّع: ' + an.trackers.join('، '));
        if (r.page && r.page.cookies) lines.push('🍪 الصفحة تحاول وضع ' + r.page.cookies + ' ملف تعريف ارتباط (لم يُخزَّن شيء).');
        lines.push('', 'ما لا يُرسل:'); an.notSent.forEach(x => lines.push('• ' + x));
        const issues = an.signals.filter(x => x.kind === 'bad' || x.kind === 'warn');
        if (issues.length) { lines.push('', 'تنبيهات:'); issues.forEach(x => lines.push((x.kind === 'bad' ? '⛔ ' : '⚠️ ') + x.t)); }
      }
      if (bad.length) { lines.push('', bad.map(x => '• ' + x).join('\n')); }
      if (info.length) { lines.push('', info.map(x => 'ℹ ' + x).join('\n')); }
      const chain = hops.map((h, i) => (i + 1) + ') ' + hostOf(h.url) + (h.status ? ' [' + h.status + ']' : ''));
      if (chain.length > 1) lines.push('', 'المسار:\n' + chain.join('\n'));
      lines.push('', 'تنبيه: الفحص يقرأ كود الصفحة فقط (لا يشغّل JavaScript ولا يحمّل ملفاتها الخارجية)، وقد يعرض الموقع سلوكًا مختلفًا للزائر الآلي؛ فالنتيجة مؤشر وليست ضمانًا. وقد رأى الموقع عنوان IP الخاص بك عند الفتح.');
      out.className = 'phishing-result ' + (danger ? 'phishing-high' : (warn ? 'phishing-medium' : 'phishing-low'));
      out.textContent = lines.join('\n');
    } catch (e) {
      if (my !== runId) return;
      out.className = 'phishing-result phishing-medium';
      out.textContent = e && e.message === 'timeout' ? 'انتهت مهلة فتح الرابط في الخلفية.' : 'تعذّر فتح الرابط في الخلفية للتحليل.';
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('phishingCheckBtn')?.addEventListener('click', check);
    if (hasNative()) {
      const tb = document.getElementById('phishingTraceBtn'), tn = document.getElementById('phishingTraceNote'), row = document.getElementById('phishingDeepRow'), cb = document.getElementById('phishingDeepToggle');
      if (row) row.hidden = false;
      if (cb) { cb.checked = deepEnabled(); cb.addEventListener('change', () => { try { localStorage.setItem('pa_deep_check', cb.checked ? '1' : '0'); } catch (_) { } }); }
      if (tb) { tb.hidden = false; tb.textContent = '🔍 افتح في الخلفية وحلّل الآن'; tb.addEventListener('click', () => { const i = document.getElementById('phishingUrlInput'); let u = ((i && i.value) || '').trim(); if (!u) return; if (!quotaTake().ok) return quotaBlocked(); if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) u = 'https://' + u; deepCheck(u, null); }); }
      if (tn) tn.hidden = true;
    }
    document.getElementById('phishingUrlInput')?.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); check(); } });
  });
})();

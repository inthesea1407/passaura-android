/* PassAura account page (full screen) + password generator inside the add/edit form. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const app = () => window.passAuraApp;
  const fmt = ts => { if (!ts) return '—'; const d = new Date(Number(ts)); return isNaN(d) ? '—' : d.toLocaleDateString('ar-EG', { year: 'numeric', month: 'short', day: 'numeric' }); };
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function btn(label, cls, fn) { const b = el('button', 'ap-act ' + (cls || ''), label); b.type = 'button'; b.addEventListener('click', fn); return b; }

  let currentId = null, revealTimer = null, totpTimer = null, revealed = false;

  // ------------------------------------------------------------ helpers
  function strengthOf(p) {
    p = String(p || '');
    const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter(r => r.test(p)).length;
    if (typeof PasswordGenerator !== 'undefined' && PasswordGenerator.isWeak(p)) return 'weak';
    if (p.length >= 14 && classes >= 3) return 'strong';
    if (p.length >= 10 && classes >= 2) return 'medium';
    return 'weak';
  }
  const STRENGTH = { weak: ['ضعيفة', '#d64545'], medium: ['متوسطة', '#e08a1e'], strong: ['قوية', '#16a36a'] };
  function copy(text, msg) {
    try { SecureClipboard.copy(text); } catch (_) { try { navigator.clipboard.writeText(text); } catch (e) { } }
    if (app() && app().showToast) app().showToast('📋', msg || 'تم النسخ');
    haptic();
  }
  function haptic() { try { if (window.PassAuraHaptics) window.PassAuraHaptics.tap(); } catch (_) { } }

  // ------------------------------------------------------------ page
  function row(label, valueNode, actions) {
    const r = el('div', 'ap-row');
    const head = el('div', 'ap-label', label);
    const val = el('div', 'ap-value'); if (valueNode instanceof Node) val.append(valueNode); else val.textContent = valueNode;
    r.append(head, val);
    if (actions && actions.length) { const a = el('div', 'ap-actions'); actions.forEach(x => a.append(x)); r.append(a); }
    return r;
  }

  function stopTimers() { clearTimeout(revealTimer); clearInterval(totpTimer); revealTimer = totpTimer = null; }

  function render(acc) {
    const body = $('apBody'); if (!body) return;
    body.replaceChildren(); stopTimers(); revealed = false;
    const meta = app().getPlatformMeta ? app().getPlatformMeta(acc) : { name: acc.platform, fallback: (acc.platform || '?').slice(0, 2), category: '' };
    $('apName').textContent = acc.platform || '—';
    $('apCat').textContent = acc.category || meta.category || '';
    const icon = $('apIcon'); icon.replaceChildren();
    if (meta.favicon) { const img = el('img', 'brand-logo-img'); img.src = meta.favicon; img.alt = ''; img.width = 40; img.height = 40; const fb = el('span', 'brand-fallback', meta.fallback || '?'); fb.style.display = 'none'; if (meta.fallbackStyle) fb.style.cssText += ';' + meta.fallbackStyle; icon.append(img, fb); }
    else { const fb2 = el('span', 'brand-fallback', meta.fallback || '?'); if (meta.fallbackStyle) fb2.style.cssText = meta.fallbackStyle; icon.append(fb2); }
    $('apFav').textContent = acc.isFavorite ? '★' : '☆';
    $('apFav').classList.toggle('on', !!acc.isFavorite);

    // site
    const url = acc.url || acc.importUrl || '';
    if (url) {
      body.append(row('الموقع', url, [
        btn('فتح', '', () => { try { (window.PassAuraAndroid && PassAuraAndroid.openExternalUrl) ? PassAuraAndroid.openExternalUrl(/^https?:/i.test(url) ? url : 'https://' + url) : window.open(/^https?:/i.test(url) ? url : 'https://' + url, '_blank', 'noopener'); } catch (_) { } }),
        btn('نسخ', '', () => copy(url, 'تم نسخ الرابط'))
      ]));
    }
    // where this account came from (website / Android package / how it was saved)
    if (acc.packageName) {
      body.append(row('تطبيق أندرويد (Package)', acc.packageName, [btn('نسخ', '', () => copy(acc.packageName, 'تم نسخ اسم الحزمة'))]));
    }
    const sf = acc.savedFrom;
    if (sf) {
      const txt = sf.type === 'autofill' ? 'حُفظت تلقائيًا من: ' + (sf.label || sf.via || 'تطبيق أو موقع') + (sf.via && sf.label && sf.via !== sf.label ? ' (' + sf.via + ')' : '')
        : sf.type === 'import' ? 'مستوردة من ملف' : sf.type === 'transfer' ? 'منقولة من جهاز آخر' : 'أضفتها يدويًا داخل PassAura';
      body.append(row('مصدر الحفظ', txt + (sf.at ? '\n' + fmt(sf.at) : '')));
    }
    // username
    body.append(row('اسم المستخدم / البريد', acc.email || '— لا يوجد —', acc.email ? [btn('نسخ', '', () => copy(acc.email, 'تم نسخ اسم المستخدم'))] : []));

    // password
    const hasPass = !!(acc.pass && String(acc.pass).length);
    const passBox = el('div', 'ap-pass'); const dots = el('span', 'ap-dots', hasPass ? '••••••••••••' : '— لا توجد كلمة مرور محفوظة —');
    passBox.append(dots);
    const st = strengthOf(acc.pass); const chip = el('span', 'ap-chip', STRENGTH[st][0]); chip.style.background = STRENGTH[st][1];
    const eye = btn('👁 إظهار', '', () => {
      // An account with no stored password would otherwise look like a dead button: nothing changes.
      if (!hasPass) { if (app() && app().showToast) app().showToast('ℹ️', 'مفيش كلمة مرور محفوظة لهذا الحساب'); return; }
      revealed = !revealed; dots.textContent = revealed ? acc.pass : '••••••••••••'; dots.classList.toggle('shown', revealed); eye.textContent = revealed ? '🙈 إخفاء' : '👁 إظهار';
      clearTimeout(revealTimer); if (revealed) revealTimer = setTimeout(() => { revealed = false; dots.textContent = '••••••••••••'; dots.classList.remove('shown'); eye.textContent = '👁 إظهار'; }, 20000);
    });
    body.append(row('كلمة المرور', passBox, [eye, btn('نسخ', '', () => copy(acc.pass, 'تم نسخ كلمة المرور'))]));
    const flags = el('div', 'ap-flags'); flags.append(chip);
    const all = (app().decryptedAccounts || []);
    const reused = all.filter(a => a.id !== acc.id && a.pass && a.pass === acc.pass);
    if (reused.length) flags.append(el('span', 'ap-flag warn', '🔁 مكررة في ' + reused.length + ' حساب آخر'));
    const changed = Number(acc.passwordChangedAt || acc.updatedAt || acc.createdAt || 0);
    if (changed && (Date.now() - changed) / 86400000 > 180) flags.append(el('span', 'ap-flag warn', '⌛ لم تتغير منذ ' + Math.floor((Date.now() - changed) / 86400000) + ' يوم'));
    body.append(flags);

    // totp
    if (acc.totp && typeof TOTPManager !== 'undefined') {
      const code = el('span', 'ap-totp', '------'); const left = el('small', 'ap-left', '');
      const wrap = el('div', 'ap-pass'); wrap.append(code, left);
      const tick = () => { try { const i = TOTPManager.info(acc.totp); if (!i) { code.textContent = '------'; left.textContent = ''; return; } code.textContent = TOTPManager.format(i.code); left.textContent = i.remaining + ' ث'; left.style.color = i.remaining <= 5 ? '#d64545' : ''; } catch (_) { } };
      tick(); totpTimer = setInterval(tick, 1000);
      body.append(row('رمز التحقق (2FA)', wrap, [btn('نسخ', '', () => { const c = TOTPManager.generate(acc.totp); if (c) copy(c, 'تم نسخ رمز التحقق'); })]));
    }
    // attachments (files imported with the account, e.g. from 1Password): save to the device or remove
    if (Array.isArray(acc.attachments) && acc.attachments.length) {
      const box = el('div', 'ap-att');
      const sizeText = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' م.ب' : Math.max(1, Math.round(n / 1024)) + ' ك.ب';
      acc.attachments.forEach((f, i) => {
        const line = el('div', 'ap-att-row');
        const name = el('span', 'ap-att-name', '📎 ' + f.name), size = el('small', 'ap-att-size', sizeText(f.size || 0));
        const save = btn('حفظ', '', async () => {
          try {
            const A = window.PassAuraAndroid;
            if (A && typeof A.saveFileBase64 === 'function') { A.saveFileBase64(f.name, f.mime || 'application/octet-stream', f.b64); return; }
            const bin = atob(f.b64), u8 = new Uint8Array(bin.length); for (let k = 0; k < bin.length; k++) u8[k] = bin.charCodeAt(k);
            const url2 = URL.createObjectURL(new Blob([u8], { type: f.mime || 'application/octet-stream' })), a = document.createElement('a');
            a.href = url2; a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url2), 1500);
          } catch (e) { if (app() && app().showToast) app().showToast('⚠️', 'تعذر حفظ الملف'); }
        });
        const del = btn('حذف', 'danger', async () => {
          if (!confirm('حذف المرفق «' + f.name + '» من هذا الحساب؟')) return;
          try {
            const rec = await DBManager.getRecord('vault', acc.id);
            const plain = await CryptoManager.sendToWorker('decryptWithSession', { encrypted: rec });
            plain.attachments = (plain.attachments || []).filter((x, k) => k !== i); if (!plain.attachments.length) delete plain.attachments;
            const enc = await CryptoManager.sendToWorker('encryptWithSession', { data: plain });
            await DBManager.saveRecord('vault', { ...rec, ...enc });
            acc.attachments = plain.attachments || []; if (!acc.attachments.length) delete acc.attachments;
            try { app().renderAccounts(); } catch (_) { } render(acc);
          } catch (e) { if (app() && app().showToast) app().showToast('⚠️', 'تعذر حذف المرفق'); }
        });
        line.append(name, size, save, del); box.append(line);
      });
      body.append(row('المرفقات (' + acc.attachments.length + ')', box, []));
    }
    if ((acc.tags || []).length) body.append(row('الوسوم', (acc.tags || []).join('، ')));
    if (acc.notes) { const n = el('div', 'ap-notes', acc.notes); body.append(row('ملاحظات', n)); }
    const cf = acc.customFields || {};
    Object.keys(cf).forEach(k => body.append(row(k, String(cf[k]), [btn('نسخ', '', () => copy(String(cf[k]), 'تم النسخ'))])));
    const dates = el('div', 'ap-dates');
    dates.append(el('div', null, 'أُنشئ: ' + fmt(acc.createdAt)), el('div', null, 'آخر تعديل: ' + fmt(acc.updatedAt)), el('div', null, 'آخر تغيير للكلمة: ' + fmt(acc.passwordChangedAt)));
    body.append(dates);
    const slot = el('div', null); slot.id = 'apCookies'; body.append(slot);
    try { window.PassAuraCookies && window.PassAuraCookies.renderInto(slot, acc); } catch (_) { }
    try { window.PassAuraAccountExtras && window.PassAuraAccountExtras.renderInto(body, acc); } catch (_) { }
  }

  let pageVisibleAt = 0;
  function open(id) {
    const t0 = performance.now();
    const a = app(); if (!a) return;
    const acc = (a.decryptedAccounts || []).find(x => x.id === id);
    if (!acc) return;
    currentId = id; render(acc);
    const p = $('apPage') || $('accountPage'); p.hidden = false; p.classList.add('open'); p.scrollTop = 0;
    pageVisibleAt = performance.now();
    document.documentElement.classList.add('ap-open');   // the list behind is covered: stop paying for its glass
    const th0 = performance.now(); haptic(); const th1 = performance.now();
    const t1 = performance.now();
    // Where a slow device loses the seconds: render() is pure DOM, so if the page still takes long the
    // time is after this point (layout, blur, paint). Two frames later is the first painted frame.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const t2 = performance.now();
      const marks = { render: Math.round(t1 - t0), haptic: Math.round(th1 - th0), paint: Math.round(t2 - t1), total: Math.round(t2 - t0) };
      if (marks.total < 250) return;
      try { if (window.AuditManager && AuditManager.log) AuditManager.log('ACCOUNT_PAGE_OPEN_SLOW', marks, null); } catch (_) { }
      try { console.log('[openAccountPage]', JSON.stringify(marks)); } catch (_) { }
      // Test build: the numbers on screen, so a screenshot carries the measurement.
      try {
        if (a.showToast) a.showToast('⏱', 'render ' + marks.render + ' · haptic ' + marks.haptic + ' · paint ' + marks.paint + ' · total ' + marks.total);
      } catch (_) { }
    }));
  }
  function close() {
    stopTimers(); currentId = null; revealed = false; pageVisibleAt = 0;
    try { document.documentElement.classList.remove('ap-open'); } catch (_) { }
    const p = $('accountPage'); if (p) { p.hidden = true; p.classList.remove('open'); }
    const b = $('apBody'); if (b) b.replaceChildren();
  }
  function current() { const a = app(); return a && currentId ? (a.decryptedAccounts || []).find(x => x.id === currentId) : null; }

  // ------------------------------------------------------------ generator inside the form
  const POOLS = { upper: 'ABCDEFGHJKLMNPQRSTUVWXYZ', lower: 'abcdefghijkmnpqrstuvwxyz', num: '23456789', sym: '!@#$%^&*()-_=+[]{};:,.?' };
  const FULL = { upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', lower: 'abcdefghijklmnopqrstuvwxyz', num: '0123456789', sym: '!@#$%^&*()_+~`|}{[]:;?><,./-=' };
  function randInt(n) { return PasswordGenerator.getSecureInt(n); }
  function genOpts() {
    return { len: Number(($('accGenLen') || {}).value || 20), upper: $('accGenUpper') ? $('accGenUpper').checked : true, lower: $('accGenLower') ? $('accGenLower').checked : true,
      num: $('accGenNum') ? $('accGenNum').checked : true, sym: $('accGenSym') ? $('accGenSym').checked : true, amb: $('accGenAmb') ? $('accGenAmb').checked : true };
  }
  function generate(o) {
    const pools = o.amb ? POOLS : FULL; const chosen = ['upper', 'lower', 'num', 'sym'].filter(k => o[k]);
    if (!chosen.length) chosen.push('lower', 'num');
    const all = chosen.map(k => pools[k]).join(''); const out = [];
    chosen.forEach(k => out.push(pools[k][randInt(pools[k].length)]));
    while (out.length < o.len) out.push(all[randInt(all.length)]);
    for (let i = out.length - 1; i > 0; i--) { const j = randInt(i + 1); const t = out[i]; out[i] = out[j]; out[j] = t; }
    return out.join('');
  }
  let lastGen = '';
  function regen() {
    lastGen = generate(genOpts());
    const pv = $('accGenPreview'); if (pv) pv.textContent = lastGen;
    const lv = $('accGenLenVal'); if (lv) lv.textContent = String(genOpts().len);
    return lastGen;
  }
  function useGenerated() {
    const f = $('accountPassword'); if (!f) return;
    f.value = lastGen || regen(); f.dataset.suggested = '0';
    f.dispatchEvent(new Event('input', { bubbles: true }));
    const note = $('accGenNote'); if (note) note.textContent = '✅ تم وضع كلمة المرور في الحقل';
    haptic();
  }
  function suggestForNew() {
    const f = $('accountPassword'); if (!f || typeof PasswordGenerator === 'undefined') return;
    const box = $('accGenBox'); if (box) box.hidden = false;
    const p = regen(); f.value = p; f.dataset.suggested = '1';
    f.dispatchEvent(new Event('input', { bubbles: true }));
    const note = $('accGenNote'); if (note) note.textContent = '🎲 اقترحنا كلمة مرور قوية تلقائيًا. غيّرها أو اكتب كلمتك الخاصة.';
    const panel = $('accGenPanel'); if (panel) panel.hidden = true;
  }

  document.addEventListener('DOMContentLoaded', () => {
    // list -> full page
    // One tap anywhere on the card opens the details page.
    // pointerup, not click: the press animation shrinks the card (scale .975), so a tap near the
    // edge ends outside the card and its click lands on the list instead of the card.
    // The tap that opens the page also emits a click, and that click lands on the page that has just
    // appeared under the finger - on a slow device seconds later, so a time window is not enough. The
    // flag is cleared by the next pointerdown instead: the opening gesture's click is always dropped,
    // and the user's next tap is never eaten, however late the page shows up.
    let pressCard = null, pressX = 0, pressY = 0, pressT = 0, pressScrolled = false, swallowNextClick = false;
    document.addEventListener('click', e => {
      if (!swallowNextClick) return;
      swallowNextClick = false;
      e.stopPropagation(); e.preventDefault();
    }, true);
    document.addEventListener('pointerdown', e => {
      swallowNextClick = false;
      pressCard = (e.target.closest && e.target.closest('#accountsContainer .account-item')) || null;
      pressX = e.clientX; pressY = e.clientY; pressT = Date.now(); pressScrolled = false;
    }, true);
    document.addEventListener('scroll', () => { if (pressCard) pressScrolled = true; }, true);
    document.addEventListener('pointercancel', () => { pressCard = null; }, true);
    // A page that appears late makes the user tap again, and that second tap lands on whatever the page
    // now shows under the finger - on the delete button, in the reported case. For 400ms after the page
    // becomes visible every press inside it is swallowed, so nothing there can fire by accident.
    document.addEventListener('pointerdown', e => {
      if (!pageVisibleAt || performance.now() - pageVisibleAt > 400) return;
      if (!e.target.closest || !e.target.closest('#accountPage')) return;
      swallowNextClick = true;
      e.stopPropagation(); e.preventDefault();
    }, true);
    document.addEventListener('pointerup', e => {
      const item = pressCard; pressCard = null;
      if (!item || pressScrolled) return;                                                     // the list scrolled: not a tap
      if (Date.now() - pressT > 500) return;                                                  // held down: not a tap
      if (Math.abs(e.clientX - pressX) > 12 || Math.abs(e.clientY - pressY) > 12) return;      // dragged: not a tap
      if (e.target.closest && e.target.closest('button, a, input')) return;                    // real controls keep their own job
      swallowNextClick = true;
      open(item.dataset.id);
    }, true);
    $('apBack') && $('apBack').addEventListener('click', close);
    $('apFav') && $('apFav').addEventListener('click', async () => { const a = app(); if (!currentId) return; await a.toggleFavorite(currentId); const acc = current(); if (acc) render(acc); });
    $('apEdit') && $('apEdit').addEventListener('click', () => { const acc = current(); if (acc) { close(); app().openAccountModal(acc); } });
    $('apDelete') && $('apDelete').addEventListener('click', async () => { const id = currentId; if (!id) return; await app().deleteAccount(id); if (!(app().decryptedAccounts || []).some(a => a.id === id)) close(); });
    // generator form
    $('accGenBtn') && $('accGenBtn').addEventListener('click', () => { const p = $('accGenPanel'); p.hidden = !p.hidden; if (!p.hidden) regen(); });
    ['accGenLen', 'accGenUpper', 'accGenLower', 'accGenNum', 'accGenSym', 'accGenAmb'].forEach(id => { const e = $(id); if (e) e.addEventListener('input', regen); });
    $('accGenRegen') && $('accGenRegen').addEventListener('click', regen);
    $('accGenUse') && $('accGenUse').addEventListener('click', useGenerated);
    const pf = $('accountPassword');
    if (pf) { pf.addEventListener('focus', () => { if (pf.dataset.suggested === '1') { try { pf.type = 'text'; pf.select(); } catch (_) { } } }); pf.addEventListener('input', () => { if (document.activeElement === pf && pf.dataset.suggested === '1' && pf.value !== lastGen) pf.dataset.suggested = '0'; }); pf.addEventListener('blur', () => { pf.type = 'password'; }); }
  });

  window.PassAuraAccountPage = { open, close, suggestForNew, regen, current, _gen: generate };
})();

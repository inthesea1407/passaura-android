/* Settings = 8 official sections. Level 0: the 8 sections. Level 1: the items of a section. Level 2: one item (a full screen).
 * The original cards (and every handler attached to them) are reused as-is: nothing is duplicated, nothing is removed.
 * "Link" items open an existing screen (e.g. Secure Send, the import guide) instead of repeating a setting.
 * Any visible card that is not assigned below is appended to the last-but-one section, so no feature can ever disappear. */
(function () {
  'use strict';
  var SECTIONS = [
    { id: 'security', icon: '🛡️', title: 'مركز الأمان والحماية', desc: 'القفل والحماية والتقارير وسجل النشاط.', items: [
      'securityWallCard', 'vaultSecurityCard', 'advancedProtectionCard', 'autoLockCard', 'autofillAuthCard', 'clipboardSecurityCard', 'travelModeCard', 'emergencyCard',
      'securityReportCard', 'widgetCard', 'paDashboardCard', 'paActivityCard', 'paAuditCard', 'appAnalysisCard'] },
    { id: 'accounts', icon: '🗂️', title: 'الحسابات وإدارة كلمات المرور', desc: 'إضافة الحسابات، 2FA، البحث وخريطة الترابط.', items: [
      'twoFaCard', 'formLayoutCard', 'autoSaveCard', 'siteIconsCard', 'paSearchCard', 'paMapCard'] },
    { id: 'backup', icon: '💾', title: 'النسخ الاحتياطي والنقل الآمن', desc: 'نسخ واستيراد ونقل بين الأجهزة.', items: [
      'backupGroupCard', 'nativeBackupCard', { link: 'csvGuide' }, 'identityCenterCard', 'secureTransferCard', 'paBackupToolsCard'] },
    { id: 'android', icon: '🤖', title: 'الملء التلقائي وتكامل Android', desc: 'الصلاحيات والملء التلقائي والكيبورد.', items: [
      'androidAutofillPermissionCard', 'androidNativePermissionsCard', { link: 'autofillAuth' }, 'paKeyboardCard'] },
    { id: 'vaults', icon: '🔐', title: 'الخزائن والأدوات الآمنة', desc: 'ملاحظات وملفات وجهات اتصال وCookies.', items: [
      'paSecureNotesCard', 'paFileVaultCard', 'paContactsCard', 'paClipboardCard', 'cookieVaultCard', 'paSubsCard', 'coinsCard'] },
    { id: 'look', icon: '🎨', title: 'التخصيص وتجربة الاستخدام', desc: 'الأيقونة والودجت والمظهر والإشعارات.', items: [
      'launcherIconSettingsCard', 'paWidgetStyleCard', 'themeCard', 'notificationsCard'] },
    { id: 'app', icon: '👤', title: 'الحساب والتطبيق والدعم', desc: 'الترخيص والتحديثات والتواصل والمطورين.', items: [
      'licenseInfoCard', { link: 'secureSend' }, 'contactCard', 'releaseNotesCard', 'feedbackCenterCard', 'paDevCard'] },
    { id: 'danger', icon: '⚠️', title: 'منطقة الخطر وإدارة البيانات', desc: 'السلة والاستعادة والحذف وإعادة الضبط.', danger: true, items: [
      'trashBinCard', { link: 'restore' }, 'dangerZoneCard'] }
  ];
  var LABEL = { dangerZoneCard: 'حذف البيانات نهائيًا وإعادة ضبط الخزنة' };
  var LINKS = {
    secureSend: { icon: '✉️', title: 'رسالة مشفّرة (Secure Send)', desc: 'أرسل سرًّا بعبارة مرور ومدة صلاحية.', run: function () { if (window.PassAuraSend) window.PassAuraSend.open(); } },
    csvGuide: { icon: '📥', title: 'دليل استيراد كلمات المرور', desc: 'خطوات النقل من 1Password وChrome وغيرهما.', card: 'backupGroupCard', click: 'csvGuideOpenBtn' },
    autofillAuth: { icon: '🔐', title: 'التحقق بالبصمة قبل الملء التلقائي', desc: 'رابط للإعداد الأصلي في مركز الأمان.', card: 'autofillAuthCard' },
    restore: { icon: '♻️', title: 'استعادة البيانات', desc: 'استيراد نسخة احتياطية أو ملف حسابات.', card: 'backupGroupCard' }
  };

  function init() {
    var tab = document.getElementById('settingsTab');
    if (!tab || tab.__spReady) return;
    tab.__spReady = true;

    var header = tab.querySelector('.section-header');
    var menu = document.createElement('div'); menu.id = 'settingsMenu'; menu.className = 'sp-menu-list'; menu.setAttribute('role', 'list');
    var bar = document.createElement('div'); bar.id = 'settingsPageBar'; bar.className = 'sp-bar'; bar.hidden = true;
    var back = document.createElement('button'); back.type = 'button'; back.className = 'sp-back'; back.setAttribute('aria-label', 'رجوع'); back.textContent = '›';
    var title = document.createElement('strong'); title.className = 'sp-title';
    bar.appendChild(back); bar.appendChild(title);
    if (header && header.parentNode === tab) { tab.insertBefore(menu, header.nextSibling); tab.insertBefore(bar, header); }
    else { tab.insertBefore(menu, tab.firstChild); tab.insertBefore(bar, tab.firstChild); }

    function topCards() {
      var all = Array.prototype.slice.call(tab.querySelectorAll('.settings-card'));
      var list = all.filter(function (c) { return !c.parentElement.closest('.settings-card'); });
      list.forEach(function (c) { if (!c.classList.contains('sp-card')) c.classList.add('sp-card'); });
      return list;
    }
    function hiddenCard(c) { return !c || c.hidden || c.style.display === 'none' || c.hasAttribute('data-pa-removed'); }
    function infoOf(c) {
      var h = c.querySelector('.settings-card-header') || c, icon = h.querySelector('.settings-icon'), h3 = h.querySelector('h3') || c.querySelector('h3'), p = h.querySelector('p');
      return { icon: icon ? icon.innerHTML.trim() : '', title: LABEL[c.id] || (h3 ? h3.textContent.replace(/\s+/g, ' ').trim() : 'قسم'), desc: p ? p.textContent.replace(/\s+/g, ' ').trim() : '' };
    }
    function setCls(el, name, on) { if (el.classList.contains(name) !== !!on) el.classList.toggle(name, !!on); }
    function mk(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
    function byId(id) { return document.getElementById(id); }

    // sections with their resolved, visible items (+ leftovers so nothing is ever lost)
    function resolved() {
      var assigned = {}; SECTIONS.forEach(function (s) { s.items.forEach(function (it) { if (typeof it === 'string') assigned[it] = true; }); });
      var extra = topCards().filter(function (c) { return !hiddenCard(c) && c.id && !assigned[c.id] && !/Screen$/.test(c.id); }).map(function (c) { return c.id; });
      var noId = topCards().filter(function (c) { return !hiddenCard(c) && !c.id; });
      return SECTIONS.map(function (s, idx) {
        var items = s.items.slice(); if (s.id === 'app') items = items.concat(extra);
        var list = [];
        items.forEach(function (it) {
          if (typeof it === 'string') { var c = byId(it); if (c && !hiddenCard(c)) list.push({ card: c }); }
          else { var L = LINKS[it.link]; if (L && (!L.card || !hiddenCard(byId(L.card)))) list.push({ link: L, key: it.link }); }
        });
        if (s.id === 'app') noId.forEach(function (c) { list.push({ card: c }); });
        return { def: s, items: list };
      });
    }

    var level = 0, curSection = null, pushed = 0, silent = false;
    function row(icon, ttl, desc, cls, fn, count) {
      var r = mk('button', 'sp-row' + (cls ? ' ' + cls : '')); r.type = 'button'; r.setAttribute('role', 'listitem');
      var ri = mk('span', 'sp-row-icon'); ri.innerHTML = icon; r.appendChild(ri);
      var text = mk('span', 'sp-row-text'); text.appendChild(mk('strong', null, ttl));
      if (desc) text.appendChild(mk('small', null, desc.length > 90 ? desc.slice(0, 88) + '…' : desc));
      r.appendChild(text);
      var arrow = mk('span', 'sp-row-arrow');                      // count + chevron share the row's last grid cell
      if (count != null) arrow.appendChild(mk('span', 'sp-count', String(count)));
      arrow.appendChild(mk('span', 'sp-chev', '‹')); r.appendChild(arrow); r.addEventListener('click', fn); return r;
    }
    function clearMenu() { while (menu.firstChild) menu.removeChild(menu.firstChild); }
    function showMenu() {
      level = 0; curSection = null; clearMenu(); closeAllCards(); setCls(tab, 'sp-page', false); setCls(tab, 'sp-section', false); if (!bar.hidden) bar.hidden = true; if (menu.hidden) menu.hidden = false;
      resolved().forEach(function (s) {
        if (!s.items.length) return;
        menu.appendChild(row(s.def.icon, s.def.title, s.def.desc, s.def.danger ? 'danger' : '', function () { openSection(s.def.id); }, s.items.length));
      });
    }
    function closeAllCards() { topCards().forEach(function (c) { if (c.classList.contains('sp-open')) c.classList.remove('sp-open'); }); }
    function push(lvl) { try { history.pushState({ sp: 1, lvl: lvl }, ''); pushed++; } catch (e) { } }
    function showSection(id) {
      var s = resolved().filter(function (x) { return x.def.id === id; })[0]; if (!s) return showMenu();
      level = 1; curSection = id; closeAllCards(); setCls(tab, 'sp-page', false); setCls(tab, 'sp-section', true); clearMenu(); if (menu.hidden) menu.hidden = false;
      title.textContent = s.def.title; if (bar.hidden) bar.hidden = false;
      s.items.forEach(function (it) {
        if (it.card) { var i = infoOf(it.card); menu.appendChild(row(i.icon, i.title, i.desc, s.def.danger ? 'danger' : '', function () { openCard(it.card); })); }
        else { var L = it.link; menu.appendChild(row(L.icon, L.title, L.desc, 'link', function () { runLink(L); })); }
      });
      try { window.scrollTo(0, 0); } catch (e) { }
    }
    function openSection(id) { push(1); showSection(id); }
    function openCard(card, silentPush) {
      closeAllCards(); setCls(card, 'sp-open', true); setCls(tab, 'sp-page', true); setCls(tab, 'sp-section', false); if (!menu.hidden) menu.hidden = true; level = 2;
      title.textContent = infoOf(card).title; if (bar.hidden) bar.hidden = false;
      if (!silentPush) push(2);
      try { tab.scrollIntoView({ block: 'start' }); window.scrollTo(0, 0); } catch (e) { }
    }
    function runLink(L) {
      if (L.run) { L.run(); return; }
      var c = byId(L.card); if (!c) return; openCard(c);
      if (L.click) setTimeout(function () { var b = byId(L.click); if (b && !b.hidden) b.click(); }, 60);
    }
    function stepBack() { if (level === 2) showSection(curSection); else if (level === 1) showMenu(); }
    function goBack() { if (level > 0 && history.state && history.state.sp) history.back(); else stepBack(); }
    function resetToMenu() {            // leaving the Settings tab: forget the open page and undo our history entries
      var n = pushed; pushed = 0; showMenu();
      if (n > 0) { silent = true; try { history.go(-n); } catch (e) { } setTimeout(function () { silent = false; }, 400); }
    }

    back.addEventListener('click', goBack);
    window.addEventListener('popstate', function () { if (silent) return; if (pushed > 0) pushed--; if (level > 0) stepBack(); });
    new MutationObserver(function () {
      var active = tab.classList.contains('active');
      if (active && level === 0) showMenu();
      if (!active && level > 0) resetToMenu();
    }).observe(tab, { attributes: true, attributeFilter: ['class'] });
    // cards that appear/disappear later (Android-only cards, edition gating)
    // Ignore changes made inside our own list/bar (the icon renderer rewrites those nodes) or we would rebuild forever.
    var rebuildTimer = null;
    new MutationObserver(function (muts) {
      var outside = muts.some(function (m) { var t = m.target; return !(menu.contains(t) || bar.contains(t) || t === menu || t === bar); });
      if (!outside) return;
      clearTimeout(rebuildTimer);
      rebuildTimer = setTimeout(function () {
        if (!tab.classList.contains('active')) return;
        if (level === 0) showMenu(); else if (level === 1) showSection(curSection);
      }, 80);
    }).observe(tab, { attributes: true, subtree: true, attributeFilter: ['style', 'hidden'] });

    // --- dark mode switch (same mechanism as the round button in the header)
    var dark = byId('themeDarkToggle');
    if (dark) {
      var syncDark = function () { dark.checked = document.documentElement.classList.contains('dark'); };
      syncDark();
      dark.addEventListener('change', function () {
        document.documentElement.classList.toggle('dark', dark.checked);
        try { localStorage.setItem('passaura_premium_dark', dark.checked ? '1' : '0'); } catch (e) { }
        try { if (window.PassAuraTheme) window.PassAuraTheme.setTheme(dark.checked ? 'dark' : 'light'); } catch (e) { }
      });
      new MutationObserver(syncDark).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    }

    showMenu();
    window.PassAuraSettingsScreens = {
      open: function (id) {                                   // e.g. notifications / coins open a specific item directly
        var c = byId(id); if (!c) return;
        var sec = resolved().filter(function (s) { return s.items.some(function (it) { return it.card === c; }); })[0];
        if (sec) { push(1); curSection = sec.def.id; }
        openCard(c);
      },
      openSection: openSection, back: goBack, sections: function () { return resolved().map(function (s) { return { id: s.def.id, title: s.def.title, items: s.items.map(function (it) { return it.card ? it.card.id || infoOf(it.card).title : 'link:' + it.key; }) }; }); }
    };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();

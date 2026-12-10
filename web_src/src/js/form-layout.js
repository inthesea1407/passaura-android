/* Customize the "add to vault" form: show/hide the optional fields and reorder the ones inside "advanced". Saved on the device only.
 * Name, e-mail/user name and password are always shown. Hidden fields keep any value an account already has (nothing is lost on save). */
(function () {
  'use strict';
  var KEY = 'pa_form_layout_v1', $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  // reorder:true -> lives in the "advanced" group (label + control are siblings), so CSS order works for it
  var BLOCKS = [
    { id: 'email', label: '👤 البريد / اسم المستخدم', ids: ['accountEmail'], group: true },
    { id: 'totp', label: '🔐 مفتاح المصادقة الثنائية (2FA)', ids: ['totpSecret'], group: true },
    { id: 'url', label: '🌐 الموقع / النطاق', ids: ['accountUrl'], reorder: true },
    { id: 'package', label: '📱 اسم الحزمة / التطبيق', ids: ['accountPackage'], extra: ['[data-for="accountPackage"]'], reorder: true },
    { id: 'notes', label: '📝 ملاحظات آمنة', ids: ['accountNotes'], reorder: true },
    { id: 'tags', label: '🏷️ الوسوم', ids: ['accountTags'], reorder: true },
    { id: 'category', label: '📂 التصنيف', ids: ['accountCategory'], reorder: true },
    { id: 'custom', label: '🧩 حقول مخصصة', ids: ['accountCustomFields'], reorder: true },
    { id: 'travel', label: '✈️ آمن للسفر', ids: ['accountSafeForTravel'], wrap: 'label', reorder: true },
    { id: 'generator', label: '🎲 مولّد كلمات المرور المدمج', ids: ['accGenBox'], self: true },
    { id: 'favorite', label: '⭐ المفضلة', ids: ['isFavorite'], wrap: 'label' }
  ];
  function load() { try { var v = JSON.parse(localStorage.getItem(KEY) || '{}'); return { hidden: Array.isArray(v.hidden) ? v.hidden : [], order: Array.isArray(v.order) ? v.order : [] }; } catch (e) { return { hidden: [], order: [] }; } }
  function save(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { } }
  // the nodes that make up one block
  function nodes(b) {
    var out = [];
    b.ids.forEach(function (id) {
      var n = $(id); if (!n) return;
      if (b.self) { out.push(n); return; }
      if (b.group) { var g = n.closest('.input-group'); if (g) out.push(g); return; }
      if (b.wrap) { var w = n.closest(b.wrap); if (w) out.push(w); return; }
      var lab = document.querySelector('label[for="' + id + '"]'); if (lab) out.push(lab); out.push(n);
    });
    (b.extra || []).forEach(function (q) { var n = document.querySelector(q); if (n) out.push(n); });
    return out;
  }
  function apply() {
    var s = load(), adv = document.querySelector('.advanced-account-fields');
    var orderIdx = {}; s.order.forEach(function (id, i) { orderIdx[id] = i; });
    var anyOrder = s.order.length > 0;
    if (adv) { adv.style.display = anyOrder ? 'flex' : ''; adv.style.flexDirection = anyOrder ? 'column' : ''; }
    BLOCKS.forEach(function (b, bi) {
      var hide = s.hidden.indexOf(b.id) >= 0;
      nodes(b).forEach(function (n) {
        n.style.display = hide ? 'none' : (n.dataset.paDisp || '');
        if (b.reorder) n.style.order = anyOrder ? String((orderIdx[b.id] != null ? orderIdx[b.id] : 50 + bi)) : '';
      });
    });
    // hide the whole advanced box when every field in it is hidden
    if (adv) { var allHidden = BLOCKS.filter(function (b) { return b.reorder; }).every(function (b) { return s.hidden.indexOf(b.id) >= 0; }); adv.style.display = allHidden ? 'none' : (anyOrder ? 'flex' : ''); }
  }

  var page = null, list = null;
  function build() {
    if (page) return;
    page = el('section', 'auth-page pv-page fl-page'); page.id = 'formLayoutPage'; page.setAttribute('role', 'dialog'); page.setAttribute('aria-modal', 'true'); page.hidden = true;
    var bar = el('header', 'auth-bar'), back = el('button', 'auth-back', '›'); back.type = 'button'; back.setAttribute('aria-label', 'رجوع'); back.addEventListener('click', close);
    var reset = el('button', 'auth-add fl-reset', '↺'); reset.type = 'button'; reset.title = 'إعادة الضبط'; reset.setAttribute('aria-label', 'إعادة الضبط');
    reset.addEventListener('click', function () { save({ hidden: [], order: [] }); apply(); render(); });
    bar.appendChild(back); bar.appendChild(el('strong', 'auth-title', 'تخصيص نموذج الإضافة')); bar.appendChild(reset);
    var body = el('div', 'auth-list pv-body');
    body.appendChild(el('p', 'ss-note', 'اختر ما يظهر في نموذج إضافة الحساب ورتّبه كما تحب. اسم الخدمة وكلمة المرور يظهران دائمًا، وكل ما عداهما اختياري (بعض المنصات لا تدعم اسم مستخدم). الحقول المخفية تحتفظ بقيمها إن كانت موجودة ولا يضيع منها شيء.'));
    var presets = el('div', 'pa-totp-tools');
    var simple = el('button', 'pa-totp-btn', '⚡ بسيط: المنصة + كلمة المرور فقط'), full = el('button', 'pa-totp-btn', '🧩 كامل'); simple.type = full.type = 'button';
    simple.addEventListener('click', function () { save({ hidden: BLOCKS.filter(function (b) { return b.id !== 'generator'; }).map(function (b) { return b.id; }), order: load().order }); apply(); render(); });
    full.addEventListener('click', function () { save({ hidden: [], order: load().order }); apply(); render(); });
    presets.appendChild(simple); presets.appendChild(full); body.appendChild(presets);
    list = el('div', 'fl-list'); body.appendChild(list);
    page.appendChild(bar); page.appendChild(body); document.body.appendChild(page);
  }
  function render() {
    if (!list) return; list.textContent = '';
    var s = load();
    var ordered = BLOCKS.slice().sort(function (a, b) {
      var ia = s.order.indexOf(a.id), ib = s.order.indexOf(b.id);
      if (ia < 0) ia = 50 + BLOCKS.indexOf(a); if (ib < 0) ib = 50 + BLOCKS.indexOf(b); return ia - ib;
    });
    var movable = ordered.filter(function (b) { return b.reorder; });
    ordered.forEach(function (b) {
      var row = el('div', 'fl-row'), sw = el('label', 'switch'), cb = el('input'); cb.type = 'checkbox'; cb.checked = s.hidden.indexOf(b.id) < 0;
      sw.appendChild(cb); sw.appendChild(el('span', 'slider'));
      cb.addEventListener('change', function () { var st = load(), i = st.hidden.indexOf(b.id); if (cb.checked && i >= 0) st.hidden.splice(i, 1); if (!cb.checked && i < 0) st.hidden.push(b.id); save(st); apply(); });
      row.appendChild(el('span', 'fl-name', b.label));
      if (b.reorder) {
        var mi = movable.indexOf(b), up = el('button', 'fl-mv', '↑'), dn = el('button', 'fl-mv', '↓'); up.type = dn.type = 'button';
        up.disabled = mi <= 0; dn.disabled = mi >= movable.length - 1;
        function move(d) { var ids = movable.map(function (x) { return x.id; }); var t = mi + d; var tmp = ids[mi]; ids[mi] = ids[t]; ids[t] = tmp; var st = load(); st.order = ids; save(st); apply(); render(); }
        up.addEventListener('click', function () { move(-1); }); dn.addEventListener('click', function () { move(1); });
        row.appendChild(up); row.appendChild(dn);
      }
      row.appendChild(sw); list.appendChild(row);
    });
  }
  function open() { build(); render(); page.hidden = false; document.documentElement.classList.add('auth-open'); }
  function close() { if (!page) return; page.hidden = true; document.documentElement.classList.remove('auth-open'); }
  // The older "نموذج حفظ كلمة المرور" card stored its choices under another key: carry them over once, then drop it.
  function migrateOld() {
    try {
      var raw = localStorage.getItem('passaura_form_fields'); if (!raw) return;
      var old = JSON.parse(raw), map = { accountUrl: 'url', accountNotes: 'notes', accountTags: 'tags', accountCategory: 'category', accountCustomFields: 'custom' };
      var s = load(); Object.keys(map).forEach(function (k) { if (old && old[k] === false && s.hidden.indexOf(map[k]) < 0) s.hidden.push(map[k]); });
      save(s); localStorage.removeItem('passaura_form_fields');
    } catch (e) { }
  }
  function init() { migrateOld(); apply(); var b = $('openFormLayoutBtn'); if (b && !b.__fl) { b.__fl = 1; b.addEventListener('click', open); } }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.PassAuraFormLayout = { open: open, close: close, apply: apply, blocks: BLOCKS };
})();

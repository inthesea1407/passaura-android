(function () {
  'use strict';
  function byId(id) { return document.getElementById(id); }
  function addText(tag, className, text) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    el.textContent = text == null ? '' : String(text);
    return el;
  }
  function loadLog() {
    try {
      if (window.PassAuraAndroid && typeof window.PassAuraAndroid.getUpdateLogJson === 'function') {
        return JSON.parse(window.PassAuraAndroid.getUpdateLogJson());
      }
    } catch (e) { console.error('[UpdateLog] Failed to load release history:', e); }
    return { releases: [] };
  }
  function render() {
    var panel = byId('releaseNotesScreen');
    var list = byId('releaseNotesList');
    var status = byId('releaseNotesStatus');
    if (!panel || !list || !status) return;
    list.replaceChildren();
    var data = loadLog();
    var releases = Array.isArray(data.releases) ? data.releases : [];
    if (!releases.length) {
      status.textContent = 'تعذر تحميل سجل التحديثات. تأكد من وجود ملف updates.json داخل أصول التطبيق.';
      return;
    }
    status.textContent = 'التحديثات المسجّلة في هذا الإصدار من التطبيق';
    releases.forEach(function (release) {
      var card = document.createElement('article');
      card.style.cssText = 'border:1px solid var(--border-color, #dbe5f0);border-radius:14px;padding:14px;background:var(--card-bg, rgba(127,160,200,.06));';
      var heading = document.createElement('div');
      heading.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;';
      heading.appendChild(addText('strong', '', 'الإصدار ' + (release.version || '—')));
      heading.appendChild(addText('small', '', release.date || ''));
      card.appendChild(heading);
      card.appendChild(addText('h4', '', release.title || 'تحديث'));
      var changes = Array.isArray(release.changes) ? release.changes : [];
      var ul = document.createElement('ul');
      ul.style.cssText = 'padding-inline-start:22px;margin:8px 0 0;line-height:1.8;';
      changes.forEach(function (change) { ul.appendChild(addText('li', '', change)); });
      card.appendChild(ul);
      list.appendChild(card);
    });
  }
  var KEY = 'pa.releaseNotes.on';
  function isOn() { try { return localStorage.getItem(KEY) === '1'; } catch (_) { return false; } }
  function setOn(on) { try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (_) { } }
  function apply(on) {
    var panel = byId('releaseNotesScreen'), toggle = byId('releaseNotesToggle');
    if (toggle) toggle.checked = !!on;
    if (!panel) return;
    if (on) { render(); panel.hidden = false; panel.style.display = 'block'; }
    else { panel.hidden = true; panel.style.display = 'none'; }
  }
  window.PassAuraUpdateLog = { isEnabled: isOn, releases: function () { var d = loadLog(); return Array.isArray(d.releases) ? d.releases : []; } };
  document.addEventListener('DOMContentLoaded', function () {
    var toggle = byId('releaseNotesToggle'), close = byId('closeReleaseNotesBtn');
    apply(isOn());
    if (toggle) toggle.addEventListener('change', function () { setOn(toggle.checked); apply(toggle.checked); window.dispatchEvent(new Event('passaura-updatelog-toggle')); });
    if (close) close.addEventListener('click', function () { setOn(false); apply(false); window.dispatchEvent(new Event('passaura-updatelog-toggle')); });
  });
})();

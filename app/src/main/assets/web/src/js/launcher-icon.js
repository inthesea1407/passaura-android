(function () {
  function bindLauncherIconButton() {
    var button = document.getElementById('chooseLauncherIconBtn');
    if (!button || button.__launcherBound) return;
    button.__launcherBound = true;
    button.addEventListener('click', function () {
      if (window.PassAuraAndroid && typeof window.PassAuraAndroid.showLauncherIconPicker === 'function') {
        window.PassAuraAndroid.showLauncherIconPicker();
      } else {
        alert('تبديل أيقونة التطبيق متاح داخل نسخة أندرويد المثبتة فقط.');
      }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindLauncherIconButton);
  else bindLauncherIconButton();
})();

// Logo images (inline onerror handlers are forbidden by the Content-Security-Policy).
(function () {
  function fallback(img) {
    img.style.display = 'none';
    var n = img.nextElementSibling;
    if (n && getComputedStyle(n).display === 'none') n.style.display = 'flex';
  }
  function bind() {
    var imgs = document.querySelectorAll('img[src="logo.png"]');
    for (var i = 0; i < imgs.length; i++) {
      (function (img) {
        img.addEventListener('error', function () { fallback(img); });
        if (img.complete && img.naturalWidth === 0) fallback(img);
      })(imgs[i]);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();
})();

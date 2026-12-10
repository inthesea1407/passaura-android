/* 3D vault animation (pure CSS 3D, no libraries). Premium edition only (PassAuraEdition.can('vault3d')).
 * PassAuraVault3D.play('open')  - the safe door swings open when the vault is unlocked.
 * PassAuraVault3D.play('save')  - a password card drops into the safe and the door closes when an account is saved.
 */
(function () {
  'use strict';
  var CSS = '.v3d{position:fixed;inset:0;z-index:99990;display:flex;align-items:center;justify-content:center;background:rgba(5,10,25,.72);perspective:900px;opacity:0;transition:opacity .25s}' +
    '.v3d.on{opacity:1}.v3d-scene{position:relative;width:170px;height:190px;transform-style:preserve-3d;transform:rotateX(-12deg) rotateY(-22deg)}' +
    '.v3d-body{position:absolute;inset:0;background:linear-gradient(145deg,#4b5563,#1f2937);border:3px solid #9ca3af;border-radius:14px;box-shadow:0 30px 60px rgba(0,0,0,.55),inset 0 0 40px rgba(0,0,0,.6)}' +
    '.v3d-inside{position:absolute;inset:10px;background:radial-gradient(circle at 50% 40%,#fcd34d,#92400e 70%);border-radius:8px;opacity:.9}' +
    '.v3d-door{position:absolute;inset:0;transform-origin:left center;transform-style:preserve-3d;background:linear-gradient(145deg,#6b7280,#374151);border:3px solid #d1d5db;border-radius:14px;transition:transform 1s cubic-bezier(.3,.7,.2,1);display:flex;align-items:center;justify-content:center;backface-visibility:hidden}' +
    '.v3d-wheel{width:72px;height:72px;border-radius:50%;border:6px solid #d4af37;position:relative;box-shadow:0 0 14px rgba(212,175,55,.6);transition:transform 1s}' +
    '.v3d-wheel:before,.v3d-wheel:after{content:"";position:absolute;left:50%;top:50%;width:6px;height:84px;margin:-42px 0 0 -3px;background:#d4af37;border-radius:3px}.v3d-wheel:after{transform:rotate(90deg)}' +
    '.v3d.open .v3d-door{transform:rotateY(-110deg)}.v3d.open .v3d-wheel{transform:rotate(360deg)}' +
    '.v3d-card{position:absolute;left:50%;top:-120px;width:110px;height:64px;margin-left:-55px;border-radius:10px;background:linear-gradient(135deg,#1F51AE,#6D28D9);color:#fff;font:700 13px/64px system-ui,sans-serif;text-align:center;box-shadow:0 8px 20px rgba(0,0,0,.5);transform:translateZ(30px);opacity:0}' +
    '.v3d.drop .v3d-card{animation:v3dDrop 1.1s ease-in forwards}@keyframes v3dDrop{0%{opacity:1;top:-120px;transform:translateZ(30px) rotate(-8deg)}70%{opacity:1;top:60px;transform:translateZ(8px) rotate(4deg) scale(.9)}100%{opacity:0;top:80px;transform:translateZ(0) scale(.6)}}' +
    '.v3d-label{position:absolute;left:0;right:0;bottom:-46px;text-align:center;color:#fff;font:600 15px system-ui,sans-serif}';
  var busy = false;
  function allowed() { try { return !window.PassAuraEdition || window.PassAuraEdition.can('vault3d'); } catch (_) { return true; } }
  function reduced() { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { return false; } }
  function play(kind, label) {
    if (busy || !allowed() || reduced()) return; busy = true;
    if (!document.getElementById('v3dCss')) { var s = document.createElement('style'); s.id = 'v3dCss'; s.textContent = CSS; document.head.appendChild(s); }
    var o = document.createElement('div'); o.className = 'v3d';
    o.innerHTML = '<div class="v3d-scene"><div class="v3d-body"></div><div class="v3d-inside"></div><div class="v3d-card"></div><div class="v3d-door"><div class="v3d-wheel"></div></div><div class="v3d-label"></div></div>';
    o.querySelector('.v3d-card').textContent = (label || 'PassAura').slice(0, 14);
    o.querySelector('.v3d-label').textContent = kind === 'save' ? 'تم الحفظ في الخزنة' : 'تم فتح الخزنة';
    document.body.appendChild(o); requestAnimationFrame(function () { o.classList.add('on'); });
    var open = function () { o.classList.add('open'); };
    if (kind === 'save') { setTimeout(open, 150); setTimeout(function () { o.classList.add('drop'); }, 900); setTimeout(function () { o.classList.remove('open'); }, 2100); setTimeout(end, 3100); }
    else { setTimeout(open, 200); setTimeout(end, 1900); }
    o.addEventListener('click', end);
    function end() { o.classList.remove('on'); setTimeout(function () { o.remove(); busy = false; }, 260); }
  }
  window.PassAuraVault3D = { play: play };
})();

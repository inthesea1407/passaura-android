/* PassAura "unlock" scene: a glossy 3D-style padlock (metal shackle, bevelled body, soft shadow) that lifts and swings open,
 * followed by a green confirmation ring. Drawn as plain SVG + SMIL (offline, no assets). Loaded after pa-motion-data.js,
 * so it replaces the older scene and survives tools/build_motion.py regeneration. PassAuraMotion.overlay('unlock', 1500) plays it. */
(function () {
  'use strict';
  var S = window.PA_MOTION_SCENES = window.PA_MOTION_SCENES || {};
  var T = 'dur="1600ms" begin="0s" fill="freeze" calcMode="spline"';
  S.unlock =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300" width="100%" height="100%" aria-hidden="true">' +
    '<defs>' +
    '<linearGradient id="pk3B" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7CC0FF"/><stop offset=".45" stop-color="#1B72FF"/><stop offset="1" stop-color="#0A3FBF"/></linearGradient>' +
    '<linearGradient id="pk3E" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".18" stop-color="#fff" stop-opacity="0"/><stop offset=".82" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#001a66" stop-opacity=".45"/></linearGradient>' +
    '<linearGradient id="pk3S" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8896AD"/><stop offset=".3" stop-color="#F4F8FF"/><stop offset=".55" stop-color="#C3CFE0"/><stop offset="1" stop-color="#6B7A94"/></linearGradient>' +
    '<radialGradient id="pk3K" cx=".5" cy=".4" r=".7"><stop offset="0" stop-color="#0A1F5C"/><stop offset="1" stop-color="#020B2E"/></radialGradient>' +
    '<filter id="pk3Bl" x="-30%" y="-300%" width="160%" height="700%"><feGaussianBlur stdDeviation="5"/></filter>' +
    '</defs>' +
    '<g><animate attributeName="opacity" dur="1600ms" begin="0s" values="0;1;1" keyTimes="0;0.1;1" fill="freeze"/>' +
    // floor shadow
    '<ellipse cx="150" cy="252" rx="62" ry="9" fill="#000" opacity=".28" filter="url(#pk3Bl)"/>' +
    // confirmation ring
    '<circle cx="150" cy="192" r="46" fill="none" stroke="#34D27B" stroke-width="5" opacity="0">' +
    '<animate attributeName="r" ' + T + ' values="46;46;112" keyTimes="0;0.42;1" keySplines="0 0 1 1;0.2 0.7 0.3 1"/>' +
    '<animate attributeName="opacity" ' + T + ' values="0;0;0.85;0" keyTimes="0;0.42;0.5;1" keySplines="0 0 1 1;0 0 1 1;0.4 0 0.6 1"/></circle>' +
    // shackle (brushed metal): lifts, then swings open around its left foot
    '<g><animateTransform attributeName="transform" type="translate" ' + T + ' values="0 0;0 0;0 -20;0 -20" keyTimes="0;0.26;0.46;1" keySplines="0 0 1 1;0.2 0.8 0.2 1;0 0 1 1"/>' +
    '<g><animateTransform attributeName="transform" type="rotate" ' + T + ' values="0 112 142;0 112 142;-42 112 142;-42 112 142" keyTimes="0;0.4;0.68;1" keySplines="0 0 1 1;0.3 1 0.5 1;0 0 1 1"/>' +
    '<path d="M112 146V108a38 38 0 0 1 76 0V146" fill="none" stroke="#3A4560" stroke-opacity=".35" stroke-width="21" stroke-linecap="round" transform="translate(2 3)"/>' +
    '<path d="M112 146V108a38 38 0 0 1 76 0V146" fill="none" stroke="url(#pk3S)" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<path d="M108 140V108a42 42 0 0 1 28-39" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="3.5" stroke-linecap="round"/></g></g>' +
    // body (bevelled, glossy)
    '<g><animateTransform attributeName="transform" type="translate" ' + T + ' values="0 0;0 0;0 3;0 0" keyTimes="0;0.4;0.5;0.62" keySplines="0 0 1 1;0.3 0 0.5 1;0.3 0 0.5 1"/>' +
    '<rect x="88" y="142" width="124" height="104" rx="26" fill="#05235F" opacity=".55" transform="translate(0 5)"/>' +
    '<rect x="88" y="142" width="124" height="104" rx="26" fill="url(#pk3B)"/>' +
    '<rect x="88" y="142" width="124" height="104" rx="26" fill="url(#pk3E)"/>' +
    '<rect x="89.5" y="143.5" width="121" height="101" rx="24.5" fill="none" stroke="#fff" stroke-opacity=".42" stroke-width="2"/>' +
    '<path d="M104 156c14-8 78-8 92 0" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="5" stroke-linecap="round"/>' +
    '<rect x="136" y="170" width="28" height="48" rx="14" fill="#0A3FBF" opacity=".45"/>' +
    '<circle cx="150" cy="190" r="12" fill="url(#pk3K)" stroke="#9CCBFF" stroke-opacity=".7" stroke-width="1.5"/>' +
    '<rect x="146" y="194" width="8" height="21" rx="4" fill="url(#pk3K)"/>' +
    '</g>' +
    '</g></svg>';
})();

/* PassAura icon set: every emoji shown in the app is replaced by an SVG drawn in the PassAura identity
 * (rounded line icons, blue gradient #245cc1 -> #74a2ef, soft blue fill; green / red / amber only where the meaning needs it).
 * How: text nodes (also the ones the app creates later: toasts, lists, buttons) are scanned and each emoji becomes an inline <svg class="pa-ic">.
 * Emoji inside <option>, <textarea>, <input>, placeholder / title attributes cannot hold an SVG, so they are removed there.
 * Typographic symbols (arrows, check marks, stars drawn as text) are left alone. Unknown emoji become the PassAura spark icon.
 * Add an icon: put its drawing in ICONS and its emoji in MAP.
 */
(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  var TONES = {
    b: { s: 'url(#paG)', f: 'url(#paF_b)', k: '#3b72dc', a: '#8fb6f7' },
    g: { s: '#16a36a', f: 'url(#paF_g)', k: '#16a36a', a: '#63d3a6' },
    r: { s: '#e5484d', f: 'url(#paF_r)', k: '#e5484d', a: '#f59a9d' },
    a: { s: '#e89a10', f: 'url(#paF_a)', k: '#f0a020', a: '#f7c869' },
    o: { s: '#ee6f1e', f: 'url(#paF_o)', k: '#ee6f1e', a: '#f7a874' },
    p: { s: '#7c5cf0', f: 'url(#paF_p)', k: '#7c5cf0', a: '#b09df7' },
    y: { s: '#c98300', f: 'url(#paGold)', k: '#f2b233', a: '#e8b84e' }
  };

  // Drawings on a 24x24 grid. fill="F" = soft fill, fill="K" = solid. Everything else is stroke only.
  var ICONS = {
    warn: '<path d="M12 3.5 21.5 20h-19z" fill="F"/><path d="M12 10v4.5"/><path d="M12 17.6v.01"/>',
    xc: '<circle cx="12" cy="12" r="9" fill="F"/><path d="m8.8 8.8 6.4 6.4M15.2 8.8l-6.4 6.4"/>',
    ckc: '<circle cx="12" cy="12" r="9" fill="F"/><path d="m8 12.4 2.7 2.7L16.2 9.5"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="3" fill="F"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/><path d="M12 14.6v2.2"/>',
    lockk: '<rect x="5" y="10.5" width="14" height="10" rx="3" fill="F"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/><circle cx="12" cy="15" r="1.5" fill="K" stroke="none"/><path d="M12 16v1.8"/>',
    unlock: '<rect x="5" y="10.5" width="14" height="10" rx="3" fill="F"/><path d="M8 10.5V8a4 4 0 0 1 7.6-1.7"/><path d="M12 14.6v2.2"/>',
    shield: '<path d="M12 3 19.5 6v5.3c0 4.8-3.1 8.2-7.5 9.7-4.4-1.5-7.5-4.9-7.5-9.7V6z" fill="F"/><path d="m8.8 12 2.2 2.2 4.2-4.4"/>',
    key: '<circle cx="6.8" cy="12" r="3.9" fill="F"/><circle cx="6.8" cy="12" r="1.1" fill="K" stroke="none"/><path d="M10.7 10.6h9.7a.6.6 0 0 1 .6.6V16h-2.15a1.2 1.2 0 0 0-2.4 0H14.3v-2.6h-3.6" fill="F"/>',
    siren: '<path d="M7 17v-5a5 5 0 0 1 10 0v5z" fill="F"/><path d="M5 17h14v3H5z"/><path d="M12 3v1.6M4.4 6.6l1.2 1M19.6 6.6l-1.2 1"/>',
    clip: '<rect x="5" y="5" width="14" height="16" rx="3" fill="F"/><path d="M9 5V3.5h6V5"/><path d="M9 11.5h6M9 15.5h4"/>',
    globe: '<circle cx="12" cy="12" r="9" fill="F"/><path d="M3 12h18"/><path d="M12 3c3.2 3 3.2 15 0 18-3.2-3-3.2-15 0-18z"/>',
    refresh: '<path d="M19.5 10.5A8 8 0 0 0 5.8 7L4 9"/><path d="M4 4.5V9h4.5"/><path d="M4.5 13.5A8 8 0 0 0 18.2 17L20 15"/><path d="M20 19.5V15h-4.5"/>',
    trash: '<path d="M6 7.5 7 19a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-11.5z" fill="F"/><path d="M4 7.5h16M9.5 7.5V4.5h5v3"/><path d="M10 11.5v5M14 11.5v5"/>',
    dl: '<path d="M12 4v11"/><path d="m7.5 11 4.5 4.5 4.5-4.5"/><path d="M5 20h14"/>',
    ul: '<path d="M12 16V5"/><path d="m7.5 9 4.5-4.5L16.5 9"/><path d="M5 20h14"/>',
    hour: '<path d="M7 3.5h10M7 20.5h10" /><path d="M8 3.5c0 5 4 6 4 8.5s-4 3.5-4 8.5M16 3.5c0 5-4 6-4 8.5s4 3.5 4 8.5" fill="F"/>',
    save: '<path d="M5 4h11l3 3v13H5z" fill="F"/><path d="M8 4v5h7V4"/><path d="M8 20v-6h8v6"/>',
    point: '<path d="M9.5 11V5.2a1.6 1.6 0 0 1 3.2 0V11" /><path d="M12.7 10.2a1.5 1.5 0 0 1 3 0M15.7 11.2a1.5 1.5 0 0 1 3 0V15c0 3-2.3 5.5-5.4 5.5h-1.4a4.4 4.4 0 0 1-3.3-1.5L5.3 14.8a1.5 1.5 0 0 1 2.3-1.9L9.5 15" fill="F"/>',
    chart: '<path d="M5 20V11M12 20V4M19 20v-7"/><path d="M3 20h18"/>',
    search: '<circle cx="10.8" cy="10.8" r="6.3" fill="F"/><path d="m15.6 15.6 5 5"/>',
    gear: '<circle cx="12" cy="12" r="5.4" fill="F"/><circle cx="12" cy="12" r="2.1"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    plusc: '<circle cx="12" cy="12" r="9" fill="F"/><path d="M12 8v8M8 12h8"/>',
    minus: '<path d="M5 12h14"/>',
    recycle: '<path d="M7 7h7.5a4 4 0 0 1 3 6.6"/><path d="M17 17H9.5a4 4 0 0 1-3-6.6"/><path d="m9.5 3.8-3 3.2 3 3.2M14.5 20.2l3-3.2-3-3.2"/>',
    plane: '<path d="M21 3 3 10.6l7 2.8 2.8 7z" fill="F"/><path d="m10 13.4 11-10.4"/>',
    bolt: '<path d="M13.2 3 5.5 13.4h5.6L10.2 21l8.3-10.8h-5.7z" fill="F"/>',
    card: '<rect x="3" y="5.5" width="18" height="13" rx="3" fill="F"/><path d="M3 10h18M7 15h3"/>',
    note: '<path d="M6 3.5h8.5L19 8v12.5H6z" fill="F"/><path d="M14 3.5V8h5"/><path d="M9 12.5h7M9 16.5h5"/>',
    phone: '<rect x="7" y="2.8" width="10" height="18.4" rx="2.8" fill="F"/><path d="M11 18h2"/>',
    user: '<circle cx="12" cy="8" r="3.8" fill="F"/><path d="M4.8 20.2a7.2 7.2 0 0 1 14.4 0"/>',
    users: '<circle cx="9" cy="8.5" r="3.3" fill="F"/><path d="M2.8 19.8a6.2 6.2 0 0 1 12.4 0"/><path d="M15.4 5.4a3.2 3.2 0 0 1 0 6.2M17 14.2a6 6 0 0 1 4.2 5.6"/>',
    star: '<path d="m12 3.2 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17.2l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" fill="F"/>',
    dot: '<circle cx="12" cy="12" r="6.2" fill="K" stroke="none"/><circle cx="12" cy="12" r="8.6" opacity=".35"/>',
    folder: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2.2h7.5A2.5 2.5 0 0 1 21 9.7v7.8A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5z" fill="F"/>',
    archive: '<rect x="3.5" y="4" width="17" height="5" rx="1.6" fill="F"/><path d="M5 9v9.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V9"/><path d="M10 13h4"/>',
    pencil: '<path d="m4 20 .9-4.2L16.5 4.2a2.2 2.2 0 0 1 3.1 3.1L8 19z" fill="F"/><path d="m14.3 6.4 3.3 3.3"/>',
    bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.6 2H4.4z" fill="F"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
    mega: '<path d="M4 10v4h3.2L15 18.5v-13L7.2 10z" fill="F"/><path d="M18.2 9a4.2 4.2 0 0 1 0 6"/>',
    play: '<path d="M8 5.2v13.6L19 12z" fill="F"/>',
    cloud: '<path d="M7.2 18.5a4.6 4.6 0 0 1-.6-9.2A6.2 6.2 0 0 1 18.4 10.6a4 4 0 0 1-.6 7.9z" fill="F"/>',
    cpu: '<rect x="6.5" y="6.5" width="11" height="11" rx="2.5" fill="F"/><rect x="9.8" y="9.8" width="4.4" height="4.4" rx="1"/><path d="M9.5 3v3.5M14.5 3v3.5M9.5 17.5V21M14.5 17.5V21M3 9.5h3.5M3 14.5h3.5M17.5 9.5H21M17.5 14.5H21"/>',
    dice: '<rect x="4" y="4" width="16" height="16" rx="4" fill="F"/><circle cx="9" cy="9" r="1.2" fill="K" stroke="none"/><circle cx="15" cy="9" r="1.2" fill="K" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="K" stroke="none"/><circle cx="9" cy="15" r="1.2" fill="K" stroke="none"/><circle cx="15" cy="15" r="1.2" fill="K" stroke="none"/>',
    link: '<path d="M10.2 13.8a4 4 0 0 0 5.6 0l3-3a4 4 0 0 0-5.6-5.6l-1 1"/><path d="M13.8 10.2a4 4 0 0 0-5.6 0l-3 3a4 4 0 0 0 5.6 5.6l1-1"/>',
    repeat: '<path d="M4 11V9.5A3.5 3.5 0 0 1 7.5 6H19"/><path d="m16 3 3 3-3 3"/><path d="M20 13v1.5a3.5 3.5 0 0 1-3.5 3.5H5"/><path d="m8 21-3-3 3-3"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" fill="F"/><circle cx="12" cy="12" r="2.8"/>',
    eyeoff: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" fill="F"/><circle cx="12" cy="12" r="2.8"/><path d="m4 4 16 16"/>',
    coin: '<circle cx="12" cy="12" r="9" fill="F"/><circle cx="12" cy="12" r="5.6"/><path d="M12 9v6M10.2 10.4c.5-.9 3.6-.9 3.6.5s-3.6.9-3.6 2.3 3.1 1.4 3.6.5" stroke-width="1.3"/>',
    chat: '<path d="M4 5.5h16v11H10l-4.5 3.6v-3.6H4z" fill="F"/><path d="M8 10h8M8 13h5"/>',
    flask: '<path d="M9.5 3.5h5M10.3 3.5v6L5 18.6a1.6 1.6 0 0 0 1.4 2.4h11.2a1.6 1.6 0 0 0 1.4-2.4l-5.3-9.1v-6" fill="F"/><path d="M7.8 15h8.4"/>',
    finger: '<path d="M6 10.5a6 6 0 0 1 12 0c0 3.2.2 6-1.4 9"/><path d="M9 11a3 3 0 0 1 6 0c0 3 0 5.2-1 7.8"/><path d="M12 11.5c0 3 0 4.5-.6 6.5"/><path d="M3.8 9a8.5 8.5 0 0 1 16.4 0"/>',
    palette: '<path d="M12 3.2a8.8 8.8 0 1 0 0 17.6c1.6 0 2.2-1.1 1.7-2.4-.5-1.3.4-2.3 1.8-2.3H17a4 4 0 0 0 4-4C21 6.6 17 3.2 12 3.2z" fill="F"/><circle cx="8" cy="11" r="1" fill="K" stroke="none"/><circle cx="11" cy="7.8" r="1" fill="K" stroke="none"/><circle cx="15.3" cy="8.6" r="1" fill="K" stroke="none"/>',
    cookie: '<path d="M12 3.2a8.8 8.8 0 1 0 8.8 8.8 4 4 0 0 1-4-4 4 4 0 0 1-4.8-4.8z" fill="F"/><circle cx="9" cy="11" r="1" fill="K" stroke="none"/><circle cx="12.5" cy="15.5" r="1" fill="K" stroke="none"/><circle cx="8.5" cy="15" r=".8" fill="K" stroke="none"/>',
    receipt: '<path d="M6 3.5h12v17l-3-2-3 2-3-2-3 2z" fill="F"/><path d="M9 8.5h6M9 12h6"/>',
    file: '<path d="M6 3.5h8.5L19 8v12.5H6z" fill="F"/><path d="M14 3.5V8h5"/>',
    wrench: '<path d="M14.8 4.6a4.4 4.4 0 0 0-4.5 5.7L4.2 16.4a2.1 2.1 0 0 0 3 3l6.1-6.1a4.4 4.4 0 0 0 5.7-4.5l-2.7 2.7-2.3-.6-.6-2.3z" fill="F"/>',
    toolbox: '<rect x="3" y="8" width="18" height="12" rx="2.5" fill="F"/><path d="M9 8V6.4A1.4 1.4 0 0 1 10.4 5h3.2A1.4 1.4 0 0 1 15 6.4V8M3 13.5h18M10.5 13.5v2h3v-2"/>',
    bulb: '<path d="M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.2h5c0-.9.4-1.7 1.1-2.2A6 6 0 0 0 12 3z" fill="F"/><path d="M9.8 18.5h4.4M10.6 21h2.8"/>',
    ban: '<circle cx="12" cy="12" r="9" fill="F"/><path d="m5.7 5.7 12.6 12.6"/>',
    home: '<path d="M4 11.2 12 4l8 7.2V19a1.2 1.2 0 0 1-1.2 1.2H15v-6H9v6H5.2A1.2 1.2 0 0 1 4 19z" fill="F"/>',
    clock: '<circle cx="12" cy="12" r="9" fill="F"/><path d="M12 7v5.2l3.2 2"/>',
    book: '<path d="M5 4.5h10.5A2.5 2.5 0 0 1 18 7v13H7.5A2.5 2.5 0 0 1 5 17.5z" fill="F"/><path d="M5 17.5A2.5 2.5 0 0 1 7.5 15H18"/>',
    wave: '<path d="M3 9c3-3 6 3 9 0s6 3 9 0M3 15c3-3 6 3 9 0s6 3 9 0"/>',
    wifi: '<path d="M4.5 9.5a11 11 0 0 1 15 0M7.5 12.8a6.8 6.8 0 0 1 9 0M10.2 16a3 3 0 0 1 3.6 0"/><path d="M12 19.2v.01"/>',
    idcard: '<rect x="3" y="5.5" width="18" height="13" rx="3" fill="F"/><circle cx="9" cy="11.2" r="2"/><path d="M5.8 16c.6-1.6 1.7-2.3 3.2-2.3s2.6.7 3.2 2.3M14.5 10.5H18M14.5 14H17"/>',
    image: '<rect x="3" y="4.5" width="18" height="15" rx="3" fill="F"/><circle cx="9" cy="10" r="1.8"/><path d="m4 17 5-4.8 3.8 3.6 3-2.8L20 17"/>',
    camera: '<path d="M4 8.5h3l1.8-2.7h6.4L17 8.5h3v10.5H4z" fill="F"/><circle cx="12" cy="13.6" r="3.4"/>',
    puzzle: '<path d="M5 8.5h4V6.6a2.1 2.1 0 1 1 4.2 0v1.9h4v4h-1.9a2.1 2.1 0 1 0 0 4.2h1.9v3.8H5z" fill="F"/>',
    rocket: '<path d="M12 3c3.2 2 5 5 5 9l-2.2 3.4H9.2L7 12c0-4 1.8-7 5-9z" fill="F"/><circle cx="12" cy="10" r="1.6"/><path d="m9.2 15.4-3 3M14.8 15.4l3 3M12 18.4V21"/>',
    party: '<path d="m4 20 4-11 7 7z" fill="F"/><path d="M14 5l1 2.2M18.2 8.2l2.2-.9M17 3v.01M20.5 12.5v.01M13 11l3-3"/>',
    gift: '<rect x="4" y="10" width="16" height="10.5" rx="1.8" fill="F"/><path d="M3 7h18v3H3zM12 7v13.5"/><path d="M12 7c-2.8 0-4-3-2-4s3.2 1.6 2 4zm0 0c2.8 0 4-3 2-4s-3.2 1.6-2 4z"/>',
    mask: '<path d="M4 5.5h9v6.8a4.5 4.5 0 0 1-9 0z" fill="F"/><path d="M11 9h9v6.8a4.5 4.5 0 0 1-9 0z"/><path d="M6.4 10.2h.01M10.6 10.2h.01"/>',
    spark: '<path d="M12 3c.6 4.4 2.2 6 6.6 6.6-4.4.6-6 2.2-6.6 6.6-.6-4.4-2.2-6-6.6-6.6C9.8 9 11.4 7.4 12 3z" fill="F"/><path d="M18.5 15.5v4M16.5 17.5h4"/>',
    mail: '<rect x="3" y="5.5" width="18" height="13" rx="3" fill="F"/><path d="m3.5 7.5 8.5 6 8.5-6"/>',
    bank: '<path d="M3 9.5 12 4l9 5.5z" fill="F"/><path d="M5.5 11v7M10 11v7M14 11v7M18.5 11v7M3.5 20.5h17"/>',
    cart: '<path d="M3 4.5h3l2.4 10.5h9.2l1.9-7.5H7" fill="F"/><circle cx="9.5" cy="19" r="1.4"/><circle cx="17" cy="19" r="1.4"/>',
    window: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5" fill="F"/><path d="M12 4.5v15M3.5 12h17"/>',
    buoy: '<circle cx="12" cy="12" r="9" fill="F"/><circle cx="12" cy="12" r="3.8"/><path d="m5.6 5.6 3.7 3.7M14.7 14.7l3.7 3.7M18.4 5.6l-3.7 3.7M9.3 14.7l-3.7 3.7"/>',
    shades: '<path d="M3 10.5h18"/><path d="M4.8 10.5v3.2a3.2 3.2 0 0 0 6.4 0v-3.2M12.8 10.5v3.2a3.2 3.2 0 0 0 6.4 0v-3.2" fill="F"/>',
    tag: '<path d="M3.5 12.2V4.8a1.3 1.3 0 0 1 1.3-1.3h7.4L20.6 12 12 20.6z" fill="F"/><circle cx="8" cy="8" r="1.3" fill="K" stroke="none"/>',
    moon: '<path d="M20 14.2A8 8 0 1 1 9.8 4a6.5 6.5 0 0 0 10.2 10.2z" fill="F"/>',
    sun: '<circle cx="12" cy="12" r="4.2" fill="F"/><path d="M12 2.8v2.2M12 19v2.2M2.8 12H5M19 12h2.2M5.5 5.5l1.5 1.5M17 17l1.5 1.5M5.5 18.5 7 17M17 7l1.5-1.5"/>',
    monitor: '<rect x="3" y="4" width="18" height="12.5" rx="2.5" fill="F"/><path d="M8 20h8M12 16.5V20"/>',
    leaf: '<path d="M5 19c0-8 5-14 15-15-1 10-7 15-15 15z" fill="F"/><path d="m5 19 8-8"/>',
    package: '<path d="M12 3 20 7v10l-8 4-8-4V7z" fill="F"/><path d="m4 7 8 4 8-4M12 11v10"/>',
    branch: '<circle cx="6.5" cy="5.5" r="2.2" fill="F"/><circle cx="6.5" cy="18.5" r="2.2" fill="F"/><circle cx="17.5" cy="10.5" r="2.2" fill="F"/><path d="M6.5 7.7v8.6M8.3 10.5h7"/>',
    compass: '<circle cx="12" cy="12" r="9" fill="F"/><path d="m15.8 8.2-2.2 5.4-5.4 2.2 2.2-5.4z"/>',
    money: '<path d="M9 3.5h6l-1.6 3h-2.8z" fill="F"/><path d="M8.6 6.5C5.4 10 4.2 13 4.2 15.6c0 3.4 3.5 5.4 7.8 5.4s7.8-2 7.8-5.4c0-2.6-1.2-5.6-4.4-9.1"/><path d="M12 11v7M10 13c.4-.9 3.6-.9 3.6.5S10 15 10 16.5s3.2 1.4 3.6.5" stroke-width="1.3"/>',
    broom: '<path d="m14.5 4 5.5 5.5M12.5 7l4.5 4.5-8.2 8.2H4v-4.8z" fill="F"/>',
    help: '<circle cx="12" cy="12" r="9" fill="F"/><path d="M9.3 9.6a2.8 2.8 0 1 1 3.9 2.6c-.8.4-1.2 1-1.2 1.8"/><path d="M12 17v.01"/>',
    scale: '<path d="M12 4v16M6 20h12M5 7h14"/><path d="m5 7-3 7h6zM19 7l-3 7h6z" fill="F"/>',
    target: '<circle cx="12" cy="12" r="9" fill="F"/><circle cx="12" cy="12" r="5.2"/><circle cx="12" cy="12" r="1.4" fill="K" stroke="none"/>',
    laptop: '<rect x="5" y="5.5" width="14" height="10" rx="2" fill="F"/><path d="M2.8 19h18.4"/>',
    web: '<circle cx="12" cy="12" r="9" fill="F"/><circle cx="12" cy="12" r="4.6"/><path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6 5.6 18.4"/>',
    flame: '<path d="M12.2 3c.6 3.8 5 5.1 5 10a5.2 5.2 0 0 1-10.4 0c0-2.1 1-3.6 2.2-4.6.1 2 .9 3.2 2.1 3.5-.6-3.2-.4-5.5 1.1-8.9z" fill="F"/>',
    clipx: '<path d="m19.8 11-8 8a5 5 0 0 1-7.1-7.1l9-9a3.4 3.4 0 0 1 4.8 4.8l-9 9a1.9 1.9 0 0 1-2.7-2.7l7.4-7.4"/>',
    cross: '<path d="M9.3 4h5.4v5.3H20v5.4h-5.3V20H9.3v-5.3H4V9.3h5.3z" fill="F"/>',
    keyboard: '<rect x="2.8" y="6" width="18.4" height="12" rx="2.5" fill="F"/><path d="M6.5 10h.01M10 10h.01M14 10h.01M17.5 10h.01M7.5 14h9"/>',
    flag: '<path d="M5.5 21V4M5.5 4.5h11l-2.2 4 2.2 4h-11" fill="F"/>',
    ckk: '<path d="m5.5 12.6 4.2 4.2 8.8-9.2"/>',
    xk: '<path d="m6.5 6.5 11 11M17.5 6.5l-11 11"/>',
    starline: '<path d="m12 3.2 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17.2l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
    grid: '<rect x="4" y="4" width="7" height="7" rx="2" fill="F"/><rect x="13" y="4" width="7" height="7" rx="2" fill="F"/><rect x="4" y="13" width="7" height="7" rx="2" fill="F"/><rect x="13" y="13" width="7" height="7" rx="2" fill="F"/>',
    arrowr: '<path d="M4.5 12h15M14 6.5l5.5 5.5-5.5 5.5"/>',
    arrowl: '<path d="M19.5 12h-15M10 6.5 4.5 12l5.5 5.5"/>',
    arrowur: '<path d="M7 17 17 7M8.5 7H17v8.5"/>',
    arrowlr: '<path d="M3.5 12h17M8 7.5 3.5 12 8 16.5M16 7.5l4.5 4.5-4.5 4.5"/>',
    cmd: '<path d="M9 9V6.5A2.5 2.5 0 1 0 6.5 9H9zm0 0h6m-6 0v6m6-6V6.5A2.5 2.5 0 1 1 17.5 9H15zm0 0v6m0 0v2.5a2.5 2.5 0 1 0 2.5-2.5H15zm0 0H9m0 0v2.5A2.5 2.5 0 1 1 6.5 15H9z"/>',
    arrowd: '<path d="M12 4.5v14M6.5 13l5.5 5.5 5.5-5.5"/>',
    arrowu: '<path d="M12 19.5v-14M6.5 11 12 5.5l5.5 5.5"/>'
  };

  var ICONS2 = {
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="3" fill="F"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/><circle cx="12" cy="15.2" r="1.4" fill="K" stroke="none"/><path d="M12 16.4v1.8" stroke="A"/>',
    lockk: '<rect x="5" y="10.5" width="14" height="10" rx="3" fill="F"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/><circle cx="12" cy="15.2" r="1.4" fill="K" stroke="none"/><path d="M12 16.4v1.8" stroke="A"/>',
    unlock: '<rect x="5" y="10.5" width="14" height="10" rx="3" fill="F"/><path d="M8 10.5V8a4 4 0 0 1 7.6-1.7"/><circle cx="12" cy="15.2" r="1.4" fill="K" stroke="none"/><path d="M12 16.4v1.8" stroke="A"/>',
    key: '<circle cx="6.8" cy="12" r="3.9" fill="F"/><circle cx="6.8" cy="12" r="1.1" fill="K" stroke="none"/><path d="M10.7 10.6h9.7a.6.6 0 0 1 .6.6V16h-2.15a1.2 1.2 0 0 0-2.4 0H14.3v-2.6h-3.6" fill="F"/>',
    shield: '<path d="M12 3 19.5 6v5.3c0 4.8-3.1 8.2-7.5 9.7-4.4-1.5-7.5-4.9-7.5-9.7V6z" fill="F"/><path d="m8.8 12 2.2 2.2 4.2-4.4" stroke="A" stroke-width="2"/>',
    gear: '<circle cx="12" cy="12" r="5.4" fill="F"/><circle cx="12" cy="12" r="2.1" stroke="A"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>',
    trash: '<path d="M6 7.5 7 19a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-11.5z" fill="F"/><path d="M4 7.5h16M9.5 7.5V4.5h5v3"/><path d="M10 11.5v5M14 11.5v5" stroke="A"/>',
    clip: '<rect x="5" y="5" width="14" height="16" rx="3" fill="F"/><path d="M9 5V3.5h6V5"/><path d="M9 11.5h6M9 15.5h4" stroke="A"/>',
    note: '<path d="M6 3.5h8.5L19 8v12.5H6z" fill="F"/><path d="M14 3.5V8h5"/><path d="M9 12.5h7M9 16.5h5" stroke="A"/>',
    card: '<rect x="3" y="5.5" width="18" height="13" rx="3" fill="F"/><path d="M3 10h18" stroke="A"/><path d="M7 15h3"/>',
    chat: '<path d="M4 5.5h16v11H10l-4.5 3.6v-3.6H4z" fill="F"/><path d="M8 10h8M8 13h5" stroke="A"/>',
    globe: '<circle cx="12" cy="12" r="9" fill="F"/><path d="M3 12h18" stroke="A"/><path d="M12 3c3.2 3 3.2 15 0 18-3.2-3-3.2-15 0-18z" stroke="A"/>',
    mail: '<rect x="3" y="5.5" width="18" height="13" rx="3" fill="F"/><path d="m3.5 7.5 8.5 6 8.5-6" stroke="A"/>',
    bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.6 2H4.4z" fill="F"/><path d="M10 20.5a2 2 0 0 0 4 0" stroke="A"/>',
    image: '<rect x="3" y="4.5" width="18" height="15" rx="3" fill="F"/><circle cx="9" cy="10" r="1.8"/><path d="m4 17 5-4.8 3.8 3.6 3-2.8L20 17" stroke="A"/>',
    camera: '<path d="M4 8.5h3l1.8-2.7h6.4L17 8.5h3v10.5H4z" fill="F"/><circle cx="12" cy="13.6" r="3.4" stroke="A"/>',
    chart: '<path d="M5 20V11M19 20v-7" stroke="A"/><path d="M12 20V4"/><path d="M3 20h18"/>',
    search: '<circle cx="10.8" cy="10.8" r="6.3" fill="F"/><path d="m15.6 15.6 5 5" stroke="A" stroke-width="2.1"/>',
    bank: '<path d="M3 9.5 12 4l9 5.5z" fill="F"/><path d="M5.5 11v7M10 11v7M14 11v7M18.5 11v7" stroke="A"/><path d="M3.5 20.5h17"/>',
    clock: '<circle cx="12" cy="12" r="9" fill="F"/><path d="M12 7v5.2l3.2 2" stroke="A" stroke-width="2"/>',
    cpu: '<rect x="6.5" y="6.5" width="11" height="11" rx="2.5" fill="F"/><rect x="9.8" y="9.8" width="4.4" height="4.4" rx="1"/><path d="M9.5 3v3.5M14.5 3v3.5M9.5 17.5V21M14.5 17.5V21M3 9.5h3.5M3 14.5h3.5M17.5 9.5H21M17.5 14.5H21" stroke="A"/>',
    wifi: '<path d="M4.5 9.5a11 11 0 0 1 15 0M7.5 12.8a6.8 6.8 0 0 1 9 0" stroke="A"/><path d="M10.2 16a3 3 0 0 1 3.6 0"/><path d="M12 19.2v.01" stroke-width="2.4"/>',
    phone: '<rect x="7" y="2.8" width="10" height="18.4" rx="2.8" fill="F"/><path d="M11 18h2" stroke="A"/>',
    folder: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2.2h7.5A2.5 2.5 0 0 1 21 9.7v7.8A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5z" fill="F"/><path d="M3 10.5h18" stroke="A"/>',
    archive: '<rect x="3.5" y="4" width="17" height="5" rx="1.6" fill="F"/><path d="M5 9v9.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V9"/><path d="M10 13h4" stroke="A"/>',
    user: '<circle cx="12" cy="8" r="3.8" fill="F"/><path d="M4.8 20.2a7.2 7.2 0 0 1 14.4 0" stroke="A"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" fill="F"/><circle cx="12" cy="12" r="2.8" stroke="A"/>',
    eyeoff: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" fill="F"/><circle cx="12" cy="12" r="2.8" stroke="A"/><path d="m4 4 16 16"/>',
    mask: '<path d="M4.5 5.5h8v6.5a4 4 0 0 1-8 0z" fill="F"/><path d="M6.6 9h.01M10.4 9h.01" stroke-width="2"/><path d="M6.6 12.4a2.2 2.2 0 0 0 3.8 0" stroke="A"/><path d="M12.5 8.5h7v6.5a3.5 3.5 0 0 1-7 0z"/><path d="M14.6 11.8h.01M17.4 11.8h.01" stroke-width="2"/><path d="M14.7 15.2a1.6 1.6 0 0 1 2.6 0" stroke="A"/>',
    laptop: '<rect x="5" y="5.5" width="14" height="10" rx="2" fill="F"/><path d="M2.8 18.5h18.4"/><path d="m9.6 9.2-1.6 1.6 1.6 1.6M14.4 9.2l1.6 1.6-1.6 1.6" stroke="A"/>',
    broom: '<path d="M20 4 13 11"/><path d="M9.6 8.6 15.4 14.4 10 20H4.5v-5.5z" fill="F"/><path d="M7.5 14.5l3 3" stroke="A"/>',
    cmd: '<path d="M9 9h6v6H9z" fill="F"/><path d="M9 9V7.2a2.2 2.2 0 1 0-2.2 2.2H9M15 9V7.2a2.2 2.2 0 1 1 2.2 2.2H15M9 15v1.8a2.2 2.2 0 1 1-2.2-2.2H9M15 15v1.8a2.2 2.2 0 1 0 2.2-2.2H15" stroke="A"/>',
    toolbox: '<rect x="3" y="8" width="18" height="12" rx="2.5" fill="F"/><path d="M9 8V6.4A1.4 1.4 0 0 1 10.4 5h3.2A1.4 1.4 0 0 1 15 6.4V8"/><path d="M3 13.5h18M10.5 13.5v2h3v-2" stroke="A"/>',
    compass: '<circle cx="12" cy="12" r="9" fill="F"/><path d="m15.8 8.2-2.2 5.4-5.4 2.2 2.2-5.4z" stroke="A"/>',
    rocket: '<path d="M12 3c3.2 2 5 5 5 9l-2.2 3.4H9.2L7 12c0-4 1.8-7 5-9z" fill="F"/><circle cx="12" cy="10" r="1.6" stroke="A"/><path d="m9.2 15.4-3 3M14.8 15.4l3 3M12 18.4V21"/>',
    gift: '<rect x="4" y="10" width="16" height="10.5" rx="1.8" fill="F"/><path d="M3 7h18v3H3z"/><path d="M12 7v13.5" stroke="A"/><path d="M12 7c-2.8 0-4-3-2-4s3.2 1.6 2 4zm0 0c2.8 0 4-3 2-4s-3.2 1.6-2 4z" stroke="A"/>',
    spark: '<path d="M12 3c.6 4.4 2.2 6 6.6 6.6-4.4.6-6 2.2-6.6 6.6-.6-4.4-2.2-6-6.6-6.6C9.8 9 11.4 7.4 12 3z" fill="F"/><path d="M18.5 15.5v4M16.5 17.5h4" stroke="A"/>'
  };
  Object.keys(ICONS2).forEach(function (k) { ICONS[k] = ICONS2[k]; });

  var MAP = {
    '⚠': 'warn:a', '❌': 'xc:r', '✅': 'ckc:g', '🔐': 'lockk', '🛡': 'shield', '🔑': 'key', '🔒': 'lock', '🚨': 'siren:r', '📋': 'clip', '🌐': 'globe',
    '🔄': 'refresh', '🗑': 'trash', '📥': 'dl', '⏳': 'hour', '⌛': 'hour', '💾': 'save', '👆': 'point', '📤': 'ul', '📊': 'chart', '🔎': 'search', '🔍': 'search',
    '⚙': 'gear', '➕': 'plusc', '➖': 'minus', '♻': 'recycle:g', '✈': 'plane', '⚡': 'bolt:a', '💳': 'card', '📝': 'note', '📱': 'phone', '📲': 'phone', '👤': 'user',
    '👥': 'users', '⭐': 'star:a', '🟡': 'dot:a', '🟠': 'dot:o', '🔴': 'dot:r', '🟢': 'dot:g', '🟣': 'dot:p', '🔵': 'dot', '📁': 'folder', '📂': 'folder',
    '🗂': 'folder', '🗃': 'archive', '🗄': 'archive', '✏': 'pencil', '✍': 'pencil', '🔔': 'bell', '📣': 'mega', '▶': 'play', '☁': 'cloud', '🧠': 'cpu', '🎲': 'dice',
    '🔗': 'link', '🔁': 'repeat', '👁': 'eye', '🙈': 'eyeoff', '🕵': 'eye', '🕶': 'shades', '🪙': 'coin:y', '💬': 'chat', '🔓': 'unlock', '🧪': 'flask', '🧬': 'finger',
    '🎨': 'palette', '🍪': 'cookie', '🧾': 'receipt', '📄': 'file', '📑': 'file', '📜': 'file', '🛠': 'wrench', '🧰': 'toolbox', '💡': 'bulb:a', '🚫': 'ban:r', '🏠': 'home',
    '⏰': 'clock', '🕘': 'clock', '🕰': 'clock', '📘': 'book', '📚': 'book', '🌊': 'wave', '📡': 'wifi', '🪪': 'idcard', '🖼': 'image', '📷': 'camera', '📸': 'camera',
    '🧩': 'puzzle', '🚀': 'rocket', '🎉': 'party:a', '🎁': 'gift', '🎭': 'mask', '🆕': 'spark:a', '📧': 'mail', '✉': 'mail', '📨': 'mail', '🏦': 'bank', '🛒': 'cart',
    '🌍': 'globe', '🪟': 'window', '🆘': 'buoy:r', '🛟': 'buoy', '🏷': 'tag', '🌙': 'moon', '☀': 'sun:a', '🖥': 'monitor', '🌿': 'leaf:g', '🐳': 'package', '🐙': 'branch',
    '🧭': 'compass', '💰': 'money:y', '🧹': 'broom', '❓': 'help', '⚖': 'scale', '🎯': 'target', '🧑‍💻': 'laptop', '🕸': 'web', '📦': 'package', '🧨': 'flame:o',
    '📎': 'clipx', '🚑': 'cross:r', '⌨': 'keyboard', '👋': 'spark', '🚩': 'flag:r', '⬇': 'arrowd', '⬆': 'arrowu',
    '✓': 'ckk', '✔': 'ckk', '✕': 'xk', '✖': 'xk', '★': 'star:a', '☆': 'starline:a', '✦': 'spark', '←': 'arrowl', '→': 'arrowr', '↗': 'arrowur', '↔': 'arrowlr',
    '✎': 'pencil', '⌘': 'cmd', '⌕': 'search', '♜': 'shield', '▦': 'grid', '▣': 'window', '◐': 'moon', '◉': 'dot', '●': 'dot'
  };

  // Text-style pictographs the app writes without the emoji selector (e.g. the plain eye) are matched too, because they are in MAP.
  var ALT = Object.keys(MAP).filter(function (k) { return Array.from(k).length === 1; }).join('');
  // Unicode property escapes (\p{...}) need Chromium 64+. On anything older the
  // constructor throws a SyntaxError that would kill this whole file, so fall back
  // to explicit emoji ranges: the icons still swap, just with a coarser match.
  var EMOJI;
  try {
    EMOJI = new RegExp('(?:[' + ALT + ']|\\p{Emoji_Presentation}|\\p{Extended_Pictographic}\\uFE0F)\\uFE0F?(?:\\u200D(?:\\p{Emoji_Presentation}|\\p{Extended_Pictographic}\\uFE0F?))*', 'gu');
  } catch (e) {
    EMOJI = new RegExp('(?:[' + ALT + ']|[\\u2190-\\u21FF\\u2300-\\u23FF\\u25A0-\\u27BF\\u2B00-\\u2BFF\\u00A9\\u00AE\\u203C\\u2049\\u2122\\u2139\\u3030\\u303D\\u3297\\u3299\\uFE0F]|[\\uD83C-\\uD83E][\\uDC00-\\uDFFF])(?:\\uFE0F)?(?:\\u200D(?:[\\uD83C-\\uD83E][\\uDC00-\\uDFFF]|[\\uFE0F]))*', 'g');
  }
  var SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, INPUT: 1, OPTION: 1, SELECT: 1, TITLE: 1, NOSCRIPT: 1, SVG: 1, CODE: 1, PRE: 1 };

  function softGradients() {
    var c = { b: ['#7fa8f2', '#245cc1'], g: ['#47c996', '#16a36a'], r: ['#f27b7f', '#e5484d'], a: ['#f8cd6e', '#e89a10'], o: ['#f6a56e', '#ee6f1e'], p: ['#a794f6', '#7c5cf0'] };
    return Object.keys(c).map(function (k) {
      return '<linearGradient id="paF_' + k + '" gradientUnits="userSpaceOnUse" x1="4" y1="3" x2="20" y2="21"><stop offset="0" stop-color="' + c[k][0] + '" stop-opacity=".42"/><stop offset="1" stop-color="' + c[k][1] + '" stop-opacity=".10"/></linearGradient>';
    }).join('');
  }
  function setup() {
    if (document.getElementById('paIconDefs')) return;
    var d = document.createElementNS(NS, 'svg');
    d.id = 'paIconDefs'; d.setAttribute('width', '0'); d.setAttribute('height', '0'); d.setAttribute('aria-hidden', 'true');
    d.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
    d.innerHTML = '<defs><linearGradient id="paG" gradientUnits="userSpaceOnUse" x1="3" y1="3" x2="21" y2="21"><stop offset="0" stop-color="#245cc1"/><stop offset="1" stop-color="#74a2ef"/></linearGradient>' +
      '<linearGradient id="paGold" gradientUnits="userSpaceOnUse" x1="3" y1="3" x2="21" y2="21"><stop offset="0" stop-color="#ffe08a"/><stop offset="1" stop-color="#f2a81d"/></linearGradient>' +
      softGradients() + '</defs>';
    document.body.insertBefore(d, document.body.firstChild);
  }

  function key(raw) { return raw.replace(/\uFE0F/g, ''); }
  function lookup(raw) {
    var k = key(raw), v = MAP[k];
    if (!v) { var first = Array.from(k)[0]; v = MAP[first]; }
    return v || 'spark';
  }
  function svgFor(raw) {
    var parts = lookup(raw).split(':'), name = parts[0], tone = TONES[parts[1] || 'b'];
    var inner = (ICONS[name] || ICONS.spark).replace(/fill="F"/g, 'fill="' + tone.f + '"').replace(/fill="K"/g, 'fill="' + tone.k + '"').replace(/stroke="A"/g, 'stroke="' + tone.a + '"');
    var s = document.createElementNS(NS, 'svg');
    s.setAttribute('class', 'pa-ic pa-ic-' + name);
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('aria-hidden', 'true');
    s.innerHTML = '<g fill="none" stroke="' + tone.s + '" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">' + inner + '</g>';
    return s;
  }
  window.PassAuraIconSvg = function (emoji) { var d = document.createElement('span'); d.appendChild(svgFor(emoji)); return d.innerHTML; };

  function stripAttr(el) {
    ['placeholder', 'title', 'aria-label', 'alt'].forEach(function (a) {
      var v = el.getAttribute && el.getAttribute(a);
      if (v && EMOJI.test(v)) { EMOJI.lastIndex = 0; el.setAttribute(a, v.replace(EMOJI, '').replace(/\s{2,}/g, ' ').trim()); }
      EMOJI.lastIndex = 0;
    });
  }

  function convertText(node) {
    var t = node.nodeValue;
    if (!t) return;
    EMOJI.lastIndex = 0;
    if (!EMOJI.test(t)) return;
    EMOJI.lastIndex = 0;
    var p = node.parentNode; if (!p) return;
    if (SKIP[p.nodeName] || (p.closest && p.closest('[data-no-svg],[contenteditable="true"]'))) {
      if (p.nodeName === 'OPTION' || p.nodeName === 'TEXTAREA') node.nodeValue = t.replace(EMOJI, '').replace(/\s{2,}/g, ' ').trim();
      return;
    }
    var frag = document.createDocumentFragment(), last = 0, m;
    while ((m = EMOJI.exec(t)) !== null) {
      if (m.index > last) frag.appendChild(document.createTextNode(t.slice(last, m.index)));
      frag.appendChild(svgFor(m[0]));
      last = m.index + m[0].length;
    }
    if (last < t.length) frag.appendChild(document.createTextNode(t.slice(last)));
    p.replaceChild(frag, node);
  }

  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) { convertText(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 11) return;
    if (root.nodeType === 1) { if (SKIP[root.nodeName] && root.nodeName !== 'OPTION' && root.nodeName !== 'TEXTAREA') return; stripAttr(root); }
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, null);
    var texts = [], n;
    while ((n = w.nextNode())) {
      if (n.nodeType === 3) texts.push(n);
      else if (n.nodeName === 'SVG' || n.nodeName === 'svg') { /* children skipped by convertText's SKIP check */ }
      else if (n.getAttribute && (n.hasAttribute('placeholder') || n.hasAttribute('title') || n.hasAttribute('aria-label') || n.hasAttribute('alt'))) stripAttr(n);
    }
    for (var i = 0; i < texts.length; i++) convertText(texts[i]);
  }

  var queue = [], scheduled = false;
  function flush() {
    scheduled = false;
    var q = queue; queue = [];
    for (var i = 0; i < q.length; i++) { try { walk(q[i]); } catch (_) { } }
  }
  function enqueue(n) { queue.push(n); if (!scheduled) { scheduled = true; (window.requestAnimationFrame || setTimeout)(flush); } }

  // Native dialogs and the page title cannot hold an SVG: strip emoji there so none is ever shown.
  function clean(v) { return String(v == null ? '' : v).replace(EMOJI, '').replace(/[ \t]{2,}/g, ' ').replace(/^\s+/, ''); }
  ['alert', 'confirm', 'prompt'].forEach(function (fn) {
    var orig = window[fn]; if (typeof orig !== 'function') return;
    window[fn] = function (msg, def) { return fn === 'prompt' ? orig.call(window, clean(msg), def) : orig.call(window, clean(msg)); };
  });
  try {
    var td = Object.getOwnPropertyDescriptor(Document.prototype, 'title');
    if (td && td.set) Object.defineProperty(document, 'title', { configurable: true, get: function () { return td.get.call(document); }, set: function (v) { td.set.call(document, clean(v)); } });
  } catch (_) { }

  function init() {
    setup();
    walk(document.body);
    try {
      new MutationObserver(function (muts) {
        for (var i = 0; i < muts.length; i++) {
          var m = muts[i];
          if (m.type === 'characterData' || m.type === 'attributes') enqueue(m.target);
          else for (var j = 0; j < m.addedNodes.length; j++) enqueue(m.addedNodes[j]);
        }
      }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['title', 'placeholder', 'aria-label', 'alt'] });
    } catch (_) { }
  }
  window.PassAuraIcons2 = { walk: walk, svg: svgFor };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();

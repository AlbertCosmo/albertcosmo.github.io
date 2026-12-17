/* A large, clearly labelled volume control under each audio player on the listening quiz pages.
 *
 * The browser's own player has only a small volume icon, and students left the page to change the
 * volume. This adds, under every <audio> in .aud: a big speaker button (tap to mute or unmute),
 * a large slider with the level in per cent, and − / + buttons. It follows the player's own volume
 * control too, and the chosen level is remembered for the next quiz on this device.
 *
 * iPhone and iPad: Safari does not let a web page change the volume (it always stays at 100%), so
 * there the panel says to use the volume buttons on the side of the device instead, which also
 * keeps the student on the page.
 *
 * Load at the end of <body>, after the player. A page that makes its players later (the final exam)
 * calls window.addVolumeControl(audio) for each one once it is shown.
 */
(function () {
  'use strict';
  var KEY = 'quiz-volume';
  // Can this browser set the volume? (iOS Safari ignores it and always reports 1.)
  var settable = (function () {
    try { var t = document.createElement('audio'); t.volume = 0.5; return Math.abs(t.volume - 0.5) < 0.01; }
    catch (e) { return false; }
  })();

  var styled = false, players = [], count = 0;
  function addStyle() {
    if (styled) return;
    styled = true;
    var css = document.createElement('style');
    css.textContent =
      '.vol{display:flex;flex-wrap:wrap;align-items:center;gap:12px 14px;margin-top:12px;padding:12px 14px;' +
        'border:2px solid var(--accent,#6b1723);border-radius:12px;background:var(--card,#fff)}' +
      '.vol .vbtn{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:56px;height:56px;padding:0;' +
        'border-radius:50%;border:2px solid var(--accent,#6b1723);background:var(--accent,#6b1723);color:#fff;cursor:pointer}' +
      '.vol .vbtn svg{width:34px;height:34px;display:block}' +
      '.vol .vbtn.off{background:transparent;color:var(--accent,#6b1723)}' +
      '.vol .vbtn:focus-visible,.vol .vstep:focus-visible{outline:3px solid var(--accent,#6b1723);outline-offset:3px}' +
      '.vol .vmid{flex:1 1 160px;min-width:0}' +
      '.vol .vlab{display:flex;justify-content:space-between;align-items:baseline;gap:10px;margin:0 0 6px;font-size:17px;font-weight:700;color:var(--ink,#111)}' +
      '.vol .vpct{font-variant-numeric:tabular-nums;color:var(--accent,#6b1723);font-size:20px}' +
      '.vol .vtip{margin:6px 0 0;font-size:14.5px;line-height:1.4;color:var(--faint,#666);font-weight:500}' +
      '.vol input[type=range]{-webkit-appearance:none;appearance:none;display:block;width:100%;height:36px;margin:0;background:transparent;cursor:pointer;touch-action:none}' +
      '.vol input[type=range]:focus{outline:none}' +
      '.vol input[type=range]:focus-visible{outline:3px solid var(--accent,#6b1723);outline-offset:2px;border-radius:8px}' +
      '.vol input[type=range]::-webkit-slider-runnable-track{height:12px;border-radius:6px;' +
        'background:linear-gradient(to right,var(--accent,#6b1723) var(--p,100%),var(--rule,#ddd) var(--p,100%))}' +
      '.vol input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:30px;height:30px;margin-top:-9px;border-radius:50%;' +
        'background:var(--card,#fff);border:4px solid var(--accent,#6b1723);box-shadow:0 1px 4px rgba(0,0,0,.25)}' +
      '.vol input[type=range]::-moz-range-track{height:12px;border-radius:6px;background:var(--rule,#ddd)}' +
      '.vol input[type=range]::-moz-range-progress{height:12px;border-radius:6px;background:var(--accent,#6b1723)}' +
      '.vol input[type=range]::-moz-range-thumb{width:24px;height:24px;border-radius:50%;background:var(--card,#fff);' +
        'border:4px solid var(--accent,#6b1723);box-shadow:0 1px 4px rgba(0,0,0,.25)}' +
      '.vol .vstep{flex:0 0 auto;width:52px;height:52px;padding:0;font:inherit;font-size:30px;font-weight:700;line-height:1;' +
        'border-radius:10px;border:2px solid var(--rule,#ddd);background:var(--bg,#fafafa);color:var(--ink,#111);cursor:pointer}' +
      '.vol .vstep:disabled{opacity:.4;cursor:default}' +
      '.vol .vsteps{display:flex;gap:8px}' +
      '.vol.ios .vbtn{cursor:default}' +
      '.vol.ios p{flex:1 1 180px;margin:0;font-size:17px;line-height:1.45;color:var(--ink,#111)}' +
      '.vol.ios p b{color:var(--accent,#6b1723)}' +
      '@media (prefers-color-scheme: dark){.vol .vbtn:not(.off){color:#141414}}' +
      // Below 1100px the player stays pinned above the questions while the student scrolls (quiz pages and
      // the final exam), so the panel is kept short there: no tip (the line under the player says it),
      // smaller buttons, and the slider beside them (on phones: − slider + under the label).
      '@media (max-width:1099px){' +
        '.vol:not(.ios){display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:2px 12px;padding:8px 12px;margin-top:10px}' +
        '.vol .vmid{display:contents}' +
        '.vol:not(.ios) .vbtn{grid-column:1;grid-row:1/span 2;width:46px;height:46px}' +
        '.vol .vbtn svg{width:28px;height:28px}' +
        '.vol .vlab{grid-column:2;grid-row:1;margin:0;font-size:15px}' +
        '.vol .vpct{font-size:17px}' +
        '.vol input[type=range]{grid-column:2;grid-row:2;height:30px}' +
        '.vol .vtip{display:none}' +
        '.vol .vsteps{grid-column:3;grid-row:1/span 2;gap:6px}' +
        '.vol .vstep{width:46px;height:46px;font-size:26px}' +
        '.vol.ios{gap:10px;padding:8px 12px;margin-top:10px}' +
        '.vol.ios .vbtn{width:40px;height:40px}' +
        '.vol.ios p{font-size:15px;line-height:1.4}' +
      '}' +
      '@media (max-width:480px){' +
        '.vol:not(.ios){row-gap:6px}' +
        '.vol:not(.ios) .vbtn{grid-row:1}' +
        '.vol .vlab{grid-column:2/-1}' +
        '.vol .vsteps{display:contents}' +
        '.vol .vstep[data-d="-10"]{grid-column:1;grid-row:2}' +
        '.vol .vstep[data-d="10"]{grid-column:3;grid-row:2}' +
      '}';
    document.head.appendChild(css);
  }

  // Speaker icon: 0 = muted (with a cross), 1 = low (one wave), 2 = loud (two waves).
  function icon(level) {
    var waves = level === 0
      ? '<path d="M16 9l6 6M22 9l-6 6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'
      : '<path d="M15.5 8.5a5 5 0 0 1 0 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>' +
        (level === 2 ? '<path d="M18.5 5.5a9.2 9.2 0 0 1 0 13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>' : '');
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9.5h3.5L11 5.5v13l-4.5-4H3z" fill="currentColor"/>' + waves + '</svg>';
  }

  function saved() {
    try { var v = parseFloat(localStorage.getItem(KEY)); return v >= 0 && v <= 1 ? v : null; } catch (e) { return null; }
  }
  function remember(v) { try { localStorage.setItem(KEY, String(v)); } catch (e) {} }

  function attach(au) {
    if (!au || players.indexOf(au) > -1) return;   // once per player
    players.push(au);
    addStyle();
    var box = document.createElement('div');
    box.className = 'vol';

    if (!settable) {
      box.className = 'vol ios';
      box.innerHTML = '<span class="vbtn" aria-hidden="true">' + icon(2) + '</span>' +
        '<p><b>Volume:</b> press the volume buttons on the side of your phone or tablet. You can do this while the recording plays, without leaving this page.</p>';
      au.insertAdjacentElement('afterend', box);
      return;
    }

    var id = 'vol-' + (count++);
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'Volume');
    box.innerHTML =
      '<button type="button" class="vbtn" aria-pressed="false"></button>' +
      '<div class="vmid">' +
        '<label class="vlab" for="' + id + '"><span>Volume</span><span class="vpct" aria-hidden="true"></span></label>' +
        '<input type="range" id="' + id + '" min="0" max="100" step="5">' +
        '<p class="vtip">Drag the slider or press &minus; / + to change the volume. You do not need to leave this page.</p>' +
      '</div>' +
      '<div class="vsteps">' +
        '<button type="button" class="vstep" data-d="-10" aria-label="Quieter">&minus;</button>' +
        '<button type="button" class="vstep" data-d="10" aria-label="Louder">+</button>' +
      '</div>';
    au.insertAdjacentElement('afterend', box);

    var btn = box.querySelector('.vbtn'), range = box.querySelector('input'), pct = box.querySelector('.vpct');
    var down = box.querySelector('[data-d="-10"]'), up = box.querySelector('[data-d="10"]');

    var start = saved();
    if (start !== null) au.volume = start;

    function show() {
      var v = Math.round(au.volume * 100), muted = au.muted || v === 0;
      range.value = String(v);
      range.style.setProperty('--p', v + '%');
      range.setAttribute('aria-valuetext', muted ? 'Muted' : v + ' per cent');
      pct.textContent = muted ? 'Muted' : v + '%';
      btn.innerHTML = icon(muted ? 0 : v < 50 ? 1 : 2);
      btn.classList.toggle('off', muted);
      btn.setAttribute('aria-pressed', String(au.muted));
      btn.setAttribute('aria-label', au.muted ? 'Turn the sound back on' : 'Mute');
      down.disabled = v <= 0;
      up.disabled = v >= 100;
    }
    function set(v) {
      v = Math.max(0, Math.min(1, Math.round(v * 100) / 100));
      au.volume = v;
      if (v > 0 && au.muted) au.muted = false;
      remember(v);
      show();
    }

    range.addEventListener('input', function () { set(range.value / 100); });
    down.addEventListener('click', function () { set(au.volume - 0.1); });
    up.addEventListener('click', function () { set(au.volume + 0.1); });
    btn.addEventListener('click', function () {
      if (au.muted || au.volume === 0) { au.muted = false; if (au.volume === 0) set(0.5); }
      else au.muted = true;
      show();
    });
    au.addEventListener('volumechange', function () {   // this panel, or the player's own control
      if (!au.muted) {
        remember(au.volume);
        // The same level for every recording on the page (the final exam has more than one).
        players.forEach(function (o) { if (o !== au && Math.abs(o.volume - au.volume) > 0.001) o.volume = au.volume; });
      }
      show();
    });
    show();
  }

  window.addVolumeControl = attach;
  [].forEach.call(document.querySelectorAll('.aud audio'), attach);
})();

// 羊圈守夜網頁版 · 頁面上的小程式。遊戲本體（Godot，view/web.gd 與 view/stats.gd）從這裡做三件事：
//   1. 讀網頁舊版的存檔（只讀，不改不刪）
//   2. 裝新版的離線程式（sw.js）、清掉舊版留下的離線快取
//   3. 送匿名統計（GA4，跟舊版同一個資源、同樣的事件）
//   4. 存檔碼的匯出框與匯入框（手機瀏覽器只讓玩家親手按的那一下碰剪貼簿，所以複製、貼上放在頁面上做）
'use strict';
(function () {
  // ====== 1. 舊版存檔 ======
  // 用原作自己的 save.js 開：它會檢查、補齊，連更早以前散放的紀錄也收進來。
  // 但給它一個「只讀」的儲存介面——它想寫的、想刪的都只落在記憶體裡，手機裡的舊檔一個字都不動，
  // 萬一要退回舊版，玩家的進度還在。
  // 回傳整份舊檔的 JSON 文字；沒有舊檔、讀不出來、或來自比第 7 版更新的版本，回空字串。
  window.sheepfoldOldSave = function () {
    try {
      var ls = window.localStorage, mem = {};
      var st = {
        get: function (k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : ls.getItem(k); },
        set: function (k, v) { mem[k] = String(v); },
        remove: function (k) { mem[k] = null; },
        keys: function () { var a = []; for (var i = 0; i < ls.length; i++) a.push(ls.key(i)); return a; }
      };
      var s = window.Save.open(st, {});
      if (s.status === 'fresh' || s.status === 'newer' || s.status === 'broken') return '';
      var d = JSON.parse(JSON.stringify(s.data));
      // 不搬的東西先拿掉；時間戳也拿掉，同一份紀錄每次讀出來的文字才會一樣（遊戲靠這個判斷「併過了沒」）
      delete d.created; delete d.updated; delete d.checkpoints;
      if (d.trials) delete d.trials.checkpoints;
      return JSON.stringify(d);
    } catch (e) { return ''; }
  };

  // ====== 2. 離線程式 ======
  // 新版自己的離線程式是 sw.js（規則寫在它的檔頭）；舊版（原作）裝的也叫 sw.js，瀏覽器發現內容變了會自動換成新的。
  // window.sheepfoldSW：遊戲引擎等它好了才開始載大檔（tools/web_page.py 把這一步接在匯出頁的啟動程式前面），
  // 這樣第一次開頁，遊戲包與引擎就會經過離線程式、順手存下來，不用多抓一次。
  // 等最多 2.5 秒；不支援、裝不起來、太慢都照常開遊戲，只是要到下一次開頁才存得到。
  window.sheepfoldSW = new Promise(function (resolve) {
    var sw = navigator.serviceWorker;
    try {
      if (!sw || location.protocol === 'file:') { resolve(); return; }
      setTimeout(resolve, 2500);
      sw.register('sw.js').catch(function () { resolve(); });
      if (sw.controller) {
        // 已經有人管：是新版的（它的快取 nightwatch-v1 在）就直接走；是舊版（原作）的，等新的接手（controllerchange）或逾時
        caches.has('nightwatch-v1').then(function (yes) { if (yes) resolve(); }).catch(function () { resolve(); });
      }
      sw.addEventListener('controllerchange', function () { resolve(); });
    } catch (e) { resolve(); }
  });
  // 舊版的快取（sheepfold-v1）新的離線程式上工時會清；換版的那一次開啟，舊程式在被換掉之前
  // 還會順手把新版的大檔存進舊快取（幾十 MB，之後沒人用），所以這裡再清幾次。只動這一個名字。
  function sweep() {
    try {
      if (window.caches) caches.delete('sheepfold-v1').catch(function () {});
    } catch (e) {}
  }
  sweep();
  setTimeout(sweep, 15000);
  setTimeout(sweep, 60000);
  setTimeout(sweep, 180000);
  window.addEventListener('pagehide', sweep);

  // ====== 3. 匿名統計 ======
  // 跟靈修冒險共用同一個 GA4 資源，每個事件都帶 game:'sheepfold'。不記姓名帳號，設定頁可關。
  // 本機開的頁面不送（網址加 ?ga 才送，測試用）。
  var GA_ID = 'G-HZ3EGYB8BB', gaOn = false;
  function local() {
    return location.protocol === 'file:' || (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && !/[?&]ga\b/.test(location.search));
  }
  // 回 'on'＝接上了；'local'＝本機不送
  window.sheepfoldGaOn = function (playerKind) {
    if (local()) return 'local';
    window['ga-disable-' + GA_ID] = false;
    if (gaOn) return 'on';
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
    window.gtag('js', new Date());
    window.gtag('config', GA_ID, { page_title: '羊圈守夜', send_page_view: true });
    window.gtag('set', 'user_properties', { player_kind: playerKind, game: 'sheepfold' });
    var sc = document.createElement('script'); sc.async = true; sc.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID; document.head.appendChild(sc);
    gaOn = true;
    return 'on';
  };
  window.sheepfoldGaOff = function () { window['ga-disable-' + GA_ID] = true; return 'off'; };
  window.sheepfoldTrack = function (name, json) {
    if (!gaOn || window['ga-disable-' + GA_ID]) return '';
    try { window.gtag('event', name, JSON.parse(json)); } catch (e) {}
    return 'sent';
  };

  // ====== 4. 存檔碼 ======
  // 舊版（SF 開頭）的存檔碼用原作自己的程式讀：更早幾版的結構它會先補齊。回整份 JSON 文字；讀不出來回空字串。
  window.sheepfoldOldCode = function (code) {
    try {
      var r = window.Save.decode(code, {});
      if (!r || !r.data) return '';
      var d = JSON.parse(JSON.stringify(r.data));
      delete d.checkpoints; if (d.trials) delete d.trials.checkpoints;
      return JSON.stringify(d);
    } catch (e) { return ''; }
  };
  // 蓋在遊戲上面的一個小框。mode＝'export'（code＝存檔碼，給玩家複製）或 'import'（貼上後按「匯入」，字交給遊戲的 sheepfoldCodeCb）。
  var box = null, note = null, btns = null;
  function el(tag, css, text) { var e = document.createElement(tag); e.style.cssText = css; if (text) e.textContent = text; return e; }
  function button(text, quiet, fn) {
    var b = el('button', 'flex:1;min-height:52px;border-radius:12px;touch-action:manipulation;-webkit-user-select:none;user-select:none;font:600 18px system-ui,sans-serif;cursor:pointer;border:2px solid #d9b45a;' +
      (quiet ? 'background:transparent;color:#f3ead6;' : 'background:#d9b45a;color:#2b2a26;'), text);
    b.type = 'button'; b.addEventListener('click', fn); return b;
  }
  function closeBox() { if (box) { box.remove(); box = note = btns = null; } }
  window.sheepfoldCodeBox = function (mode, code) {
    closeBox();
    var out = mode === 'export';
    box = el('div', 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:50;background:rgba(0,0,0,.72);display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;');
    var card = el('div', 'width:100%;max-width:520px;background:#2b2a26;border:2px solid #d9b45a;border-radius:16px;padding:18px;box-sizing:border-box;color:#f3ead6;font:17px/1.55 system-ui,sans-serif;');
    card.appendChild(el('div', 'font-weight:700;font-size:22px;color:#d9b45a;margin-bottom:6px;', out ? '匯出存檔碼' : '匯入存檔碼'));
    note = el('div', 'margin-bottom:10px;', out
      ? '這一串就是這支手機的全部紀錄。貼到 LINE 或備忘錄留著，換手機時在設定頁按「匯入」貼回來。'
      : '把存檔碼貼在下面（SG 或 SF 開頭，舊版的也可以）。匯入只會讓紀錄變多，這支手機原本的進度不會不見。');
    card.appendChild(note);
    var ta = el('textarea', 'display:block;width:100%;box-sizing:border-box;height:132px;resize:none;border-radius:10px;border:1px solid #8a7a52;background:#1d1c19;color:#f3ead6;padding:10px;font:16px/1.4 ui-monospace,monospace;word-break:break-all;touch-action:pan-y;overscroll-behavior:contain;');
    ta.setAttribute('aria-label', '存檔碼'); ta.setAttribute('autocapitalize', 'off'); ta.setAttribute('autocorrect', 'off'); ta.spellcheck = false;
    if (out) { ta.readOnly = true; ta.value = code; } else ta.placeholder = '把存檔碼貼在這裡';
    card.appendChild(ta);
    btns = el('div', 'display:flex;gap:10px;margin-top:12px;');
    if (out) {
      btns.appendChild(button('複製', false, function () {
        var done = function (ok) { if (note) note.textContent = ok ? '已複製。貼到 LINE 或備忘錄留著；換手機時在設定頁按「匯入」貼回來。' : '這支瀏覽器不讓自動複製：請長按上面的字、全選後複製。'; };
        var old = function () { var ok = false; try { ta.focus(); ta.select(); ta.setSelectionRange(0, ta.value.length); ok = document.execCommand('copy'); } catch (e) {} done(ok); };
        try { navigator.clipboard.writeText(ta.value).then(function () { done(true); }, old); } catch (e) { old(); }
      }));
      btns.appendChild(button('關閉', true, closeBox));
    } else {
      btns.appendChild(button('匯入', false, function () {
        if (typeof window.sheepfoldCodeCb === 'function') window.sheepfoldCodeCb(ta.value); else note.textContent = '遊戲還沒準備好，請關掉再試一次。';
      }));
      btns.appendChild(button('取消', true, closeBox));
    }
    card.appendChild(btns); box.appendChild(card); document.body.appendChild(box);
    return 'shown';
  };
  // 遊戲回話：done＝匯入好了，只留「關閉」。
  window.sheepfoldCodeSay = function (msg, done) {
    if (!box) return '';
    note.textContent = msg;
    if (done) { btns.textContent = ''; btns.appendChild(button('關閉', false, closeBox)); }
    return 'said';
  };
})();

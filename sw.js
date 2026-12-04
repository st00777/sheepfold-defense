// 羊圈守夜（Godot 版）離線程式（2026-11-27）
//
// 白話：這支小程式住在瀏覽器裡，把遊戲的檔案存一份在手機上。
// 連著網路完整開過一次之後，沒網路也開得起來（加到主畫面的也一樣）。
//
// 最怕的事：存了舊檔，上了新版玩家卻一直拿到舊的。所以規則只有三條：
//   1. 開頁（index.html）永遠先問網路，拿到的就是最新版；沒網路、或 3 秒沒回，才用上次存的那份。
//   2. 其他檔先給存的那份，沒存過才去抓、抓到就存。這樣做不會拿到舊檔，是因為大檔的檔名每一版都不同
//      （遊戲包 game-時間.pck、引擎 engine-雜湊.wasm／.js，由 tools/web_page.py 改名），
//      小檔（圖、小程式）每一版安裝時整批重抓一次。
//   3. version.json（遊戲用來問「有沒有新版」）不存，永遠問網路。
//
// 下面三個清單由 tools/web_page.py 在匯出時填；每一版這支檔的內容都會變，瀏覽器就知道要換新的。
// 舊版（原作）裝的離線程式也叫 sw.js：玩家開新版時瀏覽器會自動換成這支，舊快取 sheepfold-v1 在這裡清掉。
// 出事要拆：把 web/sw-teardown.js 的內容蓋到 sw.js 再上版。
'use strict';

const CACHE = 'nightwatch-v1';
const OLD_CACHES = ['sheepfold-v1'];
const CORE = ["./", "engine-a08de66e6e.js", "engine-a08de66e6e.audio.worklet.js", "engine-a08de66e6e.audio.position.worklet.js", "save.js?v=2026.12.04.1", "bridge.js?v=2026.12.04.1", "manifest.json"]; // 開得起來一定要有的小檔，安裝時存好
const EXTRA = ["img/cover.jpg", "img/icon-180.png", "img/icon-192.png", "img/icon-512.png", "img/icon-maskable-512.png", "img/load-ch1.webp", "img/load-ch2.webp", "img/load-ch3.webp", "img/load-cover.webp", "index.icon.png", "index.apple-touch-icon.png", "index.png"]; // 圖：有空再存，缺了也能玩
const BIG = ["game-1796380007.pck", "engine-a08de66e6e.wasm"]; // 這一版的遊戲包與引擎；玩家載入時經過這裡順手存下，不另外多抓一次
const NAV_TIMEOUT = 3000;
const ROOT = new URL('./', self.location).href;

function abs(list) { return list.map(function (p) { return new URL(p, ROOT).href; }); }

function isHome(u) {
  const root = new URL(ROOT).pathname;
  return u.pathname === root || u.pathname === root + 'index.html';
}

function fresh(url) { return fetch(new Request(url, { cache: 'reload' })); }

self.addEventListener('install', function (event) {
  event.waitUntil(caches.open(CACHE).then(function (cache) {
    return Promise.all(abs(CORE).map(function (url) {
      return fresh(url).then(function (res) {
        if (!res.ok) throw new Error(url + ' ' + res.status);
        return cache.put(url, res);
      });
    }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (event) {
  event.waitUntil(self.clients.claim().then(function () {
    return Promise.all(OLD_CACHES.map(function (n) { return caches.delete(n); }));
  }).then(function () {
    return caches.open(CACHE);
  }).then(function (cache) {
    // 不是這一版的檔丟掉（上一版的遊戲包、換過的引擎），手機上只留一份
    const keep = new Set(abs(CORE.concat(EXTRA, BIG)));
    return cache.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return !keep.has(k.url); }).map(function (k) { return cache.delete(k); }));
    }).then(function () {
      return Promise.all(abs(EXTRA).map(function (url) {
        return fresh(url).then(function (res) { if (res.ok) return cache.put(url, res); }).catch(function () {});
      }));
    });
  }));
});

function navigate(request) {
  const home = ROOT;
  return caches.open(CACHE).then(function (cache) {
    const net = fetch(request).then(function (res) {
      if (res.ok) cache.put(home, res.clone());
      return res;
    });
    const saved = cache.match(home);
    const slow = new Promise(function (resolve) { setTimeout(resolve, NAV_TIMEOUT); }).then(function () { return saved; });
    // 網路先到就用網路的；3 秒沒回而手上有存的就先用存的；網路失敗也用存的
    return Promise.race([net, slow.then(function (res) { return res || net; })]).catch(function () {
      return saved.then(function (res) { return res || Response.error(); });
    });
  });
}

function asset(request) {
  return caches.open(CACHE).then(function (cache) {
    return cache.match(request.url).then(function (hit) {
      if (hit) return hit;
      return fetch(request).then(function (res) {
        if (res.ok && res.status === 200 && res.type === 'basic') cache.put(request.url, res.clone()).catch(function () {});
        return res;
      });
    });
  });
}

self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (request.method !== 'GET') return;
  const u = new URL(request.url);
  if (u.origin !== self.location.origin || u.href.indexOf(ROOT) !== 0) return; // 別的網站、同網域別的資料夾都不碰
  const path = u.pathname.slice(new URL(ROOT).pathname.length);
  if (path === 'version.json' || path === 'sw.js') return;
  if (request.mode === 'navigate') {
    if (isHome(u)) event.respondWith(navigate(request));
    return;
  }
  if (request.headers.has('range')) return;
  event.respondWith(asset(request));
});

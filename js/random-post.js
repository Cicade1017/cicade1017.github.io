/**
 * random-post.js —— 导航栏「随便逛逛」
 * ---------------------------------------------------------------------------
 * 读取 Hexo 生成的 /random-post.json，随机跳转到一篇不等于当前页面的文章。
 * 参考 ref-fomalhaut 的 randomPost 交互：整页跳转、尽量不与当前页重复。
 * 页面加载完成后会空闲预取文章列表，点击时优先直接取内存/浏览器缓存，减少等待。
 */
(function () {
  'use strict';

  var ENDPOINT = '/random-post.json';
  var inFlight = false;
  var cachedList = null;
  var pending = null;

  function normalizeUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return '';
    try {
      var url = new URL(value.trim(), window.location.origin);
      if (url.origin !== window.location.origin) return '';
      return url.pathname + url.search + url.hash;
    } catch (e) {
      return '';
    }
  }

  function pathnameOf(value) {
    try {
      return new URL(value, window.location.origin).pathname;
    } catch (e) {
      return value;
    }
  }

  function pickRandom(list) {
    var urls = (Array.isArray(list) ? list : []).map(normalizeUrl).filter(Boolean);
    if (!urls.length) return '';
    var current = pathnameOf(window.location.href);
    var pool = urls.filter(function (url) {
      return pathnameOf(url) !== current;
    });
    if (!pool.length) pool = urls;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  function setBusy(busy) {
    inFlight = busy;
    var links = document.querySelectorAll('a[href^="javascript:randomPost"]');
    for (var i = 0; i < links.length; i += 1) {
      links[i].classList.toggle('is-catching', busy);
    }
  }

  function fetchList() {
    if (!pending) {
      // 不设置 no-store，允许浏览器复用缓存；页面每次加载后也会重新预取最新文件
      pending = fetch(ENDPOINT)
        .then(function (response) {
          if (!response.ok) throw new Error('HTTP ' + response.status);
          return response.json();
        })
        .then(function (list) {
          cachedList = Array.isArray(list) ? list : [];
          return cachedList;
        })
        .catch(function (error) {
          pending = null;
          throw error;
        });
    }
    return pending;
  }

  function prefetch() {
    if (cachedList && cachedList.length) return;
    fetchList().catch(function () {});
  }

  function randomPost() {
    if (inFlight) return;

    if (cachedList && cachedList.length) {
      var readyTarget = pickRandom(cachedList);
      if (readyTarget) {
        window.location.href = readyTarget;
        return;
      }
    }

    setBusy(true);
    fetchList()
      .then(function (list) {
        var target = pickRandom(list);
        if (!target) throw new Error('没有可跳转的文章');
        window.location.href = target;
      })
      .catch(function (error) {
        setBusy(false);
        try {
          console.warn('[random-post] 随便逛逛跳转失败：', error);
        } catch (e) {}
      });
  }

  window.randomPost = randomPost;

  // 页面进入空闲后提前把文章列表拿好，点击时通常无需再等网络
  if (document.readyState === 'complete') {
    setTimeout(prefetch, 0);
  } else {
    window.addEventListener('load', function () { setTimeout(prefetch, 0); }, { once: true });
  }

  // 导航栏和手机侧栏都绑定一次捕获点击，避免被 PJAX 当成普通链接拦截
  if (!window.__randomPostClickBound) {
    window.__randomPostClickBound = true;
    document.addEventListener('click', function (event) {
      var link = event.target && event.target.closest
        ? event.target.closest('a[href^="javascript:randomPost"]')
        : null;
      if (!link) return;
      event.preventDefault();
      event.stopPropagation();
      randomPost();
    }, true);
  }
})();

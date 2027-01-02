/*!
 * pagination-page.js —— 列表页底部分页改版（站点独立脚本，不改主题源码）
 * ---------------------------------------------------------------------------
 * 把 Butterfly 默认分页改造成 fomalhaut「旧时光」同款：
 *   [‹ 上一页] [1] [2] [3] [下一页 ›]
 *   全部文章 · 第 1 / 3 页 · 共 26 篇文章
 * 数据来自 scripts/pagination-meta.js 写在 <nav id="pagination"> 上的 data-pg-*；
 * 翻页链接完全沿用 Butterfly 服务端生成好的 href，只替换外观与首尾页禁用态。
 * 只处理列表分页 nav#pagination > .pagination，不动文章底部的上一篇/下一篇。
 * 幂等：nav 上打 data-pg-ready 后直接跳过（pjax 往返安全）。
 * 卸载：删掉 _config.butterfly.yml inject.bottom 的 pagination-page.js 引入即可。
 */

(function () {
  'use strict';

  var LABEL_PREV = '‹ 上一页';
  var LABEL_NEXT = '下一页 ›';

  function makeDisabledNav(dir, text, ariaLabel) {
    var s = document.createElement('span');
    s.className = 'extend ' + dir + ' pg-nav pg-disabled';
    s.setAttribute('aria-disabled', 'true');
    s.setAttribute('aria-label', ariaLabel);
    s.textContent = text;
    return s;
  }

  function setNavLabel(el, text, ariaLabel) {
    el.classList.add('pg-nav');
    el.setAttribute('aria-label', ariaLabel);
    el.textContent = text;
  }

  function init() {
    var navs = document.querySelectorAll('nav#pagination');
    Array.prototype.forEach.call(navs, function (nav) {
      if (nav.classList.contains('pagination-post')) return;
      var box = nav.querySelector('.pagination');
      if (!box) return;
      if (nav.getAttribute('data-pg-ready') === '1') return;

      /* ---- 1. 读取页数 / 总页数 / 文章数 / 范围标签 ---- */
      var cur = parseInt(nav.getAttribute('data-pg-current') || '', 10);
      if (isNaN(cur) || cur < 1) {
        var curEl = box.querySelector('.page-number.current');
        cur = curEl ? parseInt(curEl.textContent, 10) : 1;
        if (isNaN(cur) || cur < 1) cur = 1;
      }
      var total = parseInt(nav.getAttribute('data-pg-total') || '', 10);
      if (isNaN(total) || total < cur) {
        total = cur;
        Array.prototype.forEach.call(box.querySelectorAll('.page-number'), function (el) {
          var n = parseInt(el.textContent, 10);
          if (!isNaN(n) && n > total) total = n;
        });
      }
      var posts = parseInt(nav.getAttribute('data-pg-posts') || '', 10);
      var scope = nav.getAttribute('data-pg-scope') || '全部文章';

      /* ---- 2. 上一页 / 下一页：文字胶囊按钮 + 首尾页置灰占位 ---- */
      var prevBtn = box.querySelector('.extend.prev');
      if (prevBtn) {
        setNavLabel(prevBtn, LABEL_PREV, '上一页');
      } else {
        box.insertBefore(makeDisabledNav('prev', LABEL_PREV, '上一页'), box.firstChild);
      }

      var nextBtn = box.querySelector('.extend.next');
      if (nextBtn) {
        setNavLabel(nextBtn, LABEL_NEXT, '下一页');
      } else {
        box.appendChild(makeDisabledNav('next', LABEL_NEXT, '下一页'));
      }

      /* ---- 3. 底部说明：「全部文章 · 第 x / y 页 · 共 n 篇文章」 ---- */
      var meta = nav.querySelector('.pg-meta');
      if (!meta) {
        meta = document.createElement('div');
        meta.className = 'pg-meta';
      }
      var text = scope + ' · 第 ' + cur + ' / ' + total + ' 页';
      if (!isNaN(posts) && posts > 0) text += ' · 共 ' + posts + ' 篇文章';
      meta.textContent = text;
      nav.appendChild(meta);

      nav.setAttribute('data-pg-ready', '1');
      nav.classList.add('pg-ready');
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  ['pjax:complete', 'pjax:success', 'pjax:end'].forEach(function (ev) {
    document.addEventListener(ev, function () { setTimeout(init, 0); });
  });
  window.addEventListener('pageshow', function (e) { if (e.persisted) init(); });
})();
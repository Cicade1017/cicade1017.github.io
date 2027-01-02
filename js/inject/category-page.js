/*!
 * category-page.js  —— 分类 / 标签总览页（/categories/、/tags/）卡片改版（站点独立脚本，不改主题源码）
 * ---------------------------------------------------------------------------
 * 作用页：/categories/（分类总览）与 /tags/（标签总览，列出所有标签的那一页）。
 * 职责：读取构建期写进页面的 <script type="application/json" id="ar-index"> 全站索引
 *       （由 scripts/archive-index.js 注入，含每篇的标题/路径/日期/分类/封面/阅读分钟），
 *       把主题原来的「分类文字列表」改排成：
 *         分类分布柱状图（每根柱子 = 一个分类，柱高 = 该分类文章数 ÷ 最多个数）
 *         + 分类吸顶胶囊（点击平滑跳到对应分类）
 *         + 分类章节（标题 = 分类名 + 篇数 + 收起/展开）
 *         + 两列卡片栅格（封面 / 标题 / 日期 / 阅读时长，整卡可点）
 *       结构与样式复用归档页那套（.ar-* 类名，CSS 里 #cat-index 与 #archive / #category / #tag 同一套规则）。
 * 守卫：仅当页面存在 .category-lists 且 ar-index 可用才接管；任一不成立页面保持原样。
 * 幂等：已生成 #cat-index 时直接返回（pjax 往返安全）。
 * 卸载：删掉 _config.butterfly.yml inject.bottom 里的引入行即可。
 */

(function () {
  'use strict';

  /** pjax 往返共用：正在监听 class 的 #page-header，以及最新一份吸顶偏移计算函数。 */
  var watchingHdr = null;
  var refreshNavH = null;

  var CHEV = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>';

  /* ---------------------------------------------------------------- 小工具 */

  function getJSON(id) {
    try {
      var elx = document.getElementById(id);
      if (!elx) return null;
      return JSON.parse(elx.textContent || elx.innerHTML || 'null');
    } catch (e) {
      return null;
    }
  }

  function el(tag, cls, text) {
    var d = document.createElement(tag);
    if (cls) d.className = cls;
    if (text != null) d.textContent = text;
    return d;
  }

  /** 单张文章卡片（结构与归档页 JS 生成的 .ar-card 完全一致，样式共用） */
  function makeCard(post) {
    var item = el('div', 'article-sort-item ar-card');
    var href = post.path || '#';
    var titleText = post.title || '无题';

    function makePlaceholder() {
      var ph = el('div', 'ar-cover');
      ph.appendChild(el('span', 'ar-cover-char', (titleText || '文').trim().charAt(0)));
      return ph;
    }

    if (post.cover) {
      var imgLink = el('a', 'article-sort-item-img');
      imgLink.setAttribute('href', href);
      imgLink.setAttribute('title', titleText);
      var img = document.createElement('img');
      img.setAttribute('src', post.cover);
      img.setAttribute('alt', titleText);
      img.setAttribute('loading', 'lazy');
      img.addEventListener('error', function () {
        item.classList.add('ar-nocover');
        if (imgLink.parentNode) imgLink.parentNode.replaceChild(makePlaceholder(), imgLink);
      });
      imgLink.appendChild(img);
      item.appendChild(imgLink);
    } else {
      item.classList.add('ar-nocover');
      item.appendChild(makePlaceholder());
    }

    var info = el('div', 'article-sort-item-info');

    var head = el('div', 'ar-head');
    var titleLink = el('a', 'article-sort-item-title', titleText);
    titleLink.setAttribute('href', href);
    titleLink.setAttribute('title', titleText);
    head.appendChild(titleLink);

    var foot = el('div', 'ar-foot');
    var timeBox = el('div', 'article-sort-item-time');
    timeBox.appendChild(el('i', 'far fa-calendar-alt'));
    var tm = document.createElement('time');
    tm.className = 'post-meta-date-created';
    tm.setAttribute('datetime', post.date || '');
    tm.textContent = post.date || '';
    timeBox.appendChild(tm);
    foot.appendChild(timeBox);
    if (post.read) foot.appendChild(el('span', 'ar-read', '约 ' + post.read + ' 分钟'));

    info.appendChild(head);
    info.appendChild(foot);
    item.appendChild(info);

    var hit = el('a', 'ar-hit');
    hit.setAttribute('href', href);
    hit.setAttribute('aria-label', titleText);
    item.appendChild(hit);

    return item;
  }

  /* ---------------------------------------------------------------- 主流程 */

  function init() {
    if (document.getElementById('cat-index')) return;   // 幂等
    var page = document.getElementById('page');
    if (!page) return;
    var isTagMode = false;
    var lists = page.querySelector('.category-lists');
    if (!lists) {
      lists = page.querySelector('.tag-overview-list');
      isTagMode = !!lists;
    }
    if (!lists) return;                                 // 只处理 /categories/ 与 /tags/ 总览页
    var groupLabel = isTagMode ? '标签' : '分类';

    var index = (getJSON('ar-index') || {}).posts || {};
    var keys = Object.keys(index);
    if (!keys.length) return;                           // 没有构建期索引就保持原样

    /* ---- 1. 按分类聚合同一篇文章（一文多分类时每个分类下都会出现） ---- */
    var cats = {};
    var names = [];
    keys.forEach(function (k) {
      var m = index[k] || {};
      var p = m.p || k;
      var rawGroups = isTagMode ? m.ts : m.cs;
      var cs = Array.isArray(rawGroups) ? rawGroups.slice() : (isTagMode ? [] : (m.c ? [m.c] : []));
      cs.forEach(function (name) {
        if (!Object.prototype.hasOwnProperty.call(cats, name)) {
          cats[name] = [];
          names.push(name);
        }
        cats[name].push({
          path: p,
          title: m.t || '',
          date: m.d || '',
          cover: m.cv || '',
          read: Number(m.r) || 0
        });
      });
    });
    if (!names.length) return;

    names.sort(function (a, b) {
      return cats[b].length - cats[a].length || String(a).localeCompare(String(b), 'zh');
    });
    names.forEach(function (n) {
      cats[n].sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
    });

    /* ---- 2. 搭容器：标题 + 分类/标签分布柱状图 + 胶囊 + 章节 ---- */
    var root = el('div');
    root.id = 'cat-index';

    var titleEl = el('div', 'article-sort-title', '全部' + groupLabel + ' - ' + names.length);
    root.appendChild(titleEl);

    var totalPosts = keys.length;
    var maxCount = cats[names[0]].length;
    var maxName = names[0];

    var dist = el('div', 'ar-dist');
    var distHead = el('div', 'ar-dist-head');
    distHead.appendChild(el('span', 'ar-dist-title', isTagMode ? '标签分布' : '分类分布'));
    distHead.appendChild(el('span', 'ar-dist-sum',
      '共 ' + names.length + ' 个' + groupLabel + ' · ' + totalPosts + ' 篇文章 · ' + maxName + '最多（' + maxCount + ' 篇）'));
    dist.appendChild(distHead);

    var bars = el('div', 'ar-bars');
    names.forEach(function (name) {
      var n = cats[name].length;
      var col = el('div', 'ar-bar-col');
      col.setAttribute('title', name + ' · ' + n + ' 篇');
      var track = el('div', 'ar-bar-track');
      var bar = el('div', 'ar-bar');
      bar.style.height = Math.max(8, Math.round((n / maxCount) * 100)) + '%';
      track.appendChild(bar);
      col.appendChild(track);
      col.appendChild(el('span', 'ar-bar-n', String(n)));
      col.appendChild(el('span', 'ar-bar-y', name));
      bars.appendChild(col);
    });
    dist.appendChild(bars);
    root.appendChild(dist);

    /* ---- 3. 折叠状态（localStorage 记忆） ---- */
    var KEY = isTagMode ? 'tag-collapsed-tags' : 'cat-collapsed-cats';
    function readCollapsed() {
      try { return JSON.parse(localStorage.getItem(KEY) || '[]') || []; } catch (e) { return []; }
    }
    function writeCollapsed(arr) {
      try { localStorage.setItem(KEY, JSON.stringify(arr.slice(0, 40))); } catch (e) {}
    }
    function setCollapsed(ref, on) {
      ref.sec.classList.toggle('collapsed', !!on);
      ref.toggle.innerHTML = CHEV + (on ? '展开' : '收起');
      var arr = readCollapsed().filter(function (n) { return n !== ref.key; });
      if (on) arr.push(ref.key);
      writeCollapsed(arr);
    }

    /* ---- 4. 每个分类 / 标签一个章节（吸顶标题 + 卡片栅格） ---- */
    var sections = [];
    names.forEach(function (name, idx) {
      var sec = el('section', 'ar-year');
      sec.id = (isTagMode ? 'tag-index-t' : 'cat-index-c') + idx;
      sec.setAttribute(isTagMode ? 'data-tag' : 'data-cat', name);

      var label = el('div', 'ar-year-label');
      label.appendChild(el('span', 'ar-year-num', name));
      label.appendChild(el('span', 'ar-year-count', cats[name].length + ' 篇'));
      label.appendChild(el('span', 'ar-year-rule'));

      var toggle = el('button', 'ar-year-toggle');
      toggle.type = 'button';
      toggle.innerHTML = CHEV + '收起';
      toggle.setAttribute('aria-label', '收起或展开 ' + name + ' ' + groupLabel);
      label.appendChild(toggle);
      sec.appendChild(label);

      var collapse = el('div', 'ar-collapse');
      var cards = el('div', 'ar-cards');
      cats[name].forEach(function (post) { cards.appendChild(makeCard(post)); });
      collapse.appendChild(cards);
      sec.appendChild(collapse);

      root.appendChild(sec);

      var ref = { key: name, sec: sec, toggle: toggle };
      label.addEventListener('click', function (ev) {
        if (ev.target.closest && (ev.target.closest('.ar-year-toggle') || ev.target.closest('a'))) return;
        setCollapsed(ref, !ref.sec.classList.contains('collapsed'));
      });
      toggle.addEventListener('click', function () {
        setCollapsed(ref, !ref.sec.classList.contains('collapsed'));
      });
      sections.push(ref);
    });

    var saved = readCollapsed();
    sections.forEach(function (ref) {
      if (saved.indexOf(ref.key) !== -1) setCollapsed(ref, true);
    });

    /* ---- 5. 挂载：替换掉原来的分类文字列表 ---- */
    lists.parentNode.insertBefore(root, lists);
    lists.parentNode.removeChild(lists);
    if (isTagMode) root.classList.add('is-tag-overview');
    root.classList.add('ar-ready');

    /* ---- 6. 吸顶偏移（顶栏 fixed 时给它留高度） ---- */
    function navH() {
      var nav = document.getElementById('nav');
      var h = 0;
      if (nav) {
        var st = window.getComputedStyle(nav);
        if (st && st.position === 'fixed') h = nav.offsetHeight || 0;
      }
      return h;
    }
    var navHLast = -1;
    var barHLast = -1;
    function applyNavH() {
      var h = navH();
      if (h !== navHLast) {
        navHLast = h;
        root.style.setProperty('--ar-nav-h', h + 'px');
      }
      var bar = root.querySelector('.ar-nav');
      var bh = bar ? Math.round(bar.getBoundingClientRect().height + 2) : 0;
      if (bh > 0 && bh !== barHLast) {
        barHLast = bh;
        root.style.setProperty('--ar-bar-h', bh + 'px');
      }
    }
    applyNavH();
    window.addEventListener('resize', applyNavH);
    refreshNavH = applyNavH;
    var hdr = document.getElementById('page-header');
    if (hdr && window.MutationObserver && watchingHdr !== hdr) {
      watchingHdr = hdr;
      new MutationObserver(function () {
        if (refreshNavH) refreshNavH();
      }).observe(hdr, { attributes: true, attributeFilter: ['class'] });
    }

    /* ---- 7. 分类 / 标签吸顶胶囊跳转 ---- */
    if (sections.length > 1) {
      var nav = el('div', 'ar-nav');
      nav.appendChild(el('span', 'ar-nav-label', groupLabel));
      var track = el('div', 'ar-nav-track');
      nav.appendChild(track);
      root.insertBefore(nav, sections[0].sec);

      var chips = {};
      sections.forEach(function (ref) {
        var a = el('a', 'ar-chip', ref.key);
        a.setAttribute('href', '#' + ref.sec.id);
        a.addEventListener('click', function (ev) {
          ev.preventDefault();
          lockUntil = Date.now() + 900;
          setActive(ref.key);
          var line = navH() + 56;
          var top = ref.sec.getBoundingClientRect().top + window.pageYOffset - line;
          try { window.scrollTo({ top: top, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, top); }
        });
        track.appendChild(a);
        chips[ref.key] = a;
      });

      var lockUntil = 0;
      var current = '';
      function setActive(key) {
        if (key === current) return;
        current = key;
        sections.forEach(function (ref) {
          if (chips[ref.key]) chips[ref.key].classList.toggle('on', ref.key === key);
        });
        var chip = chips[key];
        if (!chip || !track) return;
        if (track.scrollWidth <= track.clientWidth + 1) return;
        var cr = chip.getBoundingClientRect();
        var tr = track.getBoundingClientRect();
        var delta = cr.left - tr.left - (track.clientWidth - cr.width) / 2;
        if (Math.abs(delta) < 1) return;
        try {
          track.scrollBy({ left: delta, behavior: 'smooth' });
        } catch (e) {
          track.scrollLeft += delta;
        }
      }
      function pick() {
        if (Date.now() < lockUntil) return;
        var line = navH() + 110;
        var found = sections[0].key;
        for (var i = 0; i < sections.length; i++) {
          if (sections[i].sec.getBoundingClientRect().top <= line) found = sections[i].key;
        }
        setActive(found);
      }
      var ticking = false;
      window.addEventListener('scroll', function () {
        if (ticking) return;
        ticking = true;
        requestAnimationFrame(function () { ticking = false; pick(); });
      }, { passive: true });
      setActive(sections[0].key);
      // 胶囊条插入后高度已确定，重算一次 --ar-bar-h
      applyNavH();
    }
  }

  /* 首屏 + pjax 往返（主题是 pjax 站内跳转），init 幂等 */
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
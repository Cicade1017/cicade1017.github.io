/* 首页顶部「精选文章轮播」交互：每次从全部带封面文章中随机抽 9 篇并随机排序；
   自动淡入淡出 + 右侧圆点切换 + 鼠标滚轮切换 + 悬停暂停 + 手机滑动切换 */
(function () {
  'use strict';

  var state = window.__homeShowcaseState || (window.__homeShowcaseState = { timer: null, tagTimer: null, revealObserver: null });
  var GROUP_SIZE = 9; // 每组随机展示的文章数
  var DOT_WINDOW = 9;  // 右侧同时显示的圆点数（9 篇一组时刚好全部显示）

  function stop() {
    if (state.timer) {
      clearInterval(state.timer);
      state.timer = null;
    }
  }

  function stopTag() {
    if (state.tagTimer) {
      clearInterval(state.tagTimer);
      state.tagTimer = null;
    }
  }

  function cleanupReveal() {
    if (state.revealObserver) {
      state.revealObserver.disconnect();
      state.revealObserver = null;
    }
  }

  /* 滚动到视口时为「轮播卡 + 标签磁贴 + 底部快捷导航」添加入场动画（与站内其它卡片观感一致） */
  function setupReveal(root) {
    cleanupReveal();
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (!('IntersectionObserver' in window)) return;

    var targets = [];
    var carousel = root.querySelector('.home-carousel');
    var magnets = root.querySelector('.home-tag-magnets');
    var quickNav = root.querySelector('.home-quick-nav');
    if (carousel) targets.push(carousel);
    if (magnets) targets.push(magnets);
    if (quickNav) targets.push(quickNav);
    if (!targets.length) return;

    targets.forEach(function (el) { el.classList.add('hs-armed'); });
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-in');
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -8% 0px' });

    targets.forEach(function (el) { observer.observe(el); });
    state.revealObserver = observer;
  }

  /* 第二部分「标签磁贴」分页轮播：每页 6 个（3 列 × 2 行），右侧圆点与上方轮播一致；
     自动翻页 + 鼠标滚轮 / 圆点点击 / 手机左右滑动切换，悬停或聚焦时暂停。
     手机端同样每页 6 个（3 列 × 2 行），圆点改为横排居中。 */
  function setupTagCarousel(showcase) {
    stopTag();
    var section = showcase.querySelector('.home-tag-magnets');
    if (!section) return;
    var grid = section.querySelector('.home-tag-grid');
    var pagination = section.querySelector('.home-tag-pagination');
    var area = section.querySelector('.home-tag-main') || section;
    if (!grid || !pagination) return;
    var items = Array.prototype.slice.call(grid.querySelectorAll('.home-tag-item'));
    if (!items.length) return;

    var TAG_PAGE_SIZE = 6;
    var pages = Math.ceil(items.length / TAG_PAGE_SIZE);
    if (pages <= 1) {
      items.forEach(function (item) { item.classList.remove('is-tag-hidden'); });
      pagination.innerHTML = '';
      return;
    }

    var current = 0;
    var dots = [];
    var hovering = false;
    var focused = false;
    var wheelLock = false;
    var wheelUnlockTimer = null;
    var touchX = null;
    var touchY = null;

    function buildDots() {
      pagination.innerHTML = '';
      dots = [];
      for (var i = 0; i < pages; i++) {
        var dot = document.createElement('button');
        dot.type = 'button';
        dot.className = 'home-tag-dot';
        dot.setAttribute('role', 'tab');
        dot.setAttribute('aria-label', '第' + (i + 1) + '页标签（共' + pages + '页）');
        dot.setAttribute('aria-selected', 'false');
        dot.setAttribute('data-page', i);
        dot.addEventListener('click', function () {
          var page = parseInt(this.getAttribute('data-page'), 10) || 0;
          show(page, true);
          startTag();
        });
        pagination.appendChild(dot);
        dots.push(dot);
      }
    }

    function updateDots() {
      dots.forEach(function (dot, i) {
        var active = i === current;
        dot.classList.toggle('is-active', active);
        dot.setAttribute('aria-selected', active ? 'true' : 'false');
        dot.tabIndex = active ? 0 : -1;
      });
    }

    function show(page, animate) {
      current = ((page % pages) + pages) % pages;
      items.forEach(function (item, i) {
        var hidden = Math.floor(i / TAG_PAGE_SIZE) !== current;
        item.classList.toggle('is-tag-hidden', hidden);
        if (!hidden && animate) {
          item.style.animationDelay = ((i % TAG_PAGE_SIZE) * 0.045) + 's';
        }
      });
      updateDots();
      if (animate) {
        grid.classList.remove('is-page-in');
        void grid.offsetWidth;
        grid.classList.add('is-page-in');
      }
    }

    function startTag() {
      stopTag();
      if (hovering || focused) return;
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      state.tagTimer = setInterval(function () {
        if (!document.body.contains(section)) { stopTag(); return; }
        if (document.visibilityState === 'hidden') return;
        show(current + 1, true);
      }, 4000);
    }

    buildDots();

    area.addEventListener('mouseenter', function () {
      hovering = true;
      stopTag();
    });
    area.addEventListener('mouseleave', function () {
      hovering = false;
      wheelLock = false;
      startTag();
    });
    section.addEventListener('focusin', function () {
      focused = true;
      stopTag();
    });
    section.addEventListener('focusout', function (e) {
      if (section.contains(e.relatedTarget)) return;
      focused = false;
      startTag();
    });

    /* 鼠标放在标签区域上滚动滚轮：向下下一页、向上上一页，连续滚动节流 */
    area.addEventListener('wheel', function (e) {
      var delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (!delta) return;
      e.preventDefault();
      stopTag();
      if (wheelLock) return;
      wheelLock = true;
      show(current + (delta > 0 ? 1 : -1), true);
      clearTimeout(wheelUnlockTimer);
      wheelUnlockTimer = setTimeout(function () {
        wheelLock = false;
        if (document.body.contains(section)) startTag();
      }, 480);
    }, { passive: false });

    area.addEventListener('touchstart', function (e) {
      if (e.touches && e.touches.length === 1) {
        touchX = e.touches[0].clientX;
        touchY = e.touches[0].clientY;
      }
    }, { passive: true });
    area.addEventListener('touchend', function (e) {
      if (touchX === null) return;
      var touch = e.changedTouches && e.changedTouches[0];
      var dx = touch ? touch.clientX - touchX : 0;
      var dy = touch ? touch.clientY - touchY : 0;
      touchX = null;
      touchY = null;
      if (Math.abs(dx) < 40 || Math.abs(dx) <= Math.abs(dy)) return;
      show(current + (dx < 0 ? 1 : -1), true);
      startTag();
    }, { passive: true });

    show(0, false);
    startTag();
  }
  function shuffle(list) {
    var arr = list.slice();
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function buildMetaGroup(list, iconClass) {
    if (!Array.isArray(list) || !list.length) return null;
    var group = document.createElement('span');
    group.className = 'home-carousel__meta-group';
    list.forEach(function (entry) {
      if (!entry || !entry.name) return;
      var item = document.createElement('span');
      item.className = 'home-carousel__meta-item';
      var icon = document.createElement('i');
      icon.className = 'fas ' + iconClass;
      icon.setAttribute('aria-hidden', 'true');
      var link = document.createElement('a');
      link.className = 'home-carousel__meta-link';
      link.setAttribute('href', entry.href || '#');
      link.textContent = entry.name;
      item.appendChild(icon);
      item.appendChild(link);
      group.appendChild(item);
    });
    return group.childNodes.length ? group : null;
  }
  function buildSlide(post, index) {
    var article = document.createElement('article');
    article.className = 'home-carousel__slide' + (index === 0 ? ' is-active' : '');
    article.setAttribute('data-slide-index', index);
    article.setAttribute('aria-hidden', index === 0 ? 'false' : 'true');

    var imgLink = document.createElement('a');
    imgLink.className = 'home-carousel__img';
    imgLink.setAttribute('href', post.href);
    imgLink.setAttribute('aria-label', post.title);
    imgLink.setAttribute('tabindex', '-1');

    var img = document.createElement('img');
    img.setAttribute('src', post.cover);
    img.setAttribute('alt', post.title);
    img.setAttribute('loading', index === 0 ? 'eager' : 'lazy');
    img.onerror = function () {
      this.onerror = null;
      this.src = '/img/404.jpg';
    };
    imgLink.appendChild(img);
    article.appendChild(imgLink);

    var body = document.createElement('div');
    body.className = 'home-carousel__body';

    if (post.date) {
      var time = document.createElement('time');
      time.className = 'home-carousel__date';
      time.setAttribute('datetime', post.date);
      time.textContent = post.date;
      body.appendChild(time);
    }

    var title = document.createElement('a');
    title.className = 'home-carousel__title';
    title.setAttribute('href', post.href);
    title.textContent = post.title;
    body.appendChild(title);

    var metaGroups = [];
    var catGroup = buildMetaGroup(post.categories, 'fa-inbox');
    if (catGroup) metaGroups.push(catGroup);
    var tagGroup = buildMetaGroup(post.tags, 'fa-tag');
    if (tagGroup) metaGroups.push(tagGroup);

    if (metaGroups.length) {
      var meta = document.createElement('div');
      meta.className = 'home-carousel__meta';
      metaGroups.forEach(function (group) { meta.appendChild(group); });
      body.appendChild(meta);
    }

    var desc = document.createElement('p');
    desc.className = 'home-carousel__desc';
    desc.textContent = post.desc || '点击查看这篇文章';
    body.appendChild(desc);

    article.appendChild(body);
    return article;
  }

  function buildDot(post, index, total) {
    var dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'home-carousel__dot is-visible' + (index === 0 ? ' is-active' : '');
    dot.setAttribute('data-index', index);
    dot.setAttribute('role', 'tab');
    dot.setAttribute('aria-label', '第' + (index + 1) + '篇（共' + total + '篇）：' + post.title);
    dot.setAttribute('aria-selected', index === 0 ? 'true' : 'false');
    return dot;
  }

  /* 用内嵌的完整文章池重新随机抽 9 篇、随机排序并重建轮播内容 */
  function reseed(root) {
    var poolNode = root.querySelector('.home-carousel__pool');
    var slidesWrap = root.querySelector('.home-carousel__slides');
    var pagination = root.querySelector('.home-carousel__pagination');
    if (!poolNode || !slidesWrap || !pagination) return;

    var pool;
    try {
      pool = JSON.parse(poolNode.textContent || '[]');
    } catch (e) {
      return;
    }
    if (!Array.isArray(pool) || !pool.length) return;

    var picked = shuffle(pool).slice(0, GROUP_SIZE);
    while (slidesWrap.firstChild) slidesWrap.removeChild(slidesWrap.firstChild);
    while (pagination.firstChild) pagination.removeChild(pagination.firstChild);

    picked.forEach(function (post, i) {
      slidesWrap.appendChild(buildSlide(post, i));
      pagination.appendChild(buildDot(post, i, picked.length));
    });
  }

  function init() {
    var root = document.querySelector('.home-carousel');
    if (!root) {
      stop();
      stopTag();
      cleanupReveal();
      return;
    }
    if (root.dataset.hcReady === '1') return;
    stop();
    stopTag();

    // 每次进入首页都重新随机一组 9 篇（包括 PJAX 返回首页）
    reseed(root);
    var showcase = root.closest ? root.closest('.home-showcase') : root.parentNode;
    setupReveal(showcase || root);
    if (showcase) setupTagCarousel(showcase);

    var slides = Array.prototype.slice.call(root.querySelectorAll('.home-carousel__slide'));
    var dots = Array.prototype.slice.call(root.querySelectorAll('.home-carousel__dot'));
    if (slides.length <= 1) {
      if (slides[0]) {
        slides[0].classList.add('is-active');
        slides[0].setAttribute('aria-hidden', 'false');
      }
      return;
    }

    root.dataset.hcReady = '1';
    var current = 0;
    for (var i = 0; i < slides.length; i++) {
      if (slides[i].classList.contains('is-active')) { current = i; break; }
    }

    var hovering = false;
    var focused = false;
    var wheelLock = false;
    var wheelUnlockTimer = null;
    var touchX = null;
    var touchY = null;

    function updateDots() {
      var total = dots.length;
      if (!total) return;
      var visibleCount = Math.min(DOT_WINDOW, total);
      var start = 0;
      if (total > visibleCount) {
        start = current - Math.floor(visibleCount / 2);
        if (start < 0) start = 0;
        if (start > total - visibleCount) start = total - visibleCount;
      }
      dots.forEach(function (dot, i) {
        var visible = i >= start && i < start + visibleCount;
        var active = i === current;
        dot.classList.toggle('is-visible', visible);
        dot.classList.toggle('is-active', active);
        dot.setAttribute('aria-hidden', visible ? 'false' : 'true');
        dot.setAttribute('aria-selected', active ? 'true' : 'false');
        dot.tabIndex = visible ? 0 : -1;
      });
    }

    function show(index) {
      current = (index + slides.length) % slides.length;
      slides.forEach(function (slide, i) {
        var active = i === current;
        slide.classList.toggle('is-active', active);
        slide.setAttribute('aria-hidden', active ? 'false' : 'true');
      });
      updateDots();
    }

    function start() {
      stop();
      if (hovering || focused) return;
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      state.timer = setInterval(function () {
        if (!document.body.contains(root)) { stop(); return; }
        if (document.visibilityState === 'hidden') return;
        show(current + 1);
      }, 4000);
    }

    dots.forEach(function (dot) {
      dot.addEventListener('click', function () {
        var index = parseInt(dot.getAttribute('data-index'), 10) || 0;
        show(index);
        start();
      });
    });

    root.addEventListener('mouseenter', function () {
      hovering = true;
      stop();
    });
    root.addEventListener('mouseleave', function () {
      hovering = false;
      wheelLock = false;
      start();
    });
    root.addEventListener('focusin', function () {
      focused = true;
      stop();
    });
    root.addEventListener('focusout', function (e) {
      if (root.contains(e.relatedTarget)) return;
      focused = false;
      start();
    });

    /* 鼠标放在轮播区域上滚动滚轮：向下滚轮下一张，向上滚轮上一张。
       连续滚动带节流，避免触控板一次轻扫连跳好几篇；滚轮期间暂停自动播放，移出后恢复。 */
    root.addEventListener('wheel', function (e) {
      var delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (!delta) return;
      e.preventDefault();
      stop();
      if (wheelLock) return;
      wheelLock = true;
      show(current + (delta > 0 ? 1 : -1));
      clearTimeout(wheelUnlockTimer);
      wheelUnlockTimer = setTimeout(function () {
        wheelLock = false;
        if (document.body.contains(root)) start();
      }, 480);
    }, { passive: false });

    /* 手机端左右滑动切换（纵向留给页面正常滚动） */
    root.addEventListener('touchstart', function (e) {
      if (e.touches && e.touches.length === 1) {
        touchX = e.touches[0].clientX;
        touchY = e.touches[0].clientY;
      }
    }, { passive: true });
    root.addEventListener('touchend', function (e) {
      if (touchX === null) return;
      var touch = e.changedTouches && e.changedTouches[0];
      var dx = touch ? touch.clientX - touchX : 0;
      var dy = touch ? touch.clientY - touchY : 0;
      touchX = null;
      touchY = null;
      if (Math.abs(dx) < 40 || Math.abs(dx) <= Math.abs(dy)) return;
      show(current + (dx < 0 ? 1 : -1));
      start();
    }, { passive: true });

    root.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        show(current - 1);
        start();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        show(current + 1);
        start();
      }
    });

    show(current);
    start();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  ['pjax:complete', 'pjax:success', 'pjax:end'].forEach(function (ev) {
    document.addEventListener(ev, function () { setTimeout(init, 0); });
  });
})();
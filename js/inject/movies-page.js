/*!
 * movies-page.js —— 「观影」片单页（/movies/）
 * ---------------------------------------------------------------------------
 * 数据来源：source/_data/movies.yml（由 Pug 模板写入 #movie-data JSON）
 * 功能：分类筛选、分页（每页 30 部）、封面评分、详情灯箱、观后感/豆瓣链接。
 * 适配：Butterfly 5.5.4 + PJAX，幂等初始化，重复进入页面不会重复绑定。
 */

(function () {
  'use strict';

  var PAGE_SIZE = 30;
  var MODAL_CLOSE_MS = 180;
  var modalState = { lastFocus: null, closeTimer: null };

  function prefersReducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  /* ---------------------------------------------------------------- 工具函数 */

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function str(value) {
    return value == null ? '' : String(value).trim();
  }

  function normalizePath(url) {
    var u = str(url);
    if (!u) return '';
    var lower = u.toLowerCase();
    if (lower.indexOf('javascript:') === 0 || lower.indexOf('data:') === 0) return '';
    if (/^(https?:)?\/\//i.test(u) || /^(mailto:|tel:|#)/i.test(u) || u.charAt(0) === '/') return u;
    return '/' + u;
  }

  function isExternalLink(url) {
    var u = str(url);
    return /^(https?:)?\/\//i.test(u) || /^(mailto:|tel:)/i.test(u);
  }

  function normalizeBook(raw, sectionName) {
    if (!raw || typeof raw !== 'object') return null;

    var title = str(raw.title) || '未命名影片';
    var categories = [];
    if (Array.isArray(raw.category)) {
      categories = raw.category.map(str);
    } else {
      categories = str(raw.category).split(/[\s,，、]+/);
    }
    categories = categories.filter(function (item, index, arr) {
      return item && arr.indexOf(item) === index;
    });

    var stars = null;
    var reading = raw.stars === 'watching' || raw.stars === 'reading' || raw.watching === true || raw.reading === true;
    if (!reading && raw.stars != null && raw.stars !== '') {
      var n = parseFloat(raw.stars);
      if (isFinite(n)) {
        n = Math.max(0, Math.min(10, n));
        if (n > 0) stars = n;
      }
    }

    return {
      idx: -1,
      section: str(sectionName) || str(raw.section) || '未分区',
      title: title,
      author: str(raw.director || raw.author),
      cover: normalizePath(raw.cover),
      stars: stars,
      reading: reading,
      watch_time: str(raw.watch_time || raw.reading_time),
      categories: categories,
      year: str(raw.year || raw.publisher),
      region: str(raw.region || raw.translator),
      summary: str(raw.summary),
      review: normalizePath(raw.review),
      review_label: str(raw.review_label) || '观后感',
      download: normalizePath(raw.download)
    };
  }

  function isSectionList(data) {
    return Array.isArray(data) && data.some(function (item) {
      return item && typeof item === 'object' && item.name && Array.isArray(item.movies);
    });
  }

  function normalizeSectionsPayload(data) {
    if (Array.isArray(data)) {
      if (isSectionList(data)) {
        return data.filter(function (item) {
          return item && typeof item === 'object' && Array.isArray(item.movies);
        }).map(function (item) {
          return { name: str(item.name) || '未分区', movies: item.movies };
        });
      }
      // 兼容旧的平铺数组数据：按 category 是否包含“动画”自动分组
      var grouped = { '电影': [], '动漫': [] };
      data.forEach(function (item) {
        var normalized = normalizeBook(item);
        if (!normalized) return;
        if (normalized.categories.indexOf('动画') !== -1) grouped['动漫'].push(item);
        else grouped['电影'].push(item);
      });
      return ['电影', '动漫'].filter(function (name) { return grouped[name].length; }).map(function (name) {
        return { name: name, movies: grouped[name] };
      });
    }
    if (data && typeof data === 'object') {
      if (Array.isArray(data.sections)) return normalizeSectionsPayload(data.sections);
      if (Array.isArray(data.movies)) return normalizeSectionsPayload(data.movies);
      var sections = [];
      Object.keys(data).forEach(function (name) {
        if (Array.isArray(data[name])) sections.push({ name: str(name) || '未分区', movies: data[name] });
      });
      return sections;
    }
    return [];
  }

  function readCatalog() {
    var node = document.getElementById('movie-data');
    if (!node) return { sections: [], books: [] };
    var data;
    try {
      data = JSON.parse(node.textContent || '[]');
    } catch (e) {
      return { sections: [], books: [] };
    }

    var sections = normalizeSectionsPayload(data);
    var books = [];
    var sectionNames = [];
    sections.forEach(function (section) {
      var name = str(section.name) || '未分区';
      var normalized = (section.movies || []).map(function (raw) {
        return normalizeBook(raw, name);
      }).filter(Boolean);
      if (!normalized.length) return;
      sectionNames.push(name);
      normalized.forEach(function (book) {
        book.idx = books.length;
        books.push(book);
      });
    });
    return { sections: sectionNames, books: books };
  }

  function getPageNumbers(total, current) {
    var pages = [];
    var i;
    if (total <= 7) {
      for (i = 1; i <= total; i++) pages.push(i);
      return pages;
    }
    if (current <= 4) {
      return [1, 2, 3, 4, 5, '...', total];
    }
    if (current >= total - 3) {
      return [1, '...', total - 4, total - 3, total - 2, total - 1, total];
    }
    return [1, '...', current - 1, current, current + 1, '...', total];
  }

  function ratingColor(score) {
    if (score >= 9.5) return '#f97316';
    if (score >= 8) return '#39c5bb';
    if (score >= 6) return '#3b82f6';
    if (score >= 4) return '#f59e0b';
    return '#ef4444';
  }

  /* ---------------------------------------------------------------- 卡片 / 星级 */

  function makeStars(score, onLight) {
    var box = el('span', 'bk-stars' + (onLight ? ' on-light' : ''));
    box.setAttribute('aria-hidden', 'true');
    var full = Math.floor(score / 2);
    var half = (score - full * 2) >= 0.5;
    for (var i = 0; i < 5; i++) {
      var star = el('span', 'bk-star');
      if (i < full) star.className = 'bk-star is-full';
      else if (i === full && half) star.className = 'bk-star is-half';
      else star.className = 'bk-star is-empty';
      box.appendChild(star);
    }
    return box;
  }

  function ratingLabel(book) {
    if (book.reading) return '正在观看';
    if (book.stars == null) return '未看完';
    if (book.stars === 10) return '爆赞！';
    if (book.stars >= 8) return '推荐';
    if (book.stars >= 6) return '一般';
    return '不好看';
  }

  function appendCoverFallback(cover) {
    if (cover.querySelector('.bk-fallback-icon')) return;
    var icon = el('span', 'bk-fallback-icon', '🎬');
    icon.setAttribute('aria-hidden', 'true');
    cover.insertBefore(icon, cover.firstChild);
  }

  function makeLinks(book) {
    var items = [];
    if (book.review) items.push({ href: book.review, label: book.review_label || '观后感' });
    if (!items.length) return null;

    var box = el('div', 'bk-links');
    items.forEach(function (item) {
      var a = document.createElement('a');
      a.className = 'bk-link';
      a.href = item.href;
      if (isExternalLink(item.href)) {
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
      }
      a.textContent = item.label;
      box.appendChild(a);
    });
    return box;
  }

  function makeCard(book, order) {
    var card = el('article', 'bk-card');
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-label', '查看 ' + book.title + ' 详情');
    card.setAttribute('data-book-idx', String(book.idx));
    card.style.setProperty('--bk-i', String(Math.min(order, 11)));

    var cover = el('div', 'bk-cover');
    if (book.cover) {
      var img = document.createElement('img');
      img.src = book.cover;
      img.alt = book.title;
      img.loading = 'lazy';
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', function () {
        if (img.parentNode) img.parentNode.removeChild(img);
        cover.classList.add('is-fallback');
        appendCoverFallback(cover);
      });
      cover.appendChild(img);
    } else {
      cover.classList.add('is-fallback');
      appendCoverFallback(cover);
    }

    cover.appendChild(el('div', 'bk-cover-shade'));
    var typeIcon = el('span', 'bk-cover-type');
    typeIcon.setAttribute('aria-hidden', 'true');
    var typeIconInner = el('i', 'fas fa-film');
    typeIconInner.setAttribute('aria-hidden', 'true');
    typeIcon.appendChild(typeIconInner);
    cover.appendChild(typeIcon);

    var badge = el('span', 'bk-rating bk-rating--label', ratingLabel(book));
    if (book.stars != null) badge.title = '个人评分 ' + book.stars + ' / 10';
    cover.appendChild(badge);

    var info = el('div', 'bk-cover-info');
    info.appendChild(el('div', 'bk-title', book.title));
    if (book.stars != null) info.appendChild(makeStars(book.stars, false));
    if (book.watch_time) info.appendChild(el('div', 'bk-cover-time', book.watch_time + '观看'));
    cover.appendChild(info);

    card.appendChild(cover);

    var links = makeLinks(book);
    if (links) card.appendChild(links);
    return card;
  }

  function makeEmptyShelf() {
    var box = el('div', 'bk-empty');
    box.appendChild(el('div', 'bk-empty-icon', '🎬'));
    box.appendChild(el('h3', 'bk-empty-title', '片单还是空的'));

    var desc = el('p', 'bk-empty-desc');
    desc.appendChild(document.createTextNode('在 '));
    desc.appendChild(el('code', 'bk-empty-code', 'source/_data/movies.yml'));
    desc.appendChild(document.createTextNode(' 里添加第一部影片，保存后重新生成页面就能看到啦。'));
    box.appendChild(desc);
    box.appendChild(el('p', 'bk-empty-hint', '文件里已经写好了字段说明和示例，按格式添加即可。'));
    return box;
  }

  function makeEmptyFiltered() {
    var box = el('div', 'bk-empty');
    box.appendChild(el('div', 'bk-empty-icon', '🔍'));
    box.appendChild(el('h3', 'bk-empty-title', '这个分类下还没有影片'));
    box.appendChild(el('p', 'bk-empty-desc', '换一个分类看看，或者回到全部影片。'));
    return box;
  }

  /* ---------------------------------------------------------------- 详情灯箱 */

  function ensureModal() {
    var modal = document.getElementById('movie-modal-root');
    if (modal) return modal;

    modal = el('div', 'movie-modal');
    modal.id = 'movie-modal-root';
    modal.hidden = true;
    modal.innerHTML =
      '<div class="movie-modal-overlay" data-bk-close></div>' +
      '<div class="movie-modal-dialog" role="dialog" aria-modal="true" aria-labelledby="movie-modal-title" tabindex="-1">' +
        '<button type="button" class="movie-modal-close" data-bk-close aria-label="关闭详情">&times;</button>' +
        '<div class="movie-modal-top">' +
          '<div class="movie-modal-cover" id="movie-modal-cover"></div>' +
          '<div class="movie-modal-main">' +
            '<h2 class="movie-modal-title" id="movie-modal-title"></h2>' +
            '<p class="movie-modal-author" id="movie-modal-author"></p>' +
            '<div class="movie-modal-rating" id="movie-modal-rating"></div>' +
            '<dl class="movie-modal-meta" id="movie-modal-meta"></dl>' +
            '<div class="movie-modal-tags" id="movie-modal-tags"></div>' +
          '</div>' +
        '</div>' +
        '<div class="movie-modal-summary" id="movie-modal-summary"></div>' +
        '<div class="movie-modal-actions" id="movie-modal-actions"></div>' +
      '</div>';

    document.body.appendChild(modal);
    modal.addEventListener('click', function (event) {
      var closer = event.target.closest('[data-bk-close]');
      if (!closer) return;
      event.preventDefault();
      closeModal();
    });
    return modal;
  }

  function addMeta(dl, label, value) {
    if (!value) return;
    dl.appendChild(el('dt', '', label));
    dl.appendChild(el('dd', '', value));
  }

  function populateModal(modal, book) {
    var coverBox = modal.querySelector('#movie-modal-cover');
    coverBox.innerHTML = '';
    coverBox.classList.remove('is-fallback');

    if (book.cover) {
      var img = document.createElement('img');
      img.src = book.cover;
      img.alt = book.title;
      img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', function () {
        if (img.parentNode) img.parentNode.removeChild(img);
        coverBox.classList.add('is-fallback');
        var fallback = el('span', 'movie-modal-fallback', '🎬');
        fallback.setAttribute('aria-hidden', 'true');
        coverBox.appendChild(fallback);
      });
      coverBox.appendChild(img);
    } else {
      coverBox.classList.add('is-fallback');
      var fallback0 = el('span', 'movie-modal-fallback', '🎬');
      fallback0.setAttribute('aria-hidden', 'true');
      coverBox.appendChild(fallback0);
    }

    modal.querySelector('#movie-modal-title').textContent = book.title;

    var authorEl = modal.querySelector('#movie-modal-author');
    if (book.author) {
      authorEl.textContent = book.author;
      authorEl.hidden = false;
    } else {
      authorEl.textContent = '';
      authorEl.hidden = true;
    }

    var ratingBox = modal.querySelector('#movie-modal-rating');
    ratingBox.innerHTML = '';
    ratingBox.hidden = false;
    if (book.reading) {
      var reading = el('span', 'movie-modal-reading');
      reading.appendChild(el('span', 'movie-modal-reading-emoji', '🎬'));
      reading.appendChild(el('span', '', '正在观看'));
      ratingBox.appendChild(reading);
    } else if (book.stars != null) {
      ratingBox.appendChild(el('span', 'movie-modal-rating-label', '个人评分'));
      ratingBox.appendChild(makeStars(book.stars, true));
      var score = el('strong', 'movie-modal-score', String(book.stars));
      score.style.color = ratingColor(book.stars);
      ratingBox.appendChild(score);
      ratingBox.appendChild(el('span', 'movie-modal-score-total', '/ 10'));
    } else {
      ratingBox.hidden = true;
    }

    var dl = modal.querySelector('#movie-modal-meta');
    dl.innerHTML = '';
    addMeta(dl, '年份', book.year);
    addMeta(dl, '地区', book.region);
    addMeta(dl, '观看时间', book.watch_time);
    dl.hidden = !dl.children.length;

    var tags = modal.querySelector('#movie-modal-tags');
    tags.innerHTML = '';
    book.categories.forEach(function (category) {
      tags.appendChild(el('span', 'bk-tag', category));
    });
    tags.hidden = !book.categories.length;

    var summary = modal.querySelector('#movie-modal-summary');
    summary.innerHTML = '';
    if (book.summary) {
      var paragraphs = book.summary.split(/\r?\n+/).map(function (p) { return p.trim(); }).filter(Boolean);
      if (!paragraphs.length) paragraphs = [book.summary];
      summary.appendChild(el('h3', 'movie-modal-section-title', '内容简介'));
      paragraphs.forEach(function (p) { summary.appendChild(el('p', '', p)); });
      summary.hidden = false;
    } else {
      summary.hidden = true;
    }

    var actions = modal.querySelector('#movie-modal-actions');
    actions.innerHTML = '';
    function addAction(href, label, primary) {
      if (!href) return;
      var a = document.createElement('a');
      a.className = 'bk-action' + (primary ? ' is-primary' : '');
      a.href = href;
      if (isExternalLink(href)) {
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
      }
      a.textContent = label;
      actions.appendChild(a);
    }
    addAction(book.review, book.review_label || '观后感', true);
    addAction(book.download, '豆瓣详情', false);
    actions.hidden = !actions.children.length;
  }

  function openModal(book) {
    var modal = ensureModal();
    if (modalState.closeTimer) {
      clearTimeout(modalState.closeTimer);
      modalState.closeTimer = null;
    }
    modal.classList.remove('is-closing');
    modalState.lastFocus = document.activeElement;
    populateModal(modal, book);
    modal.hidden = false;
    document.body.classList.add('bk-modal-open');
    var dialog = modal.querySelector('.movie-modal-dialog');
    if (dialog) dialog.scrollTop = 0;
    var closeBtn = modal.querySelector('.movie-modal-close');
    if (closeBtn) {
      try { closeBtn.focus({ preventScroll: true }); } catch (e) { closeBtn.focus(); }
    }
  }

  function closeModal(immediate) {
    var modal = document.getElementById('movie-modal-root');
    if (!modal || modal.hidden) {
      document.body.classList.remove('bk-modal-open');
      return;
    }
    if (modalState.closeTimer) {
      clearTimeout(modalState.closeTimer);
      modalState.closeTimer = null;
    }
    document.body.classList.remove('bk-modal-open');

    var last = modalState.lastFocus;
    modalState.lastFocus = null;
    function finish() {
      modal.hidden = true;
      modal.classList.remove('is-closing');
      if (last && typeof last.focus === 'function' && document.contains(last)) {
        try { last.focus({ preventScroll: true }); } catch (e) {}
      }
    }

    if (immediate || prefersReducedMotion()) {
      finish();
      return;
    }
    modal.classList.add('is-closing');
    modalState.closeTimer = setTimeout(function () {
      modalState.closeTimer = null;
      finish();
    }, MODAL_CLOSE_MS);
  }

  /* ---------------------------------------------------------------- 分类下拉 */

  function closeFilterMenu(wrap) {
    if (!wrap) return;
    var menu = wrap.querySelector('.bk-filter-menu');
    var btn = wrap.querySelector('.bk-filter-btn');
    if (menu) menu.hidden = true;
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }

  /* ---------------------------------------------------------------- 页面构建 */

  function sectionIcon(name) {
    if (/动漫|动画|番剧/.test(name)) return 'fa-tv';
    if (/纪录/.test(name)) return 'fa-video';
    if (/电视剧|剧集|连续剧/.test(name)) return 'fa-tv';
    if (/综艺/.test(name)) return 'fa-microphone';
    return 'fa-film';
  }

  function build(root, catalog) {
    var allBooks = catalog.books || [];
    var sectionNames = catalog.sections || [];
    var inner = el('div', 'bk-inner');
    root.appendChild(inner);

    var counts = {};
    var uncategorized = 0;
    var readingCount = 0;
    allBooks.forEach(function (book) {
      if (book.reading) readingCount++;
      if (!book.categories.length) uncategorized++;
      book.categories.forEach(function (category) {
        counts[category] = (counts[category] || 0) + 1;
      });
    });

    var categories = Object.keys(counts).map(function (name) {
      return { name: name, count: counts[name] };
    }).sort(function (a, b) {
      return b.count - a.count || a.name.localeCompare(b.name, 'zh-CN');
    });
    if (uncategorized) categories.push({ name: '__uncat__', label: '未分类', count: uncategorized });

    var pageState = { cat: 'all', page: 1 };

    var toolbar = el('div', 'bk-toolbar');
    var filter = el('div', 'bk-filter');
    var filterBtn = el('button', 'bk-filter-btn');
    filterBtn.type = 'button';
    filterBtn.setAttribute('aria-haspopup', 'listbox');
    filterBtn.setAttribute('aria-expanded', 'false');
    filterBtn.appendChild(el('span', 'bk-filter-ico', '🎬'));
    var filterLabel = el('span', 'bk-filter-label', '全部影片');
    filterBtn.appendChild(filterLabel);
    var chevron = document.createElement('i');
    chevron.className = 'fas fa-chevron-down bk-filter-chev';
    chevron.setAttribute('aria-hidden', 'true');
    filterBtn.appendChild(chevron);

    var menu = el('div', 'bk-filter-menu');
    menu.hidden = true;
    menu.setAttribute('role', 'listbox');
    var optionMap = {};

    function makeOption(value, label, count) {
      var option = el('button', 'bk-filter-option');
      option.type = 'button';
      option.setAttribute('role', 'option');
      option.setAttribute('data-value', value);
      option.appendChild(el('span', 'bk-filter-option-name', label));
      option.appendChild(el('span', 'bk-filter-option-count', String(count)));
      option.addEventListener('click', function () {
        closeFilterMenu(filter);
        setCategory(value);
      });
      menu.appendChild(option);
      optionMap[value] = option;
    }

    makeOption('all', '全部影片', allBooks.length);
    categories.forEach(function (category) {
      makeOption(category.name, category.label || category.name, category.count);
    });

    filterBtn.addEventListener('click', function (event) {
      if (filterBtn.disabled) return;
      event.stopPropagation();
      var opening = menu.hidden;
      menu.hidden = !opening;
      filterBtn.setAttribute('aria-expanded', opening ? 'true' : 'false');
    });
    if (!allBooks.length) filterBtn.disabled = true;

    filter.appendChild(filterBtn);
    filter.appendChild(menu);

    toolbar.appendChild(filter);
    toolbar.appendChild(el('h2', 'bk-heading', '个人片单'));
    toolbar.appendChild(el('div', 'bk-toolbar-spacer'));
    inner.appendChild(toolbar);

    if (!allBooks.length) {
      inner.appendChild(makeEmptyShelf());
      return;
    }

    var sectionsRoot = el('div', 'bk-media-sections');
    var sectionEntries = [];
    sectionNames.forEach(function (name) {
      var section = el('section', 'bk-media-section');
      var heading = el('h2', 'bk-section-title');
      var icon = el('i', 'fas ' + sectionIcon(name));
      icon.setAttribute('aria-hidden', 'true');
      heading.appendChild(icon);
      heading.appendChild(el('span', '', name));
      var count = el('span', 'bk-section-count');
      heading.appendChild(count);
      var sectionGrid = el('div', 'bk-grid');
      section.appendChild(heading);
      section.appendChild(sectionGrid);
      sectionsRoot.appendChild(section);
      sectionEntries.push({ name: name, el: section, grid: sectionGrid, count: count });
    });

    var emptyBox = makeEmptyFiltered();
    emptyBox.hidden = true;
    var pagination = el('nav', 'bk-pagination');
    pagination.setAttribute('aria-label', '片单分页');
    pagination.hidden = true;

    inner.appendChild(sectionsRoot);
    inner.appendChild(emptyBox);
    inner.appendChild(pagination);

    sectionsRoot.addEventListener('click', function (event) {
      if (event.target.closest('a')) return;
      var card = event.target.closest('.bk-card');
      if (!card) return;
      var book = allBooks[Number(card.getAttribute('data-book-idx'))];
      if (book) openModal(book);
    });

    sectionsRoot.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return;
      if (event.target.closest('a')) return;
      var card = event.target.closest('.bk-card');
      if (!card) return;
      event.preventDefault();
      var book = allBooks[Number(card.getAttribute('data-book-idx'))];
      if (book) openModal(book);
    });

    function addPageButton(label, target, isActive, disabled, extraClass) {
      var btn = el('button', 'bk-page-btn' + (isActive ? ' is-active' : '') + (extraClass ? ' ' + extraClass : ''), label);
      btn.type = 'button';
      if (isActive) btn.setAttribute('aria-current', 'page');
      btn.disabled = !!disabled;
      if (!disabled && !isActive) {
        btn.addEventListener('click', function () { goPage(target); });
      }
      pagination.appendChild(btn);
    }

    function renderPagination(totalPages) {
      pagination.innerHTML = '';
      if (totalPages <= 1) {
        pagination.hidden = true;
        return;
      }
      pagination.hidden = false;
      addPageButton('上一页', pageState.page - 1, false, pageState.page <= 1, 'is-prev');
      getPageNumbers(totalPages, pageState.page).forEach(function (item) {
        if (item === '...') {
          pagination.appendChild(el('span', 'bk-page-ellipsis', '…'));
          return;
        }
        addPageButton(String(item), item, item === pageState.page, false, null);
      });
      addPageButton('下一页', pageState.page + 1, false, pageState.page >= totalPages, 'is-next');
    }

    function goPage(page) {
      pageState.page = page;
      render();
      try {
        var top = inner.getBoundingClientRect().top + window.pageYOffset - 80;
        if (window.pageYOffset > top) {
          var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          window.scrollTo({ top: top, behavior: reduce ? 'auto' : 'smooth' });
        }
      } catch (e) {}
    }

    function render() {
      var filtered = allBooks.filter(function (book) {
        if (pageState.cat === 'all') return true;
        if (pageState.cat === '__uncat__') return !book.categories.length;
        return book.categories.indexOf(pageState.cat) !== -1;
      });

      var totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
      if (pageState.page > totalPages) pageState.page = totalPages;
      if (pageState.page < 1) pageState.page = 1;

      sectionsRoot.hidden = !filtered.length;
      emptyBox.hidden = !!filtered.length;
      var start = (pageState.page - 1) * PAGE_SIZE;
      var current = filtered.slice(start, start + PAGE_SIZE);
      sectionEntries.forEach(function (entry) {
        var totalInGroup = filtered.filter(function (book) {
          return book.section === entry.name;
        }).length;
        var group = current.filter(function (book) {
          return book.section === entry.name;
        });
        entry.grid.innerHTML = '';
        entry.count.textContent = totalInGroup ? '(' + totalInGroup + ')' : '';
        entry.el.hidden = !group.length;
        group.forEach(function (book, index) {
          entry.grid.appendChild(makeCard(book, index));
        });
      });

      renderPagination(totalPages);
    }

    function setCategory(value) {
      pageState.cat = value;
      pageState.page = 1;
      var label = value === 'all' ? '全部影片' : (value === '__uncat__' ? '未分类' : value);
      filterLabel.textContent = label;
      Object.keys(optionMap).forEach(function (key) {
        var active = key === value;
        optionMap[key].classList.toggle('is-active', active);
        optionMap[key].setAttribute('aria-selected', active ? 'true' : 'false');
      });
      render();
    }

    setCategory('all');
  }

  /* ---------------------------------------------------------------- 初始化与事件 */

  function init() {
    var root = document.getElementById('movie-app');
    if (!root) {
      closeModal(true);
      return;
    }
    if (root.getAttribute('data-ready') === '1') return;
    root.setAttribute('data-ready', '1');
    build(root, readCatalog());
  }

  function onDocumentClick(event) {
    var back = event.target && event.target.closest ? event.target.closest('.movie-note-back') : null;
    if (back) {
      event.preventDefault();
      var fallback = back.getAttribute('href') || '/movies/';
      if (window.history.length > 1) window.history.back();
      else window.location.href = fallback;
      return;
    }

    var wraps = document.querySelectorAll('#movie-app .bk-filter');
    for (var i = 0; i < wraps.length; i++) {
      var wrap = wraps[i];
      var menu = wrap.querySelector('.bk-filter-menu');
      if (menu && !menu.hidden && !wrap.contains(event.target)) closeFilterMenu(wrap);
    }
  }

  function onDocumentKeydown(event) {
    if (event.key === 'Escape' || event.key === 'Esc') {
      var modal = document.getElementById('movie-modal-root');
      if (modal && !modal.hidden) {
        event.preventDefault();
        closeModal();
        return;
      }
      var openMenu = document.querySelector('#movie-app .bk-filter-menu:not([hidden])');
      if (openMenu) {
        var wrap = openMenu.closest('.bk-filter');
        closeFilterMenu(wrap);
        var btn = wrap && wrap.querySelector('.bk-filter-btn');
        if (btn) btn.focus();
      }
    }
  }

  if (!window.__moviePageDocBound) {
    window.__moviePageDocBound = true;
    document.addEventListener('click', onDocumentClick);
    document.addEventListener('keydown', onDocumentKeydown);
  }

  document.addEventListener('DOMContentLoaded', init);
  if (document.readyState === 'interactive' || document.readyState === 'complete') init();
  ['pjax:complete', 'pjax:success', 'pjax:end'].forEach(function (eventName) {
    document.addEventListener(eventName, init);
  });
  window.addEventListener('pageshow', function (event) {
    if (event.persisted) init();
  });
  document.addEventListener('pjax:send', function () {
    closeModal(true);
  });
})();
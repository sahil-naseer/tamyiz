/**
 * TAMYIZ™ Unified Application Controller
 * Multi-Page Digital Flagship Store with Persistent Global State
 * Routes:
 *   /              -> Home Page (Editorial Flagship)
 *   /editions      -> Full Digital Catalog Page
 *   /edition/:slug -> Dedicated Product Detail Page (Full Page PDP)
 *   /philosophy    -> Philosophy & Digital Format Guide Page
 *   /atelier       -> Atelier Origin & Co-Founders Page
 *   /checkout      -> Dedicated Instant Digital Checkout Page
 */

import { pageMeta, SITE_URL } from '../data/seo.js';
import { renderNotFoundPage } from './pages/not-found-page.js';
import { products, loadProducts, loadState, findProductBySlugOrId, isAvailable, anyAvailable, buyLabel, CATALOG_UPDATED_KEY } from '../data/products.js';
import { foundersData, brandInfo, policies } from '../data/content.js';
import { siteConfig, preorderWhatsAppUrl } from '../data/site-config.js';
import { store, hasCoupons } from './store.js';

import { renderHomePage, watchDeferredCovers } from './pages/home-page.js';
import { renderEditionsPage } from './pages/editions-page.js';
import { renderProductDetailPage, wireStickyBuy } from './pages/product-detail-page.js';
import { renderPhilosophyPage } from './pages/philosophy-page.js';
import { renderAtelierPage } from './pages/atelier-page.js';
import { renderDownloadsPage } from './pages/downloads-page.js';
import { renderCheckoutPage } from './pages/checkout-page.js';
import { renderLegalPage, legalDocs, formatLegalContentHtml } from './pages/legal-page.js';
import { openVideoModal } from './components/video-modal.js';
import { initMotion } from './motion.js';

/** localStorage that never throws (private mode / blocked site data). */
const safeGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const safeSet = (k, v) => { try { localStorage.setItem(k, v); } catch { } };

export const escapeText = (v) =>
  String(v ?? '')
    .replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[e])
    .replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Tells screen readers whether the menu / bag a header button opens is open (aria-expanded). */
const setExpanded = (action, open) => {
  document.querySelectorAll(`header [data-action="${action}"]`).forEach((b) => b.setAttribute('aria-expanded', String(open)));
};

class TamyizUnifiedApp {
  constructor() {
    this.currentPage = 'home';
    this.currentSlug = null;
    this.confirmedOrder = null;

    this.activeCategory = 'all'; // 'all' | 'ebooks' | 'notion' | 'design'
    this.searchQuery = '';
    this.sortBy = 'featured'; // 'featured' | 'price-asc' | 'price-desc'
    this.selectedSizes = {}; // { [productId]: formatOptionString }
    this.activePdpImageIndex = 0;
    this.mobileMenuOpen = false;
    this.activePreviewProduct = null;
    this.activePreviewTab = 0;
    this.announcement = null;
    this.adminController = null;

    this.init();
  }

  async init() {
    // 0. Expose global store instance for inline HTML event reliability
    window.store = store;

    // Ebooks come from /admin (Cloudflare storage). Start loading them now, but draw the page first:
    // waiting for them used to leave the screen blank for seconds on a cold visit (27 Oct 2026).
    // Ready-made pages (26 Nov 2026): home comes drawn in index.html (scripts/build-pages.js), /editions and book pages
    // are drawn by their Pages Functions (server/prerender.js). <main data-pre="/path"> + html.pre mark them. They
    // paint before any script runs; the app keeps them (no redraw of <main>) and only reacts to the e-book list.
    const preMain = document.querySelector('#main-content[data-pre]');
    this.keepPrerendered = !!preMain && document.documentElement.classList.contains('pre')
      && preMain.dataset.pre === location.pathname && !location.search;
    if (!this.keepPrerendered && preMain) this.leavePrerendered('');

    // On a ready-made page the list is asked for only after the first screen has painted (26 Nov 2026): when it arrived
    // before the paint, Lighthouse made the first paint wait for it. Ready-made pages have no preload for it for the
    // same reason (server/prerender.js). Every other page fetches at once.
    // "Painted" = the browser's own first-contentful-paint entry (counting frames was not enough on the live site);
    // at most 1.5 s, so the bag and the hearts never wait long.
    const afterFirstPaint = () => new Promise((resolve) => {
      let done = false;
      const go = () => { if (!done) { done = true; setTimeout(resolve, 0); } };
      setTimeout(go, 1500);
      try {
        const po = new PerformanceObserver((list) => {
          if (list.getEntries().some((e) => e.name === 'first-contentful-paint')) { po.disconnect(); go(); }
        });
        po.observe({ type: 'paint', buffered: true });
      } catch { requestAnimationFrame(() => requestAnimationFrame(go)); }
    });
    const productsReady = this.keepPrerendered ? afterFirstPaint().then(() => loadProducts()) : loadProducts();

    // 1. Initial shell render (Header, Drawer, Shell, Footer, Modals)
    // A ready-made page already has its frame: reuse it as is (only wire up the drawers and the banner).
    this.renderShell({ reuse: this.keepPrerendered });

    // 2. Parse initial route from URL
    this.handleLocationChange(false);

    // 2b. When the ebooks arrive: fix the bag (needs the real list, so never before), then redraw
    //     header and page in place, keeping the visitor's scroll position.
    productsReady.then(() => {
      if (!loadState.failed) { store.pruneUnavailable(); store.revalidateCoupon(); } // a failed load must not empty the bag
      const y = window.scrollY;
      const keptPage = !loadState.failed && document.querySelector('#main-content[data-pre]')?.dataset.pre === location.pathname
        && (this.currentPage === 'editions' || this.currentPage === 'edition');
      if (keptPage) {
        // Drawn by the server from the same catalogue: rebuild the frame around it (header bag, footer count),
        // show this visitor's wishlist, and leave the page itself alone.
        this.renderShell({ keepMain: true });
        this.syncWishlistHearts();
        this.updateCartBadge();
        this.applyPageMeta();
        this.updateActiveNavIndicators();
        this.renderDrawerItems();
      } else if (this.currentPage === 'home' && document.querySelector('#main-content .tamyiz-page-home')) {
        this.renderShell({ keepMain: true });
        this.refreshHomeInPlace();
        this.updateCartBadge();
        this.updateActiveNavIndicators();
        this.renderDrawerItems();
        // No scroll restore here: the page stayed in place, and restoring would stop a smooth scroll to /#editions.
      } else if (this.currentPage !== 'admin') {
        this.renderShell();
        this.updateCartBadge();
        this.renderCurrentPage();
        this.renderDrawerItems();
        window.scrollTo({ top: y, behavior: 'instant' });
      } else {
        this.updateCartBadge();
        this.renderDrawerItems();
      }
      this.checkResumeCart();
    });

    // 3. Listen for browser Back/Forward (Zero-crash navigation)
    window.addEventListener('popstate', () => this.handleLocationChange(true));
    window.addEventListener('hashchange', () => this.handleLocationChange(true));

    // 4. Bind persistent store events & global delegated DOM actions (CSP-safe: zero inline handlers)
    this.bindStore();
    this.bindDelegatedEvents();

    // 5. Header scroll listener
    this.bindScrollHeader();

    // 6. Check deep-link query parameter: ?category=... or ?cat=...
    const params = new URLSearchParams(window.location.search);
    // 7. Load store announcement banner
    this.loadAnnouncement();

    // 8. Stay in sync when books are added, edited, or deleted on /admin (even in another tab)
    try {
      window.addEventListener('storage', (ev) => {
        if (ev.key === CATALOG_UPDATED_KEY) this.refreshProducts({ fresh: true });
      });
      if (typeof BroadcastChannel !== 'undefined') {
        this._catalogChannel = new BroadcastChannel('tamyiz-catalog');
        this._catalogChannel.onmessage = () => this.refreshProducts({ fresh: true });
      }
    } catch {}
  }

  async refreshProducts({ fresh = true } = {}) {
    await loadProducts({ fresh });
    if (!loadState.failed) {
      store.pruneUnavailable();
      store.revalidateCoupon();
      if (this.currentPage !== 'admin') {
        const y = window.scrollY;
        this.renderShell();
        this.renderCurrentPage();
        this.renderDrawerItems();
        window.scrollTo({ top: y, behavior: 'instant' });
      }
    }
  }

  async loadAnnouncement() {
    try {
      const res = await fetch('/api/announcement');
      if (!res.ok) return;
      const data = await res.json();
      this.announcement = data.announcement || null;
      this.applyAnnouncement();
    } catch { }
  }

  applyAnnouncement() {
    const ann = this.announcement;
    const banner = document.getElementById('tmz-announcement-banner');
    if (!banner || !ann || !ann.enabled || !ann.text) return;

    const safeLink = /^(https:\/\/|http:\/\/|\/(?!\/))/i.test(String(ann.link || '').trim())
      ? String(ann.link).trim()
      : '';
    banner.style.display = 'block';
    banner.innerHTML = `
      <span>${escapeText(ann.text)}</span>
      ${safeLink ? `
        <a href="${escapeText(safeLink)}" style="color: #FFFFFF; font-weight: 700; text-decoration: underline; margin-left: 8px;">
          ${escapeText(ann.linkText || 'Learn more ↗')}
        </a>
      ` : ''}
    `;
  }

  // Parse path & hash for zero-crash routing
  parseRoute(locationPath, locationHash) {
    let raw = (locationPath || window.location.pathname || '/').toLowerCase();
    let hash = locationHash !== undefined ? locationHash : (window.location.hash || '');

    // If raw contains hash, extract it
    if (raw.includes('#') && !raw.startsWith('#/')) {
      const parts = raw.split('#');
      raw = parts[0];
      hash = '#' + parts[1];
    }

    // Support hash-based fallback (e.g. #/editions, #/edition/slug)
    if (hash.startsWith('#/')) {
      raw = hash.slice(1).toLowerCase();
    }

    // Split search query if present
    const [rawPath, rawQuery] = raw.split('?');
    let cleanPath = (rawPath || '/').replace(/\/index\.html$/, '').replace(/\.html$/, '').replace(/\/$/, '') || '/';

    // Parse category from query param if available
    const searchStr = rawQuery ? `?${rawQuery}` : window.location.search;
    if (searchStr && (cleanPath === '/editions' || cleanPath === '')) {
      const params = new URLSearchParams(searchStr);
      const cat = params.get('category') || params.get('cat');
      if (cat) {
        this.activeCategory = 'all'; // every product is an e-book for now
      } else {
        this.activeCategory = 'all';
      }
    } else if (cleanPath === '/editions') {
      this.activeCategory = 'all';
    }

    if (cleanPath === '' || cleanPath === '/') {
      // "How we write" and "Read it anywhere" moved off home on 25 Nov 2026: old /#philosophy and /#format-guide
      // links (shared, bookmarked, the Vee tour) now open those sections on /philosophy.
      const h = (hash || '').toLowerCase();
      if (h === '#philosophy' || h === '#format-guide' || h === '#formats') {
        const to = h === '#philosophy' ? '/philosophy' : '/philosophy#formats';
        try { window.history.replaceState(window.history.state, '', to); } catch {}
        return { page: 'philosophy', slug: null, anchor: h === '#philosophy' ? '' : '#formats' };
      }
      return { page: 'home', slug: null, anchor: hash };
    }
    if (cleanPath === '/editions') {
      return { page: 'editions', slug: null, anchor: hash };
    }
    if (cleanPath.startsWith('/edition/')) {
      const slug = cleanPath.replace('/edition/', '').split('/')[0];
      return { page: 'edition', slug, anchor: hash };
    }
    if (cleanPath === '/philosophy') {
      return { page: 'philosophy', slug: null, anchor: hash };
    }
    if (cleanPath === '/atelier') {
      return { page: 'atelier', slug: null, anchor: hash };
    }
    if (cleanPath === '/downloads' || cleanPath === '/orders') {
      return { page: 'downloads', slug: null, anchor: hash };
    }
    if (cleanPath === '/checkout') {
      return { page: 'checkout', slug: null, anchor: hash };
    }
    if (cleanPath === '/legal') {
      return { page: 'legal', slug: 'delivery-protocol', anchor: hash };
    }
    if (cleanPath.startsWith('/legal/')) {
      const slug = cleanPath.replace('/legal/', '').split('/')[0] || 'delivery-protocol';
      return { page: 'legal', slug, anchor: hash };
    }
    if (cleanPath === '/admin' || cleanPath.startsWith('/admin/')) {
      const sub = cleanPath === '/admin' ? 'overview' : cleanPath.replace('/admin/', '').split('/')[0] || 'overview';
      return { page: 'admin', slug: sub, anchor: hash };
    }

    // Unknown address: a proper "page not found" (the server also answers 404 for it)
    return { page: 'notfound', slug: null, anchor: hash };
  }

  getScrollBehavior() {
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
  }

  handleLocationChange(isUserNav = true) {
    const route = this.parseRoute(window.location.pathname, window.location.hash);
    const previousPage = this.currentPage;
    this.currentPage = route.page;
    this.currentSlug = route.slug;
    this.activePdpImageIndex = 0;
    this.leavePrerendered(window.location.pathname); // see keepPrerendered

    const anchor = route.anchor ? route.anchor.replace(/^#/, '') : null;

    if (!anchor) {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }

    this.renderCurrentPage();

    if (anchor) {
      setTimeout(() => {
        let el = document.getElementById(anchor);
        if (!el && (anchor === 'formats' || anchor === 'format-guide')) {
          el = document.getElementById('format-guide') || document.getElementById('formats');
        }
        if (el) {
          el.scrollIntoView({ behavior: this.getScrollBehavior() });
        }
      }, 100);
    }
  }

  /**
   * Opening an e-book from a card: the cover glides into place on the book's page (the browser's View Transitions,
   * one short animation of a picture of the cover: transform and opacity only). Everything else just swaps as before.
   * Browsers without it, and visitors who asked for less motion, get the plain swap.
   */
  navigateTo(path, replace = false) {
    const source = this._navSource || null;
    this._navSource = null;
    const card = source && source.closest ? source.closest('[data-product-card]') : null;
    const cover = card ? card.querySelector('.tamyiz-img-primary') : null;
    const canGlide = cover && /^\/edition\//.test(path) && typeof document.startViewTransition === 'function'
      && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!canGlide) return this._navigateNow(path, replace);
    const root = document.documentElement;
    try {
      cover.style.viewTransitionName = 'tmz-cover';
      // The name moves to the new page's cover only after the old page is gone (two elements with one name cancel the glide).
      const t = document.startViewTransition(() => { this._navigateNow(path, replace); root.classList.add('vt-cover'); });
      const done = () => { root.classList.remove('vt-cover'); cover.style.viewTransitionName = ''; };
      t.finished.then(done, done);
    } catch {
      root.classList.remove('vt-cover');
      cover.style.viewTransitionName = '';
      this._navigateNow(path, replace);
    }
  }

  _navigateNow(path, replace = false) {
    this.closeMobileMenu();

    const hasAnchor = path.includes('#');
    const anchor = hasAnchor ? path.split('#')[1] : null;

    // Route path calculation
    const url = (window.location.protocol === 'file:') ? '#' + path : path;

    if (replace) {
      window.history.replaceState({ path }, '', url);
    } else {
      window.history.pushState({ path }, '', url);
    }

    const previousPage = this.currentPage;
    const route = this.parseRoute(path, '');
    this.currentPage = route.page;
    this.currentSlug = route.slug;
    this.activePdpImageIndex = 0;
    this.leavePrerendered(window.location.pathname); // see keepPrerendered

    // Only auto-scroll to top if not navigating to a specific hash anchor
    if (!anchor) {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }

    // Render if template changed or if on editions, legal tabs, or edition detail
    if (previousPage !== this.currentPage || this.currentPage === 'editions' || this.currentPage === 'legal' || this.currentPage === 'edition') {
      this.renderCurrentPage();
    } else {
      this.updateActiveNavIndicators();
    }

    if (previousPage === 'admin' && this.currentPage !== 'admin') {
      this.refreshProducts({ fresh: true });
    }

    // Handle hash smooth scrolling
    if (anchor) {
      setTimeout(() => {
        let el = document.getElementById(anchor);
        if (!el && (anchor === 'formats' || anchor === 'format-guide')) {
          el = document.getElementById('format-guide') || document.getElementById('formats');
        }
        if (el) {
          el.scrollIntoView({ behavior: this.getScrollBehavior() });
        }
      }, 80);
    }
  }

  bindStore() {
    store.subscribe((event) => {
      this.updateCartBadge();
      if (event === 'cart_updated' || event === 'coupon_applied' || event === 'coupon_removed') {
        this.renderDrawerItems();
        // If user is currently on the checkout page, refresh summary
        if (this.currentPage === 'checkout') {
          this.renderCurrentPage();
        }
      }
      if (event === 'wishlist_updated') {
        this.updateWishlistIcons();
      }
    });
    this.updateCartBadge();
  }

  updateCartBadge() {
    const count = store.getCartCount();
    // Tracked even before the header exists, so the first "add" after the page loads still counts as an increase.
    const grew = this._lastCartCount !== undefined && count > this._lastCartCount;
    this._lastCartCount = count;
    const badge = document.getElementById('header-cart-badge');
    if (badge) {
      badge.textContent = count;
      // A small one-shot bump when something is added (CSS .is-bump; switched off by "reduce motion").
      if (grew) {
        badge.classList.remove('is-bump');
        void badge.offsetWidth;
        badge.classList.add('is-bump');
      }
    }
  }

  updateWishlistIcons() {
    document.querySelectorAll('.tamyiz-btn-wishlist').forEach(btn => {
      const id = btn.getAttribute('data-id');
      const inWish = store.isInWishlist(id);
      btn.classList.toggle('active', inWish);
      const svg = btn.querySelector('svg');
      if (svg) svg.style.fill = inWish ? 'var(--color-red)' : 'none';
    });
  }

  bindScrollHeader() {
    // Only touch the header when it actually crosses the line (or gets recreated by renderShell), not on every scroll event.
    let currentHeader = null;
    let scrolled = null;
    const update = () => {
      const header = document.getElementById('navbar');
      if (!header) return;
      if (header !== currentHeader) {
        currentHeader = header;
        scrolled = null;
      }
      const now = window.scrollY > 12;
      if (now !== scrolled) {
        scrolled = now;
        header.classList.toggle('is-scrolled', now);
      }
    };
    this._updateScrollHeader = update;
    // On phones the round WhatsApp button sits over the page text, so step it
    // aside while the reader is scrolling and bring it back once they stop.
    let idle = null;
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        update();
        if (window.innerWidth <= 768) {
          if (!document.body.classList.contains('is-scrolling')) document.body.classList.add('is-scrolling');
          clearTimeout(idle);
          idle = setTimeout(() => document.body.classList.remove('is-scrolling'), 700);
        }
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    update();
  }

  /**
   * Central delegated event listeners so templates need no inline on*= handlers,
   * allowing strict CSP script-src without 'unsafe-inline'.
   */
  bindDelegatedEvents() {
    if (this._delegatedBound) return;
    this._delegatedBound = true;

    const runAction = (action, el, e) => {
      const arg = el.dataset.arg;
      const id = el.dataset.id;
      const variant = el.dataset.variant;

      switch (action) {
        case 'noop':
          return;
        case 'toggle-mobile-menu':
          return this.toggleMobileMenu();
        case 'close-mobile-menu':
          return this.closeMobileMenu();
        case 'open-cart':
          return this.openCart();
        case 'close-cart':
          return this.closeCart();
        case 'scroll-format-guide':
          if (el.dataset.closeMenu !== undefined) this.closeMobileMenu();
          return this.scrollToFormatGuide();
        case 'open-legal-modal':
          if (el.dataset.closeMenu !== undefined) this.closeMobileMenu();
          return this.openLegalModal(arg);
        case 'switch-legal-tab':
          return this.switchLegalModalTab(arg);
        case 'instant-checkout-nav':
          return this.handleInstantCheckoutNav();
        case 'remove-coupon':
          return this.removeCoupon();
        case 'apply-coupon':
          return this.applyCoupon();
        case 'bag-checkout':
          return this.handleBagCheckout();
        case 'close-modal':
          return this.closeModal();
        case 'close-preview-modal':
          return this.closeProductPreview();
        case 'reset-filters':
          return this.resetAllFilters();
        case 'explore-editions-from-cart':
          this.closeCart();
          return this.scrollToEditions();
        case 'remove-from-bag':
          return this.removeFromBag(arg);
        case 'set-preview-tab':
          return this.setPreviewTab(Number(arg));
        case 'select-modal-format':
          return this.selectModalFormat(id, variant);
        case 'quick-buy-modal':
          return this.quickBuyFromModal(id);
        case 'open-review-modal':
          return this.openReviewModal(id);
        case 'sample-buy-full':
          this.quickAddToCart(id);
          this.closeModal();
          return this.openCart();
        case 'close-sandbox-modal':
          return this.closeSandboxModal();
        case 'confirm-sandbox':
          return this.confirmSandboxPayment(el.dataset.orderId, el.dataset.email, el.dataset.phone);
        case 'download-receipt-from-payment':
          return this.downloadTaxInvoiceFromPayment(arg);
        case 'close-video-modal':
          return window.closeTamyizVideoModal && window.closeTamyizVideoModal();
        case 'clear-search':
          return this.clearSearch();
        case 'toggle-faq':
          return this.toggleFaq(arg);
        case 'set-pdp-image':
          return this.setPdpImage(Number(arg));
        case 'play-product-video':
          return this.playProductVideo(id);
        case 'toggle-sample-viewer':
          return this.toggleSampleViewer(el.dataset.scrollBack !== undefined ? { scrollBack: true } : undefined);
        case 'select-product-size':
          return this.selectProductSize(id, variant, el);
        case 'quick-add':
          return this.quickAddToCart(id);
        case 'buy-now':
          return this.buyNowDirect(id);
        case 'open-sample-modal':
          return this.openSampleModal(id);
        case 'toggle-accordion':
          return this.toggleAccordion(arg);
        case 'remove-summary-item':
          return this.removeSummaryItem(arg);
        case 'remove-checkout-coupon':
          return this.removeCouponFromCheckout();
        case 'apply-checkout-coupon':
          return this.applyCouponFromCheckout();
        case 'trigger-download-sim':
          return this.triggerDownloadSim(el.dataset.bookName);
        case 'print-page':
          return window.print();
        case 'download-invoice':
          return this.downloadInvoice(arg);
        case 'reset-order-home':
          return this.resetOrderAndReturnHome();
        case 'retry-products':
          return this.retryProducts();
        case 'toggle-wishlist':
          return this.toggleWishlist(id);
        case 'secret-admin-tap':
          return this.handleSecretAdminTap();
        default:
          return undefined;
      }
    };

    document.addEventListener('click', (e) => {
      const target = e.target;
      if (!(target instanceof Element)) return;

      const actionEl = target.closest('[data-action]');
      if (actionEl) {
        if (actionEl.dataset.selfOnly !== undefined && target !== actionEl) return;
        if (actionEl.dataset.stop !== undefined) e.stopPropagation();
        if (actionEl.tagName === 'A' || actionEl.dataset.prevent !== undefined) e.preventDefault();
        runAction(actionEl.dataset.action, actionEl, e);
        return;
      }

      if (target.closest('[data-stop]')) return;

      const navEl = target.closest('[data-nav]');
      if (navEl) {
        if (e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey && navEl.classList.contains('tamyiz-header-brand')) {
          e.preventDefault();
          this.navigateTo('/admin');
          return;
        }
        if (navEl.tagName === 'A' && (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)) return;
        e.preventDefault();
        if (navEl.dataset.closeMenu !== undefined) this.closeMobileMenu();
        if (navEl.dataset.closeModal !== undefined) this.closeModal();
        if (navEl.dataset.closeCart !== undefined) this.closeCart();
        if (navEl.dataset.closeVideoModal !== undefined && window.closeTamyizVideoModal) window.closeTamyizVideoModal();
        const path = navEl.dataset.nav || navEl.getAttribute('href');
        this._navSource = navEl;
        if (path) this.navigateTo(path);
        this._navSource = null;
      }
    });

    document.addEventListener('submit', (e) => {
      const target = e.target;
      if (!(target instanceof HTMLFormElement)) return;
      const submitAction = target.dataset.submitAction;
      if (!submitAction) return;
      if (submitAction === 'sample-lead') return this.submitSampleLead(e, target.dataset.id);
      if (submitAction === 'product-review') return this.submitProductReview(e, target.dataset.id);
      if (submitAction === 'download-recovery') return this.submitDownloadRecovery(e);
      if (submitAction === 'contact') {
        e.preventDefault();
        return this.handleContactSubmit();
      }
      if (submitAction === 'checkout') {
        e.preventDefault();
        return this.submitCheckout();
      }
    });

    document.addEventListener('input', (e) => {
      const target = e.target;
      if (!(target instanceof Element)) return;
      const inputAction = target.dataset.inputAction;
      if (!inputAction) return;
      if (inputAction === 'search') return this.handleSearch(target.value);
      if (inputAction === 'validate-dispatch') return this.validateDispatchField(target.dataset.arg);
    });

    document.addEventListener('change', (e) => {
      const target = e.target;
      if (!(target instanceof Element)) return;
      const changeAction = target.dataset.changeAction;
      if (changeAction === 'sort') return this.handleSort(target.value);
    });

    document.addEventListener('keydown', (e) => {
      const target = e.target;
      if (!(target instanceof Element)) return;

      // Escape closes the top-most open layer: pop-up, then bag, then phone menu (10 Dec 2026: it did nothing).
      if (e.key === 'Escape' && !e.defaultPrevented) {
        if (document.getElementById('tamyiz-modal')?.classList.contains('active')) { e.preventDefault(); return this.closeModal(); }
        if (document.getElementById('cart-drawer')?.classList.contains('active')) { e.preventDefault(); return this.closeCart(); }
        if (document.getElementById('mobile-drawer')?.classList.contains('active')) { e.preventDefault(); return this.closeMobileMenu(); }
      }

      if ((e.ctrlKey || e.altKey) && e.shiftKey && !e.metaKey && e.key && e.key.toLowerCase() === 'a') {
        const tag = (target.tagName || '').toUpperCase();
        if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT' && !target.isContentEditable) {
          e.preventDefault();
          return this.navigateTo('/admin');
        }
      }

      if (e.key === 'Enter' && target.dataset.enterAction) {
        e.preventDefault();
        return runAction(target.dataset.enterAction, target, e);
      }

      if (e.key === 'Enter' || e.key === ' ') {
        const btnRole = target.closest('[role="button"][data-action]');
        if (btnRole) {
          e.preventDefault();
          runAction(btnRole.dataset.action, btnRole, e);
        }
      }
    });
  }

  // Render Shell once (Header, Bag Drawer, Mobile Drawer, Main Container, Footer, Modals)
  /**
   * keepMain: rebuild header, footer, drawers and pop-ups around the page that is already on screen, without
   * touching or moving <main> (used when the e-book list arrives on home, see init()).
   */
  /** The page frame (header, empty <main>, footer, drawers, pop-ups) as HTML. Also used at build time (prerenderHomeHtml). */
  shellHtml() {
    return `
      <!-- TOP ANNOUNCEMENT BANNER MOUNT -->
      <div id="tmz-announcement-banner" style="display: none; background: #0B0B0B; color: #FFFFFF; font-size: 13px; font-weight: 500; text-align: center; padding: 10px 16px; border-bottom: 1px solid rgba(255,255,255,0.12); position: relative; z-index: 100;"></div>

      <!-- 1. FULL-WIDTH STICKY GLASSMORPHISM HEADER -->
      <header class="tamyiz-header is-home-page" id="navbar">
        <div class="tamyiz-header-inner">
          <div class="tamyiz-header-left">
            <button class="tamyiz-header-menu-btn" data-action="toggle-mobile-menu" aria-expanded="false" aria-controls="mobile-drawer">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true">
                <line x1="3" y1="8" x2="21" y2="8"></line>
                <line x1="3" y1="16" x2="21" y2="16"></line>
              </svg>
              <span class="tamyiz-menu-text-desktop">Menu</span>
              <span class="tamyiz-menu-text-mobile">Menu</span>
            </button>

            <!-- Desktop Left Brand -->
            <a href="/" class="tamyiz-header-brand tamyiz-header-brand-desktop" data-nav="/">
              <img class="tmz-brand-dome" src="/assets/brand/tamyiz-dome-sm.webp" alt="" width="68" height="20" />
              <img class="tmz-brand-word" src="/assets/brand/tamyiz-wordmark.svg" alt="TAMYIZ home" width="96" height="16" />
            </a>
          </div>

          <!-- Desktop Centered Navigation with Active States -->
          <nav class="tamyiz-header-nav" id="desktop-nav" aria-label="Primary Navigation">
            <a href="/" class="tamyiz-header-nav-link" id="nav-link-home" data-nav="/">Home</a>
            <a href="/editions" class="tamyiz-header-nav-link" id="nav-link-editions" data-nav="/editions">E-books</a>
            <a href="/philosophy" class="tamyiz-header-nav-link" id="nav-link-philosophy" data-nav="/philosophy">How we write</a>
            <a href="/atelier" class="tamyiz-header-nav-link" id="nav-link-atelier" data-nav="/atelier">About us</a>
          </nav>

          <div class="tamyiz-header-right">
            ${anyAvailable() ? `<button class="tamyiz-cart-btn" data-action="open-cart" aria-expanded="false" aria-controls="cart-drawer">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
                <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"></path>
                <line x1="3" y1="6" x2="21" y2="6"></line>
                <path d="M16 10a4 4 0 0 1-8 0"></path>
              </svg>
              <span>Bag</span>
              <span class="tamyiz-cart-badge" id="header-cart-badge">0</span><span class="sr-only"> items</span>
            </button>` : ''}
          </div>
        </div>
      </header>

      <!-- MOBILE NAVIGATION DRAWER -->
      <div class="tamyiz-mobile-drawer-backdrop" id="mobile-drawer-backdrop" data-action="close-mobile-menu"></div>
      <aside class="tamyiz-mobile-drawer" id="mobile-drawer" aria-label="Mobile Navigation">
        <div class="tamyiz-mobile-drawer-head">
          <span class="tmz-drawer-brand"><img src="/assets/brand/tamyiz-dome-sm.webp" alt="" width="48" height="14" /><img src="/assets/brand/tamyiz-wordmark.svg" alt="TAMYIZ" width="84" height="14" /></span>
          <button class="tmz-icon-btn-44" style="font-size: 1.25rem; background: none; border: none; cursor: pointer;" data-action="close-mobile-menu" aria-label="Close menu">✕</button>
        </div>
        <div class="tamyiz-mobile-drawer-body">
          <div>
            <div class="tamyiz-mobile-nav-group-title">Menu</div>
            <ul class="tamyiz-mobile-nav-list">
              <li><a href="/" class="tamyiz-mobile-nav-link" data-nav="/" data-close-menu>Home <span>→</span></a></li>
              <li><a href="/editions" class="tamyiz-mobile-nav-link" data-nav="/editions" data-close-menu>All e-books <span>→</span></a></li>
              <li><a href="/philosophy" class="tamyiz-mobile-nav-link" data-nav="/philosophy" data-close-menu>How we write <span>→</span></a></li>
              <li><a href="/atelier" class="tamyiz-mobile-nav-link" data-nav="/atelier" data-close-menu>About us <span>→</span></a></li>
              <li>${anyAvailable() ? `<a href="#cart" class="tamyiz-mobile-nav-link" data-action="instant-checkout-nav" style="color: var(--color-red-on-dark); font-weight: 700;">Checkout <span>→</span></a>` : `<a href="${siteConfig.whatsappUrl}" target="_blank" rel="noopener noreferrer" class="tamyiz-mobile-nav-link" style="color: var(--color-red-on-dark); font-weight: 700;">Pre-order on WhatsApp <span>↗</span></a>`}</li>
            </ul>
          </div>

          <div>
            <div class="tamyiz-mobile-nav-group-title">Help and policies</div>
            <ul class="tamyiz-footer-links">
              <li><a href="/philosophy#formats" class="tamyiz-footer-link" data-action="scroll-format-guide" data-close-menu>How to read our e-books</a></li>
              <li><a href="/downloads" class="tamyiz-footer-link" data-nav="/downloads" data-close-menu>Get my download links again</a></li>
              <li><a href="/legal/delivery-protocol" class="tamyiz-footer-link" data-action="open-legal-modal" data-arg="delivery-protocol" data-close-menu>Shipping &amp; Delivery Policy</a></li>
              <li><a href="/legal/license" class="tamyiz-footer-link" data-action="open-legal-modal" data-arg="license" data-close-menu>Refund &amp; Cancellation Policy</a></li>
              <li><a href="/legal/privacy" class="tamyiz-footer-link" data-action="open-legal-modal" data-arg="privacy" data-close-menu>Privacy &amp; Data Security</a></li>
              <li><a href="/legal/terms" class="tamyiz-footer-link" data-action="open-legal-modal" data-arg="terms" data-close-menu>Terms of Service</a></li>
              <li><a href="/legal/contact" class="tamyiz-footer-link" data-action="open-legal-modal" data-arg="contact" data-close-menu>Contact Us</a></li>
              <li><a href="${siteConfig.whatsappUrl}" target="_blank" rel="noopener noreferrer" style="color: #1E7B2E; font-weight: 700;">WhatsApp us (<span style="white-space: nowrap;">${siteConfig.phone}</span>) ↗</a></li>
            </ul>
          </div>
        </div>
      </aside>

      <!-- PERSISTENT SLIDE-OUT CART (BAG) DRAWER -->
      <div class="tamyiz-drawer-backdrop" id="cart-backdrop" data-action="close-cart"></div>
      <aside class="tamyiz-drawer" id="cart-drawer" aria-label="Your bag">
        <div class="tamyiz-drawer-head">
          <div class="tamyiz-drawer-title">Your bag <span id="cart-count-label"></span></div>
          <button class="tmz-icon-btn-44" style="font-size: 1.25rem; background: none; border: none; cursor: pointer;" data-action="close-cart" aria-label="Close bag">✕</button>
        </div>

        <!-- Free digital shipping tracker -->
        <div class="tamyiz-shipping-tracker">
          <div class="tamyiz-shipping-msg">
            <span style="color: #1E7B2E; font-weight: 800; display: inline-flex; align-items: center;" aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon>
              </svg>
            </span>
            <span id="shipping-msg-text" style="color: #1E7B2E; font-weight: 700;">Instant PDF download after payment</span>
          </div>
          <div class="tamyiz-shipping-progress-bg">
            <div class="tamyiz-shipping-progress-fill" style="width: 100%; background: #1E7B2E;"></div>
          </div>
        </div>

        <!-- Scrollable items area -->
        <div class="tamyiz-drawer-items" id="cart-items-container"></div>

        <!-- Cart drawer footer (Hidden on empty cart) -->
        <div class="tamyiz-drawer-foot" id="cart-foot-container" style="display: none;">
          <div id="cart-bundle-upsell-banner" style="display: none; margin-bottom: 0.85rem; padding: 0.65rem 0.85rem; background: #F4F8F4; border: 1px dashed #2A7E3B; border-radius: 6px; font-size: 0.76rem; color: #1E5C2A;">
            <strong>Bundle &amp; Save:</strong> Add 1 more e-book to automatically get <strong>20% off</strong> your entire order!
          </div>

          <div style="display: flex; justify-content: space-between; margin-bottom: 0.4rem; font-family: monospace; font-size: 0.78rem; text-transform: uppercase;">
            <span style="color: #666;">Subtotal</span>
            <strong id="cart-subtotal" style="color: #000;">₹0</strong>
          </div>

          <div id="cart-bundle-row" style="display: none; justify-content: space-between; margin-bottom: 0.4rem; font-family: monospace; font-size: 0.78rem; text-transform: uppercase; color: #1E7B2E;">
            <span id="cart-bundle-label">Discount for 2 books (20%)</span>
            <strong id="cart-bundle-val">-₹0</strong>
          </div>

          <div id="cart-discount-row" style="display: none; justify-content: space-between; margin-bottom: 0.4rem; font-family: monospace; font-size: 0.78rem; text-transform: uppercase; color: #1E7B2E;">
            <span id="cart-discount-label">Discount</span>
            <div style="display: flex; align-items: center; gap: 0.4rem;">
              <strong id="cart-discount-val">-₹0</strong>
              <button class="tmz-icon-btn-44 tmz-coupon-remove-btn" data-action="remove-coupon" style="background: none; border: none; color: #888; font-size: 0.8rem; cursor: pointer;" aria-label="Remove coupon" title="Remove coupon">✕</button>
            </div>
          </div>

          <div style="display: flex; justify-content: space-between; margin-bottom: 0.5rem; font-family: monospace; font-size: 0.78rem; text-transform: uppercase;">
            <span style="color: #666;">Delivery (instant download)</span>
            <span id="cart-shipping" style="color: #1E7B2E; font-weight: 800;">FREE</span>
          </div>

          <div style="display: flex; justify-content: space-between; margin: 0.6rem 0 0.8rem 0; font-family: var(--font-display); font-size: 1.15rem; font-weight: 900; border-top: 1px solid var(--color-border); padding-top: 0.6rem;">
            <span>TOTAL</span>
            <span id="cart-total">₹0</span>
          </div>

          <!-- Promo code row (checked against coupons created on /admin) -->
          <div style="display: ${hasCoupons() ? 'flex' : 'none'}; gap: 0.4rem; margin-bottom: 0.4rem;">
            <input type="text" id="coupon-input" placeholder="PROMO CODE" style="flex-grow: 1; padding: 0.55rem 0.75rem; border: 1px solid var(--color-border); border-radius: 0; text-transform: uppercase; font-family: monospace; font-size: 14px;" data-enter-action="apply-coupon" />
            <button id="btn-apply-drawer-coupon" style="background: var(--color-black); color: #FFF; padding: 0 0.95rem; border-radius: 0; font-family: monospace; font-size: 0.72rem; font-weight: 800; cursor: pointer; letter-spacing: 0.05em; text-transform: uppercase;" data-action="apply-coupon">Apply</button>
          </div>
          <div id="drawer-coupon-feedback" style="display: none; font-size: 0.72rem; font-family: monospace; margin-bottom: 0.6rem; font-weight: 600;"></div>

          <!-- Buyer Dispatch Form -->
          <div class="tamyiz-bag-dispatch-section">
            <div class="tamyiz-dispatch-section-header">
              <span>Your details</span>
              <span class="required-tag">Required *</span>
            </div>
            
            <div class="tamyiz-dispatch-input-row" style="margin-bottom: 0.6rem;">
              <label class="tamyiz-form-label-mono" for="bag-dispatch-email">EMAIL ADDRESS *</label>
              <input type="email" id="bag-dispatch-email" class="tamyiz-dispatch-input" placeholder="yourname@gmail.com" autocomplete="email" required data-input-action="validate-dispatch" data-arg="email" />
              <div id="bag-email-error" class="tamyiz-input-error-msg" style="display: none;">Please enter a valid email address</div>
            </div>

            <div class="tamyiz-dispatch-input-row" style="margin-bottom: 0.6rem;">
              <label class="tamyiz-form-label-mono" for="bag-dispatch-phone">MOBILE NUMBER (+91) *</label>
              <input type="tel" id="bag-dispatch-phone" class="tamyiz-dispatch-input" placeholder="10-digit mobile number" autocomplete="tel" required data-input-action="validate-dispatch" data-arg="phone" />
              <div id="bag-phone-error" class="tamyiz-input-error-msg" style="display: none;">Valid 10-digit mobile or international number required</div>
            </div>

            <div style="font-family: monospace; font-size: 0.64rem; color: #666; line-height: 1.4; margin-bottom: 0.75rem;">
              ● YOUR DOWNLOAD APPEARS ON SCREEN RIGHT AFTER PAYMENT · RECEIPT BY EMAIL
            </div>

            <!-- Primary Checkout CTA -->
            <button id="btn-bag-checkout" class="tamyiz-btn-checkout-primary" data-action="bag-checkout">
              <span id="btn-checkout-label">PROCEED TO UPI / CARD CHECKOUT • ₹0 →</span>
            </button>
          </div>

          <div class="tamyiz-trust-bar" style="margin-top: 0.75rem;">
            <span>Instant UPI</span>
            <span class="tamyiz-trust-bar-dot">•</span>
            <span>Cards</span>
            <span class="tamyiz-trust-bar-dot">•</span>
            <span>Instant download</span>
          </div>
        </div>
      </aside>

      <!-- 2. DYNAMIC MAIN CONTENT CONTAINER -->
      <main id="main-content" class="tamyiz-main-content"></main>

      <!-- 3. GLOBAL FOOTER -->
      <footer class="tamyiz-footer" id="contact">
        <div class="container">
          <h2 class="sr-only">About TAMYIZ, pages and policies</h2>
          <div class="tamyiz-footer-grid">
            <div class="tamyiz-footer-brand">
              <p>
                Practical e-books by Sahil &amp; Basit.<br/>
                Email: <a href="mailto:${siteConfig.email}" style="color: #FFF; text-decoration: underline; white-space: nowrap;">${siteConfig.email}</a><br/>
                WhatsApp: <a href="${siteConfig.whatsappUrl}" target="_blank" rel="noopener noreferrer" style="color: var(--color-red-on-dark); font-weight: 700; white-space: nowrap;">${siteConfig.phone}</a>
              </p>
            </div>

            <div class="tamyiz-footer-col">
              <h3>Pages</h3>
              <ul class="tamyiz-footer-links">
                <li><a href="/" data-nav="/">Home</a></li>
                <li><a href="/editions" data-nav="/editions">All e-books</a></li>
                <li><a href="/philosophy" data-nav="/philosophy">How we write</a></li>
                <li><a href="/atelier" data-nav="/atelier">About us</a></li>
                <li>${anyAvailable() ? `<a href="#cart" data-action="instant-checkout-nav" style="color: var(--color-red-on-dark); font-weight: 700;">Checkout →</a>` : `<a href="${siteConfig.whatsappUrl}" target="_blank" rel="noopener noreferrer" style="color: var(--color-red-on-dark); font-weight: 700;">Pre-order on WhatsApp ↗</a>`}</li>
              </ul>
            </div>

            <div class="tamyiz-footer-col">
              <h3>Shop</h3>
              <ul class="tamyiz-footer-links">
                <li><a href="/editions" data-nav="/editions">All e-books${products.length ? ` (${products.length})` : ''}</a></li>
                <li><a href="/downloads" data-nav="/downloads">Download Recovery</a></li>
              </ul>
            </div>

            <div class="tamyiz-footer-col tamyiz-footer-col-full-mobile">
              <h3>Help and policies</h3>
              <ul class="tamyiz-footer-links">
                <li><a href="/philosophy#formats" data-action="scroll-format-guide">How to read our e-books</a></li>
                <li><a href="/legal/delivery-protocol" data-action="open-legal-modal" data-arg="delivery-protocol">Shipping &amp; Delivery Policy</a></li>
                <li><a href="/legal/license" data-action="open-legal-modal" data-arg="license">Refund &amp; Cancellation Policy</a></li>
                <li><a href="/legal/privacy" data-action="open-legal-modal" data-arg="privacy">Privacy &amp; Data Security</a></li>
                <li><a href="/legal/terms" data-action="open-legal-modal" data-arg="terms">Terms of Service</a></li>
                <li><a href="/legal/contact" data-action="open-legal-modal" data-arg="contact">Contact Us</a></li>
                <li><a href="${siteConfig.whatsappUrl}" target="_blank" rel="noopener noreferrer" style="color: #FFFFFF; font-weight: 700;">WhatsApp us ↗</a></li>
              </ul>
            </div>
          </div>

          <div class="tmz-footer-giant" aria-hidden="true" data-action="secret-admin-tap"><img src="/assets/brand/tamyiz-wordmark.svg" alt="" width="1200" height="200" loading="lazy" /></div>

          <div class="tamyiz-footer-bottom">
            <div data-action="secret-admin-tap" style="user-select: none;">
              &copy; ${new Date().getFullYear()} TAMYIZ™. Made by Sahil &amp; Basit.
            </div>
          </div>
        </div>
      </footer>

      <!-- 4. CHECKOUT / WAITLIST & POLICY MODAL OVERLAY -->
      <div class="tamyiz-modal" id="tamyiz-modal" data-action="close-modal" data-self-only>
        <div class="tamyiz-modal-box" id="tamyiz-modal-content"></div>
      </div>

      <!-- 4B. LOOK INSIDE / PRODUCT PREVIEW MODAL OVERLAY (Task 3) -->
      <div class="tamyiz-modal-backdrop" id="preview-modal-backdrop" data-action="close-preview-modal" data-self-only>
        <div class="tamyiz-preview-modal" id="preview-modal-container" role="dialog" aria-modal="true"></div>
      </div>
    `;
  }

  renderShell({ keepMain = false, reuse = false } = {}) {
    const app = document.getElementById('app');
    if (!app) return;

    const html = reuse ? '' : this.shellHtml();

    const oldMain = keepMain ? document.getElementById('main-content') : null;
    if (reuse) {
      // nothing to draw: the page arrived with its frame (ready-made page)
    } else if (oldMain && oldMain.parentElement === app) {
      const tpl = document.createElement('template');
      tpl.innerHTML = html;
      const kids = [...tpl.content.childNodes];
      const at = kids.indexOf(tpl.content.getElementById('main-content'));
      for (const n of [...app.childNodes]) if (n !== oldMain) n.remove();
      oldMain.before(...kids.slice(0, at));
      oldMain.after(...kids.slice(at + 1));
    } else {
      app.innerHTML = html;
    }

    this.renderDrawerItems();
    this.applyAnnouncement();
    if (this._updateScrollHeader) this._updateScrollHeader();
  }

  /**
   * Home, once the e-book list has arrived: swap in only the parts that depend on it (the fact line, the e-books
   * band, the closing line). Redrawing the whole page made the hero and About us text count as new, later paints,
   * which moved Largest Contentful Paint to whenever the list arrived (26 Nov 2026).
   */
  refreshHomeInPlace() {
    const mainEl = document.getElementById('main-content');
    if (!mainEl || !mainEl.querySelector('.tamyiz-page-home')) return false;
    const tpl = document.createElement('template');
    tpl.innerHTML = renderHomePage(this);
    for (const sel of ['.tmz-hero-proof', '#editions', '.tmz-closing']) {
      const now = mainEl.querySelector(sel);
      const next = tpl.content.querySelector(sel);
      if (!now || !next) { mainEl.innerHTML = tpl.innerHTML; return true; }
      now.replaceWith(next);
    }
    return true;
  }

  // Render active page inside #main-content
  renderCurrentPage() {
    const mainEl = document.getElementById('main-content');
    const header = document.getElementById('navbar');
    if (!mainEl) return;

    // Synchronize page state for styling (e.g. hiding duplicate hero brand in header)
    document.body.dataset.page = this.currentPage;
    if (header) {
      header.classList.toggle('is-home-page', this.currentPage === 'home');
    }

    // A ready-made page (keepPrerendered) is already on screen with its own <head>: don't draw it again.
    const kept = this.keepPrerendered && ['home', 'editions', 'edition'].includes(this.currentPage);
    this.keepPrerendered = false;
    if (kept) {
      watchDeferredCovers(); // covers past the first screen wait until scrolled near
      if (this.currentPage === 'edition') {
        const prod = findProductBySlugOrId(this.currentSlug);
        this.loadProductReviews(prod ? prod.id : this.currentSlug); wireStickyBuy();
      }
      this.updateActiveNavIndicators();
      return;
    }

    // An e-book page or checkout needs the e-book list; until it arrives show a short placeholder, not "not found".
    if (loadState.loading && (this.currentPage === 'edition' || this.currentPage === 'checkout')) {
      mainEl.innerHTML = `
        <section class="tmz-page-loading" role="status">
          <div class="tmz-skel tmz-skel-cover"></div>
          <div class="tmz-skel tmz-skel-line"></div>
          <div class="tmz-skel tmz-skel-line tmz-skel-short"></div>
          <span class="sr-only">Loading…</span>
        </section>`;
      this.updateActiveNavIndicators();
      return;
    }

    // Render corresponding page
    switch (this.currentPage) {
      case 'home':
        mainEl.innerHTML = renderHomePage(this);
        break;

      case 'editions':
        mainEl.innerHTML = renderEditionsPage(this);
        break;


      case 'edition': {
        mainEl.innerHTML = renderProductDetailPage(this.currentSlug, this);
        const prod = findProductBySlugOrId(this.currentSlug);
        this.loadProductReviews(prod ? prod.id : this.currentSlug); wireStickyBuy();
        break;
      }

      case 'philosophy':
        mainEl.innerHTML = renderPhilosophyPage(this);
        break;

      case 'atelier':
        mainEl.innerHTML = renderAtelierPage(this);
        break;

      case 'downloads':
        mainEl.innerHTML = renderDownloadsPage(this);
        break;

      case 'checkout':
        mainEl.innerHTML = renderCheckoutPage(this);
        break;

      case 'legal':
        mainEl.innerHTML = renderLegalPage(this.currentSlug || 'delivery-protocol', this);
        break;

      case 'admin':
        this.loadAndRenderAdmin(mainEl, this.currentSlug || 'overview');
        break;

      default:
        mainEl.innerHTML = renderNotFoundPage();
        break;
    }

    // Tab title, description and share tags for this page (same data the build uses for each page's HTML)
    this.applyPageMeta();

    // Update active nav links in header
    this.updateActiveNavIndicators();
  }

  async loadAndRenderAdmin(mainEl, subRoute) {
    if (this.adminController) {
      this.adminController.render(mainEl, subRoute);
      return;
    }

    mainEl.innerHTML = `
      <div class="tmz-admin-root">
        <div class="tmz-admin-container">
          <div class="tmz-admin-loading tmz-frame">
            <p class="tmz-label">TAMYIZ // ADMIN CONSOLE</p>
            <p>Loading admin console…</p>
          </div>
        </div>
      </div>
    `;

    try {
      const { AdminController } = await import('./pages/admin-page.js');
      if (!this.adminController) {
        this.adminController = new AdminController(this);
      }
      if (this.currentPage === 'admin') {
        this.adminController.render(mainEl, this.currentSlug || subRoute || 'overview');
      }
    } catch {
      if (this.currentPage !== 'admin') return;
      mainEl.innerHTML = `
        <div class="tmz-admin-root">
          <div class="tmz-admin-container">
            <div class="tmz-admin-loading tmz-frame">
              <p class="tmz-label">TAMYIZ // ADMIN CONSOLE</p>
              <p>Could not load admin console. Check your connection and try again.</p>
              <button type="button" id="tmz-admin-retry-btn" class="tmz-admin-btn tmz-admin-btn-primary" style="margin-top: 12px;">Retry</button>
            </div>
          </div>
        </div>
      `;
      document.getElementById('tmz-admin-retry-btn')?.addEventListener('click', () => {
        this.loadAndRenderAdmin(mainEl, this.currentSlug || subRoute);
      });
    }
  }

  applyPageMeta() {
    let meta = pageMeta(this.currentPage, this.currentSlug);
    if (this.currentPage === 'edition' && !meta.product) meta = pageMeta('notfound');
    document.title = meta.title;
    const set = (selector, attr, value) => {
      const el = document.head.querySelector(selector);
      if (el && value) el.setAttribute(attr, value);
    };
    set('meta[name="description"]', 'content', meta.description);
    set('meta[property="og:title"]', 'content', meta.title);
    set('meta[property="og:description"]', 'content', meta.description);
    if (meta.path) {
      set('link[rel="canonical"]', 'href', SITE_URL + meta.path);
      set('meta[property="og:url"]', 'content', SITE_URL + meta.path);
    }
  }

  updateActiveNavIndicators() {
    const links = {
      'home': document.getElementById('nav-link-home'),
      'editions': document.getElementById('nav-link-editions'),
      'philosophy': document.getElementById('nav-link-philosophy'),
      'atelier': document.getElementById('nav-link-atelier'),
    };

    // Remove active from all
    Object.values(links).forEach(el => el && el.classList.remove('active'));

    const hash = (window.location.hash || '').toLowerCase();

    if (this.currentPage === 'home') {
      if (hash === '#editions') {
        links.editions && links.editions.classList.add('active');
      } else {
        links.home && links.home.classList.add('active');
      }
    } else if (this.currentPage === 'editions' || this.currentPage === 'edition') {
      links.editions && links.editions.classList.add('active');
    } else if (this.currentPage === 'philosophy') {
      links.philosophy && links.philosophy.classList.add('active');
    } else if (this.currentPage === 'atelier') {
      links.atelier && links.atelier.classList.add('active');
    }
  }

  // Filter, Search & Price Sort calculation for /editions
  getFilteredAndSortedProducts() {
    let list = [...products];

    // 1. Filter by Category
    if (this.activeCategory === 'ebooks') {
      list = list.filter(p => p.categoryCode === 'ebooks' || p.category.toLowerCase().includes('book') || p.category.toLowerCase().includes('monograph'));
    } else if (this.activeCategory === 'notion') {
      list = list.filter(p => p.categoryCode === 'notion' || p.category.toLowerCase().includes('notion'));
    } else if (this.activeCategory === 'design') {
      list = list.filter(p => p.categoryCode === 'design' || p.category.toLowerCase().includes('design') || p.category.toLowerCase().includes('ui'));
    } else if (this.activeCategory !== 'all') {
      list = list.filter(p => p.categoryCode === this.activeCategory || p.category === this.activeCategory);
    }

    // 2. Filter by Search Query
    if (this.searchQuery) {
      // Match from the start of a word: "ai" finds "AI" but not "said" or "again" (10 Dec 2026: "ai" showed 9 of 10 books).
      const word = new RegExp(`(^|[^\\p{L}\\p{N}])${this.searchQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'iu');
      const has = (s) => typeof s === 'string' && word.test(s);
      list = list.filter(p => {
        const inName = has(p.name);
        const inDesc = has(p.description);
        const inCat = has(p.category);
        const inBadge = has(p.badge);
        const inTagline = has(p.tagline);
        const inSpecs = Array.isArray(p.specifications) && p.specifications.some(s => has(s.value) || has(s.label));
        const inToc = Array.isArray(p.tableOfContents) && p.tableOfContents.some(has);
        return inName || inDesc || inCat || inBadge || inTagline || inSpecs || inToc;
      });
    }

    // 3. Sort Order
    if (this.sortBy === 'price-asc') {
      list.sort((a, b) => a.price - b.price);
    } else if (this.sortBy === 'price-desc') {
      list.sort((a, b) => b.price - a.price);
    }

    return list;
  }

  getCollectionStatusText() {
    const count = this.getFilteredAndSortedProducts().length;
    const searchPart = this.searchQuery ? ` matching "${escapeText(this.searchQuery)}"` : '';
    const hasFilter = this.searchQuery || this.activeCategory !== 'all' || this.sortBy !== 'featured';

    const clearButton = hasFilter
      ? `<button data-action="reset-filters" style="background:none; border:none; color: var(--color-red-ink); font-family:var(--font-sub); font-size:0.75rem; font-weight:800; cursor:pointer; text-decoration:underline;">Reset All Filters</button>`
      : '';

    return `
      <span>Showing ${count} of ${products.length} e-book${products.length === 1 ? '' : 's'}${searchPart}</span>
      ${clearButton}
    `;
  }

  filterCategory(cat, btn) {
    this.activeCategory = cat;
    if (btn) {
      const parent = btn.parentElement;
      if (parent) {
        parent.querySelectorAll('.tamyiz-filter-pill').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
      }
    }
    const catCode = cat === 'design' ? 'ui-ux' : cat;
    const searchParam = cat === 'all' ? '' : `?category=${catCode}`;
    const newUrl = `/editions${searchParam}`;
    window.history.pushState({ path: newUrl }, '', newUrl);

    if (this.currentPage === 'editions') {
      this.renderCurrentPage();
    } else {
      this.navigateTo(newUrl);
    }
  }

  filterCategoryAndNavigate(cat) {
    this.closeMobileMenu();
    this.activeCategory = cat === 'ui-ux' ? 'design' : cat;
    const catCode = cat === 'design' ? 'ui-ux' : cat;
    const searchParam = cat === 'all' ? '' : `?category=${catCode}`;
    this.navigateTo(`/editions${searchParam}`);
  }

  handleSearch(query) {
    this.searchQuery = (query || '').trim();
    const clearBtn = document.getElementById('artifact-search-clear');
    if (clearBtn) {
      clearBtn.classList.toggle('visible', this.searchQuery.length > 0);
    }
    this.updateProductGrid();
  }

  clearSearch() {
    this.searchQuery = '';
    const input = document.getElementById('artifact-search-input');
    if (input) input.value = '';
    const clearBtn = document.getElementById('artifact-search-clear');
    if (clearBtn) clearBtn.classList.remove('visible');
    this.updateProductGrid();
  }

  handleSort(sortBy) {
    this.sortBy = sortBy;
    this.updateProductGrid();
  }

  /**
   * Search and sort redraw only the grid and the "Showing X of Y" line.
   * Redrawing the whole page replaced the search box on every keystroke, so it lost focus after
   * the first letter ("safe" searched for "s"). Fixed 28 Oct 2026.
   */
  updateProductGrid() {
    if (this.currentPage !== 'editions') return;
    const grid = document.getElementById('product-grid');
    const status = document.getElementById('collection-status');
    if (!grid || !status) { this.renderCurrentPage(); return; }
    const tmp = document.createElement('div');
    tmp.innerHTML = renderEditionsPage(this);
    grid.innerHTML = tmp.querySelector('#product-grid').innerHTML;
    grid.querySelectorAll('.tamyiz-product-card').forEach((card) => { card.dataset.moDone = ''; });
    status.innerHTML = tmp.querySelector('#collection-status').innerHTML;
  }

  resetAllFilters() {
    this.searchQuery = '';
    this.sortBy = 'featured';
    this.activeCategory = 'all';
    const input = document.getElementById('artifact-search-input');
    if (input) input.value = '';
    const clearBtn = document.getElementById('artifact-search-clear');
    if (clearBtn) clearBtn.classList.remove('visible');
    const sort = document.getElementById('artifact-sort-select');
    if (sort) sort.value = 'featured';
    this.updateProductGrid();
  }

  selectProductSize(productId, size, btn) {
    this.selectedSizes[productId] = size;

    // Dynamically calculate and update variant prices across card, PDP and modal
    const product = findProductBySlugOrId(productId);
    if (!product) return;

    let price = product.price;
    let origPrice = product.originalPrice;
    if (product.variants?.prices && product.variants.prices[size]) {
      price = product.variants.prices[size].price;
      origPrice = product.variants.prices[size].originalPrice;
    }

    // 1. Update all matching product cards across Home, Editions, and Related lists
    const cards = document.querySelectorAll(`[id="card-${productId}"], [data-product-card="${productId}"]`);
    cards.forEach(card => {
      // Update active pill and aria-pressed
      card.querySelectorAll('.tamyiz-size-pill-btn').forEach(b => {
        const isSelected = b.textContent.trim() === size;
        b.classList.toggle('active', isSelected);
        b.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
      });
      // Update format label
      const label = card.querySelector(`#size-label-${productId}, .tamyiz-size-label`);
      if (label) label.textContent = size;
      // Update displayed price
      const priceEl = card.querySelector(`#price-${productId}, .tamyiz-price-cur`);
      if (priceEl) priceEl.textContent = `₹${price.toLocaleString('en-IN')}`;
      // Update strikethrough original price
      const origPriceEl = card.querySelector(`#orig-price-${productId}, .tamyiz-price-orig`);
      if (origPriceEl) {
        origPriceEl.textContent = origPrice ? `₹${origPrice.toLocaleString('en-IN')}` : '';
        origPriceEl.style.display = origPrice ? 'inline' : 'none';
      }
      // Update aria pricing
      const pricingContainer = card.querySelector(`#pricing-${productId}, .tamyiz-product-pricing`);
      if (pricingContainer) {
        pricingContainer.setAttribute('aria-label', `Price: ₹${price.toLocaleString('en-IN')}${origPrice ? `, original price ₹${origPrice.toLocaleString('en-IN')}` : ''}`);
      }
      // Update CTA button label
      const quickBtn = card.querySelector(`#btn-quick-${productId}, .tamyiz-btn-quick-add`);
      if (quickBtn) {
        quickBtn.innerHTML = buyLabel(product, price, 'card');
      }
    });

    // Also update any standalone elements outside card wrapper
    const standaloneLabel = document.getElementById(`size-label-${productId}`);
    if (standaloneLabel) standaloneLabel.textContent = size;
    const standalonePrice = document.getElementById(`price-${productId}`);
    if (standalonePrice) standalonePrice.textContent = `₹${price.toLocaleString('en-IN')}`;
    const standaloneOrigPrice = document.getElementById(`orig-price-${productId}`);
    if (standaloneOrigPrice) {
      standaloneOrigPrice.textContent = origPrice ? `₹${origPrice.toLocaleString('en-IN')}` : '';
      standaloneOrigPrice.style.display = origPrice ? 'inline' : 'none';
    }
    const standaloneQuickBtn = document.getElementById(`btn-quick-${productId}`);
    if (standaloneQuickBtn) {
      standaloneQuickBtn.innerHTML = buyLabel(product, price, 'card');
    }

    // 2. Update PDP Price & Button
    const pdpLabel = document.getElementById('pdp-selected-size-label');
    if (pdpLabel) pdpLabel.textContent = size;
    document.querySelectorAll('#pdp-size-pills .tamyiz-size-pill-btn, .tamyiz-pdp-sizes .tamyiz-size-pill-btn, .tamyiz-pdp-format-pill').forEach(b => {
      const isSelected = b.textContent.trim() === size;
      b.classList.toggle('active', isSelected);
      b.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
    });
    const pdpPriceEl = document.getElementById('pdp-price') || document.querySelector('.tamyiz-pdp-price-cur');
    if (pdpPriceEl) pdpPriceEl.textContent = `₹${price.toLocaleString('en-IN')}`;
    const pdpOrigPriceEl = document.getElementById('pdp-orig-price') || document.querySelector('.tamyiz-pdp-price-orig');
    if (pdpOrigPriceEl) {
      pdpOrigPriceEl.textContent = origPrice ? `₹${origPrice.toLocaleString('en-IN')}` : '';
      pdpOrigPriceEl.style.display = origPrice ? 'inline' : 'none';
    }
    const pdpAddBtn = document.getElementById('pdp-add-btn') || document.querySelector('.tamyiz-pdp-btn-add');
    if (pdpAddBtn) {
      pdpAddBtn.innerHTML = buyLabel(product, price, 'pdp');
    }
    const pdpBuyBtn = document.getElementById('pdp-buy-btn') || document.querySelector('.tamyiz-pdp-btn-buy-now');
    if (pdpBuyBtn) {
      pdpBuyBtn.innerHTML = `<span>Buy now →</span>`;
    }

    // 3. Update Modal Price & Button (if open)
    document.querySelectorAll('#modal-preview-size-pills .tamyiz-size-pill-btn, .tamyiz-preview-modal .tamyiz-size-pill-btn').forEach(b => {
      const isSelected = b.textContent.trim() === size;
      b.classList.toggle('active', isSelected);
      b.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
    });
    const modalPriceEl = document.getElementById(`modal-price-${productId}`);
    if (modalPriceEl) modalPriceEl.textContent = `₹${price.toLocaleString('en-IN')}`;
    const modalBuyBtn = document.getElementById(`modal-buy-btn-${productId}`);
    if (modalBuyBtn) {
      modalBuyBtn.innerHTML = buyLabel(product, price, 'modal');
    }
  }

  quickAddToCart(id) {
    const product = findProductBySlugOrId(id);
    if (!product) return;
    if (!isAvailable(product)) return this.preorder(product.id);

    const hasVariants = product.variants && product.variants.options && product.variants.options.length > 0;
    const selectedVariant = this.selectedSizes[product.id] || (hasVariants ? product.variants.options[0] : "Standard");
    let price = product.price;
    let origPrice = product.originalPrice;
    if (product.variants?.prices && product.variants.prices[selectedVariant]) {
      price = product.variants.prices[selectedVariant].price;
      origPrice = product.variants.prices[selectedVariant].originalPrice;
    }

    store.addToCart(product, selectedVariant, 1, price, origPrice, { quiet: true });
    this.openCart();
    setTimeout(() => {
      const emailInput = document.getElementById('bag-dispatch-email');
      if (emailInput && !emailInput.value) emailInput.focus();
    }, 250);
  }

  buyNowDirect(id) {
    const product = findProductBySlugOrId(id);
    if (!product) return;
    if (!isAvailable(product)) return this.preorder(product.id);

    const hasVariants = product.variants && product.variants.options && product.variants.options.length > 0;
    const selectedVariant = this.selectedSizes[product.id] || (hasVariants ? product.variants.options[0] : "Standard");
    let price = product.price;
    let origPrice = product.originalPrice;
    if (product.variants?.prices && product.variants.prices[selectedVariant]) {
      price = product.variants.prices[selectedVariant].price;
      origPrice = product.variants.prices[selectedVariant].originalPrice;
    }

    store.addToCart(product, selectedVariant, 1, price, origPrice, { quiet: true });
    this.closeCart();
    this.navigateTo('/checkout');
  }

  // "Coming soon" products: open WhatsApp with a pre-order message naming the product and format.
  preorder(id) {
    const product = findProductBySlugOrId(id);
    if (!product) return;
    const hasVariants = product.variants && product.variants.options && product.variants.options.length > 0;
    const variant = this.selectedSizes[product.id] || (hasVariants ? product.variants.options[0] : '');
    window.open(preorderWhatsAppUrl(product.name, variant), '_blank', 'noopener');
  }

  /** The visitor's wishlist (browser storage) on every heart on the page; ready-made pages arrive with none set. */
  syncWishlistHearts() {
    document.querySelectorAll('.tamyiz-btn-wishlist[data-id]').forEach((btn) => {
      const inWish = store.isInWishlist(btn.dataset.id);
      btn.classList.toggle('active', inWish);
      const svg = btn.querySelector('svg');
      if (svg) svg.setAttribute('fill', inWish ? 'var(--color-red)' : 'none');
    });
  }

  /** Secret founder entrance: 3 taps/clicks within 1.5 s on the footer wordmark or copyright line open /admin. */
  handleSecretAdminTap() {
    const now = Date.now();
    this._secretAdminTaps = (this._secretAdminTaps || []).filter((t) => now - t < 1500);
    this._secretAdminTaps.push(now);
    if (this._secretAdminTaps.length >= 3) {
      this._secretAdminTaps = [];
      this.navigateTo('/admin');
    }
  }

  /** Leaving a ready-made page (or arriving with an address it was not made for): back to normal drawing. */
  leavePrerendered(path) {
    const main = document.getElementById('main-content');
    if (!main || !main.dataset.pre || main.dataset.pre === path) return;
    delete main.dataset.pre;
    document.documentElement.classList.remove('pre');
  }

  toggleWishlist(id) {
    const product = findProductBySlugOrId(id);
    const inWish = store.toggleWishlist(id, product ? product.name : "Edition");
    document.querySelectorAll(`.tamyiz-btn-wishlist[data-id="${id}"]`).forEach(btn => {
      btn.classList.toggle('active', inWish);
      const svg = btn.querySelector('svg');
      if (svg) {
        svg.setAttribute('fill', inWish ? 'var(--color-red)' : 'none');
        svg.style.fill = inWish ? 'var(--color-red)' : 'none';
      }
    });
  }

  setScrollLock(locked) {
    if (locked) {
      document.documentElement.style.overflow = 'hidden';
      document.body.style.overflow = 'hidden';
      document.documentElement.classList.add('modal-open');
      document.body.classList.add('modal-open');
    } else {
      const cartOpen = document.getElementById('cart-drawer')?.classList.contains('active');
      const mobileOpen = document.getElementById('mobile-drawer')?.classList.contains('active');
      const modalOpen = document.getElementById('tamyiz-modal')?.classList.contains('active');
      const previewOpen = document.getElementById('preview-modal-backdrop')?.classList.contains('active');
      if (!cartOpen && !mobileOpen && !modalOpen && !previewOpen) {
        document.documentElement.style.overflow = '';
        document.body.style.overflow = '';
        document.documentElement.classList.remove('modal-open');
        document.body.classList.remove('modal-open');
      }
    }
  }

  // Cart Drawer
  openCart() {
    const drawer = document.getElementById('cart-drawer');
    const backdrop = document.getElementById('cart-backdrop');
    if (drawer && backdrop) {
      drawer.classList.add('active');
      backdrop.classList.add('active');
      this.setScrollLock(true);
      this.renderDrawerItems();
      setExpanded('open-cart', true);
    }
  }

  closeCart() {
    const drawer = document.getElementById('cart-drawer');
    const backdrop = document.getElementById('cart-backdrop');
    if (drawer && backdrop) {
      drawer.classList.remove('active');
      backdrop.classList.remove('active');
      this.setScrollLock(false);
      setExpanded('open-cart', false);
    }
  }

  renderDrawerItems() {
    const container = document.getElementById('cart-items-container');
    const foot = document.getElementById('cart-foot-container');
    if (!container) return;
    // How many books are in the bag, next to the title, so the total never looks like it came from nowhere.
    const countLabel = document.getElementById('cart-count-label');
    if (countLabel) countLabel.textContent = store.cart.length ? `(${store.cart.length})` : '';

    if (store.cart.length === 0) {
      container.innerHTML = `
        <div class="tamyiz-cart-empty-state">
          <div class="tamyiz-cart-empty-icon" aria-hidden="true">
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"></path>
              <line x1="3" y1="6" x2="21" y2="6"></line>
              <path d="M16 10a4 4 0 0 1-8 0"></path>
            </svg>
          </div>
          <div class="tamyiz-cart-empty-title">
            Your bag is empty
          </div>
          <p class="tamyiz-cart-empty-desc">
            Add an e-book from the shop and it will appear here.
          </p>
          <button class="tamyiz-btn-explore-artifacts" data-action="explore-editions-from-cart">
            Browse the e-books →
          </button>
        </div>
      `;
      if (foot) foot.style.display = 'none';
      return;
    }

    if (foot) foot.style.display = 'block';

    // Lock digital quantities to 1: clean single license display with direct remove button
    container.innerHTML = store.cart.map(item => `
      <div class="tamyiz-cart-item" data-cart-id="${item.cartItemId}">
        <img src="${item.image}" alt="${item.name}" class="tamyiz-cart-thumb" />
        <div class="tamyiz-cart-info">
          <div class="tamyiz-cart-name">${item.name}</div>
          <div class="tamyiz-cart-size">PDF e-book • 1 copy</div>
          <div class="tamyiz-cart-row" style="margin-top: 0.35rem;">
            <span class="tamyiz-cart-price" style="font-size: 1.05rem; font-weight: 800; color: #000;">₹${item.price.toLocaleString('en-IN')}</span>
            ${item.originalPrice ? `<span style="font-size: 0.8rem; color: #888; text-decoration: line-through; margin-left: 0.4rem;">₹${item.originalPrice.toLocaleString('en-IN')}</span>` : ''}
          </div>
        </div>
        <button class="tamyiz-cart-del" data-action="remove-from-bag" data-arg="${item.cartItemId}" title="Remove from bag" aria-label="Remove ${item.name} from bag">✕</button>
      </div>
    `).join('');

    // Update Totals
    const subtotalEl = document.getElementById('cart-subtotal');
    const totalEl = document.getElementById('cart-total');
    const totalAmount = store.getTotal();
    if (subtotalEl) subtotalEl.textContent = `₹${store.getSubtotal().toLocaleString('en-IN')}`;
    if (totalEl) totalEl.textContent = `₹${totalAmount.toLocaleString('en-IN')}`;

    // Bundle discount banner & row
    const bundleBanner = document.getElementById('cart-bundle-upsell-banner');
    const bundleRow = document.getElementById('cart-bundle-row');
    const bundleVal = document.getElementById('cart-bundle-val');
    const bundleLabel = document.getElementById('cart-bundle-label');
    const bundleDisc = store.getBundleDiscount();

    if (bundleBanner) {
      bundleBanner.style.display = store.cart.length === 1 ? 'block' : 'none';
    }
    if (bundleRow && bundleVal) {
      if (bundleDisc > 0) {
        bundleRow.style.display = 'flex';
        bundleVal.textContent = `-₹${bundleDisc.toLocaleString('en-IN')}`;
        if (bundleLabel) {
          bundleLabel.textContent = store.cart.length >= 3 ? 'Discount for 3+ books (25%)' : 'Discount for 2 books (20%)';
        }
      } else {
        bundleRow.style.display = 'none';
      }
    }

    // Coupon discount row
    const discountRow = document.getElementById('cart-discount-row');
    const discountVal = document.getElementById('cart-discount-val');
    if (discountRow && discountVal) {
      const couponDisc = store.getCouponDiscount();
      if (couponDisc > 0) {
        discountRow.style.display = 'flex';
        discountVal.textContent = `-₹${couponDisc.toLocaleString('en-IN')}`;
      } else {
        discountRow.style.display = 'none';
      }
    }

    // Update primary CTA button text with total
    const checkoutBtnLabel = document.getElementById('btn-checkout-label');
    const checkoutBtn = document.getElementById('btn-bag-checkout');
    if (checkoutBtnLabel) {
      checkoutBtnLabel.textContent = `PROCEED TO UPI / CARD CHECKOUT • ₹${totalAmount.toLocaleString('en-IN')} →`;
    } else if (checkoutBtn) {
      checkoutBtn.innerHTML = `PROCEED TO UPI / CARD CHECKOUT • ₹${totalAmount.toLocaleString('en-IN')} →`;
    }

    // Restore saved buyer coordinates if fields are empty
    try {
      const emailInput = document.getElementById('bag-dispatch-email');
      const phoneInput = document.getElementById('bag-dispatch-phone');
      if (emailInput && !emailInput.value) {
        const savedEmail = localStorage.getItem('tamyiz_buyer_email');
        if (savedEmail) emailInput.value = savedEmail;
      }
      if (phoneInput && !phoneInput.value) {
        const savedPhone = localStorage.getItem('tamyiz_buyer_phone');
        if (savedPhone) phoneInput.value = savedPhone;
      }
    } catch (_) { }
  }

  removeFromBag(cartItemId) {
    store.removeFromCart(cartItemId);
    this.renderDrawerItems();
    if (this.currentPage === 'checkout') {
      this.renderCurrentPage();
    }
  }

  async applyCoupon() {
    const input = document.getElementById('coupon-input');
    const feedback = document.getElementById('drawer-coupon-feedback');
    if (!input) return;

    const val = (input.value || '').trim();
    if (!val) {
      if (feedback) {
        feedback.textContent = 'Please enter a coupon code.';
        feedback.style.color = 'var(--color-red)';
        feedback.style.display = 'block';
      }
      input.classList.remove('shake-anim');
      void input.offsetWidth;
      input.classList.add('shake-anim');
      store.showToast('Please enter a coupon code.', 'error');
      return;
    }

    const success = await store.applyCoupon(val);
    if (success) {
      input.value = '';
      if (feedback) {
        feedback.textContent = `✓ Coupon ${val.toUpperCase()} applied!`;
        feedback.style.color = '#1E7B2E';
        feedback.style.display = 'block';
      }
    } else {
      if (feedback) {
        feedback.textContent = `✕ The code "${val.toUpperCase()}" isn't valid. Check it and try again.`;
        feedback.style.color = 'var(--color-red)';
        feedback.style.display = 'block';
      }
      input.classList.remove('shake-anim');
      void input.offsetWidth;
      input.classList.add('shake-anim');
    }

    this.renderDrawerItems();
    if (this.currentPage === 'checkout') {
      this.renderCurrentPage();
    }
  }

  removeCoupon() {
    store.removeCoupon();
    this.renderDrawerItems();
    if (this.currentPage === 'checkout') {
      this.renderCurrentPage();
    }
  }

  // ==========================================
  // Look Inside / Product Preview Modal (Task 3)
  // ==========================================
  openProductPreview(productId) {
    const product = findProductBySlugOrId(productId);
    if (!product) return;

    this.activePreviewProduct = product;
    this.activePreviewTab = 0;

    const modalBackdrop = document.getElementById('preview-modal-backdrop');
    const modalContainer = document.getElementById('preview-modal-container');
    if (!modalBackdrop || !modalContainer) return;

    this.renderPreviewModalContent();
    modalBackdrop.classList.add('active');
    this.setScrollLock(true);
  }

  closeProductPreview() {
    const modalBackdrop = document.getElementById('preview-modal-backdrop');
    if (modalBackdrop) {
      modalBackdrop.classList.remove('active');
    }
    this.activePreviewProduct = null;
    this.setScrollLock(false);
  }

  setPreviewTab(tabIndex) {
    this.activePreviewTab = tabIndex;
    this.renderPreviewModalContent();
  }

  selectModalFormat(productId, opt) {
    this.selectProductSize(productId, opt, null);
    this.renderPreviewModalContent();
  }

  quickBuyFromModal(productId) {
    const product = findProductBySlugOrId(productId);
    if (!product) return;
    if (!isAvailable(product)) return this.preorder(product.id);

    const hasVariants = product.variants && product.variants.options && product.variants.options.length > 0;
    const selectedVariant = this.selectedSizes[product.id] || (hasVariants ? product.variants.options[0] : "Standard");
    let price = product.price;
    let origPrice = product.originalPrice;
    if (product.variants?.prices && product.variants.prices[selectedVariant]) {
      price = product.variants.prices[selectedVariant].price;
      origPrice = product.variants.prices[selectedVariant].originalPrice;
    }

    store.addToCart(product, selectedVariant, 1, price, origPrice, { quiet: true });
    this.closeProductPreview();
    this.openCart();
    setTimeout(() => {
      const emailInput = document.getElementById('bag-dispatch-email');
      if (emailInput && !emailInput.value) emailInput.focus();
    }, 250);
  }

  renderPreviewModalContent() {
    const modalContainer = document.getElementById('preview-modal-container');
    const product = this.activePreviewProduct;
    if (!modalContainer || !product) return;

    const hasVariants = product.variants && product.variants.options && product.variants.options.length > 0;
    const selectedVariant = this.selectedSizes[product.id] || (hasVariants ? product.variants.options[0] : "Standard");
    let price = product.price;
    let origPrice = product.originalPrice;
    if (product.variants?.prices && product.variants.prices[selectedVariant]) {
      price = product.variants.prices[selectedVariant].price;
      origPrice = product.variants.prices[selectedVariant].originalPrice;
    }

    const currentTab = this.activePreviewTab;

    let bodyContent = '';
    if (currentTab === 0) {
      // Samples & Spreads
      bodyContent = `
        <div class="tamyiz-modal-spreads-grid">
          <div class="tamyiz-modal-spread-item">
            <img src="${product.images[0]}" alt="${product.name} Plate 01" loading="lazy" />
            <div class="tamyiz-modal-spread-caption">Cover</div>
          </div>
          <div class="tamyiz-modal-spread-item">
            <img src="${product.images[1] || product.images[0]}" alt="${product.name} Spread 02" loading="lazy" />
            <div class="tamyiz-modal-spread-caption">Sample pages</div>
          </div>
        </div>

        ${product.sampleExcerpt ? `
          <div class="tamyiz-modal-excerpt-box">
            <div class="tamyiz-modal-excerpt-title">${product.sampleExcerpt.chapter} • ${product.sampleExcerpt.subtitle || 'Selected Excerpt'}</div>
            <p class="tamyiz-modal-excerpt-text">"${product.sampleExcerpt.text}"</p>
          </div>
        ` : `
          <div class="tamyiz-modal-excerpt-box">
            <div class="tamyiz-modal-excerpt-title">System Overview</div>
            <p class="tamyiz-modal-excerpt-text">"${product.description}"</p>
          </div>
        `}
      `;
    } else if (currentTab === 1) {
      // Chapters & Modules / TOC
      bodyContent = `
        <div style="margin-bottom: 1.25rem;">
          <h4 style="font-family: var(--font-display); font-size: 1.1rem; font-weight: 700; text-transform: uppercase; margin-bottom: 0.35rem;">
            Curriculum &amp; System Architecture
          </h4>
          <p style="font-size: 0.85rem; color: #666; margin-bottom: 1rem;">
            Every section engineered with rigorous intellectual depth and practical execution frameworks.
          </p>
        </div>

        <ul class="tamyiz-modal-toc-list">
          ${product.tableOfContents && product.tableOfContents.length > 0 ? product.tableOfContents.map((item, idx) => `
            <li class="tamyiz-modal-toc-item">
              <span class="tamyiz-modal-toc-num">0${idx + 1}</span>
              <span style="font-weight: 600; color: #111;">${item}</span>
            </li>
          `).join('') : `
            <li class="tamyiz-modal-toc-item">
              <span class="tamyiz-modal-toc-num">01</span>
              <span>Complete architectural files, formulas, and verified frameworks included.</span>
            </li>
          `}
        </ul>

        ${product.highlights && product.highlights.length > 0 ? `
          <div style="margin-top: 1.5rem; background: #F9F9F8; padding: 1.25rem; border: 1px solid var(--color-border); border-radius: 4px;">
            <div style="font-family: var(--font-sub); font-size: 0.72rem; font-weight: 800; color: var(--color-red-ink); text-transform: uppercase; margin-bottom: 0.5rem; letter-spacing: 0.08em;">
              Included Assets &amp; Deliverables
            </div>
            <ul style="list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 0.35rem; font-size: 0.82rem; color: #444;">
              ${product.highlights.map(h => `<li>✓ ${h}</li>`).join('')}
            </ul>
          </div>
        ` : ''}
      `;
    } else {
      // Technical Specifications
      bodyContent = `
        <div style="margin-bottom: 1.25rem;">
          <h4 style="font-family: var(--font-display); font-size: 1.1rem; font-weight: 700; text-transform: uppercase; margin-bottom: 0.35rem;">
            Technical Specifications &amp; License
          </h4>
          <p style="font-size: 0.85rem; color: #666; margin-bottom: 1rem;">
            Hardware, reader, and software compatibility metrics verified by the TAMYIZ atelier.
          </p>
        </div>

        <table class="tamyiz-modal-specs-table">
          <tbody>
            ${product.specifications ? product.specifications.map(s => `
              <tr>
                <td>${s.label}</td>
                <td><strong>${s.value}</strong></td>
              </tr>
            `).join('') : ''}
            <tr>
              <td>License Scope</td>
              <td><strong>Personal licence for one person</strong></td>
            </tr>
            <tr>
              <td>Guarantee</td>
              <td><strong>Refund within 7 days for a double charge, or a file we could not deliver or fix</strong></td>
            </tr>
          </tbody>
        </table>

        <div style="margin-top: 1.5rem; padding: 1rem 1.25rem; background: #F4F4F2; border-left: 3px solid var(--color-black); font-size: 0.82rem; color: #444; line-height: 1.55;">
          ${product.careInstructions || 'DRM-free PDF. The download button appears on screen right after payment.'}
        </div>
      `;
    }

    modalContainer.innerHTML = `
      <div class="tamyiz-modal-header">
        <div>
          <span class="tamyiz-modal-meta-tag">LOOK INSIDE</span>
          <h3 class="tamyiz-modal-title">${product.name}</h3>
        </div>
        <button class="tamyiz-modal-close-btn" data-action="close-preview-modal" aria-label="Close Preview Modal">✕</button>
      </div>

      <div class="tamyiz-modal-tabs">
        <button class="tamyiz-modal-tab-btn ${currentTab === 0 ? 'active' : ''}" data-action="set-preview-tab" data-arg="0">
          01 Samples &amp; Plates
        </button>
        <button class="tamyiz-modal-tab-btn ${currentTab === 1 ? 'active' : ''}" data-action="set-preview-tab" data-arg="1">
          02 Chapters &amp; Modules
        </button>
        <button class="tamyiz-modal-tab-btn ${currentTab === 2 ? 'active' : ''}" data-action="set-preview-tab" data-arg="2">
          03 Technical Specs
        </button>
      </div>

      <div class="tamyiz-modal-body">
        ${bodyContent}
      </div>

      <div class="tamyiz-modal-footer">
        <div class="tamyiz-modal-format-choice">
          ${hasVariants ? `
            <span style="font-size: 0.75rem; font-weight: 800; font-family: var(--font-sub); text-transform: uppercase; color: #555;">${product.variants.type || 'Format'}:</span>
            ${product.variants.options.map(opt => `
              <button class="tamyiz-size-pill-btn ${opt === selectedVariant ? 'active' : ''}" data-action="select-modal-format" data-id="${product.id}" data-variant="${opt}">
                ${opt}
              </button>
            `).join('')}
          ` : `
            <span style="font-size: 0.78rem; font-weight: 800; font-family: var(--font-sub); color: #555;">DRM-FREE DIGITAL EDITION</span>
          `}
        </div>

        <div class="tamyiz-modal-action-group">
          <div style="text-align: right;">
            <span style="font-size: 1.25rem; font-weight: 800; font-family: var(--font-display); color: #000;" id="modal-price-${product.id}">₹${price.toLocaleString('en-IN')}</span>
            ${origPrice ? `<span style="font-size: 0.88rem; color: #999; text-decoration: line-through; margin-left: 0.35rem;">₹${origPrice.toLocaleString('en-IN')}</span>` : ''}
          </div>
          <button class="tamyiz-btn-quick-add" id="modal-buy-btn-${product.id}" style="background: var(--color-red); font-size: 0.84rem; padding: 0.85rem 1.4rem; border: none; font-weight: 800; text-transform: uppercase; letter-spacing: 0.04em;" data-action="quick-buy-modal" data-id="${product.id}">
            ${buyLabel(product, price, 'modal')}
          </button>
        </div>
      </div>
    `;
  }

  // Mobile Menu Drawer
  toggleMobileMenu() {
    this.mobileMenuOpen = !this.mobileMenuOpen;
    const drawer = document.getElementById('mobile-drawer');
    const backdrop = document.getElementById('mobile-drawer-backdrop');
    if (drawer && backdrop) {
      drawer.classList.toggle('active', this.mobileMenuOpen);
      backdrop.classList.toggle('active', this.mobileMenuOpen);
      this.setScrollLock(this.mobileMenuOpen);
      setExpanded('toggle-mobile-menu', this.mobileMenuOpen);
    }
  }

  closeMobileMenu() {
    this.mobileMenuOpen = false;
    const drawer = document.getElementById('mobile-drawer');
    const backdrop = document.getElementById('mobile-drawer-backdrop');
    if (drawer && backdrop) {
      drawer.classList.remove('active');
      backdrop.classList.remove('active');
      this.setScrollLock(false);
      setExpanded('toggle-mobile-menu', false);
    }
  }

  // PDP Interactive Actions
  setPdpImage(index) {
    this.activePdpImageIndex = index;
    const product = findProductBySlugOrId(this.currentSlug);
    if (!product) return;

    const mainImg = document.getElementById('pdp-main-image');
    if (mainImg && product.images[index]) {
      mainImg.src = product.images[index];
    }

    const thumbs = document.querySelectorAll('.tamyiz-pdp-thumb-btn');
    thumbs.forEach((thumb, idx) => {
      thumb.classList.toggle('active', idx === index);
    });
  }

  toggleSampleViewer({ scrollBack = false } = {}) {
    const content = document.getElementById('pdp-sample-content');
    const btn = document.getElementById('sample-toggle-btn');
    const text = document.getElementById('sample-toggle-text');
    const icon = document.getElementById('sample-toggle-icon');
    if (content) {
      const isOpen = content.classList.contains('open');
      const nextOpen = !isOpen;
      content.classList.toggle('open', nextOpen);
      if (btn) btn.setAttribute('aria-expanded', String(nextOpen));
      if (text) text.textContent = nextOpen ? 'Close' : 'Read';
      if (icon) icon.textContent = nextOpen ? '↑' : '↓';
      if (nextOpen) {
        content.scrollIntoView({ behavior: this.getScrollBehavior(), block: 'nearest' });
      } else if (scrollBack && btn) {
        btn.scrollIntoView({ behavior: this.getScrollBehavior(), block: 'center' });
      }
    }
  }

  playProductVideo(productId) {
    const product = findProductBySlugOrId(productId);
    if (!product || !product.video) return;
    const videoData = {
      title: `${product.name} — Preview Video`,
      videoUrl: product.video.videoUrl,
      provider: product.video.provider,
      videoId: product.video.videoId,
      embedUrl: product.video.embedUrl,
      category: 'Book Preview',
      duration: product.video.duration || '',
      description: product.tagline || product.description,
      book: {
        id: product.id,
        name: product.name,
        slug: product.slug,
        price: product.price,
        coverThumb: product.thumb || (product.images && product.images[0]) || `/api/cover/${product.id}?s=sm`
      }
    };
    if (window.openTamyizVideoModal) {
      window.openTamyizVideoModal(videoData);
    }
  }

  openSampleModal(productId) {
    const product = findProductBySlugOrId(productId);
    if (!product) return;

    // Check if unlocked previously
    const isUnlocked = safeGet('tmz_sample_unlocked_' + product.id) === 'true';
    if (isUnlocked && product.sampleExcerpt) {
      this.renderSampleReader(product, product.sampleExcerpt);
      return;
    }

    const html = `
      <div class="tamyiz-sample-capture-card" style="padding: 1.5rem 1rem; max-width: 480px; margin: 0 auto; text-align: left;">
        <div style="margin-bottom: 1.25rem;">
          <span style="display: inline-block; font-family: var(--font-sub); font-size: 0.72rem; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase; color: var(--color-red-ink); margin-bottom: 0.35rem;">
            Free preview
          </span>
          <h3 style="font-family: var(--font-head); font-weight: 700; font-size: 1.35rem; line-height: 1.25; margin: 0 0 0.5rem; color: #0B0B0B;">
            Read Free Sample (Chapter 1)
          </h3>
          <p style="font-size: 0.88rem; color: #5E5E59; line-height: 1.5; margin: 0;">
            Enter your email to read Chapter 1 of <strong>${product.name}</strong> right away, free.
          </p>
        </div>

        <form id="tmz-sample-form" data-submit-action="sample-lead" data-id="${product.id}" style="display: flex; flex-direction: column; gap: 0.85rem;">
          <div>
            <label for="sample-lead-email" style="display: block; font-family: var(--font-head); font-size: 0.8rem; font-weight: 600; margin-bottom: 0.35rem; color: #0B0B0B;">
              Email Address *
            </label>
            <input
              type="email"
              id="sample-lead-email"
              class="tmz-focus-border"
              required
              placeholder="name@domain.com"
              style="width: 100%; box-sizing: border-box; padding: 0.75rem 0.9rem; font-size: 0.92rem; border: 1.5px solid rgba(11,11,11,0.2); border-radius: 8px; background: #FFF; outline: none; transition: border-color 0.2s;"
            />
          </div>

          <div>
            <label for="sample-lead-phone" style="display: block; font-family: var(--font-head); font-size: 0.8rem; font-weight: 600; margin-bottom: 0.35rem; color: #0B0B0B;">
              WhatsApp / Mobile <span style="font-weight: 400; color: #767670;">(Optional)</span>
            </label>
            <input
              type="tel"
              id="sample-lead-phone"
              class="tmz-focus-border"
              placeholder="+91 98765 43210"
              style="width: 100%; box-sizing: border-box; padding: 0.75rem 0.9rem; font-size: 0.92rem; border: 1.5px solid rgba(11,11,11,0.2); border-radius: 8px; background: #FFF; outline: none; transition: border-color 0.2s;"
            />
          </div>

          <div id="sample-form-error" style="display: none; padding: 0.6rem 0.8rem; font-size: 0.8rem; background: #FEE; color: #C00; border-radius: 6px;"></div>

          <button
            type="submit"
            id="sample-submit-btn"
            class="tmz-hover-dark"
            style="width: 100%; padding: 0.85rem 1.25rem; font-family: var(--font-head); font-weight: 700; font-size: 0.9rem; letter-spacing: 0.04em; text-transform: uppercase; background: #0B0B0B; color: #FFF; border: none; border-radius: 8px; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 0.5rem; transition: background 0.2s;"
          >
            <span>Unlock &amp; Read Chapter 1</span>
            <span>→</span>
          </button>

          <div style="display: flex; justify-content: space-between; gap: 0.45rem 0.75rem; flex-wrap: wrap; font-size: 0.74rem; color: #6B6B6B; margin-top: 0.25rem;">
            <span>✓ Instant access</span>
            <span>✓ No spam guarantee</span>
            <span>✓ DRM-free PDF ready</span>
          </div>
        </form>
      </div>
    `;

    this.openModalContent(html);
    setTimeout(() => {
      document.getElementById('sample-lead-email')?.focus();
    }, 100);
  }

  async submitSampleLead(event, productId) {
    if (event) event.preventDefault();
    const product = findProductBySlugOrId(productId);
    if (!product) return;

    const emailInput = document.getElementById('sample-lead-email');
    const phoneInput = document.getElementById('sample-lead-phone');
    const btn = document.getElementById('sample-submit-btn');
    const errBox = document.getElementById('sample-form-error');

    const email = emailInput ? emailInput.value.trim() : '';
    const phone = phoneInput ? phoneInput.value.trim() : '';

    if (!email) {
      if (errBox) {
        errBox.textContent = 'Please enter your email address.';
        errBox.style.display = 'block';
      }
      return;
    }

    if (btn) {
      btn.disabled = true;
      btn.innerHTML = `<span>Unlocking Chapter 1…</span>`;
    }

    try {
      const res = await fetch('/api/sample', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId: product.id, email, phone })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not unlock sample. Please try again.');
      }

      safeSet('tmz_sample_unlocked_' + product.id, 'true');
      safeSet('tmz_user_email', email);

      store.showToast('Chapter 1 unlocked! Enjoy reading.', 'success');
      this.renderSampleReader(product, data.sample);
    } catch (err) {
      if (errBox) {
        errBox.textContent = err.message;
        errBox.style.display = 'block';
      }
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = `<span>Unlock &amp; Read Chapter 1 →</span>`;
      }
    }
  }

  renderSampleReader(product, sample) {
    const chapterLabel = sample?.chapter || (product.sampleExcerpt && product.sampleExcerpt.chapter) || 'Chapter 01';
    const subtitle = sample?.subtitle || (product.sampleExcerpt && product.sampleExcerpt.subtitle) || 'Foundations & Principles';
    const text = sample?.text || (product.sampleExcerpt && product.sampleExcerpt.text) || product.description;
    const toc = sample?.tableOfContents || product.tableOfContents || [];

    const html = `
      <div class="tamyiz-reader-modal">
        <!-- Reader Header -->
        <div style="border-bottom: 1.5px solid rgba(11,11,11,0.1); padding-bottom: 1rem; margin-bottom: 1.5rem; display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem;">
          <div>
            <div style="display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.35rem;">
              <span style="font-family: var(--font-sub); font-size: 0.7rem; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase; background: #0B0B0B; color: #FFF; padding: 2px 8px; border-radius: 4px;">
                Free sample
              </span>
              <span style="font-family: var(--font-sub); font-size: 0.72rem; color: #5E5E59; text-transform: uppercase; letter-spacing: 0.05em;">
                ${chapterLabel}
              </span>
            </div>
            <h3 style="font-family: var(--font-head); font-weight: 700; font-size: 1.35rem; line-height: 1.25; margin: 0 0 0.25rem; color: #0B0B0B;">
              ${product.name}
            </h3>
            <p style="font-size: 0.85rem; color: #5E5E59; margin: 0;">
              ${subtitle}
            </p>
          </div>
          <button
            type="button"
            class="tmz-icon-btn-44 tamyiz-reader-close-btn"
            data-action="close-modal"
            aria-label="Close reader"
          >
            ✕
          </button>
        </div>

        <!-- Book Reading Paper Body -->
        <div class="tamyiz-reader-paper">
          <div style="font-family: var(--font-mono, monospace); font-size: 0.72rem; color: var(--color-red-ink, #c00); text-transform: uppercase; letter-spacing: 0.12em; font-weight: 700; margin-bottom: 0.75rem;">
            § 01 / Selected Excerpt
          </div>
          <h4 style="font-family: var(--font-head); font-weight: 700; font-size: 1.15rem; margin: 0 0 1.25rem; color: #0B0B0B;">
            ${subtitle}
          </h4>
          <div class="tamyiz-excerpt-dropcap" style="font-family: var(--font-serif, 'Georgia', serif); font-size: 1.05rem; line-height: 1.85; color: #1D1D1D; white-space: pre-line;">
            ${text}
          </div>
          <div style="margin-top: 1.75rem; padding: 1rem 1.25rem; border-left: 3px solid #0B0B0B; background: #F1F1EE; font-family: var(--font-serif, 'Georgia', serif); font-style: italic; font-size: 0.95rem; color: #333;">
            "Distinction is not loud; it is undeniable weight and proportion."
          </div>
        </div>

        ${toc && toc.length > 0 ? `
          <div style="border: 1px solid rgba(11,11,11,0.08); border-radius: 10px; padding: 1.25rem 1.5rem; margin-bottom: 1.5rem; background: #FFF;">
            <div style="font-family: var(--font-head); font-weight: 700; font-size: 0.88rem; text-transform: uppercase; letter-spacing: 0.06em; margin-bottom: 0.75rem; color: #0B0B0B;">
              Full Table of Contents &amp; Modules
            </div>
            <ul style="list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 0.5rem; font-size: 0.85rem; color: #444;">
              ${toc.map((item, idx) => `
                <li style="display: flex; gap: 0.75rem; align-items: baseline;">
                  <span style="font-family: var(--font-mono, monospace); font-size: 0.75rem; color: #888; font-weight: 600;">0${idx + 1}</span>
                  <span style="color: #111; font-weight: 500;">${item}</span>
                </li>
              `).join('')}
            </ul>
          </div>
        ` : ''}

        <!-- Sticky Bottom Conversion Bar -->
        <div class="tamyiz-reader-sticky-cta">
          <div>
            <div style="font-family: var(--font-head); font-weight: 700; font-size: 1.05rem; margin-bottom: 0.2rem;">
              Unlock Full ${product.pages ? `${product.pages}-Page ` : ''}E-Book
            </div>
            <div style="font-size: 0.8rem; color: rgba(255,255,255,0.7);">
              Instant DRM-free PDF download • ₹${product.price.toLocaleString('en-IN')}
            </div>
          </div>
          <button
            class="tmz-hover-fade"
            data-action="sample-buy-full"
            data-id="${product.id}"
            style="background: #FFFFFF; color: #0B0B0B; font-family: var(--font-head); font-weight: 700; font-size: 0.88rem; padding: 0.75rem 1.4rem; border: none; border-radius: 8px; cursor: pointer; white-space: nowrap; transition: opacity 0.2s;"
          >
            Buy Full Edition →
          </button>
        </div>
      </div>
    `;

    this.openModalContent(html);
  }

  async submitDownloadRecovery(e) {
    if (e) e.preventDefault();
    const email = document.getElementById('recovery-input-email')?.value.trim();
    const phone = document.getElementById('recovery-input-phone')?.value.trim();
    const msgBox = document.getElementById('recovery-msg-box');
    const resultsContainer = document.getElementById('recovery-results-container');
    const btn = document.getElementById('recovery-submit-btn');

    if (!email && !phone) {
      if (msgBox) {
        msgBox.style.display = 'block';
        msgBox.style.background = '#FEE';
        msgBox.style.color = '#B3261E';
        msgBox.textContent = 'Please provide either your purchase email or mobile number.';
      }
      return;
    }

    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<span>Sending…</span>';
    }
    if (msgBox) msgBox.style.display = 'none';

    try {
      const res = await fetch('/api/recover-downloads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, phone })
      });
      const data = await res.json();

      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'No active purchases found.');
      }

      // Links are only ever emailed (never shown here), so knowing someone's email is not enough to get their books.
      if (resultsContainer) {
        resultsContainer.style.display = 'block';
        resultsContainer.innerHTML = `
          <div role="status" style="background: #E3F3E7; border: 1.5px solid rgba(30,123,46,0.25); border-radius: 16px; padding: 1.5rem 1.5rem; margin-bottom: 2rem; color: #14532D; font-size: 0.95rem; line-height: 1.55;">
            <strong style="display: block; margin-bottom: 0.35rem;">Check your email</strong>
            ${escapeText(data.message || 'If this matches a purchase, we have emailed your download links.')}
          </div>
        `;
        resultsContainer.scrollIntoView({ behavior: this.getScrollBehavior() });
      }
    } catch (err) {
      if (msgBox) {
        msgBox.style.display = 'block';
        msgBox.style.background = '#FEE';
        msgBox.style.color = '#B3261E';
        msgBox.textContent = err.message;
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = '<span>Email me my download links →</span>';
      }
    }
  }

  async loadProductReviews(productId) {
    const prod = findProductBySlugOrId(productId);
    const resolvedId = prod ? prod.id : productId;
    const listEl = document.getElementById(`pdp-reviews-list-${resolvedId}`);
    const countEl = document.getElementById(`pdp-reviews-count-${resolvedId}`);
    const avgEl = document.getElementById(`pdp-rating-avg-${resolvedId}`);
    if (!listEl) return;

    try {
      const res = await fetch(`/api/reviews?product=${encodeURIComponent(resolvedId)}`);
      const data = await res.json();
      const reviews = (data.ok && Array.isArray(data.reviews)) ? data.reviews : [];

      if (countEl) countEl.textContent = reviews.length ? `${reviews.length} reader review${reviews.length === 1 ? '' : 's'}` : 'No reviews yet';
      // Real average only; nothing is shown until there is at least one approved review.
      if (avgEl) avgEl.innerHTML = reviews.length && data.averageRating ? `<span style="color: #B45309; letter-spacing: 2px;" aria-hidden="true">${'★'.repeat(Math.round(data.averageRating))}${'☆'.repeat(5 - Math.round(data.averageRating))}</span><span>${escapeText(data.averageRating)} / 5</span>` : '';

      if (reviews.length === 0) {
        listEl.innerHTML = `
          <div style="background: #FAF9F6; border: 1px dashed rgba(11,11,11,0.15); border-radius: 8px; padding: 1rem; text-align: center;">
            <p style="font-size: 0.84rem; color: #666; margin: 0 0 0.4rem;">Have you read this e-book?</p>
            <button data-action="open-review-modal" data-id="${escapeText(resolvedId)}" style="background: none; border: none; font-size: 0.8rem; font-weight: 700; color: #0B0B0B; text-decoration: underline; cursor: pointer;">
              Be the first reader to share your review →
            </button>
          </div>
        `;
        return;
      }

      listEl.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 0.85rem;">
          ${reviews.map(r => `
            <div style="background: #FAF9F6; border: 1px solid rgba(11,11,11,0.08); border-radius: 8px; padding: 1rem; display: flex; flex-direction: column; gap: 0.35rem;">
              <div style="display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
                <div style="display: flex; align-items: center; gap: 0.4rem;">
                  <span style="color: #F5A623; font-size: 0.9rem;">${'★'.repeat(Math.max(1, Math.min(5, Number(r.rating) || 1)))}</span>
                  <strong style="font-size: 0.88rem; color: #0B0B0B;">${escapeText(r.name)}</strong>
                  ${r.verifiedBuyer ? '<span style="font-size: 0.68rem; font-weight: 700; background: #E8F5E9; color: #2E7D32; padding: 1px 5px; border-radius: 4px; text-transform: uppercase;">✓ Verified Reader</span>' : ''}
                </div>
                <span style="font-size: 0.72rem; color: #888;">${r.createdAt ? new Date(r.createdAt).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) : ''}</span>
              </div>
              <p style="font-size: 0.86rem; line-height: 1.5; color: #333; margin: 0; font-family: var(--font-serif, serif); font-style: italic;">
                "${escapeText(r.comment)}"
              </p>
            </div>
          `).join('')}
        </div>
      `;
    } catch {
      listEl.innerHTML = `<p style="font-size: 0.8rem; color: #888;">Could not load reviews.</p>`;
    }
  }

  openReviewModal(productId) {
    const product = findProductBySlugOrId(productId);
    if (!product) return;

    const html = `
      <div style="padding: 1.5rem 1rem; max-width: 480px; margin: 0 auto; text-align: left;">
        <span style="font-family: var(--font-sub); font-size: 0.72rem; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase; color: var(--color-red-ink); display: block; margin-bottom: 0.3rem;">
          Reader Feedback
        </span>
        <h3 style="font-family: var(--font-head); font-weight: 700; font-size: 1.35rem; line-height: 1.25; margin: 0 0 0.4rem; color: #0B0B0B;">
          Review: ${product.name}
        </h3>
        <p style="font-size: 0.85rem; color: #5E5E59; line-height: 1.5; margin: 0 0 1.25rem;">
          Share your candid takeaways with other prospective readers. Verified purchases receive a priority badge.
        </p>

        <form data-submit-action="product-review" data-id="${product.id}" style="display: flex; flex-direction: column; gap: 0.85rem;">
          <div>
            <label style="display: block; font-size: 0.8rem; font-weight: 600; margin-bottom: 0.3rem;">Your Rating *</label>
            <select id="rev-input-rating" style="width: 100%; padding: 0.65rem 0.8rem; font-size: 0.9rem; border: 1.5px solid rgba(11,11,11,0.2); border-radius: 6px; background: #FFF;">
              <option value="5">★★★★★ (5/5 Exceptional clarity &amp; craft)</option>
              <option value="4">★★★★☆ (4/5 Very good insights)</option>
              <option value="3">★★★☆☆ (3/5 Average)</option>
              <option value="2">★★☆☆☆ (2/5 Needs more depth)</option>
              <option value="1">★☆☆☆☆ (1/5 Not what I expected)</option>
            </select>
          </div>

          <div class="tamyiz-modal-form-grid-2">
            <div>
              <label for="rev-input-name" style="display: block; font-size: 0.8rem; font-weight: 600; margin-bottom: 0.3rem;">Your Name *</label>
              <input type="text" id="rev-input-name" required placeholder="Sahil N." style="width: 100%; box-sizing: border-box; padding: 0.65rem 0.8rem; font-size: 1rem; border: 1.5px solid rgba(11,11,11,0.2); border-radius: 6px;" />
            </div>
            <div>
              <label for="rev-input-email" style="display: block; font-size: 0.8rem; font-weight: 600; margin-bottom: 0.3rem;">Purchase Email *</label>
              <input type="email" id="rev-input-email" required placeholder="name@domain.com" style="width: 100%; box-sizing: border-box; padding: 0.65rem 0.8rem; font-size: 1rem; border: 1.5px solid rgba(11,11,11,0.2); border-radius: 6px;" />
            </div>
          </div>

          <div>
            <label for="rev-input-comment" style="display: block; font-size: 0.8rem; font-weight: 600; margin-bottom: 0.3rem;">Your Feedback &amp; Takeaways *</label>
            <textarea id="rev-input-comment" required rows="4" placeholder="What resonated with you? How did this book influence your practice?" style="width: 100%; box-sizing: border-box; padding: 0.65rem 0.8rem; font-size: 0.88rem; border: 1.5px solid rgba(11,11,11,0.2); border-radius: 6px; resize: vertical;"></textarea>
          </div>

          <div id="rev-msg-error" style="display: none; padding: 0.6rem; border-radius: 6px; background: #FEE; color: #C00; font-size: 0.8rem;"></div>

          <button
            type="submit"
            id="rev-submit-btn"
            class="tmz-hover-dark"
            style="width: 100%; padding: 0.85rem; background: #0B0B0B; color: #FFF; font-family: var(--font-head); font-weight: 700; font-size: 0.88rem; text-transform: uppercase; letter-spacing: 0.05em; border: none; border-radius: 6px; cursor: pointer; transition: background 0.2s;"
          >
            Submit Review →
          </button>
        </form>
      </div>
    `;

    this.openModalContent(html);
  }

  async submitProductReview(e, productId) {
    if (e) e.preventDefault();
    const rating = document.getElementById('rev-input-rating')?.value;
    const name = document.getElementById('rev-input-name')?.value.trim();
    const email = document.getElementById('rev-input-email')?.value.trim();
    const comment = document.getElementById('rev-input-comment')?.value.trim();
    const errBox = document.getElementById('rev-msg-error');
    const btn = document.getElementById('rev-submit-btn');

    if (!name || !email || !comment) {
      if (errBox) {
        errBox.textContent = 'Please fill out all required fields.';
        errBox.style.display = 'block';
      }
      return;
    }

    if (btn) {
      btn.disabled = true;
      btn.innerHTML = 'Submitting…';
    }

    try {
      const res = await fetch('/api/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId, name, email, rating, comment })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to submit review');

      this.closeModal();
      store.showToast('Thank you! Your review has been submitted for moderation.', 'success');
    } catch (err) {
      if (errBox) {
        errBox.textContent = err.message;
        errBox.style.display = 'block';
      }
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = 'Submit Review →';
      }
    }
  }

  toggleAccordion(id) {
    const item = document.getElementById(id);
    if (item) {
      item.classList.toggle('open');
      const icon = item.querySelector('.tamyiz-pdp-acc-icon');
      if (icon) {
        icon.textContent = item.classList.contains('open') ? '−' : '+';
      }
    }
  }

  toggleFaq(id) {
    const item = document.getElementById(id);
    if (item) {
      item.classList.toggle('open');
      const icon = item.querySelector('.tamyiz-faq-icon');
      if (icon) {
        icon.textContent = item.classList.contains('open') ? '−' : '+';
      }
    }
  }

  // Dedicated Checkout Actions
  async submitCheckout() {
    if (store.cart.length === 0) {
      store.showToast('Your bag is empty. Pick an e-book first.', 'error');
      this.navigateTo('/editions');
      return;
    }

    const nameInput = document.getElementById('chk-name');
    const emailInput = document.getElementById('chk-email');
    const phoneInput = document.getElementById('chk-phone');

    const name = nameInput?.value?.trim() || '';
    const email = emailInput?.value?.trim() || '';
    const phone = phoneInput?.value?.trim() || '';

    if (!name) {
      store.showToast('Please enter your full name for order issuance.', 'error');
      nameInput?.focus();
      return;
    }
    if (!email || !email.includes('@') || !email.includes('.')) {
      store.showToast('Please enter a valid email address.', 'error');
      emailInput?.focus();
      return;
    }
    const cleanDigits = phone.replace(/\D/g, '');
    if (!phone || cleanDigits.length < 8) {
      store.showToast('Please enter a valid WhatsApp number for instant delivery archiving.', 'error');
      phoneInput?.focus();
      return;
    }

    // Remember the details for next time. Some browsers block storage (private mode, blocked site data):
    // that must never stop the payment, so failures are ignored.
    try {
      localStorage.setItem('tamyiz_buyer_name', name);
      localStorage.setItem('tamyiz_buyer_email', email);
      localStorage.setItem('tamyiz_buyer_phone', phone);
    } catch (_) { }

    const submitBtn = document.querySelector('.tamyiz-btn-submit-order');
    const submitLabel = document.getElementById('checkout-submit-label');
    if (submitBtn) submitBtn.disabled = true;
    if (submitLabel) submitLabel.textContent = 'CREATING SECURE ORDER...';

    try {
      const response = await fetch('/api/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: store.cart,
          email,
          phone,
          couponCode: (store.coupon ? store.coupon.code : null)
        })
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || `Server responded with ${response.status}`);
      }

      const data = await response.json();

      if (await this.stopIfPriceChanged(data)) {
        if (submitBtn) submitBtn.disabled = false;
        if (submitLabel) submitLabel.textContent = 'Pay & download →';
        return;
      }

      if (data.mode === 'razorpay') {
        this.launchRazorpayCheckout(data, email, phone);
      } else if (data.mode === 'atelier_sandbox') {
        this.openSandboxModal(data, email, phone);
      } else {
        throw new Error('Unsupported checkout protocol response.');
      }
    } catch (err) {
      console.error('TAMYIZ Dedicated Checkout Error:', err);
      store.showToast(err.message || 'Payment initiation failed. Please check your network and try again.', 'error');
      if (submitBtn) submitBtn.disabled = false;
      if (submitLabel) submitLabel.textContent = 'Pay & download →';
    }
  }

  async applyCouponFromCheckout() {
    const input = document.getElementById('checkout-coupon-input');
    const feedback = document.getElementById('checkout-coupon-feedback');
    if (!input) return;

    const val = (input.value || '').trim();
    if (!val) {
      if (feedback) {
        feedback.textContent = 'Please enter a coupon code.';
        feedback.style.color = 'var(--color-red)';
        feedback.style.display = 'block';
      }
      input.classList.remove('shake-anim');
      void input.offsetWidth;
      input.classList.add('shake-anim');
      store.showToast('Please enter a coupon code.', 'error');
      return;
    }

    const success = await store.applyCoupon(val);
    if (success) {
      this.renderCurrentPage();
    } else {
      if (feedback) {
        feedback.textContent = `✕ The code "${val.toUpperCase()}" isn't valid. Check it and try again.`;
        feedback.style.color = 'var(--color-red)';
        feedback.style.display = 'block';
      }
      input.classList.remove('shake-anim');
      void input.offsetWidth;
      input.classList.add('shake-anim');
    }
  }

  removeCouponFromCheckout() {
    store.removeCoupon();
    this.renderCurrentPage();
  }

  downloadInvoice(orderId) {
    const order = this.confirmedOrder || (store.orders && store.orders.find(o => o.orderId === orderId));
    if (!order || !order.items || !order.items.length) {
      store.showToast("Couldn't find this order on this device. WhatsApp us your order number and we'll send a receipt.", 'error');
      return;
    }

    const invoiceNumber = order.orderId;
    const invoiceDate = order.date || new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

    const itemsHtml = order.items.map((item) => `
      <tr>
        <td style="padding: 12px 10px; border-bottom: 1px solid #E5E5E5;">
          <strong style="font-size: 13px;">${item.name}</strong>
          <div style="font-size: 11px; color: #666; margin-top: 3px;">Personal licence for one person</div>
        </td>
        <td style="padding: 12px 10px; border-bottom: 1px solid #E5E5E5;">${item.variant || 'PDF'}</td>
        <td style="padding: 12px 10px; border-bottom: 1px solid #E5E5E5; text-align: center;">1</td>
        <td style="padding: 12px 10px; border-bottom: 1px solid #E5E5E5; text-align: right;">₹${item.price.toLocaleString('en-IN')}</td>
        <td style="padding: 12px 10px; border-bottom: 1px solid #E5E5E5; text-align: right; font-weight: bold;">₹${item.price.toLocaleString('en-IN')}</td>
      </tr>
    `).join('');

    const invoiceDoc = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>TAMYIZ receipt · ${invoiceNumber}</title>
  <style>
    @page { size: A4; margin: 15mm; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #111; margin: 0; padding: 25px; background: #FFF; line-height: 1.5; font-size: 13px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; padding-bottom: 20px; border-bottom: 2px solid #000; }
    .brand h1 { font-size: 28px; font-weight: 900; letter-spacing: 2px; margin: 0; text-transform: uppercase; }
    .brand-sub { font-size: 11px; color: #444; text-transform: uppercase; letter-spacing: 1px; font-weight: 700; margin-top: 4px; }
    .meta { text-align: right; font-size: 12px; }
    .badge { display: inline-block; background: #000; color: #FFF; font-size: 10px; font-weight: 800; padding: 4px 8px; letter-spacing: 1px; text-transform: uppercase; margin-bottom: 8px; }
    .parties { display: flex; justify-content: space-between; margin: 24px 0; font-size: 12px; }
    .party-title { font-size: 10px; font-weight: 800; color: #000; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 5px; }
    table { width: 100%; border-collapse: collapse; margin: 20px 0; font-size: 12px; }
    th { background: #F4F4F4; padding: 10px; text-align: left; font-size: 10px; font-weight: 800; letter-spacing: 1px; text-transform: uppercase; border-top: 1px solid #000; border-bottom: 1px solid #000; }
    .totals { width: 300px; margin-left: auto; margin-top: 20px; }
    .totals-row { display: flex; justify-content: space-between; padding: 4px 0; font-size: 12px; }
    .totals-total { display: flex; justify-content: space-between; padding: 8px 0; font-size: 15px; font-weight: 800; border-top: 2px solid #000; margin-top: 6px; }
    .footer { margin-top: 40px; padding-top: 15px; border-top: 1px solid #DDD; font-size: 11px; color: #666; display: flex; justify-content: space-between; }
    .toolbar { display: flex; gap: 10px; justify-content: center; margin: 0 0 24px; }
    .toolbar button { font: 600 15px/1 -apple-system, "Segoe UI", Roboto, Arial, sans-serif; padding: 14px 22px; border-radius: 999px; border: 1px solid #000; background: #000; color: #FFF; cursor: pointer; min-height: 44px; }
    .toolbar button.ghost { background: #FFF; color: #000; }
    .hint { text-align: center; font-size: 12px; color: #666; margin: -14px 0 22px; }
    @media (max-width: 600px) { body { padding: 16px; } .header, .parties { flex-direction: column; gap: 14px; } .meta, .parties > div:last-child { text-align: left !important; } .totals { width: 100%; } th:nth-child(2), td:nth-child(2) { display: none; } }
    @media print { .no-print { display: none !important; } body { padding: 0; } }
  </style>
</head>
<body>
  <div class="toolbar no-print">
    <button type="button" id="tmz-rcpt-print">Save as PDF / Print</button>
    <button type="button" class="ghost" id="tmz-rcpt-close">Close</button>
  </div>
  <p class="hint no-print">To save it: tap "Save as PDF / Print", then choose "Save as PDF".</p>
  <div class="header">
    <div class="brand">
      <h1>TAMYIZ™</h1>
      <div class="brand-sub">Practical e-books by Sahil &amp; Basit</div>
      <div style="font-size: 11px; color: #666; margin-top: 6px;">
        Sopore, Jammu &amp; Kashmir 193201, India<br/>
        Phone / WhatsApp: ${siteConfig.phone} • Email: ${siteConfig.email}
      </div>
    </div>
    <div class="meta">
      <div class="badge">PAYMENT RECEIPT</div>
      <div><strong>ORDER:</strong> ${invoiceNumber}</div>
      ${order.paymentId ? `<div><strong>PAYMENT ID:</strong> ${order.paymentId}</div>` : ''}
      <div><strong>DATE:</strong> ${invoiceDate}</div>
      <div><strong>STATUS:</strong> <span style="color: #1E7B2E; font-weight: 800;">PAID (CONFIRMED)</span></div>
    </div>
  </div>

  <div class="parties">
    <div>
      <div class="party-title">PAID BY</div>
      <div>Email: ${escapeText(order.shippingAddress?.email || '—')}</div>
      ${order.shippingAddress?.phone ? `<div>WhatsApp: ${escapeText(order.shippingAddress.phone)}</div>` : ''}
    </div>
    <div style="text-align: right;">
      <div class="party-title">DELIVERY</div>
      <div style="font-size: 13px; font-weight: 700;">Instant PDF download</div>
      <div>Personal licence for one person</div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th style="width: 45%;">E-BOOK</th>
        <th style="width: 25%;">FORMAT</th>
        <th style="text-align: center; width: 8%;">QTY</th>
        <th style="text-align: right; width: 11%;">PRICE</th>
        <th style="text-align: right; width: 11%;">AMOUNT</th>
      </tr>
    </thead>
    <tbody>
      ${itemsHtml}
    </tbody>
  </table>

  <div class="totals">
    <div class="totals-row">
      <span style="color: #666;">Subtotal:</span>
      <span>₹${order.subtotal.toLocaleString('en-IN')}</span>
    </div>
    ${order.discount ? `
      <div class="totals-row" style="color: #000; font-weight: 700;">
        <span>Discount:</span>
        <span>−₹${order.discount.toLocaleString('en-IN')}</span>
      </div>
    ` : ''}
    <div class="totals-row">
      <span style="color: #666;">Digital Delivery:</span>
      <span style="color: #1E7B2E; font-weight: 700;">₹0 (Free)</span>
    </div>
    <div class="totals-total">
      <span>Total Paid:</span>
      <span style="color: #000;">₹${order.total.toLocaleString('en-IN')}</span>
    </div>
  </div>

  <div class="footer">
    <div>
      <strong>TAMYIZ™ • Sopore, Jammu &amp; Kashmir 193201, India</strong><br/>
      Personal licence for one person. DRM-free PDF.
    </div>
    <div style="text-align: right;">
      Questions? ${siteConfig.email} • ${siteConfig.phone}
    </div>
  </div>
</body>
</html>`;

    // Open the receipt as its own page (works on phones; a downloaded .html file often won't open there).
    let win = null;
    try { win = window.open('', '_blank'); } catch { win = null; }
    if (win && win.document) {
      win.document.open();
      win.document.write(invoiceDoc);
      win.document.close();
      win.document.getElementById('tmz-rcpt-print')?.addEventListener('click', () => win.print());
      win.document.getElementById('tmz-rcpt-close')?.addEventListener('click', () => win.close());
      return;
    }
    // Pop-up blocked: fall back to saving the receipt as a file.
    const blob = new Blob([invoiceDoc], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `TAMYIZ-Receipt-${order.orderId}.html`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    store.showToast('Receipt saved to your downloads.', 'success');
  }

  updateSummaryQty(cartItemId, delta) {
    store.updateQuantity(cartItemId, delta);
    this.renderCurrentPage();
  }

  removeSummaryItem(cartItemId) {
    store.removeFromCart(cartItemId);
    this.renderCurrentPage();
  }

  triggerDownloadSim(productName) {
    store.showToast(`Downloading files for "${productName}"...`, 'success');
    // Simulated instant file delivery trigger
    const link = document.createElement('a');
    link.href = '/assets/images/tamyiz-logo-256.png';
    link.download = `${productName.toLowerCase().replace(/[^a-z0-9]/g, '-')}-tamyiz-edition.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  resetOrderAndReturnHome() {
    this.confirmedOrder = null;
    this.navigateTo('/editions');
  }

  /** "Try again" on the shop's error state: reload the e-books and redraw the page and header. */
  async retryProducts() {
    const ready = loadProducts();
    this.renderCurrentPage(); // placeholders while it tries again
    await ready;
    if (!loadState.failed) { store.pruneUnavailable(); store.revalidateCoupon(); }
    this.renderShell();
    this.handleLocationChange(false);
  }

  // Contact form handler in Atelier
  handleContactSubmit() {
    const nameInput = document.getElementById('contact-name');
    const emailInput = document.getElementById('contact-email');
    const messageInput = document.getElementById('contact-message');
    const submitBtn = document.getElementById('contact-submit-btn');

    const name = nameInput?.value?.trim() || '';
    const email = emailInput?.value?.trim() || '';
    const message = messageInput?.value?.trim() || '';

    if (!name) {
      store.showToast('Please provide your name.', 'error');
      nameInput?.focus();
      return;
    }
    if (!email || !email.includes('@') || !email.includes('.')) {
      store.showToast('Please provide a valid email address.', 'error');
      emailInput?.focus();
      return;
    }
    if (!message) {
      store.showToast('Please enter your message.', 'error');
      messageInput?.focus();
      return;
    }

    // The site has no mail server: the message opens in WhatsApp, ready to send to the founders.
    const subject = document.getElementById('contact-subject')?.value || '';
    const text = `Hello TAMYIZ,\n\n${message}\n\n— ${name} (${email})${subject ? `\nTopic: ${subject}` : ''}`;
    window.open(`https://wa.me/${siteConfig.whatsappNumber}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
    store.showToast('Your message is ready in WhatsApp. Press send there and we will reply.', 'success');
  }

  // ==========================================
  // Navigation & Smooth Scroll Helpers
  // ==========================================
  handleInstantCheckoutNav() {
    this.closeMobileMenu();
    this.openCart();
    if (store.cart.length === 0) {
      store.showToast('Your bag is empty. Pick an e-book first.', 'info');
      setTimeout(() => {
        this.scrollToEditions();
      }, 400);
    } else {
      setTimeout(() => {
        const emailInput = document.getElementById('bag-dispatch-email');
        if (emailInput) emailInput.focus();
      }, 250);
    }
  }

  scrollToEditions() {
    this.closeMobileMenu();
    if (this.currentPage !== 'home') {
      this.navigateTo('/#editions');
    } else {
      const el = document.getElementById('editions');
      if (el) {
        el.scrollIntoView({ behavior: this.getScrollBehavior() });
      }
    }
  }

  scrollToFormatGuide() {
    this.closeMobileMenu();
    if (this.currentPage !== 'philosophy') {
      this.navigateTo('/philosophy#formats');
    } else {
      const el = document.getElementById('formats');
      if (el) {
        el.scrollIntoView({ behavior: this.getScrollBehavior() });
      }
    }
  }

  // ==========================================
  // Buyer Dispatch Form Validation
  // ==========================================
  validateDispatchField(field) {
    if (field === 'email') {
      const emailInput = document.getElementById('bag-dispatch-email');
      const errorDiv = document.getElementById('bag-email-error');
      if (!emailInput) return true;
      const val = emailInput.value.trim();
      const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val);
      if (errorDiv) errorDiv.style.display = (val && !valid) ? 'block' : 'none';
      emailInput.classList.toggle('has-error', Boolean(val && !valid));
      if (valid) this.debounceTrackAbandoned(val);
      return valid;
    }
    if (field === 'phone') {
      const phoneInput = document.getElementById('bag-dispatch-phone');
      const errorDiv = document.getElementById('bag-phone-error');
      if (!phoneInput) return true;
      const val = phoneInput.value.trim();
      const digits = val.replace(/\D/g, '');
      const valid = digits.length >= 10;
      if (errorDiv) errorDiv.style.display = (val && !valid) ? 'block' : 'none';
      phoneInput.classList.toggle('has-error', Boolean(val && !valid));
      if (valid) this.debounceTrackAbandoned();
      return valid;
    }
    return true;
  }

  debounceTrackAbandoned(emailOverride = null) {
    clearTimeout(this._abandonedTimer);
    this._abandonedTimer = setTimeout(() => {
      this.trackAbandonedCart(emailOverride);
    }, 1200);
  }

  async trackAbandonedCart(emailOverride = null) {
    if (!store.cart || store.cart.length === 0) return;
    const email = emailOverride || document.getElementById('bag-dispatch-email')?.value.trim() || document.getElementById('chk-email')?.value.trim() || safeGet('tamyiz_buyer_email');
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return;
    const phone = document.getElementById('bag-dispatch-phone')?.value.trim() || document.getElementById('chk-phone')?.value.trim() || safeGet('tamyiz_buyer_phone') || '';

    try {
      await fetch('/api/abandoned-cart', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({
          email,
          phone,
          items: store.cart,
          subtotal: store.getSubtotal(),
          total: store.getTotal(),
          coupon: store.coupon ? store.coupon.code : null,
        }),
      });
    } catch { }
  }

  checkResumeCart() {
    if (this._resumeChecked) return;
    this._resumeChecked = true;
    try {
      const params = new URLSearchParams(window.location.search);
      const resume = params.get('resume') || params.get('cart');
      const coupon = params.get('coupon');
      if (resume) {
        const ids = resume.split(',');
        let count = 0;
        for (const id of ids) {
          const p = findProductBySlugOrId(id.trim());
          if (p && isAvailable(p)) {
            store.addToCart(p, null, 1, p.price, p.originalPrice, { quiet: true });
            count++;
          }
        }
        if (coupon) {
          store.applyCoupon(coupon).then((ok) => { if (ok) this.renderCurrentPage(); }).catch(() => { });
        }
        if (count > 0) {
          setTimeout(() => {
            this.openCart();
            store.showToast(`Restored ${count} book${count === 1 ? '' : 's'} to your bag!`, 'success');
          }, 350);
        }
      }
    } catch { }
  }

  validateDispatchInputs() {
    const emailInput = document.getElementById('bag-dispatch-email');
    const phoneInput = document.getElementById('bag-dispatch-phone');
    const emailError = document.getElementById('bag-email-error');
    const phoneError = document.getElementById('bag-phone-error');

    const email = emailInput?.value?.trim() || '';
    const phone = phoneInput?.value?.trim() || '';
    const phoneDigits = phone.replace(/\D/g, '');

    const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    const phoneValid = phoneDigits.length >= 10;

    if (emailInput) {
      emailInput.classList.toggle('has-error', !emailValid);
      if (emailError) emailError.style.display = !emailValid ? 'block' : 'none';
    }
    if (phoneInput) {
      phoneInput.classList.toggle('has-error', !phoneValid);
      if (phoneError) phoneError.style.display = !phoneValid ? 'block' : 'none';
    }

    if (!emailValid) {
      store.showToast('Please enter a valid email address.', 'error');
      emailInput?.focus();
      return { valid: false };
    }
    if (!phoneValid) {
      store.showToast('Please enter a valid 10-digit WhatsApp number (+91) for order confirmation.', 'error');
      phoneInput?.focus();
      return { valid: false };
    }

    try {
      localStorage.setItem('tamyiz_buyer_email', email);
      localStorage.setItem('tamyiz_buyer_phone', phone);
    } catch (_) { }

    return { valid: true, email, phone };
  }

  /**
   * The server decides the price. If its total differs from the one on screen (e.g. a saved coupon has ended), stop
   * before the payment window opens, refresh the coupon and show the real total, so nobody clicks "₹43" and is then
   * asked for ₹432. A second try at the same server total goes ahead (never block a sale on a display mismatch).
   */
  async stopIfPriceChanged(data) {
    const serverTotal = Number(data && data.totalINR);
    if (!Number.isFinite(serverTotal) || serverTotal === store.getTotal() || serverTotal === this._confirmedServerTotal) return false;
    this._confirmedServerTotal = serverTotal;
    await store.revalidateCoupon({ quiet: true });
    store.showToast(`Price updated: your total is ₹${serverTotal.toLocaleString('en-IN')}. Please check your bag and try again.`, 'info');
    return true;
  }

  restoreCheckoutButton() {
    const btn = document.getElementById('btn-bag-checkout');
    const label = document.getElementById('btn-checkout-label');
    if (btn) btn.disabled = false;
    const totalAmount = store.getTotal();
    if (label) {
      label.textContent = `PROCEED TO UPI / CARD CHECKOUT • ₹${totalAmount.toLocaleString('en-IN')} →`;
    } else if (btn) {
      btn.innerHTML = `PROCEED TO UPI / CARD CHECKOUT • ₹${totalAmount.toLocaleString('en-IN')} →`;
    }
  }

  // ==========================================
  // Checkout & Serverless Order Creation
  // ==========================================
  async handleBagCheckout() {
    if (store.cart.length === 0) {
      store.showToast('Your bag is empty. Pick an e-book first.', 'error');
      this.scrollToEditions();
      return;
    }

    const { valid, email, phone } = this.validateDispatchInputs();
    if (!valid) return;

    const btn = document.getElementById('btn-bag-checkout');
    const label = document.getElementById('btn-checkout-label');
    if (btn) btn.disabled = true;
    if (label) label.textContent = 'CREATING SECURE ORDER...';

    try {
      const response = await fetch('/api/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: store.cart,
          email,
          phone,
          couponCode: (store.coupon ? store.coupon.code : null)
        })
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || `Server responded with ${response.status}`);
      }

      const data = await response.json();

      if (await this.stopIfPriceChanged(data)) {
        this.restoreCheckoutButton();
        return;
      }

      if (data.mode === 'razorpay') {
        this.launchRazorpayCheckout(data, email, phone);
      } else if (data.mode === 'atelier_sandbox') {
        this.openSandboxModal(data, email, phone);
      } else {
        throw new Error('Unsupported checkout protocol response.');
      }
    } catch (err) {
      console.error('TAMYIZ Order Creation Failure:', err);
      store.showToast(err.message || 'Payment initiation failed. Please check your network and try again.', 'error');
      this.restoreCheckoutButton();
    }
  }

  launchRazorpayCheckout(orderData, email, phone) {
    const initiateRazorpay = () => {
      const options = {
        key: orderData.keyId,
        amount: orderData.amount,
        currency: orderData.currency || 'INR',
        name: 'TAMYIZ™',
        description: 'TAMYIZ e-book (PDF download)',
        image: '/assets/images/tamyiz-logo-256.png',
        order_id: orderData.orderId,
        handler: (response) => {
          this.verifyAndUnlockPayment({
            razorpay_order_id: response.razorpay_order_id,
            razorpay_payment_id: response.razorpay_payment_id,
            razorpay_signature: response.razorpay_signature,
            mode: 'razorpay',
            items: store.cart,
            email,
            phone
          });
        },
        prefill: {
          email,
          contact: phone
        },
        notes: {
          dispatch_email: email,
          dispatch_whatsapp: phone
        },
        theme: {
          color: '#000000'
        },
        modal: {
          ondismiss: () => {
            this.restoreCheckoutButton();
          }
        }
      };

      try {
        const rzp = new window.Razorpay(options);
        rzp.on('payment.failed', (failResp) => {
          console.error('Razorpay payment failed:', failResp);
          store.showToast(failResp.error?.description || 'Payment was cancelled or rejected.', 'error');
          this.restoreCheckoutButton();
        });
        rzp.open();
      } catch (err) {
        console.error('Razorpay instantiation failed:', err);
        if (orderData.isSandbox) {
          this.openSandboxModal(orderData, email, phone);
        } else {
          store.showToast('Payment window could not open (it may be blocked by your browser or ad blocker). Please disable ad blockers or message us on WhatsApp (+91 95417 22379).', 'error');
          this.restoreCheckoutButton();
        }
      }
    };

    if (window.Razorpay) {
      initiateRazorpay();
    } else {
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = () => initiateRazorpay();
      script.onerror = () => {
        if (orderData.isSandbox) {
          this.openSandboxModal(orderData, email, phone);
        } else {
          store.showToast('Razorpay payment gateway was blocked by your browser or network. Please disable ad blockers or message us on WhatsApp (+91 95417 22379) for instant UPI checkout.', 'error');
          this.restoreCheckoutButton();
        }
      };
      document.head.appendChild(script);
    }
  }

  openSandboxModal(orderData, email, phone) {
    const totalINR = orderData.amount ? (orderData.amount / 100) : store.getTotal();
    const orderId = orderData.orderId || ('order_sandbox_' + Date.now());

    this.openModalContent(`
      <div class="tamyiz-sandbox-modal" role="dialog" aria-modal="true">
        <div class="tamyiz-sandbox-head">
          <div class="tamyiz-sandbox-pill-tag">
            <span class="tamyiz-sandbox-dot"></span>
            <span>TAMYIZ™ UPI / CARD INSTANT VERIFICATION</span>
          </div>
          <button class="tmz-icon-btn-44" style="background:none; border:none; font-size:1.25rem; cursor:pointer;" data-action="close-sandbox-modal" aria-label="Close modal">✕</button>
        </div>

        <div class="tamyiz-sandbox-meta">
          <div>ORDER REFERENCE: <strong>#${escapeText(orderId)}</strong></div>
          <div>TOTAL PAYABLE: <strong>₹${totalINR.toLocaleString('en-IN')}</strong> (INSTANT DOWNLOAD)</div>
          <div>DISPATCH COORDINATES: <strong>${escapeText(email)}</strong> • <strong>${escapeText(phone)}</strong></div>
          <div style="color: #666; font-size: 0.72rem; margin-top: 0.35rem; line-height: 1.4;">
            Test mode (No live Razorpay keys configured in environment). Test the complete purchase-to-unlock fulfillment lifecycle with one click.
          </div>
        </div>

        <div style="font-family: monospace; font-size: 0.72rem; font-weight: 800; text-transform: uppercase; margin-bottom: 0.6rem; color: #000;">
          SELECT INSTANT APPROVAL PROTOCOL:
        </div>

        <div class="tamyiz-sandbox-methods">
          <label class="tamyiz-sandbox-method-label is-checked">
            <input type="radio" name="sandbox-method" value="upi" checked />
            <span>⚡ 1-Click Instant UPI Settlement (GPay / PhonePe / Paytm / BHIM)</span>
          </label>
          <label class="tamyiz-sandbox-method-label">
            <input type="radio" name="sandbox-method" value="card" />
            <span>💳 Instant Credit / Debit Card Clearance (Visa / Mastercard / RuPay)</span>
          </label>
          <label class="tamyiz-sandbox-method-label">
            <input type="radio" name="sandbox-method" value="netbanking" />
            <span>🏛 NetBanking Direct Authorization</span>
          </label>
        </div>

        <button id="btn-sandbox-approve" class="tamyiz-btn-checkout-primary" style="background: #1E7B2E; border-color: #1E7B2E;" data-order-id="${escapeText(orderId)}" data-email="${escapeText(email)}" data-phone="${escapeText(phone)}" data-action="confirm-sandbox">
          SIMULATE 1-CLICK UPI CLEARANCE (₹${totalINR.toLocaleString('en-IN')}) →
        </button>

        <div style="text-align: center; margin-top: 0.75rem;">
          <button style="background:none; border:none; color:#777; font-family:monospace; font-size:0.72rem; text-decoration:underline; cursor:pointer;" data-action="close-sandbox-modal">
            Cancel and Return to Bag
          </button>
        </div>
      </div>
    `);
  }

  closeSandboxModal() {
    this.closeModal();
    this.restoreCheckoutButton();
  }

  async confirmSandboxPayment(orderId, email, phone) {
    const approveBtn = document.getElementById('btn-sandbox-approve');
    if (approveBtn) {
      approveBtn.disabled = true;
      approveBtn.textContent = 'VERIFYING CRYPTOGRAPHIC TOKEN...';
    }

    const payload = {
      razorpay_order_id: orderId,
      razorpay_payment_id: 'pay_sandbox_' + Date.now(),
      razorpay_signature: 'sandbox_verified_signature',
      mode: 'atelier_sandbox',
      items: store.cart,
      email,
      phone
    };

    await this.verifyAndUnlockPayment(payload);
  }

  async verifyAndUnlockPayment(payload) {
    try {
      const response = await fetch('/api/verify-payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || `Payment verification failed (${response.status})`);
      }

      const result = await response.json();
      if (result.verified) {
        this.onPaymentSuccess(result);
      } else {
        throw new Error('Payment verification signature mismatch.');
      }
    } catch (err) {
      console.error('Payment Verification Failure:', err);
      store.showToast(err.message || 'Payment verification failed.', 'error');
      this.restoreCheckoutButton();
    }
  }

  onPaymentSuccess(result) {
    const downloads = result.downloads || [];
    const paymentId = result.paymentId || ('PAY-TMZ-' + Date.now());
    const orderId = result.orderId || ('TMZ-' + Date.now());

    this.confirmedOrder = {
      orderId,
      referenceId: result.referenceId || paymentId,
      paymentId,
      date: new Date(result.timestamp || Date.now()).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      total: (result.amount ? Math.round(result.amount / 100) : (result.totalINR || store.getTotal())),
      subtotal: result.subtotalINR ?? (result.amount ? Math.round(result.amount / 100) : store.getTotal()),
      discount: result.discountINR ?? 0,
      shippingAddress: {
        email: result.email || '',
        phone: result.phone || ''
      },
      items: downloads.map(dl => {
        const prod = findProductBySlugOrId(dl.productId);
        const prodImage = (prod && prod.images && prod.images[0]) || '/assets/images/tamyiz-logo-256.png';
        return {
          name: dl.name,
          variant: dl.variant,
          downloadUrl: dl.downloadUrl,
          actionLabel: dl.actionLabel,
          specs: dl.specs,
          image: prodImage,
          price: dl.price ?? 0
        };
      })
    };

    // 1. Clear cart state & storage
    store.clearCart();
    this.closeCart();
    this.restoreCheckoutButton();

    if (this.currentPage === 'checkout') {
      this.renderCurrentPage();
    }

    // 2. Open the "Payment received" download modal
    const formattedDate = new Date(result.timestamp || Date.now()).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
    const whatsappUrl = this.generateWhatsAppLogUrl(result);

    this.openModalContent(`
      <div class="tamyiz-unlock-modal" role="dialog" aria-modal="true" aria-label="Payment received">
        <div class="tamyiz-unlock-head">
          <div class="tamyiz-unlock-badge">
            <span style="color: #1E7B2E; font-size: 1.1rem; line-height: 1;">●</span>
            <span>PAYMENT RECEIVED</span>
          </div>
          <button class="tmz-icon-btn-44" style="background:none; border:none; font-size:1.25rem; cursor:pointer;" data-action="close-modal" aria-label="Close modal">✕</button>
        </div>

        <div class="tamyiz-unlock-meta-box">
          <div>ORDER: <strong>#${orderId}</strong></div>
          <div>PAYMENT ID: <strong>${paymentId}</strong></div>
          <div>EMAIL: <strong>${escapeText(result.email || '')}</strong></div>
          <div>PHONE: <strong>${escapeText(result.phone || '')}</strong></div>
          <div>DATE: <strong>${formattedDate}</strong></div>
          <div>STATUS: <strong style="color: #1E7B2E;">PAID</strong></div>
        </div>

        <div style="font-family: monospace; font-size: 0.74rem; font-weight: 800; text-transform: uppercase; margin-bottom: 0.6rem; color: #000; letter-spacing: 0.05em;">
          DOWNLOAD YOUR E-BOOK NOW:
        </div>

        <div class="tamyiz-unlocked-items-list" style="margin-bottom: 1.25rem;">
          ${downloads.map(dl => `
            <div class="tamyiz-vault-item-card">
              <div>
                <div style="font-family: var(--font-display); font-size: 0.95rem; font-weight: 800; text-transform: uppercase; color: #000;">
                  ${dl.name}
                </div>
                <div style="font-family: monospace; font-size: 0.72rem; color: #555; margin-top: 0.25rem;">
                  FORMAT: <strong>${dl.variant}</strong> • Personal licence
                </div>
              </div>
              <a href="${dl.downloadUrl}" target="_blank" rel="noopener noreferrer" class="tamyiz-btn-vault-dl" download>
                <span>DOWNLOAD PDF ↓</span>
              </a>
            </div>
          `).join('')}
        </div>

        <p style="font-size: 0.85rem; color: #333; line-height: 1.55; margin: 0 0 1.25rem; padding: 0.75rem 1rem; background: #F4F4F2; border-left: 3px solid var(--color-red-ink);">
          <strong>Download it now and keep the file.</strong> ${result.receiptEmailed ? `We also emailed a receipt with these download links to <strong>${escapeText(result.email || '')}</strong>. If you can't find it, check Spam or Promotions.` : 'No email is sent.'} The link works for one year. If you lose the file, WhatsApp us your order number and we will send it again.
        </p>

        <div style="display: flex; flex-direction: column; gap: 0.6rem; margin-bottom: 1.25rem;">
          <a href="${whatsappUrl}" target="_blank" rel="noopener noreferrer" class="tamyiz-btn-whatsapp-sync">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
              <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z"/>
            </svg>
            <span>SEND MY ORDER DETAILS TO TAMYIZ ON WHATSAPP ↗</span>
          </a>

          <button class="tamyiz-btn-checkout-primary" style="background: #FFFFFF; color: #000000; border: 1px solid #000000;" data-action="download-receipt-from-payment" data-arg="${paymentId}">
            <span>PRINT / SAVE RECEIPT ↗</span>
          </button>
        </div>

        <div style="text-align: center;">
          <button style="background:none; border:none; font-family:monospace; font-size:0.74rem; font-weight:700; text-transform:uppercase; text-decoration:underline; cursor:pointer;" data-nav="/editions" data-close-modal>
            Back to the e-books →
          </button>
        </div>
      </div>
    `);

    store.showToast('Payment received. Download your e-book now.', 'success');
  }

  generateWhatsAppLogUrl(result) {
    const downloads = result.downloads || [];
    const itemsText = downloads.map((d, i) => `${i + 1}. ${d.name} [${d.variant}]`).join('\n');
    const msg = `TAMYIZ order:\n` +
      `Order Ref: #${result.orderId || 'TMZ'}\n` +
      `Payment ID: ${result.paymentId || 'PAY'}\n` +
      `Email: ${result.email}\n` +
      `WhatsApp: ${result.phone}\n` +
      `E-books:\n${itemsText}\n` +
      `Date: ${new Date(result.timestamp || Date.now()).toISOString().slice(0, 10)}`;
    return `https://wa.me/${siteConfig.whatsappNumber}?text=${encodeURIComponent(msg)}`;
  }

  downloadTaxInvoiceFromPayment() {
    // Kept for old buttons: the receipt is built from the confirmed order exactly as paid.
    this.downloadInvoice(this.confirmedOrder && this.confirmedOrder.orderId);
  }

  // ==========================================
  // Legal & Customer Care Modal System
  // ==========================================
  openLegalModal(tabKey = 'delivery-protocol') {
    const validKey = legalDocs[tabKey] ? tabKey : 'delivery-protocol';
    this.openModalContent(this.renderLegalModalContent(validKey));
  }

  switchLegalModalTab(tabKey) {
    const validKey = legalDocs[tabKey] ? tabKey : 'delivery-protocol';
    const content = document.getElementById('tamyiz-modal-content');
    if (content) {
      content.classList.add('is-legal');
      content.innerHTML = this.renderLegalModalContent(validKey);
      const scroller = content.querySelector('.tamyiz-legal-modal-scroll');
      if (scroller) scroller.scrollTop = 0;
    }
  }

  renderLegalModalContent(activeKey) {
    const doc = legalDocs[activeKey] || legalDocs['delivery-protocol'];
    const tabs = [
      { key: 'delivery-protocol', label: 'Shipping & Delivery', code: '01' },
      { key: 'license', label: 'Refunds & License', code: '02' },
      { key: 'privacy', label: 'Privacy & Security', code: '03' },
      { key: 'terms', label: 'Terms of Service', code: '04' },
      { key: 'contact', label: 'Contact Us', code: '05' }
    ];

    return `
      <div class="tamyiz-legal-modal-box" role="dialog" aria-modal="true" aria-label="${doc.title}">
        <div class="tamyiz-legal-modal-head">
          <div class="tamyiz-legal-modal-title-wrap">
            <span class="tmz-label tamyiz-legal-modal-kicker">Policies · ${doc.code}</span>
            <h3 class="tamyiz-legal-modal-title">${doc.title}</h3>
            <p class="tamyiz-legal-modal-sub">${doc.subtitle}</p>
          </div>
          <button type="button" class="tmz-modal-close-inline" data-action="close-modal" aria-label="Close">✕</button>
        </div>

        <div class="tamyiz-legal-modal-scroll">
          <div class="tamyiz-legal-tabs-row" role="tablist" aria-label="Policy sections">
            ${tabs.map(t => `
              <button type="button" class="tamyiz-legal-tab-btn ${t.key === activeKey ? 'active' : ''}" aria-pressed="${t.key === activeKey ? 'true' : 'false'}" data-action="switch-legal-tab" data-arg="${t.key}">
                <span class="tamyiz-legal-tab-code">${t.code}</span>
                <span>${t.label}</span>
              </button>
            `).join('')}
          </div>

          <div class="tamyiz-legal-modal-body">
            ${doc.sections.map(sec => `
              <div class="tamyiz-legal-section-item">
                <h4 class="tamyiz-legal-section-title">${sec.heading}</h4>
                <div class="tamyiz-legal-section-text">${formatLegalContentHtml(sec.content)}</div>
              </div>
            `).join('')}
          </div>

          <!-- Business contact details -->
          <div class="tamyiz-legal-contact-footer">
            <div class="tamyiz-legal-contact-title">Business Contact Details</div>
            <div class="tamyiz-legal-contact-grid">
              <div class="tamyiz-legal-contact-col">
                <div><strong>Business:</strong> TAMYIZ™, run by Basit Majeed &amp; Sahil Naseer</div>
                <div><strong>Address:</strong> Sopore, Jammu &amp; Kashmir 193201, India</div>
              </div>
              <div class="tamyiz-legal-contact-col">
                <div><strong>Email:</strong> <a href="mailto:tamyiz.co@gmail.com" class="tamyiz-legal-link">tamyiz.co@gmail.com</a></div>
                <div><strong>WhatsApp / phone:</strong> <a href="${siteConfig.whatsappUrl}" target="_blank" rel="noopener noreferrer" class="tamyiz-legal-link tamyiz-nowrap">${siteConfig.phone}</a></div>
                <div><strong>Refunds:</strong> ask within 7 days · back in your account in 5–7 working days</div>
              </div>
            </div>
          </div>

          <div class="tamyiz-legal-modal-foot">
            <a href="/legal/${doc.slug}" class="tamyiz-legal-page-link" data-nav="/legal/${doc.slug}" data-close-modal>
              Open full policy page ↗
            </a>
            <button type="button" class="tamyiz-legal-close-btn" data-action="close-modal">
              Close
            </button>
          </div>
        </div>
      </div>
    `;
  }

  // Legacy Policy Modal fallback
  openPolicyModal(policyKey) {
    if (policyKey === 'shipping' || policyKey === 'delivery') {
      this.openLegalModal('delivery-protocol');
      return;
    }
    if (policyKey === 'refund' || policyKey === 'cancellation') {
      this.openLegalModal('license');
      return;
    }
    if (policyKey === 'privacy') {
      this.openLegalModal('privacy');
      return;
    }
    if (policyKey === 'terms') {
      this.openLegalModal('terms');
      return;
    }

    const policy = policies[policyKey];
    if (!policy) return;

    this.openModalContent(`
      <div style="padding: 0.5rem 0;">
        <span style="font-family: var(--font-sub); font-size: 0.72rem; font-weight: 800; color: var(--color-red-ink); letter-spacing: 0.12em; text-transform: uppercase;">TAMYIZ™ Policy</span>
        <h2 style="font-family: var(--font-display); font-size: 1.8rem; font-weight: 900; margin: 0.4rem 0 1rem 0; text-transform: uppercase;">${policy.title}</h2>
        <div style="font-size: 0.92rem; color: #444; line-height: 1.7; white-space: pre-line; margin-bottom: 2rem;">
          ${policy.content}
        </div>
        <button class="tmz-btn tmz-btn-solid" style="min-height: 44px; font-size: 0.85rem;" data-action="close-modal">
          <span>Understood</span>
        </button>
      </div>
    `);
  }

  openModalContent(html) {
    const modal = document.getElementById('tamyiz-modal');
    const content = document.getElementById('tamyiz-modal-content');
    if (modal && content) {
      // One close button only: pop-ups that draw their own ✕ (reader, policies, payment received) don't get a second one.
      const hasOwnClose = /\bdata-action="close-modal"[^>]*\baria-label=/.test(html) || /\baria-label=[^>]*\bdata-action="close-modal"/.test(html);
      const isLegal = html.includes('tamyiz-legal-modal-box');
      content.classList.toggle('is-legal', isLegal);
      content.innerHTML = `
        ${hasOwnClose ? '' : '<button class="tmz-modal-close" data-action="close-modal" aria-label="Close">✕</button>'}
        ${html}
      `;
      content.scrollTop = 0;
      modal.classList.add('active');
      this.setScrollLock(true);
      if (isLegal) {
        const scroller = content.querySelector('.tamyiz-legal-modal-scroll');
        if (scroller) scroller.scrollTop = 0;
      }
    }
  }

  closeModal() {
    const modal = document.getElementById('tamyiz-modal');
    const content = document.getElementById('tamyiz-modal-content');
    if (modal) {
      modal.classList.remove('active');
      if (content) content.classList.remove('is-legal');
      this.setScrollLock(false);
    }
  }
}

// Safe DOM-ready instantiation. The motion layer is decoration only: if it fails, the shop must still work.
function startApp() {
  if (!window.tamyizApp) window.tamyizApp = new TamyizUnifiedApp();
  try { initMotion(); } catch (err) { console.warn('Motion layer off:', err); document.documentElement.classList.remove('mo'); }
}
/**
 * Not in the browser: a page as ready-made HTML (shell + page), exactly what the app draws for it. Used at build time
 * for home (scripts/build-pages.js, list still loading) and by the Pages Functions for /editions and book pages
 * (server/prerender.js, with the live catalogue). The browser keeps it (keepPrerendered).
 */
export function prerenderPageHtml({ page = 'home', slug = null, path = '/', catalog = null } = {}) {
  if (catalog) {
    products.splice(0, products.length, ...catalog);
    loadState.loading = false;
  } else {
    products.splice(0, products.length);
    loadState.loading = true;
  }
  loadState.failed = false;
  const app = Object.create(TamyizUnifiedApp.prototype);
  Object.assign(app, { currentPage: page, currentSlug: slug, searchQuery: '', sortBy: 'featured', selectedSizes: {}, activeCategory: 'all', activePdpImageIndex: 0 });
  const body = page === 'home' ? renderHomePage(app)
    : page === 'editions' ? renderEditionsPage(app)
    : page === 'edition' ? renderProductDetailPage(slug, app)
    : null;
  if (body === null) throw new Error(`prerenderPageHtml: no ready-made version of "${page}"`);
  const main = '<main id="main-content" class="tamyiz-main-content"></main>';
  const shell = app.shellHtml();
  if (!shell.includes(main)) throw new Error('prerenderPageHtml: <main> not found in the shell');
  const safePath = String(path).replace(/[^a-zA-Z0-9/_.-]/g, '');
  return shell.replace(main, `<main id="main-content" class="tamyiz-main-content" data-pre="${safePath}">${body}</main>`);
}

if (!globalThis.__TAMYIZ_BUILD__) {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startApp);
  } else {
    startApp();
  }
}

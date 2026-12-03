/**
 * Scripts exécutés DANS la page. Écrits en JavaScript brut dans des chaînes
 * (même raison que src/browser-extract.ts : éviter les helpers injectés par esbuild).
 */

const HELPERS = String.raw`
  const txt = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const cut = (s, n) => (s.length > n ? s.slice(0, n) + '…' : s);
  const cssPath = (el) => {
    if (el.id) return '#' + CSS.escape(el.id);
    const parts = [];
    let node = el;
    while (node && node.nodeType === 1 && node !== document.documentElement) {
      let part = node.tagName.toLowerCase();
      const parent = node.parentElement;
      if (parent) {
        const same = Array.from(parent.children).filter((c) => c.tagName === node.tagName);
        if (same.length > 1) part += ':nth-of-type(' + (same.indexOf(node) + 1) + ')';
      }
      parts.unshift(part);
      node = parent;
    }
    return parts.join(' > ');
  };
`;

/** Prépare le parcours clavier : registre d'identifiants + liste des éléments focalisables attendus. */
export const KEYBOARD_SETUP_SCRIPT =
  '(() => {' +
  HELPERS +
  String.raw`
  window.__a11y = (() => {
    const ids = new Map();
    const byId = [];
    let next = 0;
    const uid = (el) => {
      if (!ids.has(el)) { ids.set(el, next); byId.push(el); next++; }
      return ids.get(el);
    };
    const describe = (el) => {
      if (!el || el === document.body || el === document.documentElement) {
        return { uid: -1, tag: 'body', selector: 'body', name: '', href: null, tabindex: null, isBody: true, isIframe: false };
      }
      const name = txt(el.getAttribute('aria-label')) || txt(el.textContent) || txt(el.getAttribute('title')) ||
        txt(el.getAttribute('value')) || txt(el.getAttribute('placeholder'));
      return {
        uid: uid(el),
        tag: el.tagName.toLowerCase(),
        selector: cssPath(el),
        name: cut(name, 60),
        href: el.getAttribute('href'),
        tabindex: el.getAttribute('tabindex'),
        isBody: false,
        isIframe: el.tagName === 'IFRAME',
      };
    };
    return { uid: uid, describe: describe, byUid: (i) => byId[i] };
  })();

  const SEL = 'a[href], area[href], button, input:not([type="hidden"]), select, textarea, summary, [tabindex], [contenteditable=""], [contenteditable="true"]';
  const isVisible = (el) => (typeof el.checkVisibility === 'function'
    ? el.checkVisibility({ checkVisibilityCSS: true })
    : el.getClientRects().length > 0);

  const list = Array.from(document.querySelectorAll(SEL)).filter((el) => {
    const ti = el.getAttribute('tabindex');
    if (ti !== null && parseInt(ti, 10) < 0) return false;
    if (el.disabled) return false;
    // Les boutons radio d'un groupe ne reçoivent pas tous le focus avec Tab : on les écarte de l'attendu.
    if ((el.getAttribute('type') || '').toLowerCase() === 'radio') return false;
    if (el.tagName === 'IFRAME') return false;
    if (el.closest('[inert]')) return false;
    return isVisible(el);
  });

  return {
    expected: list.map((el) => window.__a11y.describe(el)),
    iframes: document.querySelectorAll('iframe').length,
  };
` +
  '})()';

export const DESCRIBE_ACTIVE_SCRIPT = 'window.__a11y.describe(document.activeElement)';

export const RESET_FOCUS_SCRIPT =
  '(() => { window.focus(); window.scrollTo(0, 0); if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); })()';

/** État du lien d'évitement et de sa cible (à appeler avant puis après activation). */
export function skipLinkStateScript(uid: number): string {
  return (
    '(() => { const a = window.__a11y.byUid(' +
    uid +
    ');' +
    String.raw`
    const href = a ? (a.getAttribute('href') || '') : '';
    const id = href.length > 1 ? decodeURIComponent(href.slice(1)) : '';
    const target = id ? (document.getElementById(id) || document.getElementsByName(id)[0] || null) : null;
    if (!target) return { href: href, targetExists: false, inView: false, focusInside: false };
    const r = target.getBoundingClientRect();
    return {
      href: href,
      targetExists: true,
      inView: r.top >= -2 && r.top < window.innerHeight - 10,
      focusInside: target.contains(document.activeElement),
    };
  ` +
    '})()'
  );
}

/** Mesure du défilement horizontal (à exécuter dans une fenêtre de 320 px). */
export const REFLOW_SCRIPT =
  '(() => {' +
  HELPERS +
  String.raw`
  const de = document.documentElement;
  const vw = de.clientWidth;
  const sw = Math.max(de.scrollWidth, document.body ? document.body.scrollWidth : 0);
  const overflow = sw > vw + 1;
  const roots = [];
  if (overflow && document.body) {
    const found = [];
    for (const el of Array.from(document.body.querySelectorAll('*'))) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || r.right <= vw + 1) continue;
      const s = getComputedStyle(el);
      if (s.visibility === 'hidden' || s.display === 'none' || s.position === 'fixed') continue;
      let clipped = false;
      let p = el.parentElement;
      while (p && p !== document.body && p !== de) {
        const ps = getComputedStyle(p);
        if (/(auto|scroll|hidden|clip)/.test(ps.overflowX) && p.getBoundingClientRect().right <= vw + 1) { clipped = true; break; }
        p = p.parentElement;
      }
      if (!clipped) found.push(el);
    }
    const set = new Set(found);
    // On ne garde que les éléments les plus externes : ce sont eux la cause, leurs enfants n'en sont que la conséquence.
    for (const el of found) {
      if (!set.has(el.parentElement)) {
        roots.push({
          tag: el.tagName.toLowerCase(),
          selector: cssPath(el),
          right: Math.round(el.getBoundingClientRect().right),
          text: cut(txt(el.textContent), 40),
        });
      }
    }
    roots.sort((a, b) => b.right - a.right);
  }
  return { vw: vw, sw: sw, overflow: overflow, roots: roots.slice(0, 6), rootCount: roots.length };
` +
  '})()';

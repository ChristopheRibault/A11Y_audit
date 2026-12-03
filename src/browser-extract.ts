/**
 * Script exécuté DANS la page (via page.evaluate).
 * Volontairement écrit en JavaScript brut dans une chaîne : cela évite que l'outil de
 * transpilation (tsx/esbuild) n'injecte des helpers inexistants côté navigateur.
 */
export const EXTRACT_SCRIPT = String.raw`
(() => {
  const MAX = 60;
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

  const isHidden = (el) => {
    const s = getComputedStyle(el);
    return s.display === 'none' || s.visibility === 'hidden' || !!el.closest('[hidden],[aria-hidden="true"]');
  };

  const labelledBy = (el) => {
    const ids = el.getAttribute('aria-labelledby');
    if (!ids) return '';
    return txt(ids.split(/\s+/).map((id) => { const n = document.getElementById(id); return n ? n.textContent : ''; }).join(' '));
  };

  const context = (el) => {
    const block = el.closest('p, li, td, th, figure, section, article, div') || el.parentElement;
    return block ? cut(txt(block.textContent), 160) : '';
  };

  const base = (src) => {
    try { return decodeURIComponent((src || '').split('?')[0].split('/').pop() || ''); } catch (e) { return src || ''; }
  };

  const images = Array.from(document.querySelectorAll('img'))
    .filter((el) => !isHidden(el))
    .slice(0, MAX)
    .map((el) => ({
      selector: cssPath(el),
      src: base(el.getAttribute('src')),
      alt: el.hasAttribute('alt') ? el.getAttribute('alt') : null,
      insideLink: !!el.closest('a'),
      context: context(el),
    }));

  const accessibleLinkName = (a) => {
    const aria = txt(a.getAttribute('aria-label'));
    if (aria) return aria;
    const lb = labelledBy(a);
    if (lb) return lb;
    let t = txt(a.textContent);
    if (!t) {
      const img = a.querySelector('img[alt]');
      if (img) t = txt(img.getAttribute('alt'));
    }
    return t || txt(a.getAttribute('title'));
  };

  const links = Array.from(document.querySelectorAll('a[href]'))
    .filter((el) => !isHidden(el))
    .slice(0, MAX * 3)
    .map((el) => ({
      selector: cssPath(el),
      name: accessibleLinkName(el),
      href: cut(el.getAttribute('href') || '', 120),
      context: context(el),
    }));

  const fieldName = (el) => {
    const aria = txt(el.getAttribute('aria-label'));
    if (aria) return aria;
    const lb = labelledBy(el);
    if (lb) return lb;
    if (el.id) {
      const l = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
      if (l) return txt(l.textContent);
    }
    const wrap = el.closest('label');
    if (wrap) return txt(wrap.textContent);
    return txt(el.getAttribute('title'));
  };

  const fields = Array.from(document.querySelectorAll('input, select, textarea'))
    .filter((el) => !['hidden', 'submit', 'button', 'reset', 'image'].includes((el.getAttribute('type') || '').toLowerCase()))
    .filter((el) => !isHidden(el))
    .slice(0, MAX)
    .map((el) => ({
      selector: cssPath(el),
      type: el.tagName.toLowerCase() + (el.getAttribute('type') ? '[' + el.getAttribute('type') + ']' : ''),
      label: fieldName(el),
      placeholder: txt(el.getAttribute('placeholder')),
    }));

  const headings = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6'))
    .filter((el) => !isHidden(el))
    .slice(0, 200)
    .map((el) => ({ level: Number(el.tagName.slice(1)), text: cut(txt(el.textContent), 120) }));

  const h1 = document.querySelector('h1');

  return {
    title: txt(document.title),
    lang: document.documentElement.getAttribute('lang'),
    hasDoctype: !!document.doctype,
    h1: h1 ? cut(txt(h1.textContent), 160) : null,
    images,
    links,
    fields,
    headings,
  };
})()
`;

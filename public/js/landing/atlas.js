// landing/atlas.js: owned by the atlas builder; keep the exports.
// Today: a safe stand-in. loadAtlasData() asks /api/atlas once and resolves null on any failure;
// mountAtlas() returns a controller whose renderer is 'none' (the CSS glow stays). The atlas builder
// replaces the inside with the WebGL / canvas night map (docs/design/DIRECTION.md, sections 6.7 and 8.2).

let memo = null;

/** GET /api/atlas once per page. Resolves the data or null; never throws. */
export function loadAtlasData({ signal } = {}) {
  if (!memo) {
    memo = fetch('/api/atlas', { signal, headers: { accept: 'application/json' } })
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null)
      .then((data) => {
        if (!data) memo = null;
        return data;
      });
  }
  return memo;
}

/** Mount the atlas into host. Every method is safe before ready and after destroy. */
export function mountAtlas(host, opts = {}) {
  void opts;
  const renderer = 'none';
  const ready = Promise.resolve({ renderer, totals: null });
  if (host && typeof host.dispatchEvent === 'function') {
    ready.then(() => host.dispatchEvent(new CustomEvent('atlas:ready', { bubbles: true, detail: { renderer } })));
  }
  return {
    renderer,
    ready,
    setFilter() { return { count: 0, top: [] }; },
    showResults(items) { return { placed: 0, unplaced: Array.isArray(items) ? items.length : 0 }; },
    clearResults() {},
    flyTo() {},
    pulse() {},
    pause() {},
    resume() {},
    destroy() {},
  };
}

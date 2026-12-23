// landing/index.js: puts Home's landing together once (home.js calls it on every render).
// Screen 1 (hero, board) runs first; the heavier pieces wait until they are near the screen.
import { renderReceipt } from '../offer-sheet.js';
import { inApp } from '../platform.js';
import { mountHero } from './hero.js';
import { mountApplyRun } from './apply-run.js';
import { mountConstellation } from './constellation.js';
import { revealOnScroll } from './fx.js';

const $ = (id) => document.getElementById(id);

/** Run fn the first time node comes within a screen of the viewport. */
function near(node, fn) {
  if (!node) return;
  if (typeof IntersectionObserver === 'undefined') return void fn();
  const io = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    io.disconnect();
    fn();
  }, { rootMargin: '100% 0px' });
  io.observe(node);
}

let done = false;
export function mountLanding() {
  if (done || !$('view-home')) return;
  done = true;
  mountHero();

  // Pro: the Apply Run and the dated receipt beside the trial button. Never in the phone app.
  if (!inApp()) {
    const receipt = $('home-receipt');
    if (receipt && !receipt.childElementCount) {
      try {
        receipt.append(renderReceipt());
      } catch {
        /* the terms line beside the button still says it all */
      }
    }
    near($('home-run'), () => mountApplyRun($('home-run'), { autoplay: true, steps: $('home-run-steps'), scroll: $('home-run-scroll') }));
  }
  near($('home-constellation'), () => mountConstellation($('home-constellation')));
  revealOnScroll(document.querySelectorAll('#view-home .lp-rv'));
}

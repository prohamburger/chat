import { $ } from '../utils/dom.js';

export const isMobile = () => matchMedia('(max-width: 800px)').matches;
export function closeSideMobile() { document.body.classList.remove('side-open'); }

export function bindLayout() {
  $('menuBtn').addEventListener('click', () => {
    if (isMobile()) {
      document.body.classList.remove('side-collapsed');
      document.body.classList.toggle('side-open');
    } else document.body.classList.toggle('side-collapsed');
  });
  $('scrim').addEventListener('click', closeSideMobile);
  $('peopleBtn').addEventListener('click', () => document.body.classList.toggle('people-hidden'));
}

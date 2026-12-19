import { $ } from '../utils/dom.js';

export function openLightbox(url) { $('lightboxImg').src = url; $('lightbox').hidden = false; }
export const isLightboxOpen = () => !$('lightbox').hidden;
export function closeLightbox() { $('lightbox').hidden = true; }
export function bindLightbox() { $('lightbox').addEventListener('click', closeLightbox); }

import { $ } from '../utils/dom.js';
import { clean } from '../utils/text.js';

/**
 * Modal prompt. Resolves to the entered text, `true` when confirmed without an
 * input field (input: false), or null when cancelled.
 */
export function ask({ title, text, value = '', placeholder = '', ok = 'Lưu', cancellable = true, input = true }) {
  return new Promise((resolve) => {
    const d = $('dlg');
    $('dlgTitle').textContent = title;
    $('dlgText').textContent = text || '';
    $('dlgText').style.display = text ? '' : 'none';
    const inp = $('dlgInput');
    inp.value = value;
    inp.placeholder = placeholder;
    inp.style.display = input ? '' : 'none';
    inp.required = input; // a hidden required field would block the submit
    $('dlgOk').textContent = ok;
    $('dlgCancel').style.display = cancellable ? '' : 'none';
    const done = (v) => { cleanup(); d.close(); resolve(v); };
    const onSubmit = (e) => {
      e.preventDefault();
      if (!input) return done(true);
      const v = clean(inp.value, 40).trim();
      if (v) done(v); else inp.focus();
    };
    const onCancel = (e) => { e.preventDefault(); if (cancellable) done(null); };
    const onCancelBtn = () => done(null);
    function cleanup() {
      $('dlgForm').removeEventListener('submit', onSubmit);
      d.removeEventListener('cancel', onCancel);
      $('dlgCancel').removeEventListener('click', onCancelBtn);
    }
    $('dlgForm').addEventListener('submit', onSubmit);
    d.addEventListener('cancel', onCancel);
    $('dlgCancel').addEventListener('click', onCancelBtn);
    d.showModal();
    setTimeout(() => { if (input) { inp.focus(); inp.select(); } else $('dlgOk').focus(); }, 30);
  });
}

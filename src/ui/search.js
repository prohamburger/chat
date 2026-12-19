import { state } from '../state.js';
import { $ } from '../utils/dom.js';
import { renderMessages } from './messages.js';

export function resetSearch() {
  state.searchQ = '';
  $('search').value = '';
  $('clearSearch').style.display = 'none';
}

export function bindSearch() {
  $('search').addEventListener('input', (e) => {
    state.searchQ = e.target.value;
    $('clearSearch').style.display = state.searchQ ? '' : 'none';
    renderMessages(!state.searchQ);
  });
  $('clearSearch').addEventListener('click', () => { resetSearch(); renderMessages(true); });
}

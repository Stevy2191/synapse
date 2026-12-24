const $ = id => document.getElementById(id);
const q = new URLSearchParams(location.search);
$('message').textContent = q.get('message'); $('value').value = q.get('value'); $('value').focus(); $('value').select();
$('form').addEventListener('submit', e => { e.preventDefault(); window.desktop.answer($('value').value); });
$('cancel').addEventListener('click', () => window.desktop.answer(null));
document.addEventListener('keydown', e => { if (e.key === 'Escape') window.desktop.answer(null); });

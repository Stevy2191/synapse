const $ = id => document.getElementById(id);
const q = new URLSearchParams(location.search);
$('address').value = q.get('server') || '';
$('msg').textContent = q.get('problem') || '';
$('form').addEventListener('submit', async e => {
  e.preventDefault();
  $('go').disabled = true; $('msg').textContent = '';
  const r = await window.desktop.saveAddress($('address').value);
  if (r.error) { $('msg').textContent = r.error; $('go').disabled = false; }
});
$('local').addEventListener('click', () => { $('local').disabled = true; window.desktop.useLocal(); });

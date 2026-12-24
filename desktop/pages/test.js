// Records both sides the same way Synapse does, but measures each side separately so a silent one shows.
const $ = id => document.getElementById(id);
const HEARD = 0.01;
let run = null;

function meter(ctx, stream, dest, bar) {
  const src = ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
  const an = ctx.createAnalyser(); an.fftSize = 2048;
  src.connect(dest); src.connect(an);
  const buf = new Float32Array(an.fftSize);
  const m = { peak: 0, heardAt: 0, read() {
    an.getFloatTimeDomainData(buf);
    let p = 0; for (const v of buf) p = Math.max(p, Math.abs(v));
    m.peak = Math.max(m.peak, p); if (p > HEARD) m.heardAt = Date.now();
    $(bar).style.width = `${Math.min(100, p * 140)}%`;
  } };
  return m;
}

async function start() {
  $('start').disabled = true; $('result').hidden = true; $('msg').textContent = 'Starting…';
  const streams = [];
  const notes = [];
  try {
    const call = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { echoCancellation: false, noiseSuppression: false } });
    streams.push(call);
    let mic = null;
    try { mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); streams.push(mic); } catch (err) { notes.push(`Microphone: ${err.name}`); }
    const ctx = new AudioContext(); await ctx.resume();
    const dest = ctx.createMediaStreamDestination();
    const track = call.getAudioTracks()[0];
    if (!track) notes.push('Call sound: no audio track');
    else if (track.readyState === 'ended') notes.push('Call sound: track already ended (access refused?)');
    track?.addEventListener('ended', () => notes.push('Call sound: track ended while recording'));
    const meters = { call: track ? meter(ctx, call, dest, 'm-call') : null, mic: mic ? meter(ctx, mic, dest, 'm-mic') : null };
    const rec = new MediaRecorder(dest.stream, { audioBitsPerSecond: 48000 });
    const chunks = []; let last = Date.now(); let gap = 0;
    rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); gap = Math.max(gap, Date.now() - last); last = Date.now(); };
    rec.start(1000);
    const startedAt = Date.now(); const hiddenBefore = (await window.desktop.info()).hiddenMs;
    const timer = setInterval(() => {
      meters.call?.read(); meters.mic?.read();
      const s = Math.floor((Date.now() - startedAt) / 1000);
      $('msg').textContent = `Recording ${s} s. ${s > 5 && !meters.call?.peak ? 'No sound from this Mac yet: is something playing?' : 'You can close this window: it keeps recording. Reopen it from the menu bar.'}`;
    }, 100);
    run = { streams, ctx, meters, rec, chunks, timer, startedAt, notes, gap: () => gap, hiddenBefore };
    $('stop').disabled = false;
  } catch (err) {
    streams.forEach(s => s.getTracks().forEach(t => t.stop()));
    $('msg').textContent = `Couldn’t start: ${err.name}: ${err.message}`; $('start').disabled = false;
  }
}

async function stop() {
  const r = run; if (!r) return;
  run = null; $('stop').disabled = true;
  await new Promise(done => { r.rec.onstop = done; r.rec.stop(); });
  clearInterval(r.timer);
  r.streams.forEach(s => s.getTracks().forEach(t => t.stop())); await r.ctx.close();
  const blob = new Blob(r.chunks, { type: r.rec.mimeType });
  $('audio').src = URL.createObjectURL(blob);
  const i = await window.desktop.info();
  const side = m => (!m ? 'not recorded' : m.peak > HEARD ? `heard (peak ${m.peak.toFixed(2)})` : `SILENT (peak ${m.peak.toFixed(4)})`);
  const secs = Math.round((Date.now() - r.startedAt) / 1000);
  $('report').textContent = [
    `Synapse app ${i.version} (Electron ${i.electron}), ${i.system}, ${i.arch}`,
    `Your microphone: ${side(r.meters.mic)}`,
    `Sound from this Mac: ${side(r.meters.call)}`,
    `Length: ${secs} s, ${Math.round(blob.size / 1024)} KB, longest pause between saves ${(r.gap() / 1000).toFixed(1)} s`,
    `Recorded with the window closed: ${Math.round((i.hiddenMs - r.hiddenBefore) / 1000)} s`,
    `macOS access: microphone ${i.microphone}, screen ${i.screen}`,
    ...r.notes,
  ].join('\n');
  $('result').hidden = false; $('msg').textContent = 'Play it back and check that you hear both sides.'; $('start').disabled = false;
}
$('start').addEventListener('click', start);
$('stop').addEventListener('click', stop);
$('copy').addEventListener('click', async () => { await navigator.clipboard.writeText($('report').textContent); $('copy').textContent = 'Copied'; });

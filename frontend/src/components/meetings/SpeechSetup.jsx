// "Transcription isn't set up yet": shown in the Record window before you record, and in a meeting
// block whose recording is waiting. An admin downloads the speech model here with one click; the
// server then transcribes waiting recordings by itself (meetings.js, status 'waiting').
import { useEffect, useState } from 'react';
import { Check, Download, Info, Loader2 } from 'lucide-react';
import api from '../../api';
import { useStore } from '../../stores/useStore';
import { getMeetingPrefs, errorText } from '../../meetings/client';

const MODEL = 'base.en';

export default function SpeechSetup({ recorded = false }) {
  const isAdmin = useStore(s => s.user?.role === 'admin');
  const [needed, setNeeded] = useState(recorded);
  const [admin, setAdmin] = useState(null); // models and the running download (admins only)
  const [error, setError] = useState('');

  // Only the server's own engine needs a model. Offline: say nothing — recording still works.
  useEffect(() => {
    if (recorded) return;
    getMeetingPrefs().then(p => setNeeded(p.engine === 'server' && !p.server_ready)).catch(() => {});
  }, [recorded]);

  const load = () => api.get('/meetings/admin').then(r => setAdmin(r.data)).catch(() => {});
  useEffect(() => { if (needed && isAdmin) load(); }, [needed, isAdmin]);
  const running = !!admin?.download && !admin.download.finished;
  useEffect(() => {
    if (!running) return undefined;
    const t = setInterval(load, 1500);
    return () => clearInterval(t);
  }, [running]);

  if (!needed) return null;
  const start = async () => {
    setError('');
    try { setAdmin((await api.post('/meetings/admin/download', { model: MODEL })).data); } catch (err) { setError(errorText(err)); load(); }
  };
  const d = admin?.download;
  const pct = d?.total ? Math.round((d.done / d.total) * 100) : 0;
  const failed = error || (d?.finished && d.error);
  const model = admin?.models?.[MODEL];
  const size = model ? model.size + (admin.extras_installed ? 0 : admin.extras_size) : 0;

  if (admin?.ready) {
    return <div className="speech-setup ok"><p><Check size={14} /> {recorded ? 'The speech model is ready — transcribing starts in a moment.' : 'Transcription is set up. You’re ready to record.'}</p></div>;
  }
  return (
    <div className="speech-setup" contentEditable={false}>
      <p><Info size={14} /> <b>{recorded ? 'Your recording is saved, but transcription isn’t set up yet.' : 'Transcription isn’t set up yet.'}</b></p>
      {isAdmin ? (
        <>
          <p>This server needs a speech model, downloaded once{size ? ` (about ${size} MB)` : ''}. It’s free, and recordings stay on your server.{recorded ? ' Transcribing starts by itself after that.' : ' You can record now — it’s transcribed when the download is done.'}</p>
          {failed && !running && <p style={{ color: 'var(--danger)' }}>The download failed: {failed}. The server needs internet access for this.</p>}
          {running ? (
            <div>
              <p><Loader2 size={13} className="spin" /> {d.step}{d.total ? ` — ${pct}%` : ''}</p>
              <div className="mtg-bar"><span style={{ width: `${pct}%` }} /></div>
            </div>
          ) : <button type="button" className="export-go" disabled={!admin} onClick={start}><Download size={14} /> {failed ? 'Try the download again' : 'Download the speech model'}</button>}
        </>
      ) : (
        <p>Ask your Synapse admin to download a speech model (Settings → Server → Meetings). {recorded ? 'Transcribing starts by itself after that.' : 'You can record now — it’s transcribed once that’s done.'}</p>
      )}
    </div>
  );
}

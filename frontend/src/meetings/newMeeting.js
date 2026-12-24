// Home → Record: start recording, then make a note for the meeting (Meetings › month, from the
// "Meeting" template) with the recording in it, and open it.
import toast from 'react-hot-toast';
import { useStore } from '../stores/useStore';
import { openNote } from '../offline/sync';
import { newMeetingNote } from '../offline/dailyNotes';
import { canEdit } from '../team/team';
import { useRecorder, uploadAudioFile, errorText } from './client';

/** Put the recording where the template's Record button is, else above the first heading. */
function withRecording(html, { localId, title, status }) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const div = doc.createElement('div');
  const attrs = { 'data-meeting': '', 'data-local-id': localId, 'data-title': title, 'data-status': status, 'data-created': String(Date.now()) };
  for (const [k, v] of Object.entries(attrs)) div.setAttribute(k, v);
  div.textContent = `🎙 ${title}`;
  const button = doc.querySelector('div[data-meeting][data-status="ready"]');
  const heading = doc.querySelector('body > h1, body > h2, body > h3');
  if (button) button.replaceWith(div); else if (heading) heading.before(div); else doc.body.append(div);
  return doc.body.innerHTML;
}

export async function recordInNewNote({ mode, file, title }) {
  const ws = useStore.getState().activeWorkspace;
  if (!ws) throw new Error('Pick a workspace first');
  if (!canEdit(ws)) throw new Error(`You can only view “${ws.name}” — switch to a workspace you can edit`);
  const localId = `rec-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  // Record first: if the microphone isn't allowed, no empty note is left behind.
  if (mode !== 'file') await useRecorder.getState().start({ mode, localId, noteId: null, workspaceId: ws.id, title });
  let note;
  try {
    note = await newMeetingNote(title, html => withRecording(html, { localId, title, status: mode === 'file' ? 'uploading' : 'recording' }));
    if (!note) throw new Error('The meeting note couldn’t be made');
  } catch (err) {
    if (mode !== 'file') await useRecorder.getState().cancel();
    throw err;
  }
  if (mode !== 'file') useRecorder.getState().attachNote(note.id, ws.id);
  await openNote(note.id);
  useStore.getState().setView('editor');
  if (mode === 'file') {
    uploadAudioFile(file, { localId, noteId: note.id, workspaceId: ws.id, title })
      .then(() => toast.success('Uploaded'))
      .catch(err => toast.error(errorText(err, 'The upload failed — it’s saved on this device and will be tried again')));
  }
}

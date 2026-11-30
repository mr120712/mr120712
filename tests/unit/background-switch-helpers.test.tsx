// @polsia:user-owned — avviso al ritorno (una volta per video), messaggi di errore del player e
// contatore degli ascolti gratuiti per fonte.
import { describe, expect, it } from 'vitest';
import {
  createReturnNoticeTracker,
  noteHiddenPause,
  takeReturnNotice,
  youtubeWatchUrl,
} from '@/lib/music/background-switch';
import {
  failureMessage,
  REMOVED_SOURCE_MESSAGE,
  showsFreePlayCounter,
} from '@/lib/music/player-messages';

function denied(reason: string, extra: Record<string, unknown> = {}) {
  return new Error(reason, { cause: { allowed: false, reason, ...extra } });
}

// Un brano salvato in passato da una fonte rimossa (non più riproducibile).
const removed = { playbackMode: 'audius' };

describe('avviso al ritorno: solo dopo una pausa dovuta alla pagina nascosta', () => {
  it('mostra l’avviso per il video fermato, se è ancora quello corrente', () => {
    const tracker = createReturnNoticeTracker();
    expect(takeReturnNotice(tracker, 'aaaaaaaaaaa')).toBeNull();
    noteHiddenPause(tracker, 'aaaaaaaaaaa');
    expect(takeReturnNotice(tracker, 'aaaaaaaaaaa')).toBe('aaaaaaaaaaa');
    // Consumed: a second "visible" event does not show it again.
    expect(takeReturnNotice(tracker, 'aaaaaaaaaaa')).toBeNull();
  });

  it('al massimo una volta per video', () => {
    const tracker = createReturnNoticeTracker();
    noteHiddenPause(tracker, 'aaaaaaaaaaa');
    expect(takeReturnNotice(tracker, 'aaaaaaaaaaa')).toBe('aaaaaaaaaaa');
    noteHiddenPause(tracker, 'aaaaaaaaaaa');
    expect(takeReturnNotice(tracker, 'aaaaaaaaaaa')).toBeNull();
    noteHiddenPause(tracker, 'bbbbbbbbbbb');
    expect(takeReturnNotice(tracker, 'bbbbbbbbbbb')).toBe('bbbbbbbbbbb');
  });

  it('niente avviso se nel frattempo è cambiato il brano', () => {
    const tracker = createReturnNoticeTracker();
    noteHiddenPause(tracker, 'aaaaaaaaaaa');
    expect(takeReturnNotice(tracker, 'bbbbbbbbbbb')).toBeNull();
    expect(takeReturnNotice(tracker, null)).toBeNull();
    noteHiddenPause(tracker, null);
    expect(takeReturnNotice(tracker, null)).toBeNull();
  });

  it('link YouTube solo per un id valido', () => {
    expect(youtubeWatchUrl('aaaaaaaaaaa')).toBe('https://www.youtube.com/watch?v=aaaaaaaaaaa');
    expect(youtubeWatchUrl('x"><script>')).toBe('https://www.youtube.com/');
  });
});

describe('messaggi di errore del player', () => {
  it('fonte rimossa: un messaggio chiaro e neutro, mai il nome della fonte', () => {
    expect(REMOVED_SOURCE_MESSAGE).toBe('Questo brano non è più disponibile su Solco.');
    for (const error of [denied('license_not_allowed'), denied('not_streamable'), null]) {
      const message = failureMessage(error, removed);
      expect(message).toBe('Questo brano non è disponibile al momento.');
      expect(message).not.toMatch(/audius/i);
    }
  });

  it('Jamendo è spento: messaggio neutro, nessuna promessa Premium', () => {
    const jamendo = { playbackMode: 'jamendo', sourceUrl: null };
    for (const error of [denied('premium_required'), denied('unauthorized'), null]) {
      const message = failureMessage(error, jamendo);
      expect(message).toBe('Questo brano non è disponibile al momento.');
      expect(message).not.toMatch(/Premium|Jamendo/);
    }
    expect(failureMessage(denied('premium_required'), removed)).not.toMatch(/Premium|Jamendo/);
  });

  it('mantiene i messaggi esistenti per gli altri motivi', () => {
    expect(failureMessage(null, { playbackMode: 'radio' })).toContain('stazione radio');
    expect(failureMessage(null, { playbackMode: 'podcast' })).toContain('episodio');
    expect(failureMessage(null, { playbackMode: 'upload' })).toContain('Il file di questo brano');
    expect(failureMessage(new Error('rete'), { playbackMode: 'jamendo' })).toBe(
      'Questo brano non è disponibile al momento.',
    );
  });
});

describe('contatore "Ascolti gratuiti": solo per le fonti che lo usano', () => {
  it('podcast sì; radio, YouTube e le fonti rimosse no', () => {
    expect(showsFreePlayCounter('audius')).toBe(false);
    expect(showsFreePlayCounter('solco')).toBe(false);
    expect(showsFreePlayCounter('podcast')).toBe(true);
    expect(showsFreePlayCounter('radio')).toBe(false);
    expect(showsFreePlayCounter('youtube')).toBe(false);
    expect(showsFreePlayCounter('song')).toBe(false);
    expect(showsFreePlayCounter('jamendo')).toBe(false);
    expect(showsFreePlayCounter(undefined)).toBe(false);
  });

  it('brani in evidenza sì (decide l’id); gli upload pubblici, con lo stesso stream, no', () => {
    expect(showsFreePlayCounter('upload', `upload:${'c'.repeat(25)}`)).toBe(false);
    // Brano in evidenza della Home: ha il suo conteggio Free (30 avvii al mese).
    expect(showsFreePlayCounter('upload', 'upload:Pop/A - B.mp3')).toBe(true);
    // Id storici di audio.com (fonte rimossa): nessun contatore.
    expect(showsFreePlayCounter('upload', 'upload:audiocom~111')).toBe(false);
    expect(showsFreePlayCounter('upload', 'audiocom:111')).toBe(false);
    expect(showsFreePlayCounter('upload')).toBe(false);
  });
});

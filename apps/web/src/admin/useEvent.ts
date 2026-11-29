import {
  type EventConfig,
  eventConfigSchema,
  type EventDetails,
  eventDetailsSchema,
} from '@psst/domain/config';
import { envelopeLink } from '@psst/domain/envelope';
import { type Problem } from '@psst/domain/matching/draw';
import { cryptoRng } from '@psst/domain/random';
import { drawAndSeal, uploadOf } from '@psst/domain/seal';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';

import { api, ApiError, type ServerEvent } from '../api';
import { saveLinks, type StoredLink } from '../storage';

/**
 * The organizer's event: loaded with the admin token, edited locally, saved as you go (debounced, with the server's
 * version so two devices can't silently overwrite each other), and drawn.
 */
export interface Draft {
  name: string;
  date: string;
  budget: string;
  notes: string;
}

export type SaveState = 'conflict' | 'error' | 'invalid' | 'saved' | 'saving' | 'unsaved';

export type DrawFailure =
  | { kind: 'error'; message: string }
  | { kind: 'problems'; issues: string[]; problems: Array<{ drawId: string; problem: Problem }> };

const toDraft = (details: EventDetails): Draft => ({
  name: details.name,
  date: details.date ?? '',
  budget: details.budget ?? '',
  notes: details.notes ?? '',
});

export const toDetails = (draft: Draft): EventDetails | undefined => {
  const parsed = eventDetailsSchema.safeParse({ ...draft, date: draft.date || null });
  return parsed.success ? parsed.data : undefined;
};

const AUTOSAVE_MS = 700;

export const useEvent = (eventId: string, token: string) => {
  const [server, setServer] = useState<ServerEvent>();
  const [load, setLoad] = useState<'loading' | 'notFound' | 'offline' | 'ready'>('loading');
  const [draft, setDraft] = useState<Draft>({ name: '', date: '', budget: '', notes: '' });
  const [config, setConfig] = useState<EventConfig>({
    households: [],
    people: [],
    exclusions: [],
    draws: [],
  });
  const [save, setSave] = useState<SaveState>('saved');

  const versionRef = useRef(0);
  const dirtyRef = useRef(false);
  const inFlightRef = useRef<Promise<void> | undefined>(undefined);
  const latestRef = useRef({ draft, config });
  // Read by the save loop and the draw, which run after the render that changed them.
  useEffect(() => {
    latestRef.current = { draft, config };
  }, [draft, config]);
  // The version the page renders with (stale-draw notice); versionRef is what saves send.
  const [version, setVersion] = useState(0);

  const refresh = useCallback(async () => {
    const event = await api.event(eventId, token);
    setServer(event);
    return event;
  }, [eventId, token]);

  useEffect(() => {
    refresh()
      .then((event) => {
        versionRef.current = event.version;
        setVersion(event.version);
        setDraft(toDraft(event.details));
        setConfig(event.config);
        setLoad('ready');
      })
      .catch((caught: unknown) =>
        setLoad(caught instanceof ApiError && caught.status === 404 ? 'notFound' : 'offline'),
      );
  }, [refresh]);

  // Opens happen elsewhere: look again whenever the organizer comes back to the page.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && load === 'ready') {
        refresh().catch(() => undefined);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [load, refresh]);

  const persist = useCallback(async () => {
    while (dirtyRef.current) {
      dirtyRef.current = false;
      const details = toDetails(latestRef.current.draft);
      const parsed = eventConfigSchema.safeParse(latestRef.current.config);
      if (!details || !parsed.success) {
        setSave('invalid');
        return;
      }
      setSave('saving');
      try {
        const saved = await api.save(eventId, token, {
          version: versionRef.current,
          details,
          config: parsed.data,
        });
        versionRef.current = saved.version;
        setVersion(saved.version);
        setServer((current) => current && { ...current, version: saved.version, details });
      } catch (caught) {
        setSave(caught instanceof ApiError && caught.status === 409 ? 'conflict' : 'error');
        dirtyRef.current = true;
        return;
      }
    }
    setSave('saved');
  }, [eventId, token]);

  const flush = useCallback((): Promise<void> => {
    inFlightRef.current ??= persist().finally(() => {
      inFlightRef.current = undefined;
    });
    return inFlightRef.current;
  }, [persist]);

  useEffect(() => {
    if (!dirtyRef.current || save === 'conflict') {
      return undefined;
    }
    const timer = setTimeout(() => void flush(), AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [draft, config, flush, save]);

  const edit = useCallback((change: (config: EventConfig) => EventConfig) => {
    dirtyRef.current = true;
    setSave((current) => (current === 'conflict' ? current : 'unsaved'));
    setConfig((current) => change(current));
  }, []);

  const editDraft = useCallback((patch: Partial<Draft>) => {
    dirtyRef.current = true;
    setSave((current) => (current === 'conflict' ? current : 'unsaved'));
    setDraft((current) => ({ ...current, ...patch }));
  }, []);

  /**
   * The draw, in this browser: match, encrypt, upload the sealed envelopes (never a key), keep the links on this
   * device. The results exist only inside drawAndSeal; once it returns, only links remain.
   */
  const draw = useCallback(async (): Promise<DrawFailure | undefined> => {
    await flush();
    const details = toDetails(latestRef.current.draft);
    const parsed = eventConfigSchema.safeParse(latestRef.current.config);
    if (!details || !parsed.success) {
      return { kind: 'error', message: 'Completa los nombres que faltan antes de sortear.' };
    }
    const outcome = await drawAndSeal(details, parsed.data, cryptoRng());
    if (!outcome.ok) {
      return { kind: 'problems', issues: outcome.issues, problems: outcome.problems };
    }
    try {
      const result = await api.draw(eventId, token, {
        version: versionRef.current,
        details,
        config: parsed.data,
        envelopes: outcome.givers.map(uploadOf),
      });
      versionRef.current = result.version;
      setVersion(result.version);
      const links: Record<string, StoredLink> = {};
      for (const giver of outcome.givers) {
        links[giver.giverId] = {
          giverName: giver.giverName,
          envelopeId: giver.envelopeId,
          url: envelopeLink(location.origin, giver.envelopeId, giver.key),
        };
      }
      saveLinks(eventId, result.drawnAt, links);
      await refresh();
      return undefined;
    } catch (caught) {
      return {
        kind: 'error',
        message:
          caught instanceof ApiError && caught.status === 409
            ? 'El evento ha cambiado desde otro dispositivo. Recarga la página antes de sortear.'
            : 'No se ha podido guardar el sorteo. Comprueba tu conexión y vuelve a probar: no se ha enviado nada.',
      };
    }
  }, [eventId, token, flush, refresh]);

  return {
    load,
    server,
    draft,
    config,
    save,
    version,
    edit,
    editDraft,
    refresh,
    draw,
  };
};

/**
 * What the organizer's own device remembers, in localStorage and nowhere else: their events' admin links and, after a
 * draw, the givers' links so they can be sent again. "Olvidar enlaces en este dispositivo" deletes the latter.
 */
const KEY = 'amigo-invisible:v1';

export interface StoredLink {
  giverName: string;
  envelopeId: string;
  url: string;
}

export interface StoredEvent {
  name: string;
  adminPath: string;
  adminLinkSaved: boolean;
  links?: { drawnAt: string; byGiver: Record<string, StoredLink> };
}

type Stored = Record<string, StoredEvent>;

const read = (): Stored => {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Stored) : {};
  } catch {
    return {};
  }
};

const write = (stored: Stored): void => {
  try {
    localStorage.setItem(KEY, JSON.stringify(stored));
  } catch {
    // Private browsing, a full quota: the links are on the page still, and this device just won't remember them.
  }
};

const change = (
  eventId: string,
  update: (event: StoredEvent | undefined) => StoredEvent | undefined,
): void => {
  const stored = read();
  const next = update(stored[eventId]);
  if (next) {
    stored[eventId] = next;
  } else {
    delete stored[eventId];
  }
  write(stored);
};

export const storedEvents = (): Array<[string, StoredEvent]> => Object.entries(read());

export const storedEvent = (eventId: string): StoredEvent | undefined => read()[eventId];

/** `adminLinkSaved`: false right after creating the event (the page asks to save the link), true otherwise. */
export const rememberEvent = (
  eventId: string,
  name: string,
  adminPath: string,
  adminLinkSaved = true,
): void => {
  change(eventId, (event) => ({ adminLinkSaved, ...event, name, adminPath }));
};

export const markAdminLinkSaved = (eventId: string): void => {
  change(eventId, (event) => event && { ...event, adminLinkSaved: true });
};

export const forgetEvent = (eventId: string): void => {
  change(eventId, () => undefined);
};

export const saveLinks = (
  eventId: string,
  drawnAt: string,
  byGiver: Record<string, StoredLink>,
): void => {
  change(eventId, (event) => event && { ...event, links: { drawnAt, byGiver } });
};

export const forgetLinks = (eventId: string): void => {
  change(eventId, (event) => {
    if (!event) {
      return undefined;
    }
    const { links: _links, ...rest } = event;
    return rest;
  });
};

import type { EventConfig, EventDetails } from '@psst/domain/config';

/** The server's API. The admin token goes in a header, never in a URL; no cookies, no Referer. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: { error?: string; issues?: string[] },
  ) {
    super(body.error ?? `HTTP ${status}`);
  }
}

const request = async <T>(
  method: 'DELETE' | 'GET' | 'POST' | 'PUT',
  path: string,
  { token, body }: { token?: string; body?: unknown } = {},
): Promise<T> => {
  const headers: Record<string, string> = {};
  if (token !== undefined) {
    headers.authorization = `Bearer ${token}`;
  }
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  const init: RequestInit = {
    method,
    headers,
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
  }
  const response = await fetch(path, init);
  if (!response.ok) {
    const error = (await response.json().catch(() => ({}))) as ApiError['body'];
    throw new ApiError(response.status, error);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
};

export interface Open {
  at: string;
  device: string;
}

export interface EnvelopeStatus {
  envelopeId: string;
  giverId: string;
  giverName: string;
  opens: number;
  firstOpen: Open | null;
}

export interface ServerEvent {
  id: string;
  details: EventDetails;
  config: EventConfig;
  version: number;
  drawnVersion: number | null;
  createdAt: string;
  updatedAt: string;
  drawnAt: string | null;
  deleteAfter: string;
  envelopes: EnvelopeStatus[];
}

export interface Upload {
  envelopeId: string;
  giverId: string;
  giverName: string;
  iv: string;
  ciphertext: string;
}

export const api = {
  info: () => request<{ organizerCode: boolean; retentionDays: number }>('GET', '/api/info'),
  createEvent: (details: EventDetails, code?: string) =>
    request<{ id: string; adminToken: string }>('POST', '/api/events', { body: { details, code } }),
  event: (id: string, token: string) => request<ServerEvent>('GET', `/api/events/${id}`, { token }),
  save: (
    id: string,
    token: string,
    body: { version: number; details: EventDetails; config: EventConfig },
  ) => request<{ version: number }>('PUT', `/api/events/${id}`, { token, body }),
  draw: (
    id: string,
    token: string,
    body: { version: number; details: EventDetails; config: EventConfig; envelopes: Upload[] },
  ) =>
    request<{ version: number; drawnAt: string }>('POST', `/api/events/${id}/draw`, {
      token,
      body,
    }),
  deleteEvent: (id: string, token: string) =>
    request<undefined>('DELETE', `/api/events/${id}`, { token }),
  envelope: (id: string) => request<{ giverName: string }>('GET', `/api/envelopes/${id}`),
  open: (id: string) =>
    request<{ iv: string; ciphertext: string; opens: Open[] }>(
      'POST',
      `/api/envelopes/${id}/open`,
      { body: {} },
    ),
};

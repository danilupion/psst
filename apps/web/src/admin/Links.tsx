import { useState } from 'preact/hooks';

import { type EnvelopeStatus } from '../api';
import { moment, times } from '../format';
import { forgetLinks, storedEvent } from '../storage';
import { CopyButton, Notice, ShareButton } from '../ui';

/**
 * After the draw: one row per giver, with whether their link was opened (first time and device: never a result), and
 * the link itself to share or copy when this device keeps it.
 */
export const Links = ({
  eventId,
  eventName,
  envelopes,
  drawnAt,
  stale,
  justDrawn,
  refresh,
}: {
  eventId: string;
  eventName: string;
  envelopes: EnvelopeStatus[];
  drawnAt: string | null;
  stale: boolean;
  justDrawn: boolean;
  refresh: () => void;
}) => {
  // Read on every render: a draw just saved new links, and «Olvidar» removes them.
  const [, setForgotten] = useState(0);
  const links = storedEvent(eventId)?.links;
  const linkFor = (envelope: EnvelopeStatus) => {
    const link = links?.byGiver[envelope.giverId];
    return link?.envelopeId === envelope.envelopeId ? link.url : undefined;
  };
  const missing = envelopes.some((envelope) => !linkFor(envelope));
  const opened = envelopes.filter((envelope) => envelope.opens > 0).length;

  return (
    <section id="enlaces" class="card" aria-labelledby="enlaces-title">
      <h2 id="enlaces-title">Enlaces</h2>
      {justDrawn && (
        <Notice kind="ok">
          ¡Sorteo hecho! Envía a cada persona solo su enlace. Nadie, tampoco tú, puede ver los
          resultados.
        </Notice>
      )}
      {stale && (
        <Notice kind="warning">
          Has cambiado el evento después del sorteo. Los enlaces muestran el sorteo anterior: vuelve
          a sortear si quieres que cuenten los cambios.
        </Notice>
      )}
      <p class="muted small">
        {drawnAt ? `Sorteo del ${moment(drawnAt)}. ` : ''}
        Abiertos: {opened} de {envelopes.length}. Si una persona dice que no abrió su enlace y aquí
        aparece abierto, alguien lo vio: vuelve a sortear.
      </p>
      <ul class="links">
        {envelopes.map((envelope) => {
          const url = linkFor(envelope);
          return (
            <li key={envelope.envelopeId} class="links__row">
              <div class="links__who">
                <strong>{envelope.giverName}</strong>
                {envelope.firstOpen ? (
                  <span class="status status--opened">
                    Abierto · {moment(envelope.firstOpen.at)} · {envelope.firstOpen.device}
                    {envelope.opens > 1 ? ` · ${times(envelope.opens)}` : ''}
                  </span>
                ) : (
                  <span class="status">Sin abrir</span>
                )}
              </div>
              {url && (
                <div class="links__actions">
                  <ShareButton
                    title="Amigo Invisible"
                    text={`${envelope.giverName}: tu amigo invisible de «${eventName}». Este enlace es solo para ti.`}
                    url={url}
                    className="button button--small button--primary"
                  />
                  <CopyButton text={url} className="button button--small" />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {missing && (
        <p class="muted small">
          Los enlaces solo se guardan en el dispositivo donde se hizo el sorteo. Si los has perdido,
          vuelve a sortear.
        </p>
      )}
      <div class="actions">
        <button type="button" class="button" onClick={refresh}>
          Actualizar estado
        </button>
        {links && (
          <button
            type="button"
            class="button button--quiet"
            onClick={() => {
              if (
                confirm(
                  '¿Olvidar los enlaces en este dispositivo? No podrás reenviarlos desde aquí.',
                )
              ) {
                forgetLinks(eventId);
                setForgotten((count) => count + 1);
              }
            }}
          >
            Olvidar enlaces en este dispositivo
          </button>
        )}
      </div>
    </section>
  );
};

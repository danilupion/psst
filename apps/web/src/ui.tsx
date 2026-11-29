import type { ComponentChildren } from 'preact';

import { useEffect, useRef, useState } from 'preact/hooks';

/** Small shared pieces: copy and share buttons, a confirmation dialog, notices. */

const copyText = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers, or no permission: select it in a field and copy from there.
    const field = document.createElement('textarea');
    field.value = text;
    field.setAttribute('readonly', '');
    field.className = 'offscreen';
    document.body.append(field);
    field.select();
    // oxlint-disable-next-line typescript/no-deprecated -- the fallback for browsers without the Clipboard API
    const copied = document.execCommand('copy');
    field.remove();
    return copied;
  }
};

export const CopyButton = ({
  text,
  label = 'Copiar',
  className = 'button',
}: {
  text: string;
  label?: string;
  className?: string;
}) => {
  const [state, setState] = useState<'copied' | 'failed' | 'idle'>('idle');
  useEffect(() => {
    if (state === 'idle') {
      return undefined;
    }
    const timer = setTimeout(() => setState('idle'), 2_000);
    return () => clearTimeout(timer);
  }, [state]);
  return (
    <button
      type="button"
      class={className}
      onClick={async () => setState((await copyText(text)) ? 'copied' : 'failed')}
    >
      {state === 'copied' ? '¡Copiado!' : state === 'failed' ? 'No se pudo copiar' : label}
    </button>
  );
};

/**
 * The system's share sheet (Web Share API), which hands the link to WhatsApp or any app as it is. Never a wa.me
 * link: that would put the key, in its URL, on WhatsApp's web servers.
 */
const canShare = (): boolean => typeof navigator.share === 'function';

export const ShareButton = ({
  title,
  text,
  url,
  label = 'Compartir',
  className = 'button button--primary',
}: {
  title: string;
  text: string;
  url: string;
  label?: string;
  className?: string;
}) => {
  if (!canShare()) {
    return null;
  }
  return (
    <button
      type="button"
      class={className}
      onClick={() => {
        navigator.share({ title, text, url }).catch(() => undefined);
      }}
    >
      {label}
    </button>
  );
};

export const Dialog = ({
  open,
  title,
  children,
  confirmLabel,
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  children: ComponentChildren;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) => {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) {
      return;
    }
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);
  return (
    <dialog
      ref={ref}
      class="dialog"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <h2>{title}</h2>
      <div class="dialog__body">{children}</div>
      <div class="actions">
        <button type="button" class="button" onClick={onCancel} disabled={busy}>
          Cancelar
        </button>
        <button
          type="button"
          class={danger ? 'button button--danger' : 'button button--primary'}
          onClick={onConfirm}
          disabled={busy}
        >
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
};

export const Notice = ({
  kind,
  children,
}: {
  kind: 'danger' | 'info' | 'ok' | 'warning';
  children: ComponentChildren;
}) => (
  <div class={`notice notice--${kind}`} role={kind === 'danger' ? 'alert' : 'status'}>
    {children}
  </div>
);

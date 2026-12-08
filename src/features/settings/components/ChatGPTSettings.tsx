import { useEffect, useRef, useState } from 'react';
import { chatgptStatus, disconnectChatGPT, startChatGPT, type ChatGPTStatus } from '../../assistant/api/ai';
import { Button } from '../../../shared/ui/ui';

const USAGE_URL = 'https://chatgpt.com/#settings/Usage';

interface Props {
  userId: string;
  desktop: boolean;
  result?: string | null;
  onChange?: () => void;
}

export default function ChatGPTSettings({ userId, desktop, result, onChange }: Props) {
  const local = desktop || (location.protocol === 'http:' && location.hostname === '127.0.0.1');
  const loopbackAlias = !desktop && location.protocol === 'http:' && location.hostname === 'localhost';
  const [status, setStatus] = useState<ChatGPTStatus | null>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState(
    result === 'error' ? 'No se pudo conectar con ChatGPT. Vuelve a intentarlo.'
      : result === 'cancelled' ? 'Se canceló la autorización de ChatGPT.' : '',
  );
  const actionRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!local) return;
    const controller = new AbortController();
    void chatgptStatus(userId, controller.signal).then(value => {
      if (!controller.signal.aborted) setStatus(value);
    }).catch(() => {
      if (!controller.signal.aborted) setError('No se pudo consultar la conexión con ChatGPT.');
    });
    return () => { controller.abort(); actionRef.current?.abort(); };
  }, [local, userId]);

  function cancel() {
    actionRef.current?.abort();
    setNotice('');
    setBusy(false);
  }

  function connect() {
    const controller = new AbortController();
    actionRef.current = controller;
    setBusy(true);
    setNotice('');
    setError('');
    if (desktop) setNotice('Autoriza la conexión en el navegador y vuelve a IraNotes.');
    void startChatGPT(userId, desktop, controller.signal).then(async () => {
      if (!desktop || controller.signal.aborted) return;
      const connection = await chatgptStatus(userId, controller.signal);
      if (controller.signal.aborted) return;
      setStatus(connection);
      onChange?.();
      setNotice('Cuenta conectada.');
      setBusy(false);
    }).catch((cause: unknown) => {
      if (controller.signal.aborted) return;
      setNotice('');
      setError(cause instanceof Error ? cause.message : 'No se pudo iniciar la autorización de ChatGPT.');
      setBusy(false);
    });
  }

  async function disconnect() {
    const controller = new AbortController();
    actionRef.current = controller;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const revoked = await disconnectChatGPT(userId, controller.signal);
      if (controller.signal.aborted) return;
      setStatus(previous => ({ ...previous, connected: false, planEnabled: false }));
      onChange?.();
      setNotice(revoked ? 'Cuenta desconectada.' : 'Cuenta desconectada en IraNotes. Puedes revocar el acceso desde los ajustes de ChatGPT.');
    } catch {
      if (!controller.signal.aborted) setError('No se pudo desconectar la cuenta. Vuelve a intentarlo.');
    } finally { if (!controller.signal.aborted) setBusy(false); }
  }

  if ((!local && !loopbackAlias) || (!desktop && status === null)) return null;
  return (
    <section className="mt-6 text-xs text-muted" aria-labelledby="chatgpt-settings-title">
      <h2 id="chatgpt-settings-title" className="mb-2 font-medium text-secondary">ChatGPT</h2>
      {status === null ? (
        <p>Para vincular tu plan desde el ejecutable, conecta IraNotes a un servidor local actualizado en 127.0.0.1.</p>
      ) : loopbackAlias ? (
        <p>Abre IraNotes en <a className="underline" href={location.href.replace('//localhost', '//127.0.0.1')}>127.0.0.1</a> para conectar tu cuenta.</p>
      ) : (
        <>
          <p>Usa tu plan de ChatGPT en el Asistente si tu cuenta tiene acceso.</p>
          {status?.connected && (
            <p className="mt-2 text-secondary">
              {status.email ?? 'Cuenta conectada'} · {status.planEnabled ? 'Uso del plan habilitado' : 'Uso del plan pendiente de autorización'}
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {status && <Button disabled={busy} onClick={connect}>{status.connected ? 'Volver a autorizar' : 'Continuar con ChatGPT'}</Button>}
            {desktop && busy && notice && <Button onClick={cancel}>Cancelar</Button>}
            {status?.connected && <Button disabled={busy} onClick={() => void disconnect()}>Desconectar</Button>}
            {(status?.connected || notice) && <a className="underline" href={USAGE_URL} target="_blank" rel="noreferrer" onClick={event => {
              if (!desktop) return;
              event.preventDefault();
              void import('@tauri-apps/plugin-opener').then(({ openUrl }) => openUrl(USAGE_URL))
                .catch(() => setError('No se pudieron abrir los ajustes de ChatGPT en el navegador.'));
            }}>Gestionar uso en ChatGPT</a>}
          </div>
          {notice && <p className="mt-2" role="status">{notice}</p>}
          {error && <p className="mt-2 text-danger" role="alert">{error}</p>}
          {!status && !error && <p role="status">Comprobando la conexión…</p>}
        </>
      )}
    </section>
  );
}

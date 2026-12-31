import { useEffect, useRef, useState } from "react";
import {
  chatgptStatus,
  disconnectChatGPT,
  startChatGPT,
  type ChatGPTStatus,
} from "../../assistant/api/ai";
import { OpenNewWindow, Sparks } from "../../../shared/ui/icons";
import { Button } from "../../../shared/ui/ui";

const USAGE_URL = "https://chatgpt.com/#settings/Usage";

interface Props {
  userId: string;
  desktop: boolean;
  result?: string | null;
  onChange?: () => void;
  onUnavailable?: () => void;
}

export default function ChatGPTSettings({
  userId,
  desktop,
  result,
  onChange,
  onUnavailable,
}: Props) {
  const local =
    desktop ||
    (location.protocol === "http:" && location.hostname === "127.0.0.1");
  const loopbackAlias =
    !desktop &&
    location.protocol === "http:" &&
    location.hostname === "localhost";
  const [status, setStatus] = useState<ChatGPTStatus | null>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState(
    result === "error"
      ? "No se pudo conectar con ChatGPT. Vuelve a intentarlo."
      : result === "cancelled"
        ? "Se canceló la autorización de ChatGPT."
        : "",
  );
  const actionRef = useRef<AbortController | null>(null);
  const onUnavailableRef = useRef(onUnavailable);
  onUnavailableRef.current = onUnavailable;

  useEffect(() => {
    if (!local) return;
    const controller = new AbortController();
    void chatgptStatus(userId, controller.signal)
      .then((value) => {
        if (controller.signal.aborted) return;
        setStatus(value);
        if (!desktop && value === null) onUnavailableRef.current?.();
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setError("No se pudo consultar la conexión con ChatGPT.");
      });
    return () => {
      controller.abort();
      actionRef.current?.abort();
    };
  }, [desktop, local, userId]);

  function cancel() {
    actionRef.current?.abort();
    setNotice("");
    setBusy(false);
  }

  function connect() {
    const controller = new AbortController();
    actionRef.current = controller;
    setBusy(true);
    setNotice("");
    setError("");
    if (desktop)
      setNotice("Autoriza la conexión en el navegador y vuelve a IraNotes.");
    void startChatGPT(userId, desktop, controller.signal)
      .then(async () => {
        if (!desktop || controller.signal.aborted) return;
        const connection = await chatgptStatus(userId, controller.signal);
        if (controller.signal.aborted) return;
        setStatus(connection);
        onChange?.();
        setNotice("Cuenta conectada.");
        setBusy(false);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setNotice("");
        setError(
          cause instanceof Error
            ? cause.message
            : "No se pudo iniciar la autorización de ChatGPT.",
        );
        setBusy(false);
      });
  }

  async function disconnect() {
    const controller = new AbortController();
    actionRef.current = controller;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const revoked = await disconnectChatGPT(userId, controller.signal);
      if (controller.signal.aborted) return;
      setStatus((previous) => ({
        ...previous,
        connected: false,
        planEnabled: false,
      }));
      onChange?.();
      setNotice(
        revoked
          ? "Cuenta desconectada."
          : "Cuenta desconectada en IraNotes. Puedes revocar el acceso desde los ajustes de ChatGPT.",
      );
    } catch {
      if (!controller.signal.aborted)
        setError("No se pudo desconectar la cuenta. Vuelve a intentarlo.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  if ((!local && !loopbackAlias) || (!desktop && status === null)) return null;

  return (
    <section
      className="border border-line bg-subtle"
      aria-labelledby="chatgpt-settings-title"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-4">
        <h4
          id="chatgpt-settings-title"
          className="flex items-center gap-2 text-sm font-semibold text-ink"
        >
          <Sparks size={16} className="text-muted" />
          ChatGPT
        </h4>
        {status && (
          <span className="inline-flex items-center gap-2 border border-line bg-surface px-2.5 py-1 text-xs text-secondary">
            <span
              aria-hidden="true"
              className={`size-2 ${
                status.connected ? "bg-primary" : "bg-faint"
              }`}
            />
            {status.connected ? "Conectado" : "Sin conectar"}
          </span>
        )}
      </div>

      <div className="space-y-4 px-5 py-5 text-[13px] leading-6 text-muted">
        {status === null ? (
          <p>
            Para vincular tu plan desde el ejecutable, conecta IraNotes a un
            servidor local actualizado en{" "}
            <code className="border border-line bg-surface px-1 py-0.5 font-mono text-[11px] text-secondary">
              127.0.0.1
            </code>
            .
          </p>
        ) : loopbackAlias ? (
          <p>
            Abre IraNotes en{" "}
            <a
              className="font-medium text-ink underline underline-offset-3"
              href={location.href.replace("//localhost", "//127.0.0.1")}
            >
              127.0.0.1
            </a>{" "}
            para conectar tu cuenta.
          </p>
        ) : (
          <>
            <p className="max-w-[54ch]">
              Usa tu plan de ChatGPT en el Asistente si tu cuenta tiene acceso.
            </p>

            {status?.connected && (
              <div className="border border-line bg-surface px-3.5 py-2.5 text-xs">
                <p className="font-medium text-ink">
                  {status.email ?? "Cuenta conectada"}
                </p>
                <p className="mt-0.5 text-[11px] text-muted">
                  {status.planEnabled
                    ? "Uso del plan habilitado"
                    : "Uso del plan pendiente de autorización"}
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {status && (
                <Button
                  variant={status.connected ? "secondary" : "primary"}
                  disabled={busy}
                  onClick={connect}
                >
                  {status.connected
                    ? "Volver a autorizar"
                    : "Continuar con ChatGPT"}
                </Button>
              )}
              {desktop && busy && notice && (
                <Button onClick={cancel}>Cancelar</Button>
              )}
              {status?.connected && (
                <Button disabled={busy} onClick={() => void disconnect()}>
                  Desconectar
                </Button>
              )}
              {(status?.connected || notice) && (
                <a
                  className="inline-flex items-center gap-1.5 px-2 py-2 text-xs text-secondary underline underline-offset-3 hover:text-ink"
                  href={USAGE_URL}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(event) => {
                    if (!desktop) return;
                    event.preventDefault();
                    void import("@tauri-apps/plugin-opener")
                      .then(({ openUrl }) => openUrl(USAGE_URL))
                      .catch(() =>
                        setError(
                          "No se pudieron abrir los ajustes de ChatGPT en el navegador.",
                        ),
                      );
                  }}
                >
                  Gestionar uso en ChatGPT
                  <OpenNewWindow size={13} />
                </a>
              )}
            </div>

            {notice && (
              <p
                className="border-l-2 border-strong bg-surface px-3 py-2 text-xs text-secondary"
                role="status"
              >
                {notice}
              </p>
            )}
            {error && (
              <p
                className="border-l-2 border-danger bg-danger-soft px-3 py-2 text-xs text-danger"
                role="alert"
              >
                {error}
              </p>
            )}
            {!status && !error && (
              <p role="status" className="text-muted">
                Comprobando la conexión…
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
}

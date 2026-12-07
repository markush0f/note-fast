import { useState, type FormEvent } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getServerURL, requestPasswordReset, resetPassword, setServerURL, signIn, signUp } from "../../../infrastructure/api/cloud";
import DesktopDownload from "../../desktop/DesktopDownload";
import { Button } from "../../../shared/ui/ui";

export default function AuthScreen({ onAuthenticated, resetToken, onResetClosed }: { onAuthenticated: () => void; resetToken?: string; onResetClosed?: () => void }) {
  const desktop = isTauri();
  const [register, setRegister] = useState(false);
  const [recover, setRecover] = useState(false);
  const [notice, setNotice] = useState('');
  const [resetDone, setResetDone] = useState(false);
  const [serverUrl, setServerUrl] = useState(() => (desktop ? getServerURL() || (import.meta.env.DEV ? "" : "http://127.0.0.1:3000") : ""));
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (desktop) {
        if (!import.meta.env.DEV && !serverUrl.trim()) throw new Error("Indica la URL del servidor de ntbk.");
        setServerURL(serverUrl);
      }
      if (resetToken) {
        await resetPassword(resetToken, password);
        setPassword(''); setResetDone(true);
        return;
      }
      if (recover) {
        await requestPasswordReset(email);
        setNotice('Si existe una cuenta con ese correo, recibirás un enlace para cambiar la contraseña.');
        return;
      }
      if (register) await signUp(name, email, password);
      else await signIn(email, password);
      onAuthenticated();
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "";
      setError(
        message.startsWith("La URL del servidor") || message.startsWith("Indica la URL")
          ? message
          : recover || resetToken ? message || 'No se pudo completar la recuperación.'
          : register
            ? "No se pudo crear la cuenta. Comprueba los datos; la contraseña debe tener al menos 12 caracteres."
            : "Correo o contraseña incorrectos, o servidor no disponible.",
      );
    } finally {
      setBusy(false);
    }
  };

  return <main className="grid min-h-full place-items-center bg-subtle p-5 text-ink">
    <div className="w-full max-w-sm">
    <form onSubmit={submit} className="rounded-lg border border-line bg-surface p-7 shadow-sm">
      <h1 className="mb-2 text-xl font-semibold">Cuaderno</h1>
      <p className="mb-6 text-sm text-muted">{resetToken ? 'Elige una contraseña nueva.' : recover ? 'Te enviaremos un enlace de recuperación.' : register ? "Crea una cuenta para guardar tu cuaderno de forma segura." : "Inicia sesión para acceder a tu cuaderno."}</p>
      {desktop && <label className="mb-4 block text-sm">Servidor<input required={!import.meta.env.DEV} type="url" placeholder="http://127.0.0.1:3000" value={serverUrl} onChange={(e) => setServerUrl(e.target.value)} className="mt-1 block w-full rounded border border-line bg-subtle px-3 py-2" /></label>}
      {register && <label className="mb-4 block text-sm">Nombre<input required autoComplete="name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} className="mt-1 block w-full rounded border border-line bg-subtle px-3 py-2" /></label>}
      {!resetToken && <label className="mb-4 block text-sm">Correo electrónico<input required type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 block w-full rounded border border-line bg-subtle px-3 py-2" /></label>}
      {!recover && !resetDone && <label className="mb-4 block text-sm">{resetToken ? 'Nueva contraseña (mín. 12 caracteres)' : 'Contraseña'}<input required type="password" minLength={register || resetToken ? 12 : undefined} maxLength={128} autoComplete={register || resetToken ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1 block w-full rounded border border-line bg-subtle px-3 py-2" /></label>}
      {error && <p role="alert" className="mb-4 text-sm text-danger">{error}</p>}
      {(notice || resetDone) && <p role="status" className="mb-4 text-sm text-secondary">{resetDone ? 'Contraseña actualizada. Ya puedes iniciar sesión.' : notice}</p>}
      {!resetDone && <Button type="submit" variant="primary" disabled={busy} className="w-full justify-center">{busy ? 'Un momento…' : resetToken ? 'Cambiar contraseña' : recover ? 'Enviar enlace' : register ? 'Crear cuenta' : 'Iniciar sesión'}</Button>}
      <Button variant="text" className="mt-4 w-full text-muted" disabled={busy} onClick={() => {
        if (resetToken) { onResetClosed?.(); return; }
        if (recover) setRecover(false); else setRegister(!register);
        setError(''); setNotice(''); setPassword('');
      }}>{resetToken || recover ? 'Volver a iniciar sesión' : register ? 'Ya tengo cuenta: iniciar sesión' : 'Crear una cuenta'}</Button>
      {!resetToken && !register && !recover && <Button variant="text" className="mt-3 w-full text-muted" disabled={busy} onClick={() => { setRecover(true); setError(''); setPassword(''); }}>¿Olvidaste tu contraseña?</Button>}
    </form>
    <DesktopDownload />
    </div>
  </main>;
}

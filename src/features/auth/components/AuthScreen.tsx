import { useState, type FormEvent } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getServerURL, setServerURL, signIn, signUp } from "../../../infrastructure/api/cloud";
import DesktopDownload from "../../desktop/DesktopDownload";
import { Button } from "../../../shared/ui/ui";

export default function AuthScreen({ onAuthenticated }: { onAuthenticated: () => void }) {
  const desktop = isTauri();
  const [register, setRegister] = useState(false);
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
      if (register) await signUp(name, email, password);
      else await signIn(email, password);
      onAuthenticated();
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "";
      setError(
        message.startsWith("La URL del servidor") || message.startsWith("Indica la URL")
          ? message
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
      <p className="mb-6 text-sm text-muted">{register ? "Crea una cuenta para guardar tu cuaderno de forma segura." : "Inicia sesión para acceder a tu cuaderno."}</p>
      {desktop && <label className="mb-4 block text-sm">Servidor<input required={!import.meta.env.DEV} type="url" placeholder="http://127.0.0.1:3000" value={serverUrl} onChange={(e) => setServerUrl(e.target.value)} className="mt-1 block w-full rounded border border-line bg-subtle px-3 py-2" /></label>}
      {register && <label className="mb-4 block text-sm">Nombre<input required autoComplete="name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} className="mt-1 block w-full rounded border border-line bg-subtle px-3 py-2" /></label>}
      <label className="mb-4 block text-sm">Correo electrónico<input required type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 block w-full rounded border border-line bg-subtle px-3 py-2" /></label>
      <label className="mb-4 block text-sm">Contraseña<input required type="password" minLength={register ? 12 : undefined} maxLength={128} autoComplete={register ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1 block w-full rounded border border-line bg-subtle px-3 py-2" /></label>
      {error && <p role="alert" className="mb-4 text-sm text-danger">{error}</p>}
      <Button type="submit" variant="primary" disabled={busy} className="w-full justify-center">{busy ? "Un momento…" : register ? "Crear cuenta" : "Iniciar sesión"}</Button>
      <button type="button" className="mt-4 w-full text-sm text-muted underline" onClick={() => { setRegister(!register); setError(""); }}> {register ? "Ya tengo cuenta: iniciar sesión" : "Crear una cuenta"}</button>
    </form>
    <DesktopDownload />
    </div>
  </main>;
}

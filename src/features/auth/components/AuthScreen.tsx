import { useState, type FormEvent } from "react";
import { isTauri } from "@tauri-apps/api/core";
import {
  getServerURL,
  requestPasswordReset,
  resetPassword,
  setServerURL,
  signIn,
  signUp,
} from "../../../infrastructure/api/cloud";
import { LANGUAGES, useI18n, type Language } from "../../../shared/i18n";
import DesktopDownload from "../../desktop/DesktopDownload";
import { Globe } from "../../../shared/ui/icons";
import { Button } from "../../../shared/ui/ui";

export default function AuthScreen({
  onAuthenticated,
  resetToken,
  onResetClosed,
}: {
  onAuthenticated: () => void;
  resetToken?: string;
  onResetClosed?: () => void;
}) {
  const { language, setLanguage, t } = useI18n();
  const desktop = isTauri();
  const [register, setRegister] = useState(false);
  const [recover, setRecover] = useState(false);
  const [notice, setNotice] = useState("");
  const [resetDone, setResetDone] = useState(false);
  const [serverUrl, setServerUrl] = useState(getServerURL);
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
      if (desktop && serverUrl !== getServerURL()) setServerURL(serverUrl);
      if (resetToken) {
        await resetPassword(resetToken, password);
        setPassword("");
        setResetDone(true);
        return;
      }
      if (recover) {
        await requestPasswordReset(email);
        setNotice(t("auth.recoverNotice"));
        return;
      }
      if (register) await signUp(name, email, password);
      else await signIn(email, password);
      onAuthenticated();
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "";
      setError(
        message.startsWith("La URL del servidor")
          ? message
          : recover || resetToken
            ? message || t("auth.error.recover")
            : register
              ? t("auth.error.register")
              : t("auth.error.login"),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="grid min-h-full place-items-center bg-subtle p-5 text-ink">
      <div className="w-full max-w-sm">
        <form
          onSubmit={submit}
          className="rounded-lg border border-line bg-surface p-7 shadow-sm"
        >
          <div className="mb-3 flex items-start justify-between gap-3">
            <img
              src="/icon-192.png"
              alt=""
              width={64}
              height={64}
              className="size-16"
            />
            <label className="inline-flex items-center gap-1.5 border border-line bg-subtle px-2 py-1 text-xs text-secondary focus-within:border-strong">
              <Globe size={13} className="shrink-0 text-muted" />
              <select
                aria-label={t("auth.language")}
                value={language}
                onChange={(event) => setLanguage(event.target.value as Language)}
                className="cursor-pointer bg-transparent text-xs text-ink outline-none"
              >
                {LANGUAGES.map(({ id, label }) => (
                  <option key={id} value={id} className="bg-surface text-ink">
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <h1 className="mb-2 text-xl font-semibold">IraNotes</h1>
          <p className="mb-6 text-sm text-muted">
            {resetToken
              ? t("auth.subtitle.reset")
              : recover
                ? t("auth.subtitle.recover")
                : register
                  ? t("auth.subtitle.register")
                  : t("auth.subtitle.login")}
          </p>
          {desktop && (
            <details className="mb-4 text-sm text-muted">
              <summary className="cursor-pointer">
                {t("auth.serverConfig")}
              </summary>
              <label className="mt-2 block">
                {t("auth.customServer")}
                <input
                  type="url"
                  placeholder={t("auth.customServerPlaceholder")}
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  className="mt-1 block w-full rounded border border-line bg-subtle px-3 py-2 text-ink"
                />
              </label>
            </details>
          )}
          {register && (
            <label className="mb-4 block text-sm">
              {t("auth.name")}
              <input
                required
                autoComplete="name"
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 block w-full rounded border border-line bg-subtle px-3 py-2"
              />
            </label>
          )}
          {!resetToken && (
            <label className="mb-4 block text-sm">
              {t("auth.email")}
              <input
                required
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 block w-full rounded border border-line bg-subtle px-3 py-2"
              />
            </label>
          )}
          {!recover && !resetDone && (
            <label className="mb-4 block text-sm">
              {resetToken ? t("auth.newPassword") : t("auth.password")}
              <input
                required
                type="password"
                minLength={register || resetToken ? 12 : undefined}
                maxLength={128}
                autoComplete={
                  register || resetToken ? "new-password" : "current-password"
                }
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 block w-full rounded border border-line bg-subtle px-3 py-2"
              />
            </label>
          )}
          {error && (
            <p role="alert" className="mb-4 text-sm text-danger">
              {error}
            </p>
          )}
          {(notice || resetDone) && (
            <p role="status" className="mb-4 text-sm text-secondary">
              {resetDone ? t("auth.resetDone") : notice}
            </p>
          )}
          {!resetDone && (
            <Button
              type="submit"
              variant="primary"
              disabled={busy}
              className="w-full justify-center"
            >
              {busy
                ? t("auth.busy")
                : resetToken
                  ? t("auth.submit.reset")
                  : recover
                    ? t("auth.submit.recover")
                    : register
                      ? t("auth.submit.register")
                      : t("auth.submit.login")}
            </Button>
          )}
          <Button
            variant="text"
            className="mt-4 w-full text-muted"
            disabled={busy}
            onClick={() => {
              if (resetToken) {
                onResetClosed?.();
                return;
              }
              if (recover) setRecover(false);
              else setRegister(!register);
              setError("");
              setNotice("");
              setPassword("");
            }}
          >
            {resetToken || recover
              ? t("auth.backToLogin")
              : register
                ? t("auth.haveAccount")
                : t("auth.createAccount")}
          </Button>
          {!resetToken && !register && !recover && (
            <Button
              variant="text"
              className="mt-3 w-full text-muted"
              disabled={busy}
              onClick={() => {
                setRecover(true);
                setError("");
                setPassword("");
              }}
            >
              {t("auth.forgotPassword")}
            </Button>
          )}
        </form>
        <DesktopDownload />
      </div>
    </main>
  );
}

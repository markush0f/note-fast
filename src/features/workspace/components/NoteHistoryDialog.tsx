import { useEffect, useState } from "react";
import type { OfflineNotebook } from "../../../infrastructure/sync/offline-sync";
import type { NoteVersion } from "../../../infrastructure/storage/note-history";
import { useI18n } from "../../../shared/i18n";
import Dialog from "../../../shared/ui/Dialog";
import { Button } from "../../../shared/ui/ui";
import { plainText, type Note } from "../model/notes";

export default function NoteHistoryDialog({
  note,
  notebook,
  onClose,
}: {
  note: Note;
  notebook: OfflineNotebook;
  onClose: () => void;
}) {
  const { locale, t } = useI18n();
  const [versions, setVersions] = useState<NoteVersion[] | null>(null);
  const [versionId, setVersionId] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void notebook
      .history(note.id)
      .then((result) => {
        if (!active) return;
        setVersions(result.versions);
        setVersionId(result.versions[0]?.id ?? "");
        if (result.incomplete) setError(t("history.incomplete"));
      })
      .catch(() => {
        if (active) {
          setVersions([]);
          setError(t("history.readError"));
        }
      });
    return () => {
      active = false;
    };
  }, [note.id, notebook, t]);

  const version = versions?.find((item) => item.id === versionId);

  return (
    <Dialog
      wide
      title={t("history.title")}
      description={t("history.description")}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      {!versions ? (
        <p role="status" className="mt-4 text-sm">
          {t("history.loading")}
        </p>
      ) : !versions.length && !error ? (
        <p className="mt-4 text-sm">{t("history.empty")}</p>
      ) : null}
      {version && (
        <>
          <label className="my-4 flex flex-wrap items-center gap-2 text-sm">
            {t("history.savedVersion")}
            <select
              value={versionId}
              disabled={busy}
              onChange={(event) => setVersionId(event.target.value)}
              className="rounded border border-line bg-surface px-2 py-1"
            >
              {versions!.map((item) => (
                <option key={item.id} value={item.id}>
                  {new Date(item.updatedAt).toLocaleString(locale)} ·{" "}
                  {item.title || t("common.untitled")}
                </option>
              ))}
            </select>
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                [t("history.current"), note],
                [t("history.savedVersion"), version],
              ] as const
            ).map(([label, item]) => {
              const page = item as Pick<Note, "title" | "content">;
              return (
                <section
                  key={label}
                  className="min-w-0 rounded border border-line p-3"
                >
                  <h3 className="text-xs font-semibold text-muted">{label}</h3>
                  <p className="my-2 break-words font-semibold">
                    {page.title || t("common.untitled")}
                  </p>
                  <p
                    className="max-h-64 overflow-auto whitespace-pre-wrap break-words text-sm"
                    tabIndex={0}
                  >
                    {plainText(page.content) || t("history.emptyNote")}
                  </p>
                </section>
              );
            })}
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      )}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button disabled={busy} onClick={onClose}>
          {t("common.close")}
        </Button>
        {version && (
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setError("");
              void notebook
                .restoreVersion(version)
                .then(onClose)
                .catch((reason) => {
                  setError(
                    reason instanceof Error
                      ? reason.message
                      : t("history.restoreError"),
                  );
                  setBusy(false);
                });
            }}
          >
            {busy ? t("history.restoring") : t("history.restore")}
          </Button>
        )}
      </div>
    </Dialog>
  );
}

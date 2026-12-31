import { isTauri } from "@tauri-apps/api/core";
import { useI18n } from "../../shared/i18n";
import { Download, Laptop, OpenNewWindow } from "../../shared/ui/icons";
import {
  desktopDownloadURL,
  desktopDownloads,
  desktopPlatform,
  DESKTOP_RELEASES_URL,
} from "./downloads";

interface Props {
  variant?: "compact" | "settings";
}

export default function DesktopDownload({ variant = "compact" }: Props) {
  const { t } = useI18n();
  if (isTauri()) return null;
  const platform = desktopPlatform(navigator.userAgent);
  const downloads = [...desktopDownloads].sort(
    (left, right) =>
      Number(right.platform === platform) - Number(left.platform === platform),
  );

  if (variant === "settings") {
    const recommended = downloads.filter((item) => item.platform === platform);
    const others = downloads.filter((item) => item.platform !== platform);

    return (
      <section className="space-y-6" aria-label={t("desktop.title")}>
        <p className="max-w-[64ch] text-[13px] leading-6 text-muted">
          {t("desktop.description")}
        </p>

        {recommended.length > 0 && (
          <div className="space-y-2.5">
            {recommended.map((item) => (
              <div
                key={item.file}
                className="flex flex-wrap items-center justify-between gap-4 border border-strong bg-subtle px-5 py-4"
              >
                <div className="flex min-w-0 items-center gap-3.5">
                  <span className="inline-flex size-10 shrink-0 items-center justify-center border border-line bg-surface text-ink">
                    <Laptop size={18} />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[13px] font-semibold text-ink">
                        {item.label}
                      </span>
                      <span className="border border-line bg-surface px-2 py-0.5 text-[11px] font-medium text-secondary">
                        {t("settings.recommended")}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate font-mono text-xs text-muted">
                      {item.file}
                    </p>
                  </div>
                </div>
                <a
                  href={desktopDownloadURL(item.file)}
                  className="inline-flex items-center gap-2 bg-primary px-4 py-2.5 text-[13px] font-medium text-on-primary transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-strong"
                >
                  <Download size={15} />
                  {t("desktop.downloadItem", { label: item.label })}
                </a>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-2.5">
          {recommended.length > 0 && (
            <h4 className="text-[13px] font-semibold text-secondary">
              {t("settings.otherPlatforms")}
            </h4>
          )}
          <ul className="divide-y divide-line border border-line bg-surface">
            {(recommended.length > 0 ? others : downloads).map((item) => (
              <li
                key={item.file}
                className="flex items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-subtle"
              >
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-medium text-ink">
                    {item.label}
                  </span>
                  <span className="block truncate font-mono text-xs text-muted">
                    {item.file}
                  </span>
                </span>
                <a
                  href={desktopDownloadURL(item.file)}
                  className="inline-flex shrink-0 items-center gap-2 border border-line bg-soft px-3.5 py-2 text-xs font-medium text-secondary transition-colors hover:border-strong hover:bg-selection hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-strong"
                >
                  <Download size={14} />
                  {t("desktop.downloadItem", { label: item.label })}
                </a>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <a
            className="inline-flex items-center gap-1.5 text-[13px] text-muted underline underline-offset-3 hover:text-ink"
            href={DESKTOP_RELEASES_URL}
          >
            {t("desktop.allReleases")}
            <OpenNewWindow size={14} />
          </a>
        </div>
      </section>
    );
  }

  return (
    <section
      className="mt-6 text-xs text-muted"
      aria-label={t("desktop.title")}
    >
      <h2 className="mb-2 font-medium text-secondary">{t("desktop.title")}</h2>
      <p>{t("desktop.description")}</p>
      <ul className="mt-3 flex flex-col gap-2">
        {downloads.map((item) => (
          <li key={item.file}>
            <a
              className="underline underline-offset-3"
              href={desktopDownloadURL(item.file)}
            >
              {t("desktop.downloadItem", { label: item.label })}
            </a>
          </li>
        ))}
      </ul>
      <p className="mt-2">
        <a className="underline underline-offset-3" href={DESKTOP_RELEASES_URL}>
          {t("desktop.allReleases")}
        </a>
      </p>
    </section>
  );
}

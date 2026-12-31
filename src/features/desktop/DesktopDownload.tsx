import { isTauri } from "@tauri-apps/api/core";
import { useI18n } from "../../shared/i18n";
import {
  desktopDownloadURL,
  desktopDownloads,
  desktopPlatform,
  DESKTOP_RELEASES_URL,
} from "./downloads";

export default function DesktopDownload() {
  const { t } = useI18n();
  if (isTauri()) return null;
  const platform = desktopPlatform(navigator.userAgent);
  const downloads = [...desktopDownloads].sort(
    (left, right) =>
      Number(right.platform === platform) - Number(left.platform === platform),
  );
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

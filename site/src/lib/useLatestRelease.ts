import { useEffect, useState } from "react";
import {
  FALLBACK_MSI_SIZE,
  FALLBACK_MSI_URL,
  FALLBACK_SETUP_SIZE,
  FALLBACK_SETUP_URL,
  FALLBACK_VERSION,
  RELEASE_MODE,
  RELEASES_URL,
} from "../data/halcyonData";

interface GitHubAsset {
  name?: string;
  size?: number;
  browser_download_url?: string;
}

interface GitHubRelease {
  tag_name?: string;
  html_url?: string;
  assets?: GitHubAsset[];
}

export interface LatestReleaseInfo {
  version: string;
  downloadUrl: string;
  exeSize: string;
  msiUrl: string;
  msiSize: string;
  releaseNotesUrl: string;
}

function formatAssetMb(bytes: number | undefined, fallback: string): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes <= 0) return fallback;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function useLatestRelease(): LatestReleaseInfo {
  const released = RELEASE_MODE === "released";
  const [info, setInfo] = useState<LatestReleaseInfo>({
    version: FALLBACK_VERSION,
    downloadUrl: released ? FALLBACK_SETUP_URL : RELEASES_URL,
    exeSize: FALLBACK_SETUP_SIZE,
    msiUrl: released ? FALLBACK_MSI_URL : RELEASES_URL,
    msiSize: FALLBACK_MSI_SIZE,
    releaseNotesUrl: RELEASES_URL,
  });

  useEffect(() => {
    if (!released) return;
    let active = true;
    const ctrl = new AbortController();
    const timeoutId = window.setTimeout(() => ctrl.abort(), 5000);

    fetch("https://api.github.com/repos/halcyonhub/halcyon/releases/latest", {
      headers: { Accept: "application/vnd.github+json" },
      signal: ctrl.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: GitHubRelease | null) => {
        if (!active || !data) return;
        const setupAsset = data.assets?.find(
          (a) =>
            typeof a.name === "string" &&
            a.name.endsWith("-setup.exe") &&
            typeof a.browser_download_url === "string"
        );
        const msiAsset = data.assets?.find(
          (a) =>
            typeof a.name === "string" &&
            a.name.endsWith(".msi") &&
            typeof a.browser_download_url === "string"
        );
        setInfo((prev) => ({
          version:
            typeof data.tag_name === "string" && data.tag_name.trim()
              ? data.tag_name.trim()
              : prev.version,
          downloadUrl: setupAsset?.browser_download_url ?? prev.downloadUrl,
          exeSize: formatAssetMb(setupAsset?.size, prev.exeSize),
          msiUrl: msiAsset?.browser_download_url ?? prev.msiUrl,
          msiSize: formatAssetMb(msiAsset?.size, prev.msiSize),
          releaseNotesUrl:
            typeof data.html_url === "string" && data.html_url.trim()
              ? data.html_url.trim()
              : prev.releaseNotesUrl,
        }));
      })
      .catch(() => {
        // Silently keep fallback release URLs & sizes
      })
      .finally(() => {
        window.clearTimeout(timeoutId);
      });

    return () => {
      active = false;
      window.clearTimeout(timeoutId);
      ctrl.abort();
    };
  }, [released]);

  return info;
}

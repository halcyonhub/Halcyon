import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import {
  X,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Copy,
  Download,
  MoreHorizontal,
  Info,
  Link2,
  Check,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
} from "./icons";
import { PixelLoader } from "./PixelLoader";
import { toast } from "sonner";
import { gentleEase, snappySpring } from "../lib/motion";
import { readScreenshotBase64 } from "../lib/tauri";
import {
  formatCaptureDateTime,
  parseCaptureTimestamp,
} from "../lib/utils";

export interface LightboxItem {
  src?: string;
  label: string;
  timestamp?: string | null;
  filePath?: string | null;
}

interface ImageLightboxProps {
  src: string;
  label: string;
  timestamp?: string | null;
  filePath?: string | null;
  items?: LightboxItem[];
  initialIndex?: number;
  onRefreshLive?: () => Promise<string | null>;
  onClose: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function deriveTimestamp(
  explicit?: string | null,
  filePath?: string | null
): string | null {
  if (explicit && explicit.trim()) {
    const parsed = parseCaptureTimestamp(explicit);
    if (parsed) return formatCaptureDateTime(parsed);
    if (filePath) {
      const fromPath = parseCaptureTimestamp(filePath);
      if (fromPath) return formatCaptureDateTime(fromPath);
    }
    return explicit.trim();
  }
  if (filePath) {
    const parsed = parseCaptureTimestamp(filePath);
    if (parsed) return formatCaptureDateTime(parsed);
  }
  return null;
}

async function convertBlobToPng(blob: Blob): Promise<Blob> {
  if (blob.type === "image/png") return blob;

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context unavailable");
  }

  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(blob);
    try {
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      ctx.drawImage(bitmap, 0, 0);
    } finally {
      bitmap.close();
    }
  } else {
    const objectUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Could not decode image"));
        el.src = objectUrl;
      });
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      ctx.drawImage(img, 0, 0);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((out) => {
      if (out) resolve(out);
      else reject(new Error("PNG encoding failed"));
    }, "image/png");
  });
}

export function ImageLightbox({
  src,
  label,
  timestamp,
  filePath,
  items,
  initialIndex = 0,
  onRefreshLive,
  onClose,
}: ImageLightboxProps) {
  const gallery = useMemo<LightboxItem[]>(() => {
    if (items && items.length > 0) return items;
    return [{ src, label, timestamp, filePath }];
  }, [items, src, label, timestamp, filePath]);

  const [index, setIndex] = useState(() =>
    Math.max(0, Math.min(initialIndex, gallery.length - 1))
  );
  const currentItem = gallery[index] ?? gallery[0];

  const [resolvedSrc, setResolvedSrc] = useState<string>(
    currentItem?.src ?? src
  );
  const [loadingImage, setLoadingImage] = useState(false);
  const [refreshingLive, setRefreshingLive] = useState(false);

  const handleRefreshLive = async () => {
    if (!onRefreshLive || refreshingLive) return;
    setRefreshingLive(true);
    try {
      const next = await onRefreshLive();
      if (next) setResolvedSrc(next);
    } finally {
      setRefreshingLive(false);
    }
  };

  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [copiedImg, setCopiedImg] = useState(false);
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const [hintVisible, setHintVisible] = useState(true);
  const dragStartRef = useRef({ x: 0, y: 0, ox: 0, oy: 0 });
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  const hasMultiple = gallery.length > 1;
  const activeLabel = currentItem?.label ?? label;
  const activeFilePath = currentItem?.filePath ?? null;
  const activeTimestamp = useMemo(
    () => deriveTimestamp(currentItem?.timestamp, activeFilePath),
    [currentItem?.timestamp, activeFilePath]
  );

  // Sync image source when switching items in the gallery
  useEffect(() => {
    let active = true;
    setDims(null);

    if (currentItem?.src) {
      setResolvedSrc(currentItem.src);
      setLoadingImage(false);
      return;
    }

    if (currentItem?.filePath) {
      setLoadingImage(true);
      readScreenshotBase64(currentItem.filePath)
        .then((dataUrl) => {
          if (active) setResolvedSrc(dataUrl);
        })
        .catch(() => {
          if (active) toast.error("Could not load capture");
        })
        .finally(() => {
          if (active) setLoadingImage(false);
        });
    }

    return () => {
      active = false;
    };
  }, [currentItem?.src, currentItem?.filePath]);

  // Preload adjacent screenshots into memory cache for instant flipping
  useEffect(() => {
    if (!hasMultiple) return;
    const nextItem = gallery[(index + 1) % gallery.length];
    const prevItem = gallery[(index - 1 + gallery.length) % gallery.length];
    if (nextItem?.filePath && !nextItem.src) {
      readScreenshotBase64(nextItem.filePath).catch(() => {});
    }
    if (prevItem?.filePath && !prevItem.src) {
      readScreenshotBase64(prevItem.filePath).catch(() => {});
    }
  }, [gallery, index, hasMultiple]);

  // Auto-fade bottom hint pill after ~3 seconds
  useEffect(() => {
    const timer = window.setTimeout(() => setHintVisible(false), 3000);
    return () => window.clearTimeout(timer);
  }, []);

  const fileName = useMemo(() => {
    if (activeFilePath) {
      const parts = activeFilePath.split(/[\\/]/);
      return parts[parts.length - 1] || `${activeLabel}.png`;
    }
    return `${activeLabel.toLowerCase().replace(/[^a-z0-9]+/g, "_")}.png`;
  }, [activeFilePath, activeLabel]);

  const approxBytes = useMemo(() => {
    const comma = resolvedSrc.indexOf(",");
    if (comma === -1) return null;
    const b64 = resolvedSrc.slice(comma + 1);
    return Math.floor((b64.length * 3) / 4);
  }, [resolvedSrc]);

  const clampScale = (s: number) =>
    Math.max(0.5, Math.min(5, Math.round(s * 100) / 100));

  const resetView = useCallback(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  }, []);

  const zoomBy = useCallback((delta: number) => {
    setHintVisible(false);
    setScale((prev) => {
      const next = clampScale(prev + delta);
      if (next <= 1) setOffset({ x: 0, y: 0 });
      return next;
    });
  }, []);

  const goPrev = useCallback(() => {
    if (!hasMultiple) return;
    resetView();
    setMenuOpen(false);
    setDetailsOpen(false);
    setIndex((i) => (i - 1 + gallery.length) % gallery.length);
  }, [hasMultiple, gallery.length, resetView]);

  const goNext = useCallback(() => {
    if (!hasMultiple) return;
    resetView();
    setMenuOpen(false);
    setDetailsOpen(false);
    setIndex((i) => (i + 1) % gallery.length);
  }, [hasMultiple, gallery.length, resetView]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (menuOpen) {
          setMenuOpen(false);
          setDetailsOpen(false);
        } else {
          onClose();
        }
      } else if (e.key === "ArrowLeft" && hasMultiple) {
        e.preventDefault();
        goPrev();
      } else if (e.key === "ArrowRight" && hasMultiple) {
        e.preventDefault();
        goNext();
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        zoomBy(0.35);
      } else if (e.key === "-") {
        e.preventDefault();
        zoomBy(-0.35);
      } else if (e.key === "0") {
        e.preventDefault();
        resetView();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, menuOpen, hasMultiple, goPrev, goNext, zoomBy, resetView]);

  const handleCopyImage = async () => {
    if (!resolvedSrc) return;
    try {
      const res = await fetch(resolvedSrc);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const pngBlob = await convertBlobToPng(blob);
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": pngBlob }),
      ]);
      setCopiedImg(true);
      toast.success("Copied image to clipboard");
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedImg(false);
      }, 1800);
      setMenuOpen(false);
      setDetailsOpen(false);
    } catch {
      toast.error("Could not copy image to clipboard");
    }
  };

  const handleCopyPath = async () => {
    if (!activeFilePath) return;
    try {
      await navigator.clipboard.writeText(activeFilePath);
      toast.success("Copied file path");
      setMenuOpen(false);
      setDetailsOpen(false);
    } catch {
      toast.error("Could not copy file path");
    }
  };

  const handleDownload = () => {
    if (!resolvedSrc) return;
    const a = document.createElement("a");
    a.href = resolvedSrc;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast.success(`Saved ${fileName}`);
    setMenuOpen(false);
    setDetailsOpen(false);
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const step = e.deltaY < 0 ? 0.25 : -0.25;
    zoomBy(step);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (menuOpen) {
      setMenuOpen(false);
      setDetailsOpen(false);
    }
    if (scale <= 1) return;
    setHintVisible(false);
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      ox: offset.x,
      oy: offset.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setOffset({
      x: dragStartRef.current.ox + (e.clientX - dragStartRef.current.x),
      y: dragStartRef.current.oy + (e.clientY - dragStartRef.current.y),
    });
  };

  const handlePointerUp = () => {
    setDragging(false);
  };

  const handleDoubleClick = () => {
    setHintVisible(false);
    if (scale > 1.05) {
      resetView();
    } else {
      setScale(2.2);
    }
  };

  const overlay = (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16, ease: gentleEase }}
      onClick={onClose}
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/78 p-5"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.97 }}
        transition={snappySpring}
        onClick={(e) => e.stopPropagation()}
        className="relative flex h-[88vh] w-[92vw] max-w-[1320px] flex-col overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] shadow-[var(--shadow-modal)]"
      >
        {/* Top-left caption pill with formatted capture date & time */}
        <div className="pointer-events-none absolute left-4 top-3.5 z-20 flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)]/90 px-3.5 py-1.5 text-[12px] shadow-[inset_0_1px_0_var(--surface-highlight)]">
          <span className="font-medium text-[var(--text-primary)]">{activeLabel}</span>
          {activeTimestamp && (
            <>
              <span className="text-[var(--text-subtle)]">·</span>
              <span className="tabular-nums-ui text-[var(--text-muted)]">
                {activeTimestamp}
              </span>
            </>
          )}
          {hasMultiple && (
            <>
              <span className="text-[var(--text-subtle)]">·</span>
              <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                {index + 1} / {gallery.length}
              </span>
            </>
          )}
        </div>

        {/* Floating top-right toolbar + close button */}
        <div className="absolute right-4 top-3 z-30 flex items-center gap-2">
          {onRefreshLive && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              disabled={refreshingLive}
              onClick={handleRefreshLive}
              title="Capture fresh PC screenshot"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 px-3 text-[12px] font-medium text-[var(--text-primary)] shadow-lg transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-50"
            >
              {refreshingLive ? (
                <PixelLoader variant="verifying" size={13} />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              <span>{refreshingLive ? "Capturing..." : "Refresh screen"}</span>
            </motion.button>
          )}
          <div className="flex items-center gap-0.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 px-1.5 py-1 text-[var(--text-secondary)] shadow-lg">
            <button
              type="button"
              onClick={() => zoomBy(-0.35)}
              disabled={scale <= 0.5}
              title="Zoom out (-)"
              aria-label="Zoom out"
              className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-lg hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-35"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>

            <span className="tabular-nums-ui min-w-[44px] text-center text-[11px] text-[var(--text-muted)]">
              {Math.round(scale * 100)}%
            </span>

            <button
              type="button"
              onClick={() => zoomBy(0.35)}
              disabled={scale >= 5}
              title="Zoom in (+)"
              aria-label="Zoom in"
              className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-lg hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-35"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>

            {scale !== 1 && (
              <button
                type="button"
                onClick={resetView}
                title="Reset zoom (0)"
                aria-label="Reset zoom"
                className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-lg hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}

            <div className="mx-1 h-4 w-px bg-[var(--border-hairline)]" />

            <button
              type="button"
              onClick={handleCopyImage}
              title="Copy image"
              aria-label="Copy image"
              className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-lg hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              {copiedImg ? (
                <Check className="h-3.5 w-3.5 text-[var(--tone-success)]" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={handleDownload}
              title="Save image"
              aria-label="Save image"
              className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-lg hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <Download className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => {
                setMenuOpen((o) => !o);
                setDetailsOpen(false);
              }}
              title="More options"
              aria-label="More options"
              className={`btn-press inline-flex h-7 w-7 items-center justify-center rounded-lg hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] ${
                menuOpen ? "bg-[var(--bg-hover)] text-[var(--text-primary)]" : ""
              }`}
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            title="Close (Esc)"
            aria-label="Close"
            className="btn-press inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 text-[var(--text-secondary)] shadow-lg hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>

          {/* Overflow menu + View Details flyout */}
          <AnimatePresence>
            {menuOpen && (
              <div className="absolute right-0 top-11 z-40 flex items-start gap-2">
                <AnimatePresence>
                  {detailsOpen && (
                    <motion.div
                      key="lightbox-details"
                      initial={{ opacity: 0, scale: 0.96, x: 4 }}
                      animate={{ opacity: 1, scale: 1, x: 0 }}
                      exit={{ opacity: 0, scale: 0.97, x: 4 }}
                      transition={snappySpring}
                      style={{ transformOrigin: "top right" }}
                      className="w-[224px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/98 p-3.5 text-left shadow-[var(--shadow-popover)]"
                    >
                      <div className="text-[11px] font-medium text-[var(--text-primary)]">
                        Filename
                      </div>
                      <div className="font-mono-tech mt-0.5 text-[11px] text-[var(--text-muted)] break-all">
                        {fileName}
                      </div>

                      <div className="mt-3 text-[11px] font-medium text-[var(--text-primary)]">
                        Size
                      </div>
                      <div className="font-mono-tech tabular-nums-ui mt-0.5 text-[11px] text-[var(--text-muted)]">
                        {dims ? `${dims.w}×${dims.h}` : "—"}
                        {approxBytes ? ` (${formatBytes(approxBytes)})` : ""}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                <motion.div
                  key="lightbox-menu"
                  initial={{ opacity: 0, scale: 0.96, y: -4 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.97, y: -4 }}
                  transition={snappySpring}
                  style={{ transformOrigin: "top right" }}
                  className="w-[196px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/98 p-1.5 shadow-[var(--shadow-popover)]"
                >
                  <button
                    type="button"
                    onClick={handleCopyImage}
                    className="btn-press flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12.5px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    <Copy className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                    <span>Copy Image</span>
                  </button>

                  {activeFilePath && (
                    <button
                      type="button"
                      onClick={handleCopyPath}
                      className="btn-press flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12.5px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                    >
                      <Link2 className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                      <span>Copy File Path</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setDetailsOpen((d) => !d)}
                    onMouseEnter={() => setDetailsOpen(true)}
                    className={`btn-press flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-[12.5px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] ${
                      detailsOpen ? "bg-[var(--bg-hover)]" : ""
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Info className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                      <span>View Details</span>
                    </span>
                    <ChevronRight className="h-3.5 w-3.5 text-[var(--text-subtle)]" />
                  </button>

                  <button
                    type="button"
                    onClick={handleDownload}
                    className="btn-press flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12.5px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    <Download className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                    <span>Save Image</span>
                  </button>
                </motion.div>
              </div>
            )}
          </AnimatePresence>
        </div>

        {/* Interactive zoom/pan viewport */}
        <div
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onDoubleClick={handleDoubleClick}
          className={`group/viewport relative flex-1 overflow-hidden bg-[var(--bg-canvas)] flex items-center justify-center select-none ${
            scale > 1
              ? dragging
                ? "cursor-grabbing"
                : "cursor-grab"
              : "cursor-zoom-in"
          }`}
        >
          {/* Quiet Prev / Next edge navigation buttons */}
          {hasMultiple && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  goPrev();
                }}
                onPointerDown={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                title="Previous capture (←)"
                aria-label="Previous capture"
                className="btn-press absolute left-3.5 top-1/2 z-20 -translate-y-1/2 inline-flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)]/85 text-[var(--text-secondary)] opacity-0 shadow-lg transition-all duration-200 group-hover/viewport:opacity-100 focus-visible:opacity-100 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  goNext();
                }}
                onPointerDown={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                title="Next capture (→)"
                aria-label="Next capture"
                className="btn-press absolute right-3.5 top-1/2 z-20 -translate-y-1/2 inline-flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)]/85 text-[var(--text-secondary)] opacity-0 shadow-lg transition-all duration-200 group-hover/viewport:opacity-100 focus-visible:opacity-100 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </>
          )}

          {loadingImage ? (
            <div className="skeleton-box h-[58vh] w-[72%] rounded-xl opacity-60" />
          ) : (
            <img
              src={resolvedSrc}
              alt={activeLabel}
              draggable={false}
              onLoad={(e) =>
                setDims({
                  w: e.currentTarget.naturalWidth,
                  h: e.currentTarget.naturalHeight,
                })
              }
              style={{
                transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})`,
                transition: dragging
                  ? "none"
                  : "transform 140ms cubic-bezier(0.23, 1, 0.32, 1)",
              }}
              className="max-h-full max-w-full object-contain pointer-events-none"
            />
          )}

          {/* Auto-fading bottom hint pill */}
          <div
            className={`pointer-events-none absolute bottom-3.5 left-1/2 -translate-x-1/2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)]/85 px-3 py-1 text-[11px] text-[var(--text-muted)] transition-opacity duration-500 ${
              hintVisible ? "opacity-100" : "opacity-0"
            }`}
          >
            Scroll to zoom · Double-click to toggle 220% · Drag to pan
            {hasMultiple ? " · ← → to flip" : ""}
          </div>
        </div>
      </motion.div>
    </motion.div>
  );

  return typeof document !== "undefined"
    ? createPortal(overlay, document.body)
    : overlay;
}

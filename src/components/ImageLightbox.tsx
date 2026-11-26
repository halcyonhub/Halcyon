import { useEffect, useMemo, useRef, useState } from "react";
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
  ChevronRight,
} from "lucide-react";
import { toast } from "sonner";

interface ImageLightboxProps {
  src: string;
  label: string;
  filePath?: string | null;
  onClose: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ImageLightbox({
  src,
  label,
  filePath,
  onClose,
}: ImageLightboxProps) {
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [copiedImg, setCopiedImg] = useState(false);
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const dragStartRef = useRef({ x: 0, y: 0, ox: 0, oy: 0 });

  const fileName = useMemo(() => {
    if (filePath) {
      const parts = filePath.split(/[\\/]/);
      return parts[parts.length - 1] || `${label}.png`;
    }
    return `${label.toLowerCase().replace(/[^a-z0-9]+/g, "_")}.png`;
  }, [filePath, label]);

  const approxBytes = useMemo(() => {
    const comma = src.indexOf(",");
    if (comma === -1) return null;
    const b64 = src.slice(comma + 1);
    return Math.floor((b64.length * 3) / 4);
  }, [src]);

  const clampScale = (s: number) =>
    Math.max(0.5, Math.min(5, Math.round(s * 100) / 100));

  const resetView = () => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  };

  const zoomBy = (delta: number) => {
    setScale((prev) => {
      const next = clampScale(prev + delta);
      if (next <= 1) setOffset({ x: 0, y: 0 });
      return next;
    });
  };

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
  }, [onClose, menuOpen]);

  const handleCopyImage = async () => {
    try {
      const res = await fetch(src);
      const blob = await res.blob();
      const pngBlob =
        blob.type === "image/png" ? blob : new Blob([blob], { type: "image/png" });
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": pngBlob }),
      ]);
      setCopiedImg(true);
      toast.success("Copied image to clipboard");
      window.setTimeout(() => setCopiedImg(false), 1800);
      setMenuOpen(false);
      setDetailsOpen(false);
    } catch {
      toast.error("Could not copy image to clipboard");
    }
  };

  const handleCopyPath = async () => {
    if (!filePath) return;
    try {
      await navigator.clipboard.writeText(filePath);
      toast.success("Copied file path");
      setMenuOpen(false);
      setDetailsOpen(false);
    } catch {
      toast.error("Could not copy file path");
    }
  };

  const handleDownload = () => {
    const a = document.createElement("a");
    a.href = src;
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
    if (scale > 1.05) {
      resetView();
    } else {
      setScale(2.2);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 backdrop-blur-sm p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-enter relative flex h-[88vh] w-[92vw] max-w-[1320px] flex-col overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[#0c0c0b] shadow-2xl"
      >
        {/* Top-left subtle caption */}
        <div className="pointer-events-none absolute left-4 top-3.5 z-20 rounded-full border border-white/10 bg-[#141413]/85 px-3 py-1.5 text-[12px] font-medium text-[#e7e5e0] backdrop-blur-md">
          {label}
        </div>

        {/* Discord-style floating top-right pill toolbar + close button */}
        <div className="absolute right-4 top-3 z-30 flex items-center gap-2">
          <div className="flex items-center gap-0.5 rounded-xl border border-white/10 bg-[#181816]/92 px-1.5 py-1 text-[#d4d2cb] shadow-lg backdrop-blur-md">
            <button
              type="button"
              onClick={() => zoomBy(-0.35)}
              disabled={scale <= 0.5}
              title="Zoom out (-)"
              aria-label="Zoom out"
              className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-lg hover:bg-white/10 hover:text-white disabled:opacity-35"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>

            <span className="font-mono-tech min-w-[44px] text-center text-[11px] text-[#b5b2aa]">
              {Math.round(scale * 100)}%
            </span>

            <button
              type="button"
              onClick={() => zoomBy(0.35)}
              disabled={scale >= 5}
              title="Zoom in (+)"
              aria-label="Zoom in"
              className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-lg hover:bg-white/10 hover:text-white disabled:opacity-35"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>

            {scale !== 1 && (
              <button
                type="button"
                onClick={resetView}
                title="Reset zoom (0)"
                aria-label="Reset zoom"
                className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-lg hover:bg-white/10 hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}

            <div className="mx-1 h-4 w-px bg-white/10" />

            <button
              type="button"
              onClick={handleCopyImage}
              title="Copy image"
              aria-label="Copy image"
              className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-lg hover:bg-white/10 hover:text-white"
            >
              {copiedImg ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={handleDownload}
              title="Save image"
              aria-label="Save image"
              className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-lg hover:bg-white/10 hover:text-white"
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
              className={`btn-press inline-flex h-7 w-7 items-center justify-center rounded-lg hover:bg-white/10 hover:text-white ${
                menuOpen ? "bg-white/10 text-white" : ""
              }`}
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
          </div>

          {/* Separate Discord-style Close pill */}
          <button
            type="button"
            onClick={onClose}
            title="Close (Esc)"
            aria-label="Close"
            className="btn-press inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-[#181816]/92 text-[#d4d2cb] shadow-lg backdrop-blur-md hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>

          {/* Overflow menu + View Details flyout */}
          {menuOpen && (
            <div className="absolute right-0 top-11 z-40 flex items-start gap-2">
              {detailsOpen && (
                <div className="w-[220px] rounded-xl border border-white/12 bg-[#161614]/96 p-3.5 text-left shadow-2xl backdrop-blur-md animate-modal-enter">
                  <div className="text-[11px] font-medium text-[#e7e5e0]">
                    Filename
                  </div>
                  <div className="font-mono-tech mt-0.5 text-[11.5px] text-[#9a978e] break-all">
                    {fileName}
                  </div>

                  <div className="mt-3 text-[11px] font-medium text-[#e7e5e0]">
                    Size
                  </div>
                  <div className="font-mono-tech mt-0.5 text-[11.5px] text-[#9a978e]">
                    {dims ? `${dims.w}×${dims.h}` : "—"}
                    {approxBytes ? ` (${formatBytes(approxBytes)})` : ""}
                  </div>
                </div>
              )}

              <div className="w-[196px] rounded-xl border border-white/12 bg-[#161614]/96 p-1.5 shadow-2xl backdrop-blur-md animate-modal-enter">
                <button
                  type="button"
                  onClick={handleCopyImage}
                  className="btn-press flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12.5px] text-[#e7e5e0] hover:bg-white/10"
                >
                  <Copy className="h-3.5 w-3.5 text-[#a3a098]" />
                  <span>Copy Image</span>
                </button>

                {filePath && (
                  <button
                    type="button"
                    onClick={handleCopyPath}
                    className="btn-press flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12.5px] text-[#e7e5e0] hover:bg-white/10"
                  >
                    <Link2 className="h-3.5 w-3.5 text-[#a3a098]" />
                    <span>Copy File Path</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setDetailsOpen((d) => !d)}
                  onMouseEnter={() => setDetailsOpen(true)}
                  className={`btn-press flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-[12.5px] text-[#e7e5e0] hover:bg-white/10 ${
                    detailsOpen ? "bg-white/10" : ""
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Info className="h-3.5 w-3.5 text-[#a3a098]" />
                    <span>View Details</span>
                  </span>
                  <ChevronRight className="h-3.5 w-3.5 text-[#8a877f]" />
                </button>

                <button
                  type="button"
                  onClick={handleDownload}
                  className="btn-press flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12.5px] text-[#e7e5e0] hover:bg-white/10"
                >
                  <Download className="h-3.5 w-3.5 text-[#a3a098]" />
                  <span>Save Image</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Interactive zoom/pan viewport */}
        <div
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onDoubleClick={handleDoubleClick}
          className={`relative flex-1 overflow-hidden bg-[#0c0c0b] flex items-center justify-center select-none ${
            scale > 1
              ? dragging
                ? "cursor-grabbing"
                : "cursor-grab"
              : "cursor-zoom-in"
          }`}
        >
          <img
            src={src}
            alt={label}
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

          <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full border border-white/10 bg-black/65 px-3 py-1 text-[11px] text-white/75 backdrop-blur-sm">
            Scroll to zoom · Double-click to toggle 220% · Drag to pan
          </div>
        </div>
      </div>
    </div>
  );
}

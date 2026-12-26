import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { X, Maximize2, Minimize2, Download, RotateCw } from 'lucide-react';

interface ImagePreviewModalProps {
  open: boolean;
  onClose: () => void;
  src: string;
  fileName: string;
}

/**
 * Full-screen image preview modal for chat image sharing.
 * Supports zoom (pan/rotate), download, and close.
 * Uses the app's existing dark theme CSS variables.
 */
export function ImagePreviewModal({
  open,
  onClose,
  src,
  fileName,
}: ImagePreviewModalProps): ReactNode {
  const [scale, setScale] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const imgRef = useRef<HTMLImageElement>(null);

  const closeOnEsc = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    },
    [onClose]
  );

  useEffect(() => {
    if (open) {
      document.addEventListener('keydown', closeOnEsc);
      return () => document.removeEventListener('keydown', closeOnEsc);
    }
  }, [open, closeOnEsc]);

  const handleDownload = () => {
    const a = document.createElement('a');
    a.href = src;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaY > 0 ? 0.9 : 1.1;
      setScale((s) => Math.min(Math.max(0.5, s * delta), 4));
    },
    []
  );

  const handleMouseDown = (e: React.MouseEvent) => {
    if (scale === 1) return;
    setDragging(true);
    setPos({ x: e.clientX, y: e.clientY });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!dragging || !imgRef.current) return;
    const dx = e.clientX - pos.x;
    const dy = e.clientY - pos.y;
    const img = imgRef.current;
    const current = img.style.transform;
    setPos({ x: e.clientX, y: e.clientY });
    // Apply incremental pan by adjusting translate values
    const match = current.match(/translate\(([-\d.]+)px, ([-\d.]+)px\)/);
    const tx = match ? parseFloat(match[1]) : 0;
    const ty = match ? parseFloat(match[2]) : 0;
    img.style.transform = `scale(${scale}) rotate(${rotation}deg) translate(${tx + dx}px, ${ty + dy}px)`;
  };

  const handleMouseUp = () => setDragging(false);

  const resetView = () => {
    setScale(1);
    setRotation(0);
    if (imgRef.current) {
      imgRef.current.style.transform = 'scale(1) rotate(0deg) translate(0, 0)';
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/90 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Image preview: ${fileName}`}
    >
      {/* Backdrop click to close */}
      <button
        type="button"
        onClick={onClose}
        className="absolute inset-0 z-0"
        aria-label="Close preview"
      />
      <div
        className="relative z-10 flex flex-col items-center gap-3 max-w-[95vh] max-h-[95vh] surface-card border border-[var(--border-strong)] shadow-2xl rounded-xl overflow-hidden bg-[var(--bg-main)]"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onWheel={handleWheel}
      >
        {/* Toolbar */}
        <div className="absolute top-4 left-4 right-4 flex justify-between items-center z-20 bg-[var(--bg-main)]/90 px-4 py-2 rounded-lg border border-[var(--border-subtle)] backdrop-blur-sm">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-main)]">
            <span className="truncate max-w-xs">{fileName}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setRotation((r) => (r + 90) % 360)}
              className="p-2 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-main)] hover:bg-[var(--bg-inset)] transition-colors"
              aria-label="Rotate image"
            >
              <RotateCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={resetView}
              className="p-2 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-main)] hover:bg-[var(--bg-inset)] transition-colors"
              aria-label="Reset zoom"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="p-2 rounded-md text-[var(--accent-primary)] hover:text-[var(--accent-primary)] hover:bg-[var(--accent-soft)] transition-colors"
              aria-label="Download image"
            >
              <Download className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-md text-[var(--text-secondary)] hover:text-[var(--status-danger)] hover:bg-[var(--status-danger)]/10 transition-colors"
              aria-label="Close preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Image container */}
        <div className="flex-1 flex items-center justify-center relative w-full h-full overflow-hidden">
          <img
            ref={imgRef}
            src={src}
            alt={fileName}
            className="max-w-[90vh] max-h-[85vh] object-contain cursor-grab active:cursor-grabbing"
            style={{
              transform: `scale(${scale}) rotate(${rotation}deg) translate(${pos.x}px, ${pos.y}px)`,
              transition: scale === 1 && rotation === 0 ? 'transform 0.2s ease' : 'none',
            }}
          />
        </div>

        {/* Hint */}
        <p className="text-[11px] text-[var(--text-muted)]">
          Scroll to zoom · drag to pan · Esc to close
        </p>
      </div>
    </div>
  );
}

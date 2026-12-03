import React, { useRef, useState } from 'react';
import { Eraser, PenTool, Trash2, Upload, X } from 'lucide-react';

interface SignatureFieldProps {
  label: string;
  value?: string;
  disabled?: boolean;
  compact?: boolean;
  onChange: (nextDataUrl: string) => void;
  onError?: (message: string) => void;
}

/**
 * Optimizes an uploaded signature image into a compact transparent PNG (<= 24KB)
 * by removing bright near-white paper backgrounds so signatures sit cleanly above lines.
 */
function optimizeUploadedSignature(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read signature image.'));
    reader.onload = () => {
      const src = String(reader.result || '');
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported or corrupted signature image.'));
      img.onload = () => {
        const MAX_W = 240;
        const MAX_H = 84;
        const natW = img.naturalWidth || MAX_W;
        const natH = img.naturalHeight || MAX_H;
        const scale = Math.min(MAX_W / natW, MAX_H / natH, 1);
        const w = Math.max(1, Math.round(natW * scale));
        const h = Math.max(1, Math.round(natH * scale));

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas rendering is unavailable.'));
          return;
        }
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);

        // Strip bright white/gray scanned paper background into alpha transparency
        const imgData = ctx.getImageData(0, 0, w, h);
        const d = imgData.data;
        let hasExistingAlpha = false;
        for (let i = 3; i < d.length; i += 4) {
          if (d[i] < 245) {
            hasExistingAlpha = true;
            break;
          }
        }
        if (!hasExistingAlpha) {
          for (let i = 0; i < d.length; i += 4) {
            const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
            if (lum > 228) {
              d[i + 3] = 0;
            } else if (lum > 185) {
              d[i + 3] = Math.round(((228 - lum) / 43) * 255);
            }
          }
          ctx.putImageData(imgData, 0, 0);
        }

        let png = canvas.toDataURL('image/png');
        if (png.length > 24000) {
          // Downscale further if needed to fit comfortably inside Firestore doc limit
          const c2 = document.createElement('canvas');
          c2.width = Math.max(80, Math.round(w * 0.72));
          c2.height = Math.max(28, Math.round(h * 0.72));
          const ctx2 = c2.getContext('2d');
          if (ctx2) {
            ctx2.drawImage(canvas, 0, 0, c2.width, c2.height);
            png = c2.toDataURL('image/png');
          }
        }
        resolve(png);
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Crops excess transparent padding from the drawn signature canvas and exports a compact PNG.
 */
function exportTrimmedCanvas(sourceCanvas: HTMLCanvasElement): string {
  const ctx = sourceCanvas.getContext('2d');
  if (!ctx) return '';
  const { width, height } = sourceCanvas;
  const imgData = ctx.getImageData(0, 0, width, height);
  const d = imgData.data;

  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  let hasInk = false;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = d[(y * width + x) * 4 + 3];
      if (alpha > 8) {
        hasInk = true;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (!hasInk) return '';

  const pad = 8;
  const sx = Math.max(0, minX - pad);
  const sy = Math.max(0, minY - pad);
  const sw = Math.min(width - sx, maxX - minX + 1 + pad * 2);
  const sh = Math.min(height - sy, maxY - minY + 1 + pad * 2);

  const MAX_OUT_W = 240;
  const MAX_OUT_H = 84;
  const scale = Math.min(MAX_OUT_W / sw, MAX_OUT_H / sh, 1);

  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(sw * scale));
  out.height = Math.max(1, Math.round(sh * scale));
  const outCtx = out.getContext('2d');
  if (!outCtx) return '';
  outCtx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}

export const SignatureField: React.FC<SignatureFieldProps> = ({
  label,
  value,
  disabled = false,
  compact = false,
  onChange,
  onError,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);

  const [drawModalOpen, setDrawModalOpen] = useState(false);
  const [inkColor, setInkColor] = useState<'#0f172a' | '#1e3a8a'>('#0f172a');

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || disabled) return;
    if (!file.type.startsWith('image/')) {
      onError?.('Please select a valid image file (PNG, JPG, WebP, or SVG).');
      return;
    }
    try {
      const optimized = await optimizeUploadedSignature(file);
      onChange(optimized);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Failed to process signature image.');
    }
  };

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * canvas.width) / rect.width,
      y: ((e.clientY - rect.top) * canvas.height) / rect.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pt = getCanvasPoint(e);
    lastPtRef.current = pt;

    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = inkColor;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !canvasRef.current || !lastPtRef.current) return;
    const ctx = canvasRef.current.getContext('2d');
    if (!ctx) return;
    const pt = getCanvasPoint(e);
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(lastPtRef.current.x, lastPtRef.current.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    lastPtRef.current = pt;
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (canvasRef.current?.hasPointerCapture(e.pointerId)) {
      canvasRef.current.releasePointerCapture(e.pointerId);
    }
    drawingRef.current = false;
    lastPtRef.current = null;
  };

  const handleClearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
  };

  const handleSaveCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = exportTrimmedCanvas(canvas);
    if (!dataUrl) {
      onError?.('Please draw a signature on the pad before saving.');
      return;
    }
    onChange(dataUrl);
    setDrawModalOpen(false);
  };

  return (
    <div className="space-y-1.5">
      {!compact && (
        <label className="block text-xs font-semibold text-slate-700">{label}</label>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <div
          className={`${
            compact ? 'w-32 h-11' : 'w-40 h-14'
          } rounded-xl border border-slate-300 bg-white flex items-center justify-center p-1.5 overflow-hidden shrink-0`}
        >
          {value ? (
            <img
              src={value}
              alt={label}
              className="max-w-full max-h-full object-contain"
            />
          ) : (
            <span className="text-[11px] text-slate-400">No signature</span>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/svg+xml"
          onChange={handleUpload}
          className="hidden"
        />

        {!disabled && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setDrawModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-2 min-h-[38px] rounded-lg bg-[#0F5132] text-white text-xs font-semibold hover:bg-[#0c4228] cursor-pointer"
            >
              <PenTool className="w-3.5 h-3.5" />
              Draw
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-[#0F5132]" />
              Upload
            </button>
            {value && (
              <button
                type="button"
                onClick={() => onChange('')}
                className="inline-flex items-center gap-1 px-2 py-2 min-h-[38px] rounded-lg border border-red-200 text-red-700 text-xs font-medium hover:bg-red-50 cursor-pointer"
                title="Clear signature"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Draw Signature Modal */}
      {drawModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDrawModalOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-white rounded-2xl shadow-xl border border-slate-200 p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900">Draw Signature</h3>
                <p className="text-xs text-slate-500">{label}</p>
              </div>
              <button
                type="button"
                onClick={() => setDrawModalOpen(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Close signature pad"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-600">Sign smoothly with mouse, touch, or stylus:</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setInkColor('#0f172a')}
                  className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold cursor-pointer ${
                    inkColor === '#0f172a'
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-300 bg-white text-slate-700'
                  }`}
                >
                  Black Ink
                </button>
                <button
                  type="button"
                  onClick={() => setInkColor('#1e3a8a')}
                  className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold cursor-pointer ${
                    inkColor === '#1e3a8a'
                      ? 'border-blue-900 bg-blue-900 text-white'
                      : 'border-slate-300 bg-white text-slate-700'
                  }`}
                >
                  Blue Ink
                </button>
              </div>
            </div>

            <div className="border-2 border-dashed border-slate-300 rounded-xl bg-slate-50 overflow-hidden">
              <canvas
                ref={canvasRef}
                width={520}
                height={180}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className="w-full h-44 touch-none cursor-crosshair bg-white block"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleClearCanvas}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Eraser className="w-3.5 h-3.5" />
                Clear Pad
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDrawModalOpen(false)}
                  className="px-4 py-2 min-h-[40px] rounded-xl border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveCanvas}
                  className="px-4 py-2 min-h-[40px] rounded-xl bg-[#0F5132] text-white text-xs font-semibold hover:bg-[#0c4228] cursor-pointer"
                >
                  Apply Signature
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

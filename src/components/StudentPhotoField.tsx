import React, { useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, RefreshCw, Trash2, User, X } from 'lucide-react';

interface StudentPhotoFieldProps {
  value: string;
  onChange: (nextPhotoUrl: string) => void;
  studentName?: string;
  onError?: (message: string) => void;
}

const TARGET_WIDTH = 200;
const TARGET_HEIGHT = 240; // Clean 5:6 passport aspect ratio for A4 Result Cards
const MAX_DATA_URL_LENGTH = 75000;

function renderCroppedPassportCanvas(
  source: HTMLImageElement | HTMLVideoElement,
  srcWidth: number,
  srcHeight: number
): string {
  const canvas = document.createElement('canvas');
  canvas.width = TARGET_WIDTH;
  canvas.height = TARGET_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context is unavailable.');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, TARGET_WIDTH, TARGET_HEIGHT);

  const targetRatio = TARGET_WIDTH / TARGET_HEIGHT;
  const srcRatio = srcWidth / srcHeight;

  let cropW = srcWidth;
  let cropH = srcHeight;
  let cropX = 0;
  let cropY = 0;

  if (srcRatio > targetRatio) {
    // Wider than 5:6 — crop horizontally from center
    cropW = srcHeight * targetRatio;
    cropX = (srcWidth - cropW) / 2;
  } else {
    // Taller than 5:6 — bias crop slightly upward so head/face stays centered
    cropH = srcWidth / targetRatio;
    cropY = Math.max(0, (srcHeight - cropH) * 0.25);
  }

  ctx.drawImage(source, cropX, cropY, cropW, cropH, 0, 0, TARGET_WIDTH, TARGET_HEIGHT);

  let dataUrl = canvas.toDataURL('image/jpeg', 0.8);
  if (dataUrl.length > MAX_DATA_URL_LENGTH) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.62);
  }
  if (dataUrl.length > MAX_DATA_URL_LENGTH) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.45);
  }
  return dataUrl;
}

async function compressFileToPassportDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (JPG, PNG, or WebP).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Could not decode the selected photo.'));
      image.src = objectUrl;
    });

    return renderCroppedPassportCanvas(
      img,
      img.naturalWidth || img.width,
      img.naturalHeight || img.height
    );
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export const StudentPhotoField: React.FC<StudentPhotoFieldProps> = ({
  value,
  onChange,
  studentName,
  onError,
}) => {
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const mobileCameraInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('environment');
  const [processing, setProcessing] = useState(false);

  const stopCameraStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  useEffect(() => {
    return () => {
      stopCameraStream();
    };
  }, []);

  const startLiveCamera = async (desiredFacing: 'user' | 'environment') => {
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      // Fallback to native mobile camera file input
      mobileCameraInputRef.current?.click();
      return;
    }

    setCameraLoading(true);
    stopCameraStream();
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: desiredFacing },
            width: { ideal: 640 },
            height: { ideal: 640 },
          },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }

      streamRef.current = stream;
      setCameraOpen(true);
      setFacingMode(desiredFacing);

      // Attach stream once video element mounts
      window.requestAnimationFrame(() => {
        if (videoRef.current && streamRef.current) {
          videoRef.current.srcObject = streamRef.current;
          void videoRef.current.play().catch(() => {
            // Autoplay handled by muted + playsInline
          });
        }
      });
    } catch {
      // If browser/iframe blocks live getUserMedia, fall back cleanly to device camera picker
      stopCameraStream();
      setCameraOpen(false);
      mobileCameraInputRef.current?.click();
    } finally {
      setCameraLoading(false);
    }
  };

  const handleCaptureFromCamera = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      onError?.('Camera preview is still loading. Please wait a moment and try again.');
      return;
    }

    try {
      const dataUrl = renderCroppedPassportCanvas(video, video.videoWidth, video.videoHeight);
      onChange(dataUrl);
      stopCameraStream();
      setCameraOpen(false);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Failed to capture photo.');
    }
  };

  const handleCloseCamera = () => {
    stopCameraStream();
    setCameraOpen(false);
  };

  const handleSwitchCamera = () => {
    const nextFacing = facingMode === 'environment' ? 'user' : 'environment';
    void startLiveCamera(nextFacing);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setProcessing(true);
    try {
      const compressed = await compressFileToPassportDataUrl(file);
      onChange(compressed);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Failed to load student photo.');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
      <div className="flex items-start gap-3.5">
        {/* Passport Photo Thumbnail */}
        <div className="w-16 h-20 rounded-xl border border-slate-300 bg-white overflow-hidden shrink-0 flex items-center justify-center">
          {value ? (
            <img
              src={value}
              alt={studentName ? `${studentName} photo` : 'Student photo'}
              className="w-full h-full object-cover"
            />
          ) : (
            <User className="w-7 h-7 text-slate-300" />
          )}
        </div>

        {/* Actions */}
        <div className="flex-1 min-w-0 space-y-2">
          <div>
            <p className="text-xs font-semibold text-slate-800">
              Student Photo (for Printed Result Card)
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Optional passport photo — automatically cropped and sized for the 2-per-A4 Result Card.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void startLiveCamera(facingMode)}
              disabled={cameraLoading || processing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg bg-[#0F5132] text-white text-xs font-medium hover:bg-[#0c4228] disabled:opacity-60 cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              {cameraLoading ? 'Opening...' : 'Take Photo'}
            </button>

            <button
              type="button"
              onClick={() => galleryInputRef.current?.click()}
              disabled={processing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
            >
              <ImagePlus className="w-3.5 h-3.5" />
              {processing ? 'Processing...' : 'Select Photo'}
            </button>

            {value && (
              <button
                type="button"
                onClick={() => onChange('')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] rounded-lg border border-red-200 bg-white text-red-700 text-xs font-medium hover:bg-red-50 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove
              </button>
            )}
          </div>

          {/* Hidden File Inputs */}
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            className="hidden"
          />
          <input
            ref={mobileCameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFileChange}
            className="hidden"
          />
        </div>
      </div>

      {/* Inline Live Camera Viewfinder */}
      {cameraOpen && (
        <div className="rounded-xl border border-slate-300 bg-slate-950 p-3 space-y-2.5">
          <div className="relative mx-auto w-full max-w-[240px] aspect-[5/6] rounded-lg overflow-hidden bg-black">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover"
            />
            <div className="pointer-events-none absolute inset-3 border-2 border-dashed border-white/70 rounded-lg" />
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={handleCaptureFromCamera}
              className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[38px] rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-500 cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              Capture Photo
            </button>
            <button
              type="button"
              onClick={handleSwitchCamera}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg bg-slate-800 text-slate-100 text-xs font-medium hover:bg-slate-700 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Flip Camera
            </button>
            <button
              type="button"
              onClick={handleCloseCamera}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg bg-slate-800 text-slate-200 text-xs font-medium hover:bg-slate-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, RefreshCw, X, AlertCircle } from 'lucide-react';
import { Button } from '../Button';

interface CameraCaptureModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCapture: (file: File) => void;
  onOpenGallery?: () => void;
}

export const CameraCaptureModal: React.FC<CameraCaptureModalProps> = ({
  isOpen,
  onClose,
  onCapture,
  onOpenGallery,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fallbackInputRef = useRef<HTMLInputElement>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [starting, setStarting] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(
    async (preferredFacing: 'environment' | 'user') => {
      stopStream();
      setCameraError(null);
      setStarting(true);

      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        setStarting(false);
        setCameraError(
          'Live camera preview requires HTTPS or a supported browser. Use the button below to capture or pick a photo.',
        );
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: preferredFacing },
              width: { ideal: 1280 },
              height: { ideal: 960 },
            },
            audio: false,
          });
        } catch {
          // Fallback to any available camera (e.g. desktop webcam that rejects facingMode)
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch (err) {
        const msg =
          err instanceof Error && err.name === 'NotAllowedError'
            ? 'Camera permission was blocked. Allow camera access in your browser settings, or pick from gallery.'
            : err instanceof Error && err.name === 'NotFoundError'
              ? 'No camera was found on this device. You can upload a photo from your gallery instead.'
              : 'Could not open the camera on this device.';
        setCameraError(msg);
      } finally {
        setStarting(false);
      }
    },
    [stopStream],
  );

  useEffect(() => {
    if (!isOpen) {
      stopStream();
      setCameraError(null);
      return;
    }

    void startCamera(facingMode);
    return () => {
      stopStream();
    };
  }, [isOpen, facingMode, startCamera, stopStream]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSnap = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) return;

    setCapturing(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(
        (blob) => {
          setCapturing(false);
          if (!blob) return;
          const file = new File([blob], `camera-search-${Date.now()}.jpg`, {
            type: 'image/jpeg',
          });
          stopStream();
          onClose();
          onCapture(file);
        },
        'image/jpeg',
        0.9,
      );
    } catch {
      setCapturing(false);
    }
  };

  const handleFallbackFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    stopStream();
    onClose();
    onCapture(file);
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/90 backdrop-blur-sm flex flex-col items-center justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Take a product photo"
    >
      <input
        ref={fallbackInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={handleFallbackFile}
      />

      <div className="w-full max-w-lg rounded-2xl overflow-hidden bg-zinc-950 border border-white/10 shadow-2xl flex flex-col">
        {/* Top bar */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 text-white">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-primary" />
            <span className="text-sm font-semibold">Search with Camera</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close camera"
            className="p-1.5 rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Live viewfinder */}
        <div className="relative aspect-[3/4] sm:aspect-[4/3] w-full bg-black flex items-center justify-center overflow-hidden">
          {cameraError ? (
            <div className="p-6 text-center space-y-4 max-w-sm">
              <div className="w-12 h-12 rounded-full bg-amber-500/15 text-amber-400 flex items-center justify-center mx-auto">
                <AlertCircle className="w-6 h-6" />
              </div>
              <p className="text-sm text-white/90">{cameraError}</p>
              <div className="flex flex-wrap justify-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => fallbackInputRef.current?.click()}
                  className="gap-1.5"
                >
                  <Camera className="w-4 h-4" />
                  Device camera / file
                </Button>
                {onOpenGallery && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      onClose();
                      onOpenGallery();
                    }}
                    className="gap-1.5"
                  >
                    <ImagePlus className="w-4 h-4" />
                    Gallery
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                playsInline
                autoPlay
                muted
                className="w-full h-full object-cover"
              />

              {/* Center framing reticle */}
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-[72%] h-[62%] rounded-2xl border-2 border-white/70 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
              </div>

              <p className="pointer-events-none absolute bottom-3 inset-x-4 text-center text-xs font-medium text-white/90 drop-shadow">
                {starting
                  ? 'Starting camera…'
                  : 'Center the product or barcode inside the frame'}
              </p>
            </>
          )}
        </div>

        {/* Controls */}
        <div className="flex items-center justify-between px-6 py-4 bg-zinc-950 border-t border-white/10">
          <button
            type="button"
            onClick={() => {
              onClose();
              if (onOpenGallery) onOpenGallery();
              else fallbackInputRef.current?.click();
            }}
            className="flex flex-col items-center gap-1 text-white/80 hover:text-white transition-colors"
            title="Upload from gallery"
          >
            <span className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center">
              <ImagePlus className="w-5 h-5" />
            </span>
            <span className="text-[11px]">Gallery</span>
          </button>

          <button
            type="button"
            disabled={starting || capturing || Boolean(cameraError)}
            onClick={handleSnap}
            aria-label="Capture photo"
            className="w-16 h-16 rounded-full border-4 border-white p-1 flex items-center justify-center disabled:opacity-40 active:scale-95 transition-transform"
          >
            <span className="w-full h-full rounded-full bg-white block" />
          </button>

          <button
            type="button"
            disabled={starting || Boolean(cameraError)}
            onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
            className="flex flex-col items-center gap-1 text-white/80 hover:text-white disabled:opacity-40 transition-colors"
            title="Switch camera"
          >
            <span className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center">
              <RefreshCw className="w-5 h-5" />
            </span>
            <span className="text-[11px]">Flip</span>
          </button>
        </div>
      </div>
    </div>
  );
};

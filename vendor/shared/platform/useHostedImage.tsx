import { useEffect, useRef, useState, type ImgHTMLAttributes, type ReactNode } from 'react';
import { immediateImageSource, loadHostedImage } from './hostedImages';

export function useHostedImage(source?: string | null) {
  const immediate = immediateImageSource(source);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ source: string; image?: string; failed?: boolean }>();
  useEffect(() => {
    if (!source || immediate) return;
    let stopped = false;
    void loadHostedImage(source, attempt > 0).then(
      image => { if (!stopped) setResult({ source, image }); },
      () => { if (!stopped) setResult({ source, failed: true }); },
    );
    return () => { stopped = true; };
  }, [source, immediate, attempt]);
  const current = result?.source === source ? result : undefined;
  return { url: immediate || current?.image, failed: Boolean(current?.failed),
    loading: Boolean(source && !immediate && !current), retry: () => setAttempt(value => value + 1) };
}

/** Keep native/Web sources unchanged and preserve callers' existing unavailable-image fallbacks. */
export function HostedImage({ src, fallback = null, onError, ...props }: {
  src?: string | null; fallback?: ReactNode; onError?: () => void;
} & Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'onError'>) {
  const image = useHostedImage(src);
  const fail = useRef(onError); fail.current = onError;
  useEffect(() => { if (image.failed) fail.current?.(); }, [src, image.failed]);
  return image.url ? <img {...props} src={image.url} onError={onError} /> : <>{fallback}</>;
}

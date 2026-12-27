import { useEffect } from 'react';
import type { Size } from './geometry';
import { trackVideoOutput } from './videoDiagnostics';

/** Reuse the rendered viewport without forcing layout or sampling any video pixels. */
export function useVideoOutput(stream: MediaStream | undefined, { width, height }: Size, scale: number) {
  useEffect(() => stream && trackVideoOutput(stream, width, height, scale), [stream, width, height, scale]);
}

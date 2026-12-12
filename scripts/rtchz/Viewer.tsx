import { registerRootComponent } from 'expo';
import { useEffect, useMemo, useState } from 'react';
import { StatusBar, StyleSheet, View } from 'react-native';
import { MediaStream, type MediaStreamTrack, RTCPeerConnection, RTCView } from 'react-native-webrtc';
import { DesktopDecoderRecovery } from '../../vendor/shared/remote-desktop/decoderRecovery';
import { videoCounters } from '../../vendor/shared/remote-desktop/videoCounters';

const CONTROL = 'http://127.0.0.1:18796';
const fields = [
  'framesReceived', 'framesDecoded', 'framesDropped', 'framesPerSecond',
  'frameWidth', 'frameHeight', 'packetsLost', 'packetsReceived', 'bytesReceived',
  'totalDecodeTime', 'totalProcessingDelay', 'totalInterFrameDelay',
  'totalSquaredInterFrameDelay', 'keyFramesDecoded', 'freezeCount', 'totalFreezesDuration',
  'jitter', 'jitterBufferDelay', 'jitterBufferEmittedCount', 'nackCount', 'pliCount',
  'firCount', 'retransmittedPacketsReceived', 'framesRendered', 'totalFramesDuration',
  'decoderImplementation', 'powerEfficientDecoder',
];

async function post(path: string, payload: object) {
  const response = await fetch(CONTROL + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error('Local controller rejected report');
}

function report(error: string) {
  void post('/error', { error }).catch(() => {});
}

async function gather(pc: RTCPeerConnection) {
  const deadline = performance.now() + 2000;
  while (pc.iceGatheringState !== 'complete' && performance.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 20));
  }
}

async function sample(pc: RTCPeerConnection, origin: number) {
  const reports = await pc.getStats();
  const result: Record<string, unknown> = {
    elapsedMs: Math.round(performance.now() - origin), ice: pc.iceConnectionState, state: pc.connectionState,
  };
  for (const item of reports.values()) {
    if (item.type === 'candidate-pair' && item.nominated && item.state === 'succeeded') {
      result.currentRoundTripTime = item.currentRoundTripTime;
      const local = reports.get(item.localCandidateId);
      result.local = local?.candidateType;
      result.remote = reports.get(item.remoteCandidateId)?.candidateType;
      result.protocol = local?.protocol;
      result.relayProtocol = local?.relayProtocol;
    }
    if (item.type !== 'inbound-rtp' || (item.kind ?? item.mediaType) !== 'video') continue;
    for (const field of fields) result[field] = item[field];
    result.codec = reports.get(item.codecId)?.mimeType;
  }
  await post('/sample', result);
  return videoCounters(result);
}

function Viewer() {
  const [url, setUrl] = useState('');
  const recovery = useMemo(() => new DesktopDecoderRecovery(), []);
  useEffect(() => {
    let pc: RTCPeerConnection | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    let stage = 'offer';
    async function connect() {
      const response = await fetch(CONTROL + '/offer');
      const { sdp, iceServers = [], width, fps, baseline } = await response.json();
      let senderWidth = width;
      if (stopped) return;
      stage = 'configure';
      const peer = new RTCPeerConnection({
        iceServers, iceTransportPolicy: iceServers.length ? 'relay' : 'all',
      });
      pc = peer;
      peer.ontrack = (event: { track: MediaStreamTrack; streams: MediaStream[] }) => {
        if (event.track.kind !== 'video') { event.track.enabled = false; return; }
        const stream = event.streams[0] ?? new MediaStream([event.track]);
        if (!stopped) setUrl(stream.toURL());
      };
      stage = 'set_remote';
      await peer.setRemoteDescription({ type: 'offer', sdp });
      stage = 'create_answer';
      await peer.setLocalDescription(await peer.createAnswer());
      stage = 'gather';
      await gather(peer);
      if (stopped) return;
      stage = 'send_answer';
      const origin = performance.now();
      await post('/answer', { sdp: peer.localDescription!.sdp });
      const tick = async () => {
        if (stopped) return;
        const start = performance.now();
        try {
          const counters = await sample(peer, origin);
          const action = !baseline && recovery.sample(counters, senderWidth, performance.now());
          if (action) {
            const settings = recovery.capture({ quality: 'original', fps });
            if (action === 'reconnect') {
              peer.close();
              setUrl('');
              await post('/settings', { action, settings });
              await connect();
              return;
            }
            await post('/settings', { action, settings });
            senderWidth = 1920;
          }
        } catch { report('sample'); }
        if (!stopped) timer = setTimeout(tick, Math.max(50, 1000 - (performance.now() - start)));
      };
      timer = setTimeout(tick, 1000);
    }
    void connect().catch(() => { if (!stopped) report(stage); });
    return () => {
      stopped = true;
      clearTimeout(timer);
      pc?.close();
    };
  }, [recovery]);
  return <View style={{ flex: 1, backgroundColor: 'black' }}>
    <StatusBar hidden />
    {url ? <RTCView style={StyleSheet.absoluteFill} streamURL={url} objectFit="contain"
      onDimensionsChange={event => { if (event.nativeEvent.width > 0) recovery.rendered(); }} /> : null}
  </View>;
}

registerRootComponent(Viewer);

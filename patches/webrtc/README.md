# Android WebRTC on VPN connections

The `react-native-webrtc` 124.0.8 patch covers chat and remote desktop. Some Android VPNs cause a
Wi-Fi socket to advertise the VPN address. The peer then cannot reach the socket using that candidate.

`scripts/patch-webrtc-ice.cjs` runs during `npm ci`. It checks the dependency version and source
before applying the patch. Review the patch when upgrading WebRTC.

- Only outgoing trickle ICE events for IPv4 UDP host candidates are eligible.
  Match local stats by address, port, priority, protocol and type.
- Require exactly one non-VPN Wi-Fi or Ethernet match and a single usable address for that network.
  Keep ambiguous candidates, real VPN candidates, cellular, IPv6, mDNS, TCP and relay candidates unchanged.
- Inspect stats asynchronously. Discard callbacks for disposed peers.
  The patch leaves the original SDP, socket bindings and device routing policy unchanged.

## Checks

With JDK 17 on `PATH` or configured in `JAVA_HOME`, run from the Native repository root.

```sh
node scripts/test-webrtc-ice.cjs
npm test -- scripts/patch-webrtc-ice.test.ts
```

On a test device, compare chat and remote desktop on the same Wi-Fi network with the VPN off and on.
Check the selected candidate pair and confirm that messages and video arrive.
A successful relay connection alone does not verify direct connectivity.

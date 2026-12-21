const fs = require('node:fs');
const path = require('node:path');

function applyTcpSocketPatch() {
  const native = path.resolve(__dirname, '..');
  const manifest = require.resolve('react-native-tcp-socket/package.json', { paths: [native] });
  if (JSON.parse(fs.readFileSync(manifest, 'utf8')).version !== '6.4.3') {
    throw new Error('Review the socket patches before upgrading react-native-tcp-socket.');
  }
  const directory = path.join(path.dirname(manifest), 'android/src/main/java/com/asterinet/react/tcpsocket');
  require('./patch-tcp-lifecycle.cjs').applyTcpLifecyclePatch(directory);
  require('./patch-tcp-server-close.cjs').applyServerClosePatch(path.dirname(manifest));
  require('./patch-tcp-native-sink.cjs').applyNativeSinkPatch(path.dirname(manifest));
}

if (require.main === module) applyTcpSocketPatch();
module.exports = { applyTcpSocketPatch };

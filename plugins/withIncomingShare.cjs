const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const fs = require('node:fs/promises');
const path = require('node:path');
const withIosShare = require('./incomingShare/withIosShare.cjs');

module.exports = function withIncomingShare(config) {
  config = withAndroidManifest(config, result => {
    const application = result.modResults.manifest.application[0];
    const name = 'com.codexswitch.incoming.ReceiveFilesActivity';
    application.activity = (application.activity ?? []).filter(activity => activity.$['android:name'] !== name);
    const filters = ['SEND', 'SEND_MULTIPLE', 'VIEW'].map(action => ({
      action: [{ $: { 'android:name': 'android.intent.action.' + action } }],
      category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
      data: [{ $: { 'android:mimeType': '*/*', ...(action === 'VIEW' ? { 'android:scheme': 'content' } : {}) } }],
    }));
    application.activity.push({ $: { 'android:name': name, 'android:exported': 'true',
      'android:theme': '@android:style/Theme.Translucent.NoTitleBar', 'android:excludeFromRecents': 'true',
      'android:taskAffinity': '', 'android:configChanges': 'orientation|screenSize|keyboardHidden|fontScale' },
      'intent-filter': filters });
    return result;
  });
  config = withDangerousMod(config, ['android', async result => {
    const target = path.join(result.modRequest.platformProjectRoot, 'app/src/main/java/com/codexswitch/incoming');
    await fs.mkdir(target, { recursive: true });
    await fs.copyFile(path.join(__dirname, 'incomingShare/ReceiveFilesActivity.kt'),
      path.join(target, 'ReceiveFilesActivity.kt'));
    return result;
  }]);
  return withIosShare(config);
};

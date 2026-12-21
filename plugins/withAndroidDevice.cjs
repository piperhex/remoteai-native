const {
  withAndroidManifest, withAppBuildGradle, withDangerousMod, withMainApplication,
} = require('expo/config-plugins');
const fs = require('node:fs/promises');
const path = require('node:path');

const registration = 'packages.add(com.codexswitch.device.AndroidDevicePackage())';
const pairingService = 'com.codexswitch.device.PairingService';
const commandService = 'com.codexswitch.device.RootCommandService';
const dependencies = `
// Android wireless debugging
dependencies {
    implementation platform('org.bouncycastle:bc-jdk15to18-bom:1.87')
    implementation 'com.github.MuntashirAkon:libadb-android:3.1.1'
    implementation 'org.conscrypt:conscrypt-android:2.5.3'
}
`;

function addDeviceServices(result) {
  const manifest = result.modResults.manifest;
  manifest['uses-permission'] ??= [];
  for (const name of ['FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_CONNECTED_DEVICE',
    'CHANGE_NETWORK_STATE', 'POST_NOTIFICATIONS']) {
    const permission = 'android.permission.' + name;
    if (!manifest['uses-permission'].some(entry => entry.$['android:name'] === permission)) {
      manifest['uses-permission'].push({ $: { 'android:name': permission } });
    }
  }
  const application = manifest.application[0];
  application.service ??= [];
  for (const [name, type] of [[pairingService, 'shortService'], [commandService, 'connectedDevice']]) {
    const service = application.service.find(entry => entry.$['android:name'] === name);
    const attributes = { 'android:name': name, 'android:exported': 'false',
      'android:foregroundServiceType': type, 'android:stopWithTask': 'true' };
    if (service) Object.assign(service.$, attributes);
    else application.service.push({ $: attributes });
  }
  return result;
}

module.exports = function withAndroidDevice(config) {
  config = withAndroidManifest(config, addDeviceServices);
  config = withMainApplication(config, result => {
    const source = result.modResults.contents;
    if (!source.includes('return packages')) throw new Error('Cannot register Android device access');
    if (!source.includes(registration)) {
      result.modResults.contents = source.replace('return packages', registration + '\n            return packages');
    }
    return result;
  });
  config = withAppBuildGradle(config, result => {
    if (!result.modResults.contents.includes('// Android wireless debugging')) {
      result.modResults.contents += dependencies;
    }
    return result;
  });
  return withDangerousMod(config, ['android', async result => {
    const target = path.join(result.modRequest.platformProjectRoot, 'app/src/main/java/com/codexswitch/device');
    const source = path.join(__dirname, 'androidDevice');
    await fs.mkdir(target, { recursive: true });
    for (const name of await fs.readdir(source)) {
      if (name.endsWith('.kt')) await fs.copyFile(path.join(source, name), path.join(target, name));
    }
    return result;
  }]);
};

module.exports.addDeviceServices = addDeviceServices;

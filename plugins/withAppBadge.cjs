const { withAppBuildGradle, withDangerousMod, withMainApplication } = require('expo/config-plugins');
const fs = require('node:fs/promises');
const path = require('node:path');

const PACKAGE_LINE = 'packages.add(com.codexswitch.badge.AppBadgePackage())';
const DEPENDENCY = "implementation 'me.leolin:ShortcutBadger:1.1.22@aar'";

module.exports = function withAppBadge(config) {
  config = withAppBuildGradle(config, result => {
    if (!result.modResults.contents.includes(DEPENDENCY)) {
      result.modResults.contents += `\n// Match expo-notifications' launcher compatibility library.\ndependencies { ${DEPENDENCY} }\n`;
    }
    return result;
  });
  config = withMainApplication(config, result => {
    const source = result.modResults.contents;
    if (!source.includes(PACKAGE_LINE)) {
      if (!source.includes('return packages')) throw new Error('Cannot register application badge package.');
      result.modResults.contents = source.replace('return packages', PACKAGE_LINE + '\n            return packages');
    }
    return result;
  });
  return withDangerousMod(config, ['android', async result => {
    const destination = path.join(result.modRequest.platformProjectRoot, 'app/src/main/java/com/codexswitch/badge');
    await fs.mkdir(destination, { recursive: true });
    for (const name of ['AppBadgeModule.kt', 'AppBadgePackage.kt']) {
      await fs.copyFile(path.join(__dirname, 'appBadge', name), path.join(destination, name));
    }
    return result;
  }]);
};

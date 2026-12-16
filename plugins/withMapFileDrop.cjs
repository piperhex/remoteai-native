const { withDangerousMod, withMainApplication } = require('expo/config-plugins');
const fs = require('node:fs/promises');
const path = require('node:path');

module.exports = function withMapFileDrop(config) {
  config = withMainApplication(config, result => {
    const code = result.modResults.contents;
    const line = 'packages.add(com.codexswitch.mindmap.MapFileDropPackage())';
    if (!code.includes(line)) {
      if (!code.includes('return packages')) throw new Error('Cannot register map file drops.');
      result.modResults.contents = code.replace('return packages', line + '\n            return packages');
    }
    return result;
  });
  return withDangerousMod(config, ['android', async result => {
    const target = path.join(result.modRequest.platformProjectRoot, 'app/src/main/java/com/codexswitch/mindmap');
    await fs.mkdir(target, { recursive: true });
    const file = 'MapFileDropPackage.kt';
    await fs.copyFile(path.join(__dirname, 'mapFileDrop', file), path.join(target, file));
    return result;
  }]);
};

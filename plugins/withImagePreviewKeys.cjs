const { withDangerousMod, withMainApplication, withXcodeProject, IOSConfig } = require('expo/config-plugins');
const fs = require('node:fs/promises');
const path = require('node:path');

const registration = 'packages.add(com.codexswitch.preview.ImagePreviewKeysPackage())';
const sources = path.join(__dirname, 'imagePreviewKeys');

module.exports = function withImagePreviewKeys(config) {
  config = withMainApplication(config, result => {
    const source = result.modResults.contents;
    if (source.includes(registration)) return result;
    if (!source.includes('return packages')) throw new Error('Cannot register preview shortcuts.');
    result.modResults.contents = source.replace('return packages', `${registration}\n            return packages`);
    return result;
  });
  config = withDangerousMod(config, ['android', async result => {
    const target = path.join(result.modRequest.platformProjectRoot, 'app/src/main/java/com/codexswitch/preview');
    const file = 'ImagePreviewKeysPackage.kt';
    await fs.mkdir(target, { recursive: true });
    await fs.copyFile(path.join(sources, file), path.join(target, file));
    return result;
  }]);
  return withXcodeProject(config, async result => {
    const name = result.modRequest.projectName;
    const file = 'ImagePreviewKeys.m';
    await fs.copyFile(path.join(sources, file), path.join(result.modRequest.platformProjectRoot, name, file));
    IOSConfig.XcodeUtils.addBuildSourceFileToGroup({ filepath: `${name}/${file}`,
      groupName: name, project: result.modResults });
    return result;
  });
};

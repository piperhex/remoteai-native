const { withDangerousMod, withMainApplication, withXcodeProject, IOSConfig } = require('expo/config-plugins');
const fs = require('node:fs/promises');
const path = require('node:path');

const sources = path.join(__dirname, 'noteDrop');
const registration = 'packages.add(com.codexswitch.notes.NoteDropPackage())';

module.exports = function withNoteDrop(config) {
  config = withMainApplication(config, result => {
    const source = result.modResults.contents;
    if (!source.includes(registration)) {
      if (!source.includes('return packages')) throw new Error('Cannot register the Notes drop target.');
      result.modResults.contents = source.replace('return packages', registration + '\n            return packages');
    }
    return result;
  });
  config = withDangerousMod(config, ['android', async result => {
    const target = path.join(result.modRequest.platformProjectRoot, 'app/src/main/java/com/codexswitch/notes');
    await fs.mkdir(target, { recursive: true });
    await fs.copyFile(path.join(sources, 'NoteDropPackage.kt'), path.join(target, 'NoteDropPackage.kt'));
    return result;
  }]);
  return withXcodeProject(config, async result => {
    const name = result.modRequest.projectName;
    const filepath = name + '/NoteDrop.m';
    await fs.copyFile(path.join(sources, 'NoteDrop.m'), path.join(result.modRequest.platformProjectRoot, filepath));
    IOSConfig.XcodeUtils.addBuildSourceFileToGroup({ filepath, groupName: name, project: result.modResults });
    return result;
  });
};

const { IOSConfig, withEntitlementsPlist, withInfoPlist, withXcodeProject } = require('expo/config-plugins');
const { build } = require('@expo/plist').default;
const fs = require('node:fs/promises');
const path = require('node:path');
const extension = 'IncomingShare';
const groupsKey = 'com.apple.security.application-groups';

async function handoffLabels(appName) {
  const { applications, interpolate } = await import('@remoteai/i18n');
  const { resources } = await import('@remoteai/i18n/catalogs/client');
  return Object.fromEntries(applications.native.map(language => {
    const copy = resources[language];
    return [language, { saved: copy['client.downloads.savedToDevice'], done: copy['client.shared.done'],
      resume: interpolate(copy['client.mobile.switchTo'], { value1: appName }) }];
  }));
}

function addExtension(project, config) {
  if (Object.values(project.pbxNativeTargetSection()).some(target =>
    typeof target === 'object' && target.name?.replace(/"/g, '') === extension)) return;
  const objects = project.hash.project.objects;
  objects.PBXTargetDependency ??= {};
  objects.PBXContainerItemProxy ??= {};
  const target = project.addTarget(extension, 'app_extension', extension);
  project.addBuildPhase([], 'PBXSourcesBuildPhase', 'Sources', target.uuid);
  IOSConfig.XcodeUtils.ensureGroupRecursively(project, extension);
  IOSConfig.XcodeUtils.addBuildSourceFileToGroup({ filepath: extension + '/ShareViewController.swift',
    groupName: extension, targetUuid: target.uuid, project });
  project.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', target.uuid);
  const host = project.getFirstTarget().firstTarget;
  const hostConfigs = IOSConfig.XcodeUtils.getBuildConfigurationsForListId(project, host.buildConfigurationList);
  for (const [, entry] of IOSConfig.XcodeUtils.getBuildConfigurationsForListId(project, target.pbxNativeTarget
    .buildConfigurationList)) {
    const main = hostConfigs.find(([, item]) => item.name === entry.name)?.[1].buildSettings ?? {};
    Object.assign(entry.buildSettings, {
      APPLICATION_EXTENSION_API_ONLY: 'YES', CODE_SIGN_ENTITLEMENTS: extension + '/Share.entitlements',
      PRODUCT_BUNDLE_IDENTIFIER: config.ios.bundleIdentifier + '.share', INFOPLIST_FILE: extension + '/Info.plist',
      SWIFT_VERSION: '5.0', IPHONEOS_DEPLOYMENT_TARGET: main.IPHONEOS_DEPLOYMENT_TARGET || '15.1',
      MARKETING_VERSION: config.version, CURRENT_PROJECT_VERSION: config.ios.buildNumber || '1',
      SKIP_INSTALL: 'YES', TARGETED_DEVICE_FAMILY: '"1,2"',
      ...(main.DEVELOPMENT_TEAM ? { DEVELOPMENT_TEAM: main.DEVELOPMENT_TEAM } : {}),
    });
  }
}

module.exports = function withIosShare(config) {
  const group = 'group.' + (config.ios?.bundleIdentifier || 'com.codexswitch.mobile') + '.incoming';
  config = withEntitlementsPlist(config, result => {
    result.modResults[groupsKey] = [...new Set([...(result.modResults[groupsKey] ?? []), group])];
    return result;
  });
  config = withInfoPlist(config, result => {
    const info = result.modResults;
    info.IncomingShareGroup = group;
    if (!(info.CFBundleURLTypes ?? []).some(item => item.CFBundleURLSchemes?.includes('remoteai-inbox'))) {
      info.CFBundleURLTypes = [...(info.CFBundleURLTypes ?? []), { CFBundleURLSchemes: ['remoteai-inbox'] }];
    }
    info.CFBundleDocumentTypes = [...(info.CFBundleDocumentTypes ?? []).filter(type =>
      type.CFBundleTypeName !== 'Remote AI'), { CFBundleTypeName: 'Remote AI', CFBundleTypeRole: 'Viewer',
      LSHandlerRank: 'Alternate', LSItemContentTypes: ['public.data', 'public.content'] }];
    info.LSSupportsOpeningDocumentsInPlace = false;
    return result;
  });
  return withXcodeProject(config, async result => {
    const { platformProjectRoot, projectName } = result.modRequest;
    const directory = path.join(platformProjectRoot, extension);
    await fs.mkdir(directory, { recursive: true });
    await fs.copyFile(path.join(__dirname, 'ShareViewController.swift'), path.join(directory, 'ShareViewController.swift'));
    const predicate = 'SUBQUERY(extensionItems, $item, SUBQUERY($item.attachments, $a, ANY ' +
      '$a.registeredTypeIdentifiers UTI-CONFORMS-TO "public.data").@count == $item.attachments.@count ' +
      'AND $item.attachments.@count > 0).@count == extensionItems.@count';
    await fs.writeFile(path.join(directory, 'Info.plist'), build({
      CFBundleIdentifier: '$(PRODUCT_BUNDLE_IDENTIFIER)', CFBundleName: extension, CFBundleDisplayName: config.name,
      CFBundleExecutable: '$(EXECUTABLE_NAME)', CFBundlePackageType: 'XPC!', CFBundleInfoDictionaryVersion: '6.0',
      CFBundleVersion: '$(CURRENT_PROJECT_VERSION)', CFBundleShortVersionString: '$(MARKETING_VERSION)',
      IncomingShareLabels: await handoffLabels(config.name),
      IncomingShareGroup: group, NSExtension: { NSExtensionPointIdentifier: 'com.apple.share-services',
        NSExtensionPrincipalClass: '$(PRODUCT_MODULE_NAME).ShareViewController',
        NSExtensionAttributes: { NSExtensionActivationRule: predicate } },
    }));
    await fs.writeFile(path.join(directory, 'Share.entitlements'), build({ [groupsKey]: [group] }));
    const bridge = 'IncomingShareInbox.m';
    await fs.copyFile(path.join(__dirname, bridge), path.join(platformProjectRoot, projectName, bridge));
    IOSConfig.XcodeUtils.addBuildSourceFileToGroup({ filepath: projectName + '/' + bridge,
      groupName: projectName, project: result.modResults });
    addExtension(result.modResults, result);
    return result;
  });
};

const { withAppBuildGradle } = require('expo/config-plugins');

const marker = '// Shared chat sources are outside the native app root.';
const gitMarker = '// The offline Git document is an input to the Android bundle.';
const boardMarker = '// Load the offline board editor directly from the APK.';
const boardAssets = `
${boardMarker}
def boardAssetsDir = layout.buildDirectory.dir("generated/boardAssets")
def packageBoardEditor = tasks.register("packageBoardEditor", Sync) {
    from(new File(rootDir, "../vendor/packages/excalidraw/editor.txt")) {
        into "boards"
        rename { "editor.js" }
    }
    into boardAssetsDir
}
android.sourceSets.main.assets.srcDir(boardAssetsDir)
tasks.named("preBuild").configure { dependsOn(packageBoardEditor) }
`;
const gitInput = `
${gitMarker}
tasks.withType(com.facebook.react.tasks.BundleHermesCTask).configureEach {
    inputs.file(new File(rootDir, "../assets/git.html"))
        .withPropertyName("gitWebviewDocument").withPathSensitivity(PathSensitivity.RELATIVE)
}
`;
const inputs = `
${marker}
tasks.withType(com.facebook.react.tasks.BundleHermesCTask).configureEach {
    inputs.files(fileTree(new File(rootDir, "../vendor/shared")) {
        include "**/*.ts", "**/*.tsx"
    }).withPropertyName("sharedChatSources").withPathSensitivity(PathSensitivity.RELATIVE)
    inputs.files(fileTree(new File(rootDir, "../vendor/apps/desktop/src/pages/codexGui")) {
        include "**/*.ts", "**/*.tsx"
    }).withPropertyName("sharedDesktopChatSources").withPathSensitivity(PathSensitivity.RELATIVE)
}
`;

function addSharedBundleInputs(contents) {
  const shared = contents.includes(marker) ? contents : `${contents}\n${inputs}`;
  const git = shared.includes(gitMarker) ? shared : `${shared}\n${gitInput}`;
  return git.includes(boardMarker) ? git : `${git}\n${boardAssets}`;
}

module.exports = function withSharedBundleInputs(config) {
  return withAppBuildGradle(config, (result) => {
    result.modResults.contents = addSharedBundleInputs(result.modResults.contents);
    return result;
  });
};
module.exports.addSharedBundleInputs = addSharedBundleInputs;

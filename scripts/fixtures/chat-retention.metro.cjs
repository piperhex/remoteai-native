const path = require('node:path');
const Module = require('node:module');
const configPath = require.resolve('../../metro.config.js');
const load = Module._extensions['.js'];
// Expo reloads its discovered config with import-fresh, so patch only that module after each load.
// This preload runs solely in the isolated Gradle fixture, never in application builds.
Module._extensions['.js'] = (module, filename) => {
  load(module, filename);
  if (filename !== configPath) return;
  const original = module.exports.resolver.resolveRequest;
  module.exports.resolver.resolveRequest = (context, name, platform) => {
    if (name === './controller' && context.originModulePath.replaceAll('\\', '/').endsWith('/src/chat/useChat.ts')) {
      return { type: 'sourceFile', filePath: path.join(__dirname, 'chat-retention-controller.ts') };
    }
    return original(context, name, platform);
  };
};

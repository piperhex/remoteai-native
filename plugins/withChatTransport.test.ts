import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
type GradleMod = { modResults: { language: string; contents: string } };
const { addBouncyCastle } = require('./withChatTransport.cjs') as {
  addBouncyCastle: (result: GradleMod) => GradleMod;
};
const apply = "apply from: rootProject.file('../scripts/android-bouncy-castle.gradle')";

describe('Android TCP socket dependencies', () => {
  it.each(['\n', '\r\n'])('applies the Bouncy Castle script once across prebuilds with %j', newline => {
    const source = `buildscript {}${newline}allprojects {}${newline}`;
    const first = addBouncyCastle({ modResults: { language: 'groovy', contents: source } });
    const expected = [source, apply, ''].join(newline);
    expect(first.modResults.contents).toBe(expected);
    expect(addBouncyCastle(first).modResults.contents).toBe(expected);
  });

  it('ignores commented-out directives when checking for an existing rule', () => {
    const result = addBouncyCastle({ modResults: { language: 'groovy', contents: `// ${apply}` } });
    expect(result.modResults.contents.split('\n')).toContain(apply);
  });

  it('uses the patched BOM for the Android-compatible artifact family', () => {
    const script = readFileSync(new URL('../scripts/android-bouncy-castle.gradle', import.meta.url), 'utf8');
    expect(script).toContain("project(':react-native-tcp-socket')");
    expect(script).toContain("implementation platform('org.bouncycastle:bc-jdk15to18-bom:1.87')");
  });

  it('fails explicitly if Expo changes the Gradle DSL', () => {
    expect(() => addBouncyCastle({ modResults: { language: 'kt', contents: '' } })).toThrow(/Groovy/);
  });
});

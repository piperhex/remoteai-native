import { describe, expect, it } from 'vitest';
import { deviceAction, parseMessage, parsePort, parseRequest } from './protocol';
import { commandSocketUrl, registration } from './registration';

describe('Android registration', () => {
  it('registers only the supported capability and never passes a refresh token', () => {
    const session = { baseUrl: 'https://example.test/api/', accessToken: 'access', refreshToken: 'refresh',
      email: 'phone@example.test' };
    expect(commandSocketUrl(session.baseUrl)).toBe('wss://example.test/api/device-switch');
    expect(JSON.parse(registration(session, 'device', 'Pixel', '1.0.0'))).toEqual({
      type: 'authenticate', accessToken: 'access', deviceId: 'device', name: 'Pixel',
      appVersion: '1.0.0', platform: 'android', capabilities: ['remote-command'],
    });
  });

  it('does not send credentials over remote cleartext or with an embedded user', () => {
    expect(commandSocketUrl('http://example.test')).toBeUndefined();
    expect(commandSocketUrl('https://u:p@example.test')).toBeUndefined();
    expect(commandSocketUrl('http://127.0.0.1:15437')).toBe('ws://127.0.0.1:15437/device-switch');
  });
});

describe('Android device protocol', () => {
  it('accepts only port numbers and a blank optional connect port', () => {
    expect(parsePort('1')).toBe(1);
    expect(parsePort('65535')).toBe(65535);
    expect(parsePort('', true)).toBe(0);
    for (const port of ['', '0', '65536', '-1', '1e4', ' 123', '1.2', 'localhost:123']) {
      expect(parsePort(port)).toBeNull();
    }
  });

  it('limits basic actions to the four exact forms, without a working directory', () => {
    const basic = [['device-info', 'info'], ['open-settings', 'settings'], ['open-wifi', 'wifi'],
      ['open-developer-options', 'developer']];
    for (const [name, action] of basic) {
      const command = 'remoteai ' + name;
      expect(deviceAction(parseRequest({ command })!)).toBe(action);
      expect(deviceAction(parseRequest({ command, cwd: '/' })!)).toBe('shell');
      for (const suffix of [' ', '\nls', ' && id', ';id', ' | cat']) {
        expect(deviceAction(parseRequest({ command: command + suffix })!)).toBe('shell');
      }
    }
  });

  it('rejects malformed, hidden or oversized messages without displaying their contents', () => {
    for (const raw of ['{', '{}'.repeat(65536), 'null', '[]', undefined, {}]) expect(parseMessage(raw)).toBeUndefined();
    expect(parseRequest({ command: 'id', shell: 'auto' })).toEqual({ command: 'id', cwd: null, timeoutSeconds: 30 });
    for (const command of ['', ' ', 'a\u0000b', 'pwd\rid', 'a\u202eb', 'a\u2069b', '中'.repeat(6000)]) {
      expect(parseRequest({ command })).toBeUndefined();
    }
    for (const invalid of [{ shell: 'powershell' }, { cwd: 'relative' }, { cwd: '/a\0' }, { cwd: false },
      { timeoutSeconds: 0 }, { timeoutSeconds: 61 }, { timeoutSeconds: 1.5 }, { timeoutSeconds: '1' }]) {
      expect(parseRequest({ command: 'id', ...invalid })).toBeUndefined();
    }
  });
});

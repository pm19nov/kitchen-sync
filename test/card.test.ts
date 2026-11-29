import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
// @ts-expect-error plain JS module
import { sha512crypt } from '../scripts/lib/sha512crypt.mjs';
// @ts-expect-error plain JS module
import { networkConfig, updateCmdline, userData, valid, yq } from '../scripts/prepare-card.mjs';

describe('sha512crypt', () => {
  it('matches the specification’s test vectors', () => {
    expect(sha512crypt('Hello world!', 'saltstring')).toBe(
      '$6$saltstring$svn8UoSVapNtMuq1ukKS4tPQd8iKwSMHWjl/O817G3uBnIFNjnQJuesI68u4OTLiBFdcbYEdFCoEOfaS35inz1',
    );
    expect(sha512crypt('Hello world!', 'saltstringsaltstring', 10000)).toBe(
      '$6$rounds=10000$saltstringsaltst$OW1/O6BYHV6BcXZu8QVeXbDWra3Oeqh0sbHbbMCVNSnCM/UrjmM0Dp8vOuZeHBy/YTBmSK6H9qs/y3RnOaw5v.',
    );
    expect(sha512crypt('This is just a test', 'toolongsaltstring')).toMatch(
      /\$lQ8jolhgVRVhY4b5pZKaysCLi0QBxGoNeKQzQ3glMhwllF7oGDZxUhx1yxdYcz\/e1JSbq3y6JMxxl8audkUEm0$/,
    );
  });

  it('uses a fresh random salt each time', () => {
    const a = sha512crypt('same password');
    expect(a).toMatch(/^\$6\$[./0-9A-Za-z]{16}\$[./0-9A-Za-z]{86}$/);
    expect(sha512crypt('same password')).not.toBe(a);
  });
});

const input = {
  hostname: 'ourglass',
  timezone: 'America/New_York',
  user: 'asha',
  passwordHash: sha512crypt('correct horse', 'abcdefghijklmnop'),
  sshKeys: ['ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIExample asha@ourglass'],
};

describe('card files (Raspberry Pi Imager 2 format)', () => {
  it('user-data is valid cloud-config with the user, hash, SSH and time zone', () => {
    const text = userData(input);
    expect(text.startsWith('#cloud-config\n')).toBe(true);
    const doc = parse(text);
    expect(doc).toMatchObject({
      hostname: 'ourglass',
      manage_etc_hosts: true,
      timezone: 'America/New_York',
      keyboard: { model: 'pc105', layout: 'us' },
      user: {
        name: 'asha',
        lock_passwd: false,
        passwd: input.passwordHash,
        ssh_authorized_keys: input.sshKeys,
        sudo: 'ALL=(ALL) NOPASSWD:ALL',
      },
      ssh_pwauth: true,
    });
    expect(doc.runcmd[0]).toEqual(['systemctl', 'enable', '--now', 'ssh']);
    expect(doc.runcmd[1][2]).toBe("echo 'asha ALL=(ALL) NOPASSWD:ALL' >'/etc/sudoers.d/010_asha-nopasswd'");
    expect(text).not.toContain('correct horse');
  });

  it('network-config is valid netplan with Wi-Fi, quoting awkward names and passwords safely', () => {
    const doc = parse(networkConfig({ ssid: 'Home "5G" #2', wifiPassword: 'p@ss: "word" #1', country: 'us' }));
    expect(doc.network.version).toBe(2);
    expect(doc.network.wifis.wlan0['regulatory-domain']).toBe('US');
    expect(doc.network.wifis.wlan0['access-points']['Home "5G" #2']).toEqual({ password: 'p@ss: "word" #1' });
    expect(doc.network.ethernets.eth0.optional).toBe(true);
  });

  it('supports open networks', () => {
    const doc = parse(networkConfig({ ssid: 'Cafe', wifiPassword: '', country: 'US' }));
    expect(doc.network.wifis.wlan0['access-points'].Cafe).toEqual({ auth: { 'key-management': 'none' } });
  });

  it('refuses line breaks that could inject settings', () => {
    expect(() => yq('ok\nruncmd: evil')).toThrow();
    expect(() => networkConfig({ ssid: 'a\nb', wifiPassword: '', country: 'US' })).toThrow();
  });

  it('keeps cmdline.txt one line and replaces an earlier instance id', () => {
    const once = updateCmdline('console=tty1 root=PARTUUID=abc rootwait quiet\n', 'ourglass-1');
    expect(once).toBe('console=tty1 root=PARTUUID=abc rootwait quiet ds=nocloud;i=ourglass-1\n');
    expect(updateCmdline(once, 'ourglass-2')).toBe('console=tty1 root=PARTUUID=abc rootwait quiet ds=nocloud;i=ourglass-2\n');
  });

  it('validates what the person types', () => {
    expect(valid.hostname('ourglass')).toBe(true);
    expect(valid.hostname('Our Glass')).toBe(false);
    expect(valid.user('asha')).toBe(true);
    expect(valid.user('root')).toBe(false);
    expect(valid.user('Asha')).toBe(false);
    expect(valid.timezone('Asia/Kolkata')).toBe(true);
    expect(valid.timezone('Mars/Base')).toBe(false);
  });

  it('round-trips through a real boot partition layout', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ourglass-card-'));
    await writeFile(path.join(dir, 'cmdline.txt'), 'console=tty1 rootwait\n');
    await writeFile(path.join(dir, 'user-data'), userData(input));
    expect(parse(await readFile(path.join(dir, 'user-data'), 'utf8')).user.name).toBe('asha');
    await rm(dir, { recursive: true, force: true });
  });
});

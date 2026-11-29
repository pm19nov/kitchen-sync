#!/usr/bin/env node
/**
 * Adds Wi-Fi, login, SSH, hostname and time zone to a freshly written Raspberry Pi OS card, in the same cloud-init
 * format Raspberry Pi Imager 2 writes. For computers that can't run Imager 2 (it needs macOS 13+): write the plain
 * OS with any Imager version (no customisation), then run:
 *
 *   npm run card                 (finds the card)
 *   npm run card -- --boot <dir>  (a boot partition mounted somewhere else)
 *
 * Passwords are typed into hidden prompts; the login password is stored only as a SHA-512-crypt hash. Like any
 * Imager-prepared card, the Wi-Fi password is on the card's boot partition (the Pi needs it to connect).
 */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, readlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { sha512crypt } from './lib/sha512crypt.mjs';

// ---------- what gets written (pure, tested in test/card.test.ts) ----------

/** A YAML double-quoted scalar. Control characters are refused: no value needs them. */
export function yq(value) {
  if (/[\u0000-\u001f\u007f]/.test(value)) throw new Error('values cannot contain control characters or line breaks');
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** cloud-init user-data, following Raspberry Pi Imager 2 (src/customization_generator.cpp). */
export function userData({ hostname, timezone, keyboard = 'us', user, passwordHash, sshKeys = [] }) {
  const lines = [
    '#cloud-config',
    `hostname: ${yq(hostname)}`,
    'manage_etc_hosts: true',
    'packages:',
    '- avahi-daemon',
    'apt:',
    '  preserve_sources_list: true',
    '  conf: |',
    '    Acquire {',
    '      Check-Date "false";',
    '    };',
    `timezone: ${yq(timezone)}`,
    'keyboard:',
    '  model: pc105',
    `  layout: ${yq(keyboard)}`,
    'user:',
    `  name: ${yq(user)}`,
    '  shell: /bin/bash',
    '  lock_passwd: false',
    `  passwd: ${yq(passwordHash)}`,
    ...(sshKeys.length ? ['  ssh_authorized_keys:', ...sshKeys.map((k) => `    - ${yq(k.trim())}`)] : []),
    '  sudo: ALL=(ALL) NOPASSWD:ALL',
    'ssh_pwauth: true',
    'runcmd:',
    '  - [ systemctl, enable, --now, ssh ]',
    `  - [ sh, -c, ${yq(`echo '${user} ALL=(ALL) NOPASSWD:ALL' >'/etc/sudoers.d/010_${user}-nopasswd'`)} ]`,
    `  - [ sh, -c, ${yq(`chmod 0440 '/etc/sudoers.d/010_${user}-nopasswd'`)} ]`,
  ];
  return `${lines.join('\n')}\n`;
}

/** cloud-init network-config (netplan v2), following Imager 2. */
export function networkConfig({ ssid, wifiPassword, country }) {
  const lines = [
    'network:',
    '  version: 2',
    '  ethernets:',
    '    eth0:',
    '      dhcp4: true',
    '      dhcp6: true',
    '      optional: true',
    '  wifis:',
    '    wlan0:',
    '      dhcp4: true',
    `      regulatory-domain: ${yq(country.toUpperCase())}`,
    '      access-points:',
    `        ${yq(ssid)}:`,
    ...(wifiPassword ? [`          password: ${yq(wifiPassword)}`] : ['          auth:', '            key-management: none']),
    '      optional: true',
  ];
  return `${lines.join('\n')}\n`;
}

/** cmdline.txt stays one line; any previous `ds=nocloud;i=…` is replaced. */
export function updateCmdline(cmdline, instanceId) {
  const base = cmdline
    .replace(/\s+/g, ' ')
    .replace(/\s*ds=nocloud;i=\S+/g, '')
    .trim();
  return `${base} ds=nocloud;i=${instanceId}\n`;
}

export const valid = {
  hostname: (v) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(v),
  user: (v) => /^[a-z][a-z0-9-]{0,31}$/.test(v) && !['root', 'daemon', 'bin', 'sys'].includes(v),
  country: (v) => /^[A-Za-z]{2}$/.test(v),
  timezone: (v) => {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: v });
      return true;
    } catch {
      return false;
    }
  },
};

// ---------- the interactive part ----------

const sh = (cmd, args) => {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
};

/** Mounted volumes that look like a Raspberry Pi OS boot partition. */
function findBootVolumes() {
  const roots = process.platform === 'darwin' ? ['/Volumes'] : [`/media/${os.userInfo().username}`, '/media', '/mnt'];
  const found = [];
  for (const root of roots) {
    if (!existsSync(root)) continue;
    for (const name of readdirSync(root)) {
      const dir = path.join(root, name);
      if (existsSync(path.join(dir, 'cmdline.txt')) && existsSync(path.join(dir, 'config.txt'))) found.push(dir);
    }
  }
  return found;
}

function macDefaults() {
  const ssid = (sh('networksetup', ['-getairportnetwork', 'en0']).match(/Current Wi-Fi Network: (.+)$/) ?? [])[1] ?? '';
  const region = (sh('defaults', ['read', '-g', 'AppleLocale']).match(/_([A-Z]{2})/) ?? [])[1] ?? 'US';
  let timezone = 'America/New_York';
  try {
    timezone = readlinkSync('/etc/localtime').split('zoneinfo/')[1] || timezone;
  } catch {}
  const me = os.userInfo().username.toLowerCase();
  return { ssid, country: region, timezone, user: valid.user(me) ? me : 'pi' };
}

async function main() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  let muted = false;
  const write = rl._writeToOutput.bind(rl);
  rl._writeToOutput = (s) => (muted ? write(s.replace(/[^\r\n]/g, '')) : write(s));
  const ask = (q, def = '') => new Promise((res) => rl.question(def ? `${q} [${def}]: ` : `${q}: `, (a) => res(a.trim() || def)));
  const secret = (q) =>
    new Promise((res) => {
      rl.question(`${q}: `, (a) => {
        muted = false;
        process.stdout.write('\n');
        res(a);
      });
      muted = true;
    });
  const askValid = async (q, def, check, why) => {
    for (;;) {
      const v = await ask(q, def);
      if (check(v)) return v;
      console.log(`  ✗ ${why}`);
    }
  };

  console.log('\nOurglass: prepare a Raspberry Pi OS card\n');
  const bootArg = process.argv.indexOf('--boot');
  const volumes = bootArg > 0 ? [path.resolve(process.argv[bootArg + 1] ?? '')] : findBootVolumes();
  if (volumes.length === 0) {
    console.log('✗ No Raspberry Pi card found. Write "Raspberry Pi OS (64-bit)" to the card with Raspberry Pi Imager');
    console.log('  (choose "No" when it offers customisation), then take the card out and put it back in. Run this again.');
    process.exit(1);
  }
  let boot = volumes[0];
  if (volumes.length > 1) {
    volumes.forEach((v, i) => console.log(`  ${i + 1}. ${v}`));
    const n = Number(await ask('Which card', '1'));
    boot = volumes[n - 1] ?? volumes[0];
  }
  console.log(`Card: ${boot}\n`);

  const d = macDefaults();
  const ssid = await askValid('Wi-Fi name', d.ssid, (v) => v.length > 0 && v.length <= 32, 'enter your Wi-Fi network name');
  const wifiPassword = await secret('Wi-Fi password (hidden; empty for an open network)');
  const country = (await askValid('Wi-Fi country (2 letters)', d.country, valid.country, 'two letters, e.g. US')).toUpperCase();
  const hostname = await askValid('Name for the Pi on your network', 'ourglass', valid.hostname, 'lowercase letters, digits and dashes');
  const timezone = await askValid('Time zone', d.timezone, valid.timezone, 'e.g. America/New_York');
  const user = await askValid('Username on the Pi', d.user, valid.user, 'lowercase, starting with a letter, e.g. pi');
  let password = '';
  for (;;) {
    password = await secret('Password for that user (hidden, 8+ characters)');
    if (password.length < 8) {
      console.log('  ✗ at least 8 characters');
      continue;
    }
    if ((await secret('Same password again')) === password) break;
    console.log("  ✗ they didn't match, try again");
  }

  // An SSH key lets this computer connect (and later deploy) without typing the password.
  const keyFile = path.join(os.homedir(), '.ssh', 'id_ed25519');
  if (!existsSync(`${keyFile}.pub`)) {
    const yes = (await ask('Create an SSH key so this computer can connect without a password? (Y/n)', 'Y')).toLowerCase() !== 'n';
    if (yes)
      execFileSync('ssh-keygen', ['-t', 'ed25519', '-N', '', '-f', keyFile, '-C', `${os.userInfo().username}@ourglass`, '-q'], {
        stdio: 'inherit',
      });
  }
  const sshKeys = existsSync(`${keyFile}.pub`) ? [readFileSync(`${keyFile}.pub`, 'utf8').trim()] : [];
  rl.close();

  const instanceId = `ourglass-${randomBytes(6).toString('hex')}`;
  writeFileSync(path.join(boot, 'meta-data'), `instance-id: ${instanceId}\n`);
  writeFileSync(path.join(boot, 'user-data'), userData({ hostname, timezone, user, passwordHash: sha512crypt(password), sshKeys }));
  writeFileSync(path.join(boot, 'network-config'), networkConfig({ ssid, wifiPassword, country }));
  writeFileSync(path.join(boot, 'cmdline.txt'), updateCmdline(readFileSync(path.join(boot, 'cmdline.txt'), 'utf8'), instanceId));
  sh('sync', []);

  console.log(
    `\n✓ Card ready: Wi-Fi "${ssid}", user "${user}", name "${hostname}.local", ${timezone}${sshKeys.length ? ', SSH key added' : ''}.`,
  );
  if (process.platform === 'darwin' && boot.startsWith('/Volumes/')) {
    const out = sh('diskutil', ['eject', boot]);
    console.log(out ? '✓ Ejected: you can take the card out.' : '  Eject the card in Finder before taking it out.');
  }
  console.log(`\nNext: card into the Pi, HDMI into the TV, power on. After ~3 minutes, from this computer:`);
  console.log(`  ssh ${user}@${hostname}.local`);
  console.log(`  curl -fsSL https://raw.githubusercontent.com/pm19nov/ourglass/main/scripts/install-pi.sh | bash\n`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(`✗ ${err instanceof Error ? err.message : err}`);
    process.exit(1);
  });
}

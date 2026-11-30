/**
 * The phone settings page: one self-contained HTML document (no external scripts; inline code is allowed only by
 * nonce). Data is passed as JSON and only ever inserted as text.
 */
export interface PageInput {
  nonce: string;
  token: string;
  settings: { values: Record<string, string>; secretsSet: string[]; feeds: string[] };
  firstRun: boolean;
}

/** JSON that is safe inside a <script> element. */
const scriptJson = (v: unknown) =>
  JSON.stringify(v)
    .replace(/</g, '\\u003c')
    .replace(/\u2028|\u2029/g, '');

export function setupPage({ nonce, token, settings, firstRun }: PageInput): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<title>Set up Ourglass</title>
<style nonce="${nonce}">
:root { color-scheme: dark; --bg: #0b0d14; --pane: rgba(255,255,255,0.06); --line: rgba(255,255,255,0.12); --text: #f4f5f8; --dim: rgba(244,245,248,0.62); --accent: #8ab4ff; --ok: #7ee0a1; --bad: #ff8a80; }
* { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; font: 16px/1.45 -apple-system, system-ui, 'Segoe UI', sans-serif; color: var(--text);
  background: radial-gradient(120% 80% at 20% 0%, #23284a 0%, var(--bg) 60%) fixed; }
main { max-width: 560px; margin: 0 auto; padding: 28px 16px calc(120px + env(safe-area-inset-bottom)); }
h1 { font-size: 30px; font-weight: 600; margin: 8px 0 4px; letter-spacing: -0.01em; }
.lead { color: var(--dim); margin: 0 0 22px; }
section { background: var(--pane); border: 1px solid var(--line); border-radius: 22px; padding: 18px; margin: 14px 0; }
h2 { font-size: 13px; letter-spacing: 0.12em; text-transform: uppercase; color: var(--dim); margin: 0 0 12px; font-weight: 600; }
label { display: block; font-size: 14px; color: var(--dim); margin: 12px 0 6px; }
input, select { width: 100%; font: inherit; color: var(--text); background: rgba(0,0,0,0.35); border: 1px solid var(--line); border-radius: 12px; padding: 12px 14px; }
input:focus, select:focus { outline: 2px solid var(--accent); outline-offset: 1px; }
.row { display: flex; gap: 10px; } .row > * { flex: 1; min-width: 0; }
.seg { display: flex; background: rgba(0,0,0,0.35); border: 1px solid var(--line); border-radius: 12px; padding: 3px; }
.seg button { flex: 1; border: 0; background: transparent; color: var(--dim); font: inherit; padding: 9px 6px; border-radius: 9px; }
.seg button.on { background: rgba(255,255,255,0.14); color: var(--text); font-weight: 600; }
button.primary, button.ghost { font: inherit; border-radius: 12px; padding: 12px 16px; border: 0; }
button.primary { background: var(--text); color: #111; font-weight: 600; }
button.ghost { background: rgba(255,255,255,0.08); color: var(--text); border: 1px solid var(--line); }
.results { list-style: none; margin: 8px 0 0; padding: 0; }
.results li button { width: 100%; text-align: left; background: rgba(255,255,255,0.05); border: 1px solid var(--line); color: var(--text); font: inherit; border-radius: 12px; padding: 10px 12px; margin-top: 6px; }
.chosen { margin-top: 10px; color: var(--ok); font-size: 14px; }
.hint { font-size: 13px; color: var(--dim); margin-top: 6px; }
.feed { display: flex; align-items: center; gap: 10px; padding: 10px 0; border-top: 1px solid var(--line); }
.feed:first-child { border-top: 0; }
.feed .name { flex: 1; }
.feed.removed .name { text-decoration: line-through; opacity: 0.5; }
.newfeed { border-top: 1px solid var(--line); padding-top: 6px; margin-top: 6px; }
.bar { position: fixed; left: 0; right: 0; bottom: 0; padding: 12px 16px calc(12px + env(safe-area-inset-bottom)); background: rgba(11,13,20,0.86); border-top: 1px solid var(--line); }
.bar .inner { max-width: 560px; margin: 0 auto; display: flex; gap: 12px; align-items: center; }
.bar .msg { flex: 1; font-size: 14px; color: var(--dim); }
.bar .msg.bad { color: var(--bad); } .bar .msg.ok { color: var(--ok); }
.problems { color: var(--bad); font-size: 14px; margin: 0; padding-left: 18px; }
#feeds:empty + .newfeed { border-top: 0; padding-top: 0; margin-top: 0; }
.row > .fit { flex: 0 0 auto; } .row > .narrow { flex: 0 0 40%; } .gap { margin-top: 8px; }
main, section { min-width: 0; } input, select { min-width: 0; }
details summary { cursor: pointer; color: var(--accent); font-size: 14px; margin-top: 10px; }
</style>
</head>
<body>
<main>
  <h1>${firstRun ? 'Welcome to Ourglass' : 'Ourglass settings'}</h1>
  <p class="lead">${firstRun ? 'A few details and your screen comes to life. You can change everything later.' : 'Change what you like; anything you leave alone stays as it is.'}</p>

  <section>
    <h2>Where are you?</h2>
    <div class="row"><input id="q" placeholder="Search your city or town" autocomplete="off" enterkeyhint="search"><button class="ghost fit" id="find" type="button">Search</button></div>
    <ul class="results" id="results"></ul>
    <div class="chosen" id="chosen"></div>
    <label for="LOCATION_NAME">Name shown on screen</label>
    <input id="LOCATION_NAME" maxlength="40" placeholder="e.g. Brooklyn (leave empty to hide)">
  </section>

  <section>
    <h2>Look</h2>
    <label>Temperature</label><div class="seg" data-key="TEMPERATURE_UNIT" data-options="fahrenheit:°F,celsius:°C"></div>
    <label>Clock</label><div class="seg" data-key="CLOCK_FORMAT" data-options="12h:12-hour,24h:24-hour"></div>
    <label>Weeks start on</label><div class="seg" data-key="WEEK_START" data-options="sunday:Sunday,monday:Monday"></div>
    <label>Device stats (CPU, memory, temperature)</label><div class="seg" data-key="SYSTEM_STATS" data-options="on:Show,alerts:Only alerts,off:Hide"></div>
    <label>Event notes (from each event's description)</label><div class="seg" data-key="EVENT_NOTES" data-options="on:Show,off:Hide"></div>
  </section>

  <section>
    <h2>TV</h2>
    <label>Switch the TV on and off (HDMI-CEC)</label><div class="seg" data-key="TV_CONTROL" data-options="on:Yes,off:No"></div>
    <div class="row"><div><label for="TV_ON_AT">On at</label><input id="TV_ON_AT" type="time" data-default="06:30"></div><div><label for="TV_OFF_AT">Off at</label><input id="TV_OFF_AT" type="time" data-default="22:30"></div></div>
    <p class="hint">After a restart during these hours the TV comes back on by itself. Needs CEC turned on in the TV's settings.</p>
  </section>

  <section>
    <h2>People</h2>
    <div class="row"><div><label for="NAME_YOU">You</label><input id="NAME_YOU" maxlength="30"></div><div><label for="NAME_PARTNER">Partner</label><input id="NAME_PARTNER" maxlength="30"></div></div>
    <div class="row"><div><label for="NAME_KIDS">Kids</label><input id="NAME_KIDS" maxlength="30"></div><div><label for="NAME_FAMILY">Everyone</label><input id="NAME_FAMILY" maxlength="30"></div></div>
  </section>

  <section>
    <h2>Calendar links</h2>
    <div id="feeds"></div>
    <div class="newfeed">
      <label for="feedName">Add a calendar link (Google, school, club…)</label>
      <input id="feedName" maxlength="40" placeholder="Name, e.g. Swim class">
      <div class="row gap">
        <select id="feedPerson" class="narrow"><option value="family">Everyone</option><option value="you">You</option><option value="partner">Partner</option><option value="kids">Kids</option><option value="meals">Meal plan</option></select>
        <input id="feedUrl" inputmode="url" placeholder="https://… or webcal://…">
      </div>
      <button class="ghost gap" id="addFeed" type="button">Add link</button>
      <p class="hint">For Google Calendar: Settings → the calendar → Integrate calendar → "Secret address in iCal format".</p>
    </div>
  </section>

  <section>
    <h2>iCloud calendars</h2>
    <p class="hint">Use an app-specific password from account.apple.com → Sign-In and Security, never your Apple password.</p>
    <label for="ICLOUD_YOU_USER">Your Apple ID</label><input id="ICLOUD_YOU_USER" type="email" autocomplete="off">
    <label for="ICLOUD_YOU_APP_PASSWORD">Your app-specific password</label><input id="ICLOUD_YOU_APP_PASSWORD" class="secret" autocomplete="off" placeholder="xxxx-xxxx-xxxx-xxxx">
    <details><summary>Partner's iCloud</summary>
      <label for="ICLOUD_PARTNER_USER">Partner's Apple ID</label><input id="ICLOUD_PARTNER_USER" type="email" autocomplete="off">
      <label for="ICLOUD_PARTNER_APP_PASSWORD">Partner's app-specific password</label><input id="ICLOUD_PARTNER_APP_PASSWORD" class="secret" autocomplete="off" placeholder="xxxx-xxxx-xxxx-xxxx">
    </details>
    <details><summary>Hide or group calendars by name</summary>
      <label for="CALENDARS_HIDE">Hide (comma-separated)</label><input id="CALENDARS_HIDE" placeholder="Work, Birthdays">
      <label for="CALENDARS_FAMILY">Show as everyone's</label><input id="CALENDARS_FAMILY" placeholder="Family, Home">
      <label for="CALENDARS_KIDS">Show as the kids'</label><input id="CALENDARS_KIDS" placeholder="Daycare, Doctor">
      <label for="CALENDARS_MEALS">Meal plan</label><input id="CALENDARS_MEALS" placeholder="Meals">
    </details>
  </section>

  <section>
    <h2>Photos</h2>
    <label for="PHOTOS_ALBUM_URL">iCloud shared album link (Public Website on)</label>
    <input id="PHOTOS_ALBUM_URL" class="secret" inputmode="url" autocomplete="off" placeholder="https://www.icloud.com/sharedalbum/#…">
    <label for="PHOTOS_FOLDER">Or a folder on this device</label><input id="PHOTOS_FOLDER" placeholder="/home/pi/Pictures">
  </section>
</main>

<div class="bar"><div class="inner"><div class="msg" id="msg">Nothing is saved until you tap Save.</div><button class="primary" id="save" type="button">Save</button></div></div>

<script nonce="${nonce}">
(() => {
  const TOKEN = ${scriptJson(token)};
  const S = ${scriptJson(settings)};
  const $ = (id) => document.getElementById(id);
  const changes = {};
  const set = (k, v) => { changes[k] = v; };

  // Plain fields: prefill (non-secret only), record edits.
  for (const el of document.querySelectorAll('input[id]:not(#q):not(#feedName):not(#feedUrl)')) {
    const key = el.id;
    if (el.classList.contains('secret')) {
      if (S.secretsSet.includes(key)) el.placeholder = 'Saved. Leave empty to keep it.';
      el.addEventListener('input', () => { if (el.value.trim()) set(key, el.value); else delete changes[key]; });
    } else {
      el.value = S.values[key] ?? el.dataset.default ?? '';
      el.addEventListener('input', () => set(key, el.value));
    }
  }

  // Segmented choices.
  for (const seg of document.querySelectorAll('.seg')) {
    const key = seg.dataset.key;
    const opts = seg.dataset.options.split(',').map((o) => o.split(':'));
    const current = (S.values[key] || opts[0][0]).toLowerCase();
    for (const [value, label] of opts) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = label;
      if (value === current || (key === 'TEMPERATURE_UNIT' && current[0] === value[0])) b.classList.add('on');
      b.addEventListener('click', () => { for (const x of seg.children) x.classList.remove('on'); b.classList.add('on'); set(key, value); });
      seg.append(b);
    }
  }

  // Location search (Open-Meteo geocoding: free, no key, called straight from the phone).
  const chosen = $('chosen');
  if (S.values.LATITUDE) chosen.textContent = '✓ ' + (S.values.LOCATION_NAME || 'Location set') + ' · ' + (S.values.TIMEZONE || '');
  async function search() {
    const q = $('q').value.trim();
    const list = $('results');
    list.replaceChildren();
    if (q.length < 2) return;
    try {
      const r = await fetch('https://geocoding-api.open-meteo.com/v1/search?count=6&language=en&name=' + encodeURIComponent(q));
      const data = await r.json();
      for (const p of data.results || []) {
        const li = document.createElement('li');
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = [p.name, p.admin1, p.country].filter(Boolean).join(', ');
        b.addEventListener('click', () => {
          set('LATITUDE', String(p.latitude)); set('LONGITUDE', String(p.longitude));
          if (p.timezone) set('TIMEZONE', p.timezone);
          $('LOCATION_NAME').value = p.name; set('LOCATION_NAME', p.name);
          chosen.textContent = '✓ ' + b.textContent + ' · ' + (p.timezone || '');
          list.replaceChildren();
        });
        li.append(b); list.append(li);
      }
      if (!list.children.length) list.textContent = 'No places found. Try another spelling.';
    } catch { list.textContent = 'Could not search right now. Check the phone is online.'; }
  }
  $('find').addEventListener('click', search);
  $('q').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } });

  // Calendar links: existing ones by name (links are secret and never shown), toggle to remove; add new ones.
  const feeds = $('feeds');
  const pretty = (k) => { const w = k.slice('CALENDAR_FEED_'.length).toLowerCase().replace(/_/g, ' '); return w.charAt(0).toUpperCase() + w.slice(1); };
  function feedRow(key, isNew) {
    const row = document.createElement('div'); row.className = 'feed';
    const name = document.createElement('span'); name.className = 'name'; name.textContent = pretty(key) + (isNew ? ' (new)' : '');
    const b = document.createElement('button'); b.type = 'button'; b.className = 'ghost'; b.textContent = 'Remove';
    b.addEventListener('click', () => {
      if (isNew) { delete changes[key]; row.remove(); return; }
      const removed = row.classList.toggle('removed');
      const filters = ['SKIP', 'KEEP'].map((w) => key.replace('CALENDAR_FEED_', 'CALENDAR_' + w + '_')); // its word filters go with it
      if (removed) { set(key, null); filters.forEach((f) => { if (f in S.values) set(f, null); }); } else { delete changes[key]; filters.forEach((f) => delete changes[f]); }
      b.textContent = removed ? 'Undo' : 'Remove';
    });
    row.append(name, b); feeds.append(row);
  }
  S.feeds.forEach((k) => feedRow(k, false));
  $('addFeed').addEventListener('click', () => {
    const n = $('feedName').value.trim(); const url = $('feedUrl').value.trim();
    const key = 'CALENDAR_FEED_' + n.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '');
    if (!n || key === 'CALENDAR_FEED_' || !url) { msg('Give the link a name and paste the address.', 'bad'); return; }
    set(key, $('feedPerson').value + '|' + url);
    feedRow(key, true);
    $('feedName').value = ''; $('feedUrl').value = '';
    msg('Link added. Tap Save to keep it.');
  });

  function msg(text, kind) { const m = $('msg'); m.className = 'msg ' + (kind || ''); m.replaceChildren(text); }

  $('save').addEventListener('click', async () => {
    if (!S.values.LATITUDE && !changes.LATITUDE) { msg('Search for your city first.', 'bad'); $('q').focus(); return; }
    const btn = $('save'); btn.disabled = true; msg('Saving…');
    try {
      const r = await fetch('/setup?t=' + encodeURIComponent(TOKEN), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ changes }) });
      const body = await r.json().catch(() => ({}));
      if (r.ok) { msg('Saved! Your screen is restarting with the new settings. You can close this page.', 'ok'); btn.textContent = 'Done'; return; }
      const list = document.createElement('ul'); list.className = 'problems';
      for (const p of body.problems || ['Something went wrong. Try again.']) { const li = document.createElement('li'); li.textContent = p; list.append(li); }
      msg(list, 'bad'); btn.disabled = false;
    } catch { msg('Could not reach the screen. Are you on the same Wi-Fi?', 'bad'); btn.disabled = false; }
  });
})();
</script>
</body>
</html>`;
}

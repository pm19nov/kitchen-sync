import { describe, expect, it } from 'vitest';
import { CalDavAuthError, CalDavClient, davTime } from '../server/src/calendar/caldav.js';

// Responses shaped like iCloud's (namespaces, prefixes, mixed propstat statuses).
const principal = `<?xml version="1.0"?><multistatus xmlns="DAV:"><response><href>/</href>
  <propstat><prop><current-user-principal><href>/123456/principal/</href></current-user-principal></prop><status>HTTP/1.1 200 OK</status></propstat>
</response></multistatus>`;
const home = `<?xml version="1.0"?><multistatus xmlns="DAV:"><response><href>/123456/principal/</href>
  <propstat><prop><calendar-home-set xmlns="urn:ietf:params:xml:ns:caldav"><href xmlns="DAV:">https://p42-caldav.icloud.com:443/123456/calendars/</href></calendar-home-set></prop><status>HTTP/1.1 200 OK</status></propstat>
</response></multistatus>`;
const calendars = `<?xml version="1.0"?><multistatus xmlns="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav" xmlns:I="http://apple.com/ns/ical/">
<response><href>/123456/calendars/</href><propstat><prop><resourcetype><collection/></resourcetype></prop><status>HTTP/1.1 200 OK</status></propstat></response>
<response><href>/123456/calendars/home/</href><propstat><prop><displayname>Home</displayname><resourcetype><collection/><C:calendar/></resourcetype>
  <C:supported-calendar-component-set><C:comp name="VEVENT"/></C:supported-calendar-component-set><I:calendar-color>#1BADF8FF</I:calendar-color></prop><status>HTTP/1.1 200 OK</status></propstat>
  <propstat><prop><getctag/></prop><status>HTTP/1.1 404 Not Found</status></propstat></response>
<response><href>/123456/calendars/tasks/</href><propstat><prop><displayname>Reminders</displayname><resourcetype><collection/><C:calendar/></resourcetype>
  <C:supported-calendar-component-set><C:comp name="VTODO"/></C:supported-calendar-component-set></prop><status>HTTP/1.1 200 OK</status></propstat></response>
<response><href>/123456/calendars/inbox/</href><propstat><prop><displayname>Inbox</displayname><resourcetype><collection/><C:schedule-inbox/></resourcetype></prop><status>HTTP/1.1 200 OK</status></propstat></response>
</multistatus>`;
const report = `<?xml version="1.0"?><multistatus xmlns="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
<response><href>/123456/calendars/home/a.ics</href><propstat><prop><C:calendar-data>BEGIN:VCALENDAR
END:VCALENDAR</C:calendar-data></prop><status>HTTP/1.1 200 OK</status></propstat></response>
</multistatus>`;

interface Call {
  method: string;
  url: string;
  depth: string | null;
  auth: string | null;
  body: string;
}

function fake(routes: (call: Call) => Response) {
  const calls: Call[] = [];
  const impl = (async (input: URL | string, init?: RequestInit) => {
    const h = new Headers(init?.headers);
    const call = {
      method: init?.method ?? 'GET',
      url: String(input),
      depth: h.get('depth'),
      auth: h.get('authorization'),
      body: String(init?.body ?? ''),
    };
    calls.push(call);
    return routes(call);
  }) as unknown as typeof fetch;
  return { impl, calls };
}
const xml = (body: string) => new Response(body, { status: 207, headers: { 'content-type': 'application/xml' } });

describe('CalDavClient', () => {
  it('discovers event calendars, skipping reminder lists and inboxes', async () => {
    const { impl, calls } = fake((c) => {
      if (c.url === 'https://caldav.icloud.com/') return xml(principal);
      if (c.url === 'https://caldav.icloud.com/123456/principal/') return xml(home);
      return xml(calendars);
    });
    const client = new CalDavClient('me@icloud.com', 'abcd-efgh-ijkl-mnop', undefined, impl);
    expect(await client.listCalendars()).toEqual([
      { url: 'https://p42-caldav.icloud.com/123456/calendars/home/', name: 'Home', color: '#1BADF8FF' },
    ]);
    expect(calls.map((c) => [c.method, c.depth])).toEqual([
      ['PROPFIND', '0'],
      ['PROPFIND', '0'],
      ['PROPFIND', '1'],
    ]);
    expect(calls[0]?.auth).toBe(`Basic ${Buffer.from('me@icloud.com:abcd-efgh-ijkl-mnop').toString('base64')}`);
  });

  it('asks only for events in the time window', async () => {
    const { impl, calls } = fake(() => xml(report));
    const client = new CalDavClient('me', 'abcd-efgh-ijkl-mnop', undefined, impl);
    const data = await client.fetchCalendarData(
      'https://p42-caldav.icloud.com/1/calendars/home/',
      new Date('2026-11-23T05:00:00Z'),
      new Date('2026-12-02T05:00:00Z'),
    );
    expect(data).toEqual(['BEGIN:VCALENDAR\nEND:VCALENDAR']);
    expect(calls[0]?.method).toBe('REPORT');
    expect(calls[0]?.body).toContain('start="20261123T050000Z" end="20261202T050000Z"');
  });

  it('reports a rejected password clearly', async () => {
    const { impl } = fake(() => new Response('', { status: 401 }));
    const err = await new CalDavClient('me@icloud.com', 'abcd-efgh-ijkl-mnop', undefined, impl).listCalendars().catch((e) => e);
    expect(err).toBeInstanceOf(CalDavAuthError);
    expect(err.message).toContain('me…@icloud.com');
    expect(err.message).not.toContain('me@icloud.com');
    expect(err.message).not.toContain('abcd-efgh');
  });

  it('follows redirects within iCloud, keeping credentials', async () => {
    const { impl, calls } = fake((c) => {
      if (c.url === 'https://caldav.icloud.com/')
        return new Response('', { status: 301, headers: { location: 'https://p42-caldav.icloud.com/' } });
      if (c.url === 'https://p42-caldav.icloud.com/') return xml(principal);
      if (c.url.endsWith('/principal/')) return xml(home);
      return xml(calendars);
    });
    await new CalDavClient('me', 'abcd-efgh-ijkl-mnop', undefined, impl).listCalendars();
    expect(calls[1]?.url).toBe('https://p42-caldav.icloud.com/');
    expect(calls[1]?.auth).toMatch(/^Basic /);
    // The principal path resolves against the host that actually answered.
    expect(calls[2]?.url).toBe('https://p42-caldav.icloud.com/123456/principal/');
  });

  it('refuses to send credentials to another site', async () => {
    const { impl, calls } = fake(() => new Response('', { status: 302, headers: { location: 'https://evil.example/' } }));
    await expect(new CalDavClient('me', 'abcd-efgh-ijkl-mnop', undefined, impl).listCalendars()).rejects.toThrow(/refusing redirect/);
    expect(calls).toHaveLength(1);
  });

  it('fails on a non-multistatus answer', async () => {
    const { impl } = fake(() => new Response('<html>maintenance</html>', { status: 503 }));
    await expect(new CalDavClient('me', 'abcd-efgh-ijkl-mnop', undefined, impl).listCalendars()).rejects.toThrow(/503/);
  });

  it('formats CalDAV times', () => {
    expect(davTime(new Date('2026-11-24T05:00:00.000Z'))).toBe('20261124T050000Z');
  });
});

describe('maskAccount', () => {
  it('keeps just enough to tell accounts apart', async () => {
    const { maskAccount } = await import('../server/src/calendar/caldav.js');
    expect(maskAccount('jane.doe@icloud.com')).toBe('ja…@icloud.com');
    expect(maskAccount('x')).toBe('x…');
  });
});

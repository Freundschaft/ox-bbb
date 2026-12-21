# ox-bbb: BigBlueButton video calls for OX App Suite 7.10

Adds BigBlueButton meetings to the OX App Suite calendar:

- **Appointment editor:** a checkbox "Add BigBlueButton video call". If other conference types
  (Zoom, Jitsi) are enabled, BigBlueButton shows up as an entry in OX's Conference dropdown instead.
  The guest link is stored in the appointment and added to its description, so external invitees
  get it with the normal invitation.
- **Appointment view:** the organizer gets "Start as host" (starts the meeting, joins as moderator);
  other OX users get "Join" (the guest page). Everyone gets "Copy guest link".
- **Guest page** (`https://<ox-host>/meet/j/<room>`): guests enter a name and are let in as viewers
  once a host has started the meeting. Guests can never start meetings themselves.

German and English UI (follows the OX language, or the browser language on the guest page).

> **OX App Suite 7.10 reaches end of support on 31 December 2026.** This plugin targets the
> OX 7.10 frontend. The join service is independent of OX's version; the calendar integration
> would need a port for OX App Suite 8.

## How it works

```
Organizer ──"Start as host"──► Apache /meet/api/host ──► join service ──► OX (with the user's session):
                                                                         valid session? organizer of the
                                                                         appointment holding this room?
                                                                   └──► BBB API: create + join (moderator)
Guest ──► Apache /meet/j/<room> ──► join service ──► BBB API: isMeetingRunning? ──► join (viewer)
```

- The BBB shared secret stays in the join service; it never reaches a browser.
- Rooms are stateless: a room is a random 120-bit id generated in the browser, stored in the
  appointment (`conferences[0]`, `X-OX-TYPE: bbb`, like OX's own Jitsi integration).
- "Start as host" is accepted only from the appointment's organizer: the join service forwards the
  caller's OX session id and OX cookies to OX's HTTP API, loads the appointment
  (`/ajax/chronos?action=get`) as that user, and requires that it contains the room and that OX
  flags the caller as `organizer` (or `organizer_on_behalf`). The meeting is named after the
  appointment's title as stored in OX.
  For that, the join service must be served on the **same origin as OX** (Apache on the OX host).

## Requirements

- OX App Suite **7.10.x** with the Apache front end on the same host (tested with 7.10.6 on
  Univention Corporate Server 5.2; any Debian-based OX 7.10 install should work)
- A BigBlueButton server (tested with BBB 3.0) and its API secret
- Python 3.7+, systemd ≥ 247 (both from the distribution; no extra Python packages)

## Build

```sh
./build-deb.sh 0.5.0                     # -> dist/ox-bbb_0.5.0_all.deb
MAINTAINER="Name <mail>" ./build-deb.sh 0.5.1
```

## Install

```sh
apt install ./ox-bbb_0.5.0_all.deb
editor /etc/ox-bbb/env                   # set BBB_URL and BBB_SECRET (file is mode 600, kept on upgrade)
systemctl restart ox-bbb-join
curl -s localhost:8781/healthz           # -> ok
systemctl restart open-xchange           # OX reads plugin manifests only at startup
```

Then reload App Suite in the browser and create an appointment.

What the package installs:

```
/opt/open-xchange/appsuite/apps/ox-bbb/register.js   OX UI plugin
/opt/open-xchange/appsuite/manifests/ox-bbb.json     plugin manifest (requires capability "bbb")
/opt/open-xchange/etc/ox-bbb.properties              enables capability "bbb" for everyone
/opt/ox-bbb/                                         join service + static files
/lib/systemd/system/ox-bbb-join.service              sandboxed systemd service (127.0.0.1:8781)
/etc/apache2/conf-available/ox-bbb.conf              proxies /meet/... to the service
/etc/ox-bbb/env                                      configuration and secret (created on first install)
```

To roll out to a few users first, set `com.openexchange.capability.bbb=false` in
`ox-bbb.properties` and enable it per user, e.g.
`changeuser ... --config/com.openexchange.capability.bbb=true`.

### Uninstall

```sh
apt purge ox-bbb
systemctl restart open-xchange           # required, see below
```

OX keeps advertising the plugin until it is restarted. Until then, browsers loading App Suite try
to load the removed file, and App Suite's start fails. Restart OX right after removing the
package (or leave a no-op `register.js` in place until you can).

## Configuration

All settings live in `/etc/ox-bbb/env`; restart `ox-bbb-join` after changes.

| Variable | Default | Meaning |
|---|---|---|
| `BBB_URL` | – | BBB API endpoint, e.g. `https://bbb.example.org/bigbluebutton/api` |
| `BBB_SECRET` | – | BBB API secret |
| `OX_API` | `http://127.0.0.1:8009/ajax` | OX HTTP API for session checks |
| `PUBLIC_PREFIX` | `/meet` | Path Apache mounts the service at |
| `DEFAULT_TITLE` | `Video call` | Meeting name if the appointment has no title |
| `LOGOUT_URL` | – | Where people land after leaving a call |
| `WAIT_REFRESH_SECONDS` | `10` | Guest waiting page refresh interval |
| `MAX_CONNECTIONS` | `32` | Parallel requests; more are dropped |
| `REQUEST_TIMEOUT` | `10` | Seconds a client may take per request |
| `GUEST_RATE_PER_MIN` / `HOST_RATE_PER_MIN` | `120` / `20` | Requests per client IP and minute |
| `RUNNING_CACHE_SECONDS` | `5` | Cache for BBB's `isMeetingRunning` |

If you change `PUBLIC_PREFIX`, also change `JOIN_BASE` in `register.js` and the Apache config.

### Theming

The guest page has a neutral default look. To brand it, put your files in `/etc/ox-bbb/`
(world-readable, mode 644: the service runs as an unprivileged user) and set:

```sh
ORG_NAME=Example Org             # shown in the page title
ORG_URL=https://example.org/     # the logo links here
LOGO_FILE=/etc/ox-bbb/logo.svg   # .svg or .png
THEME_CSS=/etc/ox-bbb/theme.css  # loaded after the default styles
```

A theme usually only overrides the CSS variables from `join-service/static/page.css`:

```css
:root {
  --text: #001f29;
  --accent: #17affa;
  --button-bg: #ffe601;
  --button-text: #001f29;
  --button-hover: #ffee53;
  --border: #001f29;
  --border-width: 4px;
  --radius: 0;
}
```

The page's Content-Security-Policy allows only same-origin styles, fonts and images: themes cannot
load external fonts or images, and inline styles are blocked.

## Security model

- **Secret:** only in `/etc/ox-bbb/env` (root, mode 600), read by systemd.
- **Hosts:** only the organizer of the appointment that holds the room (or a user acting on the
  organizer's behalf) can start it and join as moderator, as checked by OX with the caller's own
  session. Everyone else joins as a guest.
- **Guests:** anyone with the guest link can join a running meeting as viewer, under any name.
  The link is in the invitation, so treat it like the invitation itself.
- **Moderator join URLs** returned to the host's browser are signed BBB join links; they are valid
  while the meeting runs.
- **Join service hardening:** systemd sandbox (`systemd-analyze security ox-bbb-join` ≈ 1.1 "OK":
  dynamic user, no capabilities, read-only system, syscall filter, `MemoryMax=128M`,
  `TasksMax=64`, `CPUQuota=50%`); Apache proxies only `/meet/j/` (GET), `/meet/static/` (GET) and
  `/meet/api/host` (POST, ≤ 8 KB); per-IP rate limits, request timeouts and a connection cap;
  strict CSP (no scripts), `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`; guest names are
  not logged.

## Checks and troubleshooting

- `ox.serverConfig.manifests` in the browser console lists `ox-bbb/register`.
- "Start as host" says "not signed in to OX": see `journalctl -u ox-bbb-join`. OX derives the
  name of its secret cookie from the User-Agent (`com.openexchange.cookie.hash=calculate`); the
  service forwards the browser's User-Agent for that reason. If OX reports an IP mismatch
  (`SES-0205`), make OX trust the forwarded client IP from 127.0.0.1
  (`com.openexchange.server.knownProxies`) or whitelist it (`com.openexchange.IPCheckWhitelist`).

## Limitations

- Uses OX App Suite 7.10 UI internals (`io.ox/calendar/conference-solutions`,
  `io.ox/calendar/edit/section`, `io.ox/calendar/detail`); re-test after OX updates.
- OX hides its conference section on smartphones, so the checkbox and buttons are not shown
  there; the link in the description still works.
- UI texts are German and English only (no gettext build step).

## Third-party assets

- Inter font (`join-service/static/inter-*.woff2`) by Rasmus Andersson, SIL Open Font License 1.1.

## License

MIT, see [LICENSE](LICENSE). The bundled Inter font is under the SIL Open Font License 1.1.

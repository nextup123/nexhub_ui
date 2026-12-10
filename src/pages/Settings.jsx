import { useCallback, useEffect, useState } from 'react'
import { Avatar, Icon, RoleBadge, isTop } from '../ui'
import { IN_APP, push } from '../native'

// Push notifications through Google (Firebase): set up on the hub by a founder, then every phone with
// the app signs up by itself. Shown in the app, and to founders on the desktop (to see if it is set up).
function PushRow({ client, user, onError, notify }) {
  const [st, setSt] = useState(null)
  const [busy, setBusy] = useState(false)
  const [wake, setWake] = useState(() => (IN_APP && push.available() ? push.wakeScreen() : false))
  const top = isTop(user)
  const load = () => client.raw('GET', '/push/status').then(setSt, () => setSt({ unknown: true }))
  useEffect(() => { load() }, [client]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!IN_APP && !top) return null
  const test = async () => {
    setBusy(true)
    try { await client.raw('POST', '/push/test'); notify('Sent. Lock your phone: it should arrive in a few seconds.') } catch (err) { onError(err) } finally { setBusy(false); load() }
  }
  const oldApp = IN_APP && !push.available()
  const text = !st ? '…'
    : st.unknown ? 'This hub is older than 1.16 and cannot send push notifications yet.'
      : !st.configured ? (top ? `Not set up yet. Add FIREBASE_ANDROID_CONFIG and FIREBASE_SERVICE_ACCOUNT on Render (the hub’s README shows how).${st.problems?.length ? ` Problem: ${st.problems[0]}` : ''}` : 'Not set up on the hub yet. A founder can turn it on.')
        : oldApp ? 'Set up on the hub. Install the new app (1.5.0 or newer) to get them on this phone.'
          : IN_APP ? (st.mine?.length ? 'On for this phone: alerts arrive on the lock screen and in the notification panel, even with the app closed.'
            : push.status().error ? `This phone could not sign up: ${push.status().error}` : 'Signing this phone up… Reopen the app if this does not change. Notifications must be allowed for Nextup Hub.')
            : `On. ${st.phones || 0} phone${st.phones === 1 ? '' : 's'} signed up.${st.stats?.lastError ? ` Last error: ${st.stats.lastError}` : ''}`
  return (
    <>
      <div className="row-between">
        <span><b>Push notifications</b><br /><span className="muted small">{text}</span></span>
        {st?.configured && st.mine?.length > 0 && <button className="btn primary sm" disabled={busy} onClick={test}>{busy ? 'Sending…' : 'Send a test'}</button>}
      </div>
      {IN_APP && push.available() && st?.configured && (
        <label className="check"><input type="checkbox" checked={wake} onChange={(e) => setWake(push.wakeScreen(e.target.checked))} /><span>Light up the screen when an alert arrives</span></label>
      )}
    </>
  )
}

// New website enquiries and bug reports: pop-ups here, desktop notifications, and (founders) Telegram.
function Alerts({ client, user, can, onError, notify }) {
  const supported = typeof window !== 'undefined' && 'Notification' in window
  const secure = typeof window !== 'undefined' && window.isSecureContext
  const [perm, setPerm] = useState(supported ? Notification.permission : 'unsupported')
  const [tg, setTg] = useState(null)
  const [chats, setChats] = useState(null)
  const top = isTop(user)
  useEffect(() => { if (top) client.get('/notifications/telegram').then(setTg, () => {}) }, [client, top])
  const what = [can('tickets.view') && 'tickets for you', can('enquiries.view') && 'new website enquiries', can('bugs.view') && 'new bug reports'].filter(Boolean)
  const ask = async () => { try { setPerm(await Notification.requestPermission()) } catch { setPerm('denied') } }
  const test = async () => { try { await client.post('/notifications/telegram/test'); notify('Sent. Check Telegram on your phone.') } catch (err) { onError(err) } }
  const find = async () => { try { setChats((await client.get('/notifications/telegram/chats')).chats) } catch (err) { onError(err) } }
  if (!what.length && !top) return null
  return (
    <section className="card">
      <header className="card-h"><h3>Alerts</h3></header>
      <div className="alerts-set">
        <p>{what.length ? <>While the dashboard is open you get a pop-up for {what.join(' and ')}, and every page updates by itself.</> : 'Your role gets no alerts.'}</p>
        {what.length > 0 && (
          <div className="row-between">
            <span><b>{IN_APP ? 'Phone notifications' : 'Desktop notifications'}</b><br /><span className="muted small">
              {IN_APP ? (perm === 'granted' ? 'Allowed. With push notifications on (below) they arrive at any time; otherwise only while the app is open or was used a moment ago.'
                : perm === 'denied' ? 'Blocked. Allow notifications for Nextup Hub in your phone’s Settings → Apps.' : 'Off.')
              : !supported ? 'This browser does not support them.'
                : !secure ? 'Browsers allow them only on http://localhost, not on a network address like this one.'
                  : perm === 'granted' ? 'On. They show even when this tab is in the background.'
                    : perm === 'denied' ? 'Blocked. Allow notifications for this site in the browser’s site settings.'
                      : 'Off.'}</span></span>
            {supported && secure && perm === 'default' && <button className="btn primary sm" onClick={ask}>Turn on</button>}
          </div>
        )}
        <PushRow client={client} user={user} onError={onError} notify={notify} />
        {top && (
          <div className="row-between">
            <span><b>Telegram (phone)</b><br /><span className="muted small">
              {!tg ? '…' : tg.configured ? `On: alerts go to ${tg.chats} chat${tg.chats === 1 ? '' : 's'}, even when the dashboard is closed.`
                : tg.botToken ? 'Bot token set. Now add TELEGRAM_CHAT_ID on Render: press Start in your bot, then Find my chat id.'
                  : 'Off. Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID on Render (the hub’s README shows how).'}</span></span>
            <span className="btn-row">
              {tg?.botToken && <button className="btn sm" onClick={find}>Find my chat id</button>}
              {tg?.configured && <button className="btn primary sm" onClick={test}>Send a test</button>}
            </span>
          </div>
        )}
        {chats && (
          <div className="chat-ids">
            {chats.length === 0
              ? <p className="muted small">No chats yet. Open your bot in Telegram, press Start (or send it any message), then try again.</p>
              : chats.map((c) => <div key={c.id}><code>{c.id}</code> <span className="muted small">{c.name || c.type}</span></div>)}
            {chats.length > 0 && <p className="muted small">Put this number in Render → Environment as TELEGRAM_CHAT_ID (several: separate them with commas), then save.</p>}
          </div>
        )}
      </div>
    </section>
  )
}

// What each permission means, in plain words, so people can see what their role allows.
const WORDS = {
  'users.view': 'See the company directory',
  'users.manage': 'Add people, change roles and teams, reset passwords',
  'users.grant_lead': 'Give an employee lead powers, or take them back',
  'users.hr_records': 'See HR records (joining date, employee id, emergency contact)',
  'attendance.self': 'Check in and out, see your own attendance',
  'attendance.team': 'See your team’s attendance (nobody since 1.21)',
  'updates.send': 'Send client updates by WhatsApp and email from any record',
  'attendance.all': 'See everyone’s attendance',
  'attendance.edit': 'Correct anyone’s attendance',
  'leave.self': 'Ask for leave and see your balance',
  'leave.approve_team': 'Approve your team’s leave',
  'leave.approve_all': 'Approve anyone’s leave',
  'holidays.manage': 'Add and remove company holidays',
  'calendar.view': 'See the company calendar',
  'calendar.manage': 'Add events to the calendar',
  'projects.view': 'See projects, their problems, solutions and site visits',
  'projects.manage': 'Create projects, change their team, robots and status',
  'projects.log': 'Log problems, solutions, site visits and notes',
  'projects.delete': 'Delete projects',
  'clients.view': 'See clients and their projects',
  'clients.manage': 'Add and edit clients',
  'clients.delete': 'Delete clients',
  'assets.view': 'See tagged parts and the store',
  'assets.manage': 'Tag parts, take them from stock, move and return them',
  'assets.delete': 'Delete a tag made by mistake',
  'inventory.view': 'See and export the inventory',
  'inventory.manage': 'Add, edit and import inventory',
  'inventory.delete': 'Delete inventory items',
  'production.view': 'See robots in the build',
  'production.manage': 'Add robots, change stages and dates, give stages to people',
  'production.update_assigned': 'Tick off build stages given to you',
  'production.delete': 'Delete robots from the build list',
  'enquiries.view': 'Read website enquiries (customer contact details)',
  'enquiries.edit': 'Answer enquiries, change their status, add notes',
  'enquiries.delete': 'Delete enquiries',
  'tickets.view': 'Read tickets, post updates and photos, tag people',
  'tickets.create': 'Raise a ticket about a robot, project, equipment, asset or anything',
  'tickets.assign': 'Put someone in charge of a ticket and pick the team under them',
  'tickets.delete': 'Delete tickets',
  'bugs.view': 'Read bug reports from the machines',
  'bugs.comment': 'Comment on bug reports',
  'bugs.triage': 'Change bug status and priority, give a bug to someone to fix, see the customer’s phone',
  'releases.publish': 'Publish release notes',
  'apps.manage': 'Add or change the apps',
}

const SEC_WORDS = {
  login: 'Signed in', login_failed: 'Wrong password', login_locked: 'Sign-in blocked (too many tries)', login_refused: 'Switched-off account tried to sign in',
  logout: 'Signed out', logout_all: 'Signed out everywhere', password_changed: 'Changed password', password_change_failed: 'Wrong current password',
  password_reset: 'Temporary password set', user_added: 'Person added', user_changed: 'Person changed', user_deleted: 'Person deleted',
  lead_powers: 'Lead powers', setup_done: 'First founder created', setup_key_wrong: 'Wrong setup key', blocked_request: 'Odd request refused',
  rate_limited: 'Too many requests', robot_key_refused: 'Robot key missing or wrong',
}
const ALARM = /failed|locked|refused|wrong|blocked|rate_limited/

// Since 1.19: sign out on every device (lost phone), and for founders, HR and the super user the security log.
function Security({ client, user, onError, notify }) {
  const top = isTop(user)
  const [events, setEvents] = useState(null)
  const [onlyAlarms, setOnlyAlarms] = useState(false)
  const load = useCallback(async () => {
    try { setEvents((await client.raw('GET', '/security/log?limit=300')).events || []) } catch (err) { onError(err) }
  }, [client, onError])
  useEffect(() => { if (top) load() }, [top, load])
  const everywhere = async () => {
    if (!window.confirm('Sign out on every phone and computer except this one?')) return
    try { const r = await client.raw('POST', '/auth/logout-all', { keepThis: true }); notify(`Done: ${r.ended} other sign-in${r.ended === 1 ? '' : 's'} ended.`) } catch (err) { onError(err) }
  }
  const list = (events || []).filter((e) => !onlyAlarms || ALARM.test(e.type))
  return (
    <section className="card">
      <header className="card-h"><h3>Security</h3><button type="button" className="btn sm" onClick={everywhere}>Sign out on all other devices</button></header>
      <p className="muted small">Lost a phone or think someone knows your password? Sign out everywhere, then change your password.</p>
      {top && (
        <>
          <header className="card-h" style={{ marginTop: 18 }}><h3>Security log</h3>
            <label className="small"><input type="checkbox" checked={onlyAlarms} onChange={(e) => setOnlyAlarms(e.target.checked)} /> Only warnings</label>
            <button type="button" className="btn sm" onClick={load}>Refresh</button>
          </header>
          <p className="muted small">Sign-ins, wrong passwords, blocked tries and changes to people, kept for 180 days. "Place" is a code for the internet address: the same code means the same place.</p>
          {!events ? <p className="muted">Loading…</p> : !list.length ? <p className="muted">Nothing yet.</p> : (
            <div className="tbl-wrap">
              <table className="tbl">
                <thead><tr><th>When</th><th>What</th><th>Who</th><th>Details</th><th>Place</th></tr></thead>
                <tbody>
                  {list.map((e) => (
                    <tr key={e._id} className={ALARM.test(e.type) ? 'warn' : ''}>
                      <td className="mono small">{new Date(e.at).toLocaleString()}</td>
                      <td>{SEC_WORDS[e.type] || e.type}</td>
                      <td>{e.name || e.email || '—'}</td>
                      <td className="small">{e.detail}</td>
                      <td className="mono small" title={e.agent}>{e.ip}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  )
}

export default function Settings({ client, user, can, onError, notify }) {
  const [p, setP] = useState({ name: user.name, phone: user.phone || '' })
  const [pw, setPw] = useState({ current: '', password: '', again: '' })
  const saveProfile = async (e) => {
    e.preventDefault()
    try { await client.patch('/auth/me', p); notify('Saved. It shows everywhere after the next refresh.') } catch (err) { onError(err) }
  }
  const savePw = async (e) => {
    e.preventDefault()
    if (pw.password !== pw.again) return onError(new Error('The two new passwords are not the same'))
    try { await client.post('/auth/password', { current: pw.current, password: pw.password }); setPw({ current: '', password: '', again: '' }); notify('Password changed. Other devices were signed out.') } catch (err) { onError(err) }
    return undefined
  }
  const perms = Object.keys(WORDS)
  return (
    <div className="page">
      <header className="page-h">
        <div className="who">
          <Avatar name={user.name} size={64} />
          <div><span className="mono muted">Your account</span><h1>{user.name}</h1><p className="muted">{user.title || ''}{user.team ? ` · ${user.team}` : ''} · <RoleBadge role={user.role} leadPowers={!!user.leadPowers} /></p></div>
        </div>
      </header>
      <div className="two-col">
        <section className="card">
          <header className="card-h"><h3>Details</h3></header>
          <form className="form-grid" onSubmit={saveProfile}>
            <label className="span2"><span className="mono">Name</span><input value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} required /></label>
            <label><span className="mono">Email</span><input value={user.email} disabled /></label>
            <label><span className="mono">Phone</span><input value={p.phone} onChange={(e) => setP({ ...p, phone: e.target.value })} /></label>
            <p className="span2 muted small">HR changes your email, role and team.</p>
            <footer className="span2 modal-actions"><span className="grow" /><button className="btn primary sm">Save</button></footer>
          </form>
        </section>
        <section className="card">
          <header className="card-h"><h3>Password</h3></header>
          <form className="form-grid" onSubmit={savePw}>
            <label className="span2"><span className="mono">Current password</span><input type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} required autoComplete="current-password" /></label>
            <label><span className="mono">New password</span><input type="password" value={pw.password} onChange={(e) => setPw({ ...pw, password: e.target.value })} required minLength={8} autoComplete="new-password" /></label>
            <label><span className="mono">Again</span><input type="password" value={pw.again} onChange={(e) => setPw({ ...pw, again: e.target.value })} required autoComplete="new-password" /></label>
            <footer className="span2 modal-actions"><span className="grow" /><button className="btn primary sm">Change password</button></footer>
          </form>
        </section>
      </div>
      <Security client={client} user={user} onError={onError} notify={notify} />
      <Alerts client={client} user={user} can={can} onError={onError} notify={notify} />
      <section className="card">
        <header className="card-h"><h3>What your role can do</h3><RoleBadge role={user.role} leadPowers={!!user.leadPowers} /></header>
        <ul className="perm-list">
          {perms.map((k) => <li key={k} className={can(k) ? 'yes' : 'no'}>{can(k) ? <Icon.check /> : <Icon.close />}<span>{WORDS[k]}</span></li>)}
        </ul>
      </section>
    </div>
  )
}

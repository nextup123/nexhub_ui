import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createClient, loadSession, saveSession, clearSession, openStream, ApiError } from './api'
import { Avatar, Icon, Logo, RoleBadge, setTimeZone } from './ui'
import Login, { ChangePassword } from './Login'
import Home from './pages/Home'
import Production from './pages/Production'
import Projects from './pages/Projects'
import Tickets from './pages/Tickets'
import ClientUpdates, { UIcon } from './clientUpdates'
import { TIcon } from './tickets'
import Assets from './pages/Assets'
import { AIcon } from './assets'
import Clients from './pages/Clients'
import Import from './pages/Import'
import Bugs from './pages/Bugs'
import Enquiries from './pages/Enquiries'
import Attendance from './pages/Attendance'
import Leave from './pages/Leave'
import Reimbursements from './pages/Reimbursements'
import Calendar from './pages/Calendar'
import People from './pages/People'
import Settings from './pages/Settings'
import { Boot, Drawer, TabBar, TopBar, tabsFor } from './MobileNav'
import { prefetchAll, rememberKeys, startupKeys } from './prefetch'
import * as savedStore from './store'
import { IN_APP, push } from './native'

function useTheme() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || 'light')
  const toggle = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    try { localStorage.setItem('nx-admin-theme', next) } catch { /* ignore */ }
    setTheme(next)
  }
  return [theme, toggle]
}

// The page lives in the address (#/production?id=…) so a reload or a shared link opens the same thing.
const SECTIONS = ['home', 'updates', 'tickets', 'projects', 'assets', 'clients', 'production', 'bugs', 'enquiries', 'attendance', 'leave', 'reimbursements', 'calendar', 'people', 'settings', 'import']
function readHash() {
  const [raw, query = ''] = window.location.hash.replace(/^#\/?/, '').split('?')
  const path = raw === 'events' ? 'tickets' : raw // the 1.14 name of the page
  return { view: SECTIONS.includes(path) ? path : 'home', params: Object.fromEntries(new URLSearchParams(query)) }
}
function writeHash(view, params = {}) {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== '' && v !== null && v !== false)).toString()
  const next = `#/${view}${q ? `?${q}` : ''}`
  if (window.location.hash !== next) window.history.pushState(null, '', next)
}

export default function App() {
  const [session, setSession] = useState(loadSession)
  const [theme, toggleTheme] = useTheme()
  const [route, setRoute] = useState(readHash)
  const [toast, setToast] = useState(null)
  const [badges, setBadges] = useState(null)
  const [version, setVersion] = useState(0)
  const [live, setLive] = useState('connecting')
  const [alerts, setAlerts] = useState([])

  // Only a new server or a new sign-in makes a new client. (Refreshing the person's details must not,
  // or every refresh would trigger another one.)
  const hub = session?.hub
  const token = session?.token
  const userKey = session?.user?._id
  // "Keep me signed in" (always on in the app) also keeps the pages on this device, so the next start is instant.
  const keep = !!session?.remember
  const client = useMemo(() => (hub && token ? createClient({ hub, token, userId: userKey, saved: keep && userKey ? savedStore : null }) : null), [hub, token, userKey, keep])
  const perms = useMemo(() => new Set(session?.permissions || []), [session])

  // A page shown from memory that turned out to have changed on the hub: draw it again.
  useEffect(() => {
    if (!client) return undefined
    let t = null
    const off = client.onChange(() => { clearTimeout(t); t = setTimeout(() => setVersion((v) => v + 1), 120) })
    return () => { off(); clearTimeout(t) }
  }, [client])

  // Opening the app: if this device has the pages from last time, they are shown at once, and the hub
  // is asked in the background what changed since (only those pages are checked again). Only the very
  // first start, or a new sign-in, shows the loading screen while everything is loaded.
  const [ready, setReady] = useState(null) // the client that finished loading
  const [slow, setSlow] = useState(false)
  const [progress, setProgress] = useState(0)
  const userId = session?.user?._id
  const mustChange = session?.user?.mustChangePassword
  const syncRef = useRef(null)
  useEffect(() => {
    if (!client || mustChange) return undefined
    let done = false
    setSlow(false)
    setProgress(0)
    const slowT = setTimeout(() => setSlow(true), 6000)
    const finish = () => { if (!done) { done = true; clearTimeout(slowT); setReady(client) } }
    let giveUp = null
    const perms0 = new Set(session?.permissions || [])
    const can0 = (p) => perms0.has(p)
    let lastSync = 0
    let syncing = null
    // Asks the hub what changed (cheap); at most every 20 s unless forced.
    syncRef.current = (force) => {
      if (syncing || (!force && Date.now() - lastSync < 20000)) return syncing
      syncing = client.sync(startupKeys(session?.user, can0)).then((r) => { if (r) lastSync = Date.now(); return r }).finally(() => { syncing = null })
      return syncing
    }
    client.restore().then((n) => {
      if (n > 0 && client.has('/home')) {
        finish() // straight in, from what is saved
        syncRef.current(true).then(() => prefetchAll(client, session?.user, can0, () => {}, { onlyMissing: true })).catch(() => {})
        return
      }
      giveUp = setTimeout(finish, 45000) // never stuck here: pages load themselves anyway
      client.sync([]).catch(() => null).then(() => client.get('/auth/me')).then((me) => {
        lastSync = Date.now()
        const set = new Set(me.permissions || [])
        return prefetchAll(client, me.user, (p) => set.has(p), (f) => setProgress(f))
      }).catch(() => {}).finally(finish)
    })
    return () => { done = true; clearTimeout(slowT); clearTimeout(giveUp); syncRef.current = null }
  }, [client, mustChange]) // eslint-disable-line react-hooks/exhaustive-deps
  // Back in front (the phone was in a pocket): ask the hub what changed meanwhile.
  useEffect(() => {
    const onVisible = () => { if (!document.hidden && syncRef.current) syncRef.current(false) }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  // Push notifications in the app: sign this phone up with Google and the hub once the hub is set up
  // for it. Then alerts arrive with the app closed and the screen off, and the app's own copy is not shown.
  const pushRef = useRef({ active: false })
  useEffect(() => {
    if (!client || ready !== client || mustChange || !IN_APP || !push.available()) return undefined
    let stop = false
    ;(async () => {
      let cfg
      try { cfg = await client.raw('GET', '/push/config') } catch { return }
      if (stop || !cfg?.enabled) return
      // Android 13+: the app has to be allowed to show notifications (asked once).
      try { if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission() } catch { /* asked later in Settings */ }
      const r = await push.register(cfg)
      if (stop || !r.token) { pushRef.current = { active: false, error: r.error }; return }
      const d = push.device()
      try {
        await client.raw('POST', '/push/devices', { token: r.token, appVersion: d.version, model: d.model })
        pushRef.current = { active: true, token: r.token }
      } catch (err) { pushRef.current = { active: false, error: err.message } }
    })()
    return () => { stop = true }
  }, [client, ready, mustChange])
  // A notification tapped while the app was closed opens what it is about.
  useEffect(() => {
    if (!client || ready !== client || !IN_APP) return
    window.__nxOpen = (json) => { try { const a = typeof json === 'string' ? JSON.parse(json) : json; if (a) goRef.current?.(a) } catch { /* ignore */ } }
    const first = push.takeOpen()
    if (first) setTimeout(() => goRef.current?.(first), 50)
  }, [client, ready])
  // Remember which pages this person opens, to have them ready next time too.
  useEffect(() => {
    if (!client || !userId) return undefined
    const t = setTimeout(() => rememberKeys(userId, client.keys()), 3000)
    return () => clearTimeout(t)
  })
  // The drawer is a step in the history, so the phone's back button closes it.
  const [drawer, setDrawerState] = useState(false)
  const setDrawer = useCallback((open) => {
    if (open) { window.history.pushState({ drawer: 1 }, '', window.location.hash || '#/home'); setDrawerState(true) }
    else if (window.history.state?.drawer) window.history.back()
    else setDrawerState(false)
  }, [])
  useEffect(() => {
    const onPop = () => setDrawerState(!!window.history.state?.drawer)
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  const can = useCallback((p) => perms.has(p), [perms])

  const signOut = useCallback((message) => {
    if (client) {
      // This phone stops getting this person's alerts, and their saved pages are deleted from it.
      const tok = pushRef.current.token || (IN_APP && push.available() ? push.token() : '')
      if (tok) client.raw('DELETE', '/push/devices', { token: tok }).catch(() => {})
      pushRef.current = { active: false }
      client.forget()
      client.raw('POST', '/auth/logout').catch(() => {})
    }
    clearSession()
    setSession(null)
    setBadges(null)
    if (message) setToast({ text: message, tone: 'bad' })
  }, [client])

  const onError = useCallback((err) => {
    if (err instanceof ApiError && err.status === 401) return signOut('You were signed out. Please sign in again.')
    if (err instanceof ApiError && err.data?.mustChangePassword) {
      setSession((s) => ({ ...s, user: { ...s.user, mustChangePassword: true } }))
      return undefined
    }
    setToast({ text: err.message, tone: 'bad' })
    return undefined
  }, [signOut])
  const notify = useCallback((text, tone = 'good') => setToast({ text, tone }), [])

  const refreshBadges = useCallback(() => {
    if (!client || session?.user?.mustChangePassword) return
    client.get('/home').then(setBadges, () => {})
  }, [client, session])
  useEffect(() => { refreshBadges() }, [refreshBadges, version])
  useEffect(() => {
    if (!client) return undefined
    const t = setInterval(() => { if (!document.hidden) refreshBadges() }, 60000)
    return () => clearInterval(t)
  }, [client, refreshBadges])

  // Keep the person and their permissions fresh (a role change applies on the next load).
  useEffect(() => {
    if (!client) return
    client.get('/auth/me').then((me) => {
      if (setTimeZone(me.tz)) setVersion((v) => v + 1)
      setSession((s) => { const n = { ...s, user: me.user, permissions: me.permissions }; saveSession(n); return n })
    }, onError)
  }, [client]) // eslint-disable-line react-hooks/exhaustive-deps

  // Live updates: the hub says when something changed, and the page on screen reloads by itself.
  // Several changes close together make one reload; a hidden tab reloads when it is shown again.
  const goRef = useRef(null)
  const viewRef = useRef('home')
  const refreshBadgesRef = useRef(null)
  refreshBadgesRef.current = refreshBadges
  useEffect(() => {
    if (!hub || !token || session?.user?.mustChangePassword) return undefined
    let timer = null
    let pending = false
    const reload = () => { pending = false; setVersion((v) => v + 1) }
    const onVisible = () => { if (!document.hidden && pending) reload() }
    document.addEventListener('visibilitychange', onVisible)
    const stop = openStream({
      hub, token,
      onState: (s) => {
        if (s === 'signed-out') return signOut('You were signed out. Please sign in again.')
        setLive(s)
        // (Re)connected: changes made while it was away are picked up here.
        if (s === 'live' && syncRef.current) syncRef.current(false)
        return undefined
      },
      onEvent: (name, data) => {
        if (name === 'change') {
          client?.markStale(data?.area)
          // Tickets are busy: their changes only redraw the pages that show them.
          if (data?.area === 'events' && !['projects', 'tickets', 'home', 'production', 'assets'].includes(viewRef.current)) { refreshBadgesRef.current?.(); return }
          clearTimeout(timer)
          timer = setTimeout(() => { if (document.hidden) pending = true; else reload() }, 700)
        } else if (name === 'notify') {
          const a = { ...data, key: `${data.kind}-${data.id}-${Date.now()}` }
          setAlerts((list) => [a, ...list].slice(0, 4))
          setTimeout(() => setAlerts((list) => list.filter((x) => x.key !== a.key)), 20000)
          // A desktop notification too, if allowed (Settings → Alerts), when this tab is not in front.
          try {
            // In the app with push working, the notification comes through Google instead (no double).
            if (!pushRef.current.active && 'Notification' in window && Notification.permission === 'granted' && (document.hidden || !document.hasFocus())) {
              const n = new Notification(data.title, { body: data.body, tag: a.key })
              n.onclick = () => { window.focus(); goRef.current?.(data); n.close() }
            }
          } catch { /* not supported here */ }
        }
      },
    })
    return () => { stop(); clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible) }
  }, [hub, token, session?.user?.mustChangePassword]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!toast) return undefined
    const t = setTimeout(() => setToast(null), 4500)
    return () => clearTimeout(t)
  }, [toast])

  useEffect(() => {
    const onHash = () => setRoute(readHash())
    window.addEventListener('popstate', onHash)
    window.addEventListener('hashchange', onHash)
    return () => { window.removeEventListener('popstate', onHash); window.removeEventListener('hashchange', onHash) }
  }, [])

  const go = useCallback((view, params = {}) => {
    writeHash(view, params)
    setRoute({ view, params })
  }, [])
  // Same page, new parameters, without adding a history step for every keystroke.
  const setParams = useCallback((view, params) => {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== '' && v !== null && v !== false)).toString()
    window.history.replaceState(null, '', `#/${view}${q ? `?${q}` : ''}`)
    setRoute({ view, params })
  }, [])

  goRef.current = (a) => {
    setAlerts((list) => list.filter((x) => x.id !== a.id))
    if (a.kind === 'enquiry') go('enquiries', { tab: 'inbox', id: a.id })
    else if (a.kind === 'bug') go('bugs', { n: a.id })
    else if (a.kind === 'event' || a.kind === 'ticket') go('tickets', { id: a.id })
    else if (a.kind === 'reimbursement') go('reimbursements', { id: a.id })
  }

  if (!session) {
    return <Login theme={theme} toggleTheme={toggleTheme} notice={toast} onSignedIn={(s) => { saveSession(s); setSession(s); go('home') }} />
  }
  if (session.user?.mustChangePassword) {
    return <ChangePassword client={client} user={session.user} theme={theme} toggleTheme={toggleTheme} onSignOut={() => signOut()}
      onDone={(me) => { const n = { ...session, user: me.user, permissions: me.permissions }; saveSession(n); setSession(n); notify('Password changed. Welcome!') }} />
  }

  if (ready !== client) return <Boot slow={slow} progress={progress} />

  const user = session.user
  const b = badges || {}
  const openBugs = b.bugs ? Object.values(b.bugs).reduce((n, a) => n + a.open, 0) : 0
  const nav = [
    { group: null, items: [{ key: 'home', label: 'Home', icon: <Icon.home /> }] },
    { group: 'Work', items: [
      can('tickets.view') && { key: 'tickets', label: 'Tickets', icon: <TIcon.ticket />, count: ((b.tickets?.unread || 0) + (b.tickets?.unassigned || 0)) || null, hot: true },
      can('projects.view') && { key: 'projects', label: 'Projects', icon: <Icon.folder />, count: b.projects?.openIssues || null },
      can('clients.view') && { key: 'clients', label: 'Clients', icon: <Icon.building /> },
      can('assets.view') && { key: 'assets', label: 'Assets', icon: <AIcon.tag /> },
      can('production.view') && { key: 'production', label: 'Production', icon: <Icon.robot /> },
      can('bugs.view') && { key: 'bugs', label: 'Bug reports', icon: <Icon.bug />, count: b.bugsMine || openBugs || null, hot: !!b.bugsMine },
      (can('updates.send') || can('projects.log')) && { key: 'updates', label: 'Client updates', icon: <UIcon.send /> },
      can('enquiries.view') && { key: 'enquiries', label: 'Website enquiries', icon: <Icon.inbox />, count: b.enquiries?.unread || null, hot: true },
    ].filter(Boolean) },
    { group: 'People', items: [
      { key: 'attendance', label: 'Attendance', icon: <Icon.clock /> },
      { key: 'leave', label: 'Leave', icon: <Icon.leave />, count: b.approvals || null, hot: true },
      can('reimburse.self') && { key: 'reimbursements', label: 'Reimbursements', icon: <Icon.note />, count: b.claimsWaiting || null, hot: true },
      { key: 'calendar', label: 'Calendar', icon: <Icon.calendar /> },
      { key: 'people', label: can('users.manage') ? 'People' : 'Directory', icon: <Icon.users /> },
    ].filter(Boolean) },
    can('data.import') && { group: 'Super user', items: [{ key: 'import', label: 'Bulk import', icon: <Icon.download /> }] },
  ].filter((g) => g && g.items.length)

  const pageProps = { client, user, can, go, params: route.params, setParams: (p) => setParams(route.view, p), onError, notify, version, refreshBadges, badges }
  const pages = { home: Home, updates: ClientUpdates, tickets: Tickets, projects: Projects, assets: Assets, clients: Clients, import: Import, production: Production, bugs: Bugs, enquiries: Enquiries, attendance: Attendance, leave: Leave, reimbursements: Reimbursements, calendar: Calendar, people: People, settings: Settings }
  const allowed = { updates: can('updates.send') || can('projects.log'), tickets: can('tickets.view'), projects: can('projects.view'), assets: can('assets.view'), clients: can('clients.view'), import: can('data.import'), production: can('production.view'), bugs: can('bugs.view'), enquiries: can('enquiries.view'), reimbursements: can('reimburse.self') }
  const view = allowed[route.view] === false ? 'home' : route.view
  const Page = pages[view] || Home
  viewRef.current = view
  const items = nav.flatMap((g) => g.items)
  const tabs = tabsFor(items)
  const tabKeys = new Set(tabs.map((t) => t.key))
  const moreBadge = items.filter((n) => !tabKeys.has(n.key) && n.hot).reduce((t, n) => t + (n.count || 0), 0)
  // From the drawer: the page takes the drawer's place in the history (back then goes to the page before).
  const goFromDrawer = (key) => {
    if (window.history.state?.drawer) { window.history.replaceState(null, '', `#/${key}`); setRoute({ view: key, params: {} }); setDrawerState(false) }
    else { setDrawerState(false); go(key) }
  }
  const title = view === 'settings' ? 'Settings' : (items.find((n) => n.key === view)?.label || 'Home')

  return (
    <div className="shell">
      <TopBar title={title} live={live} user={user} onMenu={() => setDrawer(true)} />
      <aside className="side">
        <div className="brand"><Logo /><div><b>Nextup</b><span className="mono">Company hub</span></div>
          <span className={`live-dot ${live}`} title={live === 'live' ? 'Live: changes show by themselves' : 'Connecting to the hub for live updates…'} /></div>
        <nav>
          {nav.map((g) => (
            <div key={g.group || 'top'} className="nav-group">
              {g.group && <div className="nav-label mono">{g.group}</div>}
              {g.items.map((n) => (
                <button key={n.key} className={view === n.key ? 'on' : ''} onClick={() => go(n.key)}>
                  {n.icon}<span>{n.label}</span>{n.count ? <em className={n.hot ? 'hot' : ''}>{n.count}</em> : null}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="side-foot">
          <button className={`me${view === 'settings' ? ' on' : ''}`} onClick={() => go('settings')} title="Your account">
            <Avatar name={user.name} size={32} />
            <span><b>{user.name}</b><RoleBadge role={user.role} leadPowers={!!user.leadPowers} /></span>
          </button>
          <div className="side-actions">
            <button onClick={toggleTheme} aria-label="Switch light or dark" title="Light / dark">{theme === 'dark' ? <Icon.sun /> : <Icon.moon />}</button>
            <button onClick={() => { client.clear(); setVersion((v) => v + 1) }} aria-label="Refresh" title="Refresh"><Icon.refresh /></button>
            <button onClick={() => signOut()} aria-label="Sign out" title="Sign out"><Icon.out /></button>
          </div>
        </div>
      </aside>

      <main className="main">
        <Page key={view} {...pageProps} />
      </main>
      <TabBar tabs={tabs} view={view} go={go} onMore={() => setDrawer(true)} moreBadge={moreBadge} />
      <Drawer open={drawer} onClose={() => setDrawer(false)} user={user} nav={nav} view={view} go={goFromDrawer} theme={theme} toggleTheme={toggleTheme}
        live={live} onRefresh={() => { client.clear(); setVersion((v) => v + 1) }} onSignOut={() => signOut()} />

      {toast && <div className={`toast tone-${toast.tone}`} role="status">{toast.text}</div>}
      {alerts.length > 0 && (
        <div className="alerts" role="log" aria-live="polite">
          {alerts.map((a) => (
            <div key={a.key} className={`alert alert-${a.kind}`}>
              <button className="alert-open" onClick={() => goRef.current(a)}>
                {a.kind === 'bug' ? <Icon.bug /> : a.kind === 'event' || a.kind === 'ticket' ? <TIcon.ticket /> : a.kind === 'reimbursement' ? <Icon.note /> : <Icon.inbox />}
                <span><b>{a.title}</b>{a.body && <small>{a.body}</small>}</span>
              </button>
              <button className="icon-btn" aria-label="Dismiss" onClick={() => setAlerts((list) => list.filter((x) => x.key !== a.key))}><Icon.close /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

import { useEffect, useMemo, useRef, useState } from 'react'
import useSWR from 'swr'

const API_BASE = process.env.NEXT_PUBLIC_API_BASE || 'http://localhost:3000'
const MONTHS = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień']
const VIEW_MODES = [
  { id: 'closest', label: 'Najbliższe' },
  { id: 'all', label: 'Wszystkie' },
]

const defaultAudience = {
  all: true,
  loggedIn: false,
  teachers: [],
}

const defaultEventTypeColor = '#7db7ff'

const emptyLoginForm = { username: '', password: '' }
const emptyEventForm = {
  name: '',
  description: '',
  date: '',
  responsible: '',
  event_type_id: '',
  audience: { ...defaultAudience },
}
const emptyUserForm = { username: '', password: '', role: 'teacher' }
const emptyEventTypeForm = { name: '', color: defaultEventTypeColor }

async function fetchJson(url, options = {}) {
  const response = await fetch(url, {
    credentials: 'include',
    ...options,
  })

  const text = await response.text()
  let body = null

  if (text) {
    try {
      body = JSON.parse(text)
    } catch {
      body = text
    }
  }

  if (!response.ok) {
    throw new Error(body && typeof body === 'object' && body.error ? body.error : response.statusText || 'Żądanie nie powiodło się')
  }

  return body
}

const fetcher = (url) => fetchJson(url)

function pad(value) {
  return String(value).padStart(2, '0')
}

function toUtcParts(value) {
  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return null
  }

  const year = date.getUTCFullYear()
  const month = date.getUTCMonth()
  const day = date.getUTCDate()

  return {
    date,
    year,
    month,
    day,
    key: `${year}-${pad(month + 1)}-${pad(day)}`,
  }
}

function toDateInputValue(value) {
  return new Date(value).toISOString().slice(0, 10)
}

function formatUtcDate(value, options) {
  return new Intl.DateTimeFormat('pl-PL', {
    timeZone: 'UTC',
    ...options,
  }).format(new Date(value))
}

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function buildTimelineXml(events, meta = {}) {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<timeline>',
    `  <generatedAt>${escapeXml(new Date().toISOString())}</generatedAt>`,
  ]

  if (meta.viewMode) {
    lines.push(`  <viewMode>${escapeXml(meta.viewMode)}</viewMode>`)
  }

  if (meta.label) {
    lines.push(`  <label>${escapeXml(meta.label)}</label>`)
  }

  lines.push('  <events>')

  events.forEach((event) => {
    lines.push('    <event>')
    lines.push(`      <id>${escapeXml(event.id)}</id>`)
    lines.push(`      <name>${escapeXml(event.name)}</name>`)
    lines.push(`      <date>${escapeXml(event.date)}</date>`)
    lines.push(`      <description>${escapeXml(event.description || '')}</description>`)
    lines.push(`      <responsible>${escapeXml(event.responsible || '')}</responsible>`)
    lines.push(`      <addedBy>${escapeXml(event.added_by || '')}</addedBy>`)
    lines.push(`      <eventType>${escapeXml(event.event_type_name || '')}</eventType>`)
    lines.push(`      <eventTypeColor>${escapeXml(event.event_type_color || '')}</eventTypeColor>`)
    lines.push(`      <imageUrl>${escapeXml(event.image_url || '')}</imageUrl>`)
    lines.push(`      <audience all="${event.audience?.all ? 'true' : 'false'}" loggedIn="${event.audience?.loggedIn ? 'true' : 'false'}">`)
    ;(event.audience?.teachers || []).forEach((teacher) => {
      lines.push(`        <teacher>${escapeXml(teacher)}</teacher>`)
    })

    lines.push('      </audience>')
    lines.push('    </event>')
  })

  lines.push('  </events>')
  lines.push('</timeline>')

  return `${lines.join('\n')}\n`
}

function buildTimelineHtml(events, meta = {}) {
  const payload = {
    generatedAt: new Date().toISOString(),
    label: meta.label || '',
    viewMode: meta.viewMode || '',
    events: events.map((event) => ({
      id: event.id,
      name: event.name || '',
      date: event.date || '',
      description: event.description || '',
      responsible: event.responsible || '',
      addedBy: event.added_by || '',
      eventType: event.event_type_name || '',
      eventTypeColor: event.event_type_color || '',
      imageUrl: event.image_url || '',
      audience: {
        all: Boolean(event.audience?.all),
        loggedIn: Boolean(event.audience?.loggedIn),
        teachers: Array.isArray(event.audience?.teachers) ? event.audience.teachers : [],
      },
    })),
  }

  const json = JSON.stringify(payload).replace(/</g, '\\u003c')

  return `<!doctype html>
<html lang="pl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeXml(meta.label || 'Oś czasu')}</title>
  <style>
    :root {
      color-scheme: light;
      --bg: #f3f5f9;
      --surface: #ffffff;
      --surface-soft: #eef2f7;
      --text: #132033;
      --muted: #5f6f86;
      --border: rgba(19, 32, 51, 0.12);
      --shadow: 0 22px 60px rgba(14, 24, 38, 0.12);
      --accent: #5d8cff;
    }

    * { box-sizing: border-box; }

    body {
      margin: 0;
      min-height: 100vh;
      background: radial-gradient(circle at top, #ffffff 0, #eef2f8 42%, var(--bg) 100%);
      color: var(--text);
      font-family: Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }

    .timeline-page {
      max-width: 1200px;
      margin: 0 auto;
      padding: 32px 20px 48px;
    }

    .timeline-hero {
      display: flex;
      justify-content: space-between;
      gap: 16px;
      align-items: end;
      margin-bottom: 18px;
    }

    .timeline-hero h1 {
      margin: 0;
      font-size: clamp(2rem, 5vw, 3.4rem);
      letter-spacing: -0.04em;
    }

    .timeline-hero p {
      margin: 8px 0 0;
      color: var(--muted);
      max-width: 60ch;
      line-height: 1.6;
    }

    .timeline-shell {
      background: rgba(255, 255, 255, 0.72);
      backdrop-filter: blur(16px);
      border: 1px solid var(--border);
      border-radius: 28px;
      box-shadow: var(--shadow);
      overflow: hidden;
    }

    .timeline-list {
      position: relative;
      padding: 28px 14px 24px;
    }

    .timeline-list::before {
      content: '';
      position: absolute;
      top: 0;
      bottom: 0;
      left: 50%;
      width: 2px;
      transform: translateX(-50%);
      background: linear-gradient(180deg, transparent, rgba(93, 140, 255, 0.38), transparent);
    }

    .timeline-entry {
      position: relative;
      width: 50%;
      padding: 0 28px 28px;
    }

    .timeline-entry:nth-child(odd) { margin-left: 0; }
    .timeline-entry:nth-child(even) { margin-left: 50%; }

    .timeline-card {
      position: relative;
      background: color-mix(in srgb, var(--timeline-accent, var(--accent)) 8%, var(--surface));
      border: 1px solid color-mix(in srgb, var(--timeline-accent, var(--accent)) 16%, var(--border));
      border-radius: 22px;
      padding: 18px;
      box-shadow: 0 14px 34px rgba(15, 23, 42, 0.08);
      overflow: hidden;
    }

    .timeline-card::before {
      content: '';
      position: absolute;
      top: 22px;
      width: 12px;
      height: 12px;
      border-radius: 999px;
      background: var(--timeline-accent, var(--accent));
      box-shadow: 0 0 0 6px color-mix(in srgb, var(--timeline-accent, var(--accent)) 18%, transparent);
    }

    .timeline-entry:nth-child(odd) .timeline-card::before {
      right: -35px;
    }

    .timeline-entry:nth-child(even) .timeline-card::before {
      left: -35px;
    }

    .timeline-image {
      width: 100%;
      max-height: 280px;
      object-fit: cover;
      border-radius: 16px;
      margin-bottom: 14px;
    }

    .timeline-card h2,
    .timeline-card p,
    .timeline-meta span {
      overflow-wrap: anywhere;
      word-break: break-word;
    }

    .timeline-card h2 {
      line-height: 1.15;
    }

    .timeline-card p {
      line-height: 1.65;
    }

    .timeline-meta {
      display: flex;
      flex-wrap: wrap;
      gap: 10px 16px;
      margin-top: 12px;
      color: var(--muted);
      font-size: 0.94rem;
    }

    .timeline-meta strong {
      color: var(--text);
    }

    @media (max-width: 760px) {
      .timeline-hero { flex-direction: column; align-items: flex-start; }
      .timeline-list::before { left: 16px; transform: none; }
      .timeline-entry,
      .timeline-entry:nth-child(even) {
        width: 100%;
        margin-left: 0;
        padding: 0 0 20px 32px;
      }
      .timeline-entry:nth-child(odd) .timeline-card::before,
      .timeline-entry:nth-child(even) .timeline-card::before {
        left: -29px;
        right: auto;
      }
    }
  </style>
</head>
<body>
  <main class="timeline-page">
    <header class="timeline-hero">
      <div>
        <p style="margin:0;color:var(--muted);text-align:right;">Wygenerowano ${escapeXml(new Date().toISOString())}</p>
      </div>
    </header>

    <section class="timeline-shell">
      <div id="timeline-root" class="timeline-list" aria-live="polite"></div>
    </section>
  </main>

  <script id="timeline-data" type="application/json">${json}</script>
  <script>
    const payload = JSON.parse(document.getElementById('timeline-data').textContent);
    const root = document.getElementById('timeline-root');
    const formatDate = (value) => new Intl.DateTimeFormat('pl-PL', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(value));
    const escapeHtml = (value) => String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\"/g, '&quot;')
      .replace(/'/g, '&#39;');

    root.innerHTML = payload.events.map((event, index) => {
      const sideClass = index % 2 === 0 ? 'left' : 'right';
      const image = event.imageUrl ? '<img class="timeline-image" src="' + escapeHtml(event.imageUrl) + '" alt="' + escapeHtml(event.name) + '" />' : '';
      const tags = [event.responsible || '—', event.eventType || 'Bez przypisania'];

      return [
        '<article class="timeline-entry ' + sideClass + '" style="--timeline-accent:' + escapeHtml(event.eventTypeColor || '#5d8cff') + '">',
        '  <div class="timeline-card">',
        image,
        '    <h2 style="margin:0 0 6px;font-size:1.2rem;">' + escapeHtml(event.name) + '</h2>',
        '    <p style="margin:0;color:var(--muted);line-height:1.6;">' + escapeHtml(event.description || '') + '</p>',
        '    <div class="timeline-meta">',
        '      <span><strong>Data:</strong> ' + escapeHtml(formatDate(event.date)) + '</span>',
        '      <span><strong>Odpowiedzialny:</strong> ' + escapeHtml(tags[0]) + '</span>',
        '      <span><strong>Typ:</strong> ' + escapeHtml(tags[1]) + '</span>',
        '    </div>',
        '  </div>',
        '</article>',
      ].join('');
    }).join('');

    if (!payload.events.length) {
      root.innerHTML = '<div style="padding:32px;text-align:center;color:var(--muted);">Brak wydarzeń do wyświetlenia.</div>';
    }
  </script>
</body>
</html>
`
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(reader.error || new Error('Nie udało się odczytać obrazu'))
    reader.readAsDataURL(blob)
  })
}

function parseTimelineXml(text) {
  if (typeof window === 'undefined' || typeof DOMParser === 'undefined') {
    throw new Error('Import XML jest dostępny tylko w przeglądarce')
  }

  const parser = new DOMParser()
  const document = parser.parseFromString(text, 'application/xml')

  if (document.querySelector('parsererror')) {
    throw new Error('Nieprawidłowy plik XML')
  }

  const getText = (node, selector) => node.querySelector(selector)?.textContent?.trim() || ''
  const getBool = (node, attribute) => node.getAttribute(attribute) === 'true'

  const events = Array.from(document.querySelectorAll('timeline > events > event')).map((node) => {
    const audienceNode = node.querySelector('audience')

    return {
      name: getText(node, 'name'),
      date: getText(node, 'date'),
      description: getText(node, 'description'),
      responsible: getText(node, 'responsible'),
      imageUrl: getText(node, 'imageUrl'),
      eventType: getText(node, 'eventType'),
      eventTypeColor: getText(node, 'eventTypeColor'),
      audience: {
        all: audienceNode ? getBool(audienceNode, 'all') : false,
        loggedIn: audienceNode ? getBool(audienceNode, 'loggedIn') : false,
        teachers: Array.from(node.querySelectorAll('audience > teacher'))
          .map((teacher) => teacher.textContent?.trim())
          .filter(Boolean),
      },
    }
  }).filter((event) => event.name && event.date)

  return {
    meta: {
      generatedAt: getText(document, 'generatedAt'),
      viewMode: getText(document, 'viewMode'),
      label: getText(document, 'label'),
    },
    events,
  }
}

function downloadTextFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

function getEventAccent(value) {
  const text = String(value ?? '')
  let hash = 0

  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) % 360
  }

  return `hsl(${hash}, 72%, 58%)`
}

function getThemePreference() {
  if (typeof window === 'undefined') {
    return 'light'
  }

  const stored = window.localStorage.getItem('schoolcal-theme')

  if (stored === 'dark' || stored === 'light') {
    return stored
  }

  return 'light'
}

export default function Home() {
  const [theme, setTheme] = useState('light')
  const [authReady, setAuthReady] = useState(false)
  const [authLoading, setAuthLoading] = useState(false)
  const [authError, setAuthError] = useState(null)
  const [currentUser, setCurrentUser] = useState(null)
  const [loginForm, setLoginForm] = useState(emptyLoginForm)
  const [profileOpen, setProfileOpen] = useState(false)
  const [activeTab, setActiveTab] = useState('timeline')
  const [viewMode, setViewMode] = useState('closest')
  const [selectedYear, setSelectedYear] = useState(new Date().getUTCFullYear())
  const [selectedMonth, setSelectedMonth] = useState(new Date().getUTCMonth())
  const [selectedEventId, setSelectedEventId] = useState(null)
  const [eventForm, setEventForm] = useState(emptyEventForm)
  const [eventImageFile, setEventImageFile] = useState(null)
  const [eventImagePreview, setEventImagePreview] = useState(null)
  const [eventDraft, setEventDraft] = useState(null)
  const [eventError, setEventError] = useState(null)
  const [eventTypeError, setEventTypeError] = useState(null)
  const [eventSaving, setEventSaving] = useState(false)
  const [eventTypeForm, setEventTypeForm] = useState(emptyEventTypeForm)
  const [eventTypeDrafts, setEventTypeDrafts] = useState({})
  const [userForm, setUserForm] = useState(emptyUserForm)
  const [userDrafts, setUserDrafts] = useState({})
  const [userError, setUserError] = useState(null)
  const [userSaving, setUserSaving] = useState(false)
  const [isEditingEvent, setIsEditingEvent] = useState(false)
  const timelineListRef = useRef(null)
  const timelineImportInputRef = useRef(null)
  const windowDragRef = useRef(null)
  const [timelineImporting, setTimelineImporting] = useState(false)
  
  const [exportMenuOpen, setExportMenuOpen] = useState(false)
  const exportMenuRef = useRef(null)
  const [importMenuOpen, setImportMenuOpen] = useState(false)
  const importMenuRef = useRef(null)
  const [floatingWindows, setFloatingWindows] = useState({
    'add-event': { open: false, x: 180, y: 110, width: 660, height: 760 },
    types: { open: false, x: 180, y: 88, width: 760, height: 720 },
    users: { open: false, x: 220, y: 96, width: 920, height: 760 },
  })

  useEffect(() => {
    setTheme(getThemePreference())
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    window.localStorage.setItem('schoolcal-theme', theme)
  }, [theme])

  useEffect(() => {
    let cancelled = false

    async function loadSession() {
      try {
        const response = await fetchJson(`${API_BASE}/auth/me`)
        if (!cancelled) {
          setCurrentUser(response.user)
        }
      } catch {
        if (!cancelled) {
          setCurrentUser(null)
        }
      } finally {
        if (!cancelled) {
          setAuthReady(true)
        }
      }
    }

    loadSession()

    return () => {
      cancelled = true
    }
  }, [])

  const isPrincipal = currentUser?.role === 'principal'
  const isAdmin = currentUser?.role === 'admin'
  const canAddEvents = isAdmin || isPrincipal

  const { data: events, mutate: mutateEvents } = useSWR(`${API_BASE}/events`, fetcher)
  const { data: eventTypes, mutate: mutateEventTypes } = useSWR(authReady ? `${API_BASE}/event-types` : null, fetcher)
  const { data: users, mutate: mutateUsers } = useSWR(authReady && isPrincipal ? `${API_BASE}/users` : null, fetcher)
  const { data: teachers, mutate: mutateTeachers } = useSWR(canAddEvents ? `${API_BASE}/teachers` : null, fetcher)

  const normalizedEvents = useMemo(() => {
    return (events || [])
      .map((event) => {
        const parts = toUtcParts(event.date)

        if (!parts) {
          return null
        }

        return {
          ...event,
          utc: parts,
        }
      })
      .filter(Boolean)
      .sort((left, right) => new Date(left.date) - new Date(right.date))
  }, [events])

  const [typeFilter, setTypeFilter] = useState({ all: true, selectedIds: [] })
  const [responsibleFilter, setResponsibleFilter] = useState('all')

  const responsibleOptions = useMemo(() => {
    const values = new Set()

    ;(teachers || []).forEach((teacher) => {
      if (teacher?.username) {
        values.add(String(teacher.username).trim())
      }
    })

    normalizedEvents.forEach((event) => {
      const name = String(event.responsible || '').trim()
      if (name) {
        values.add(name)
      }
    })

    return Array.from(values).sort((left, right) => left.localeCompare(right, 'pl'))
  }, [normalizedEvents, teachers])

  const visibleEvents = useMemo(() => {
    const selected = new Set(typeFilter.selectedIds.map(String))
    const typeFiltered = typeFilter.all || selected.size === 0
      ? normalizedEvents
      : normalizedEvents.filter((event) => {
          const eventTypeId = event.event_type_id == null ? null : String(event.event_type_id)
          return eventTypeId ? selected.has(eventTypeId) : false
        })

    if (responsibleFilter === 'all') {
      return typeFiltered
    }

    if (responsibleFilter === 'unassigned') {
      return typeFiltered.filter((event) => !String(event.responsible || '').trim())
    }

    return typeFiltered.filter((event) => String(event.responsible || '').trim() === responsibleFilter)
  }, [normalizedEvents, responsibleFilter, typeFilter.all, typeFilter.selectedIds])

  useEffect(() => {
    if (responsibleFilter === 'all' || responsibleFilter === 'unassigned') {
      return
    }

    if (!responsibleOptions.includes(responsibleFilter)) {
      setResponsibleFilter('all')
    }
  }, [responsibleFilter, responsibleOptions])

  useEffect(() => {
    if (selectedEventId && !visibleEvents.some((event) => String(event.id) === String(selectedEventId))) {
      setSelectedEventId(null)
    }
  }, [selectedEventId, visibleEvents])

  useEffect(() => {
    if (!eventTypes || eventTypes.length === 0) {
      return
    }

    setEventTypeDrafts((current) => {
      let changed = false
      const next = { ...current }

      eventTypes.forEach((eventType) => {
        if (!next[eventType.id]) {
          next[eventType.id] = { name: eventType.name, color: eventType.color }
          changed = true
        }
      })

      return changed ? next : current
    })
  }, [eventTypes])

  const closestEvent = useMemo(() => {
    if (visibleEvents.length === 0) {
      return null
    }

    const now = Date.now()

    return visibleEvents.reduce((winner, event) => {
      if (!winner) {
        return event
      }

      const winnerDistance = Math.abs(new Date(winner.date).getTime() - now)
      const eventDistance = Math.abs(new Date(event.date).getTime() - now)

      return eventDistance < winnerDistance ? event : winner
    }, null)
  }, [visibleEvents])

  const closestEventIndex = useMemo(() => {
    if (!closestEvent) {
      return -1
    }

    return visibleEvents.findIndex((event) => String(event.id) === String(closestEvent.id))
  }, [closestEvent, visibleEvents])

  const monthEvents = useMemo(() => {
    return visibleEvents.filter((event) => event.utc.year === selectedYear && event.utc.month === selectedMonth)
  }, [selectedMonth, selectedYear, visibleEvents])

  const availableYears = useMemo(() => {
    const years = new Set(visibleEvents.map((event) => event.utc.year))
    years.add(new Date().getUTCFullYear())
    return Array.from(years).sort((left, right) => right - left)
  }, [visibleEvents])

  const timelineEvents = useMemo(() => {
    if (viewMode === 'month') {
      return monthEvents
    }

    if (viewMode === 'closest' && closestEventIndex >= 0) {
      const start = Math.max(0, closestEventIndex - 4)
      const end = Math.min(visibleEvents.length, closestEventIndex + 8)
      return visibleEvents.slice(start, end)
    }

    return visibleEvents
  }, [closestEventIndex, monthEvents, visibleEvents, viewMode])

  function handleExportTimelineXml() {
    const xml = buildTimelineXml(timelineEvents, {
      viewMode,
      label: viewMode === 'all' ? 'Wszystkie wydarzenia' : viewMode === 'closest' ? 'Najbliższe wydarzenia' : monthLabel,
    })

    const safeLabel = viewMode === 'all' ? 'wszystkie' : viewMode === 'closest' ? 'najblizsze' : monthLabel.toLowerCase().replace(/\s+/g, '-')
    downloadTextFile(`timeline-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.xml`, xml, 'application/xml')
  }

  async function handleExportTimelineHtml(includeImages = false) {
    let exportEvents = timelineEvents

    if (includeImages) {
      exportEvents = await Promise.all(timelineEvents.map(async (event) => {
        if (!event.image_url) {
          return event
        }

        try {
          const response = await fetch(resolveImageUrl(event.image_url), { credentials: 'include' })
          if (!response.ok) {
            return event
          }

          const dataUrl = await blobToDataUrl(await response.blob())
          return { ...event, image_url: dataUrl }
        } catch {
          return event
        }
      }))
    }

    const html = buildTimelineHtml(exportEvents, {
      viewMode,
      label: viewMode === 'all' ? 'Wszystkie wydarzenia' : viewMode === 'closest' ? 'Najbliższe wydarzenia' : monthLabel,
    })

    const safeLabel = viewMode === 'all' ? 'wszystkie' : viewMode === 'closest' ? 'najblizsze' : monthLabel.toLowerCase().replace(/\s+/g, '-')
    downloadTextFile(`timeline-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.html`, html, 'text/html')
  }

  useEffect(() => {
    function handleDocClick(e) {
      if (!exportMenuRef.current) return
      if (!exportMenuRef.current.contains(e.target)) {
        setExportMenuOpen(false)
      }
    }

    if (exportMenuOpen) {
      document.addEventListener('pointerdown', handleDocClick)
    }

    return () => document.removeEventListener('pointerdown', handleDocClick)
  }, [exportMenuOpen])

  useEffect(() => {
    function handleDocClick(e) {
      if (!importMenuRef.current) return
      if (!importMenuRef.current.contains(e.target)) {
        setImportMenuOpen(false)
      }
    }

    if (importMenuOpen) {
      document.addEventListener('pointerdown', handleDocClick)
    }

    return () => document.removeEventListener('pointerdown', handleDocClick)
  }, [importMenuOpen])

  function openImportFromMenu() {
    setImportMenuOpen(false)
    setExportMenuOpen(false)
    openTimelineImportPicker()
  }

  async function exportHtmlFromMenu() {
    setExportMenuOpen(false)
    await handleExportTimelineHtml(false)
  }

  async function exportHtmlWithImagesFromMenu() {
    setExportMenuOpen(false)
    await handleExportTimelineHtml(true)
  }

  function exportXmlFromMenu() {
    setExportMenuOpen(false)
    handleExportTimelineXml()
  }

  function openTimelineImportPicker() {
    if (!canAddEvents) {
      alert('Import wydarzeń jest dostępny tylko dla administratora lub dyrektora.')
      return
    }

    timelineImportInputRef.current?.click()
  }

  async function handleImportTimelineFile(event) {
    const file = event.target.files?.[0]
    event.target.value = ''

    if (!file) {
      return
    }

    if (!canAddEvents) {
      alert('Import wydarzeń jest dostępny tylko dla administratora lub dyrektora.')
      return
    }

    setTimelineImporting(true)

    try {
      const { events: importedEvents } = parseTimelineXml(await file.text())

      if (importedEvents.length === 0) {
        throw new Error('Plik nie zawiera wydarzeń do importu')
      }

      const knownTypes = new Map((eventTypes || []).map((eventType) => [String(eventType.name || '').trim().toLowerCase(), eventType]))
      const resolvedTypes = new Map()

      for (const importedEvent of importedEvents) {
        const typeName = String(importedEvent.eventType || '').trim()
        if (!typeName) {
          continue
        }

        const typeKey = typeName.toLowerCase()
        if (resolvedTypes.has(typeKey)) {
          continue
        }

        const existingType = knownTypes.get(typeKey)
        if (existingType) {
          resolvedTypes.set(typeKey, existingType)
          continue
        }

        const createdType = await fetchJson(`${API_BASE}/event-types`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: typeName,
            color: importedEvent.eventTypeColor || defaultEventTypeColor,
          }),
        })

        knownTypes.set(typeKey, createdType)
        resolvedTypes.set(typeKey, createdType)
      }

      let importedCount = 0

      for (const importedEvent of importedEvents) {
        const typeName = String(importedEvent.eventType || '').trim().toLowerCase()
        const resolvedType = typeName ? resolvedTypes.get(typeName) || knownTypes.get(typeName) : null

        await fetchJson(`${API_BASE}/events`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: importedEvent.name,
            description: importedEvent.description,
            date: importedEvent.date,
            responsible: importedEvent.responsible,
            image_url: importedEvent.imageUrl,
            audience: importedEvent.audience,
            event_type_id: resolvedType ? resolvedType.id : null,
          }),
        })

        importedCount += 1
      }

      await mutateEvents()
      await mutateEventTypes()
      alert(`Zaimportowano ${importedCount} wydarzeń.`)
    } catch (importError) {
      alert('Nie udało się zaimportować wydarzeń: ' + (importError.message || importError))
    } finally {
      setTimelineImporting(false)
    }
  }

  useEffect(() => {
    if (!timelineListRef.current) return

    // Scroll to top in 'all' view, scroll to closest event in 'closest' view
    if (viewMode === 'all') {
      timelineListRef.current.scrollTop = 0
    } else if (viewMode === 'closest' && closestEventIndex >= 0) {
      // Find the closest event element and scroll it into view
      const timelineEntries = timelineListRef.current.querySelectorAll('.timeline-entry')
      if (timelineEntries[closestEventIndex]) {
        timelineEntries[closestEventIndex].scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
    }
  }, [viewMode, closestEventIndex])

  const selectedEvent = useMemo(() => {
    return visibleEvents.find((event) => String(event.id) === String(selectedEventId)) || null
  }, [selectedEventId, visibleEvents])

  const defaultTimelineEvent = useMemo(() => {
    if (selectedEvent) {
      return selectedEvent
    }

    if (viewMode === 'closest') {
      return closestEvent || timelineEvents[0] || null
    }

    return timelineEvents[0] || null
  }, [closestEvent, selectedEvent, timelineEvents, viewMode])

  const monthLabel = `${MONTHS[selectedMonth]} ${selectedYear}`

  useEffect(() => {
    if (viewMode === 'closest' && closestEvent) {
      setSelectedYear(closestEvent.utc.year)
      setSelectedMonth(closestEvent.utc.month)
    }
  }, [closestEvent, viewMode])

  useEffect(() => {
    if (!isEditingEvent) {
      setEventDraft(null)
    }
  }, [isEditingEvent])

  useEffect(() => {
    if (!currentUser) {
      setActiveTab('timeline')
      setFloatingWindows((current) => ({
        'add-event': { ...current['add-event'], open: false },
        types: { ...current.types, open: false },
        users: { ...current.users, open: false },
      }))
      return
    }

    if (activeTab === 'add-event' && !canAddEvents) {
      setActiveTab('timeline')
      setFloatingWindows((current) => ({
        ...current,
        'add-event': { ...current['add-event'], open: false },
      }))
    }

    if (activeTab === 'users' && !isPrincipal) {
      setActiveTab('timeline')
      setFloatingWindows((current) => ({
        ...current,
        users: { ...current.users, open: false },
      }))
    }
    if (activeTab === 'types' && !canAddEvents) {
      setActiveTab('timeline')
      setFloatingWindows((current) => ({
        ...current,
        types: { ...current.types, open: false },
      }))
    }
  }, [activeTab, canAddEvents, currentUser, isPrincipal])

  useEffect(() => {
    function handlePointerMove(event) {
      const drag = windowDragRef.current
      if (!drag) {
        return
      }

      const deltaX = event.clientX - drag.startX
      const deltaY = event.clientY - drag.startY

      setFloatingWindows((current) => {
        const currentWindow = current[drag.windowId]
        if (!currentWindow) {
          return current
        }

        const maxX = Math.max(24, window.innerWidth - 240)
        const maxY = Math.max(24, window.innerHeight - 180)

        return {
          ...current,
          [drag.windowId]: {
            ...currentWindow,
            x: Math.min(maxX, Math.max(16, drag.startXPos.x + deltaX)),
            y: Math.min(maxY, Math.max(16, drag.startXPos.y + deltaY)),
          },
        }
      })
    }

    function handlePointerUp() {
      windowDragRef.current = null
    }

    window.addEventListener('pointermove', handlePointerMove)
    window.addEventListener('pointerup', handlePointerUp)
    window.addEventListener('pointercancel', handlePointerUp)

    return () => {
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerup', handlePointerUp)
      window.removeEventListener('pointercancel', handlePointerUp)
    }
  }, [])

  async function handleLogin(event) {
    event.preventDefault()
    setAuthLoading(true)
    setAuthError(null)

    try {
      const response = await fetchJson(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(loginForm),
      })

      setCurrentUser(response.user)
      setLoginForm(emptyLoginForm)
      setProfileOpen(false)
      setActiveTab('timeline')
      setFloatingWindows((current) => ({
        'add-event': { ...current['add-event'], open: false },
        types: { ...current.types, open: false },
        users: { ...current.users, open: false },
      }))
    } catch (loginError) {
      setAuthError(loginError.message)
    } finally {
      setAuthLoading(false)
    }
  }

  async function handleLogout() {
    try {
      await fetchJson(`${API_BASE}/auth/logout`, { method: 'POST' })
    } catch {
      // ignore logout errors and clear local state anyway
    }

    setCurrentUser(null)
    setActiveTab('timeline')
    setSelectedEventId(null)
    setEventDraft(null)
    setProfileOpen(false)
    setFloatingWindows((current) => ({
      'add-event': { ...current['add-event'], open: false },
      types: { ...current.types, open: false },
      users: { ...current.users, open: false },
    }))
  }

  function openWindow(windowId) {
    setActiveTab(windowId)
    setFloatingWindows((current) => ({
      'add-event': { ...current['add-event'], open: windowId === 'add-event' },
      types: { ...current.types, open: windowId === 'types' },
      users: { ...current.users, open: windowId === 'users' },
    }))
  }

  function closeWindow(windowId) {
    setFloatingWindows((current) => ({
      ...current,
      [windowId]: { ...current[windowId], open: false },
    }))
    setActiveTab('timeline')
  }

  function showTimeline() {
    setActiveTab('timeline')
    setFloatingWindows((current) => ({
      'add-event': { ...current['add-event'], open: false },
      types: { ...current.types, open: false },
      users: { ...current.users, open: false },
    }))
  }

  function startWindowDrag(windowId, event) {
    event.preventDefault()

    const currentWindow = floatingWindows[windowId]
    if (!currentWindow) {
      return
    }

    windowDragRef.current = {
      windowId,
      startX: event.clientX,
      startY: event.clientY,
      startXPos: { x: currentWindow.x, y: currentWindow.y },
    }
  }

  function handleEditEvent() {
    if (!selectedEvent) return
    setEventDraft({
      id: selectedEvent.id,
      name: selectedEvent.name || '',
      description: selectedEvent.description || '',
      date: toDateInputValue(selectedEvent.date),
      added_by: selectedEvent.added_by || '',
      responsible: selectedEvent.responsible || '',
      event_type_id: selectedEvent.event_type_id || '',
      audience: normalizeAudience(selectedEvent.audience),
    })
    setIsEditingEvent(true)
  }

  async function handlePurgeEvents() {
    if (!confirm('Usunąć wszystkie wydarzenia? Tego nie da się cofnąć.')) return
    try {
      await fetchJson(`${API_BASE}/events/purge`, { method: 'POST' })
      await mutateEvents()
    } catch (err) {
      alert('Nie udało się usunąć wydarzeń: ' + (err.message || err))
    }
  }

  async function handleAddEvent(event) {
    event.preventDefault()
    setEventSaving(true)
    setEventError(null)

    try {
      let image_url = ''
      if (eventImageFile) {
        try {
          image_url = await uploadFile(eventImageFile)
        } catch (err) {
          console.error('upload failed', err)
        }
      }
      await fetchJson(`${API_BASE}/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: eventForm.name,
          description: eventForm.description,
          date: eventForm.date,
          responsible: eventForm.responsible,
          image_url,
          audience: eventForm.audience,
          event_type_id: eventForm.event_type_id || null,
        }),
      })

      setEventForm({ ...emptyEventForm, audience: { ...defaultAudience } })
      setEventImageFile(null)
      setEventImagePreview(null)
      await mutateEvents()
      setActiveTab('timeline')
    } catch (submitError) {
      setEventError(submitError.message)
    } finally {
      setEventSaving(false)
    }
  }

  async function handleSaveEvent(event) {
    event.preventDefault()

    if (!eventDraft) {
      return
    }

    setEventSaving(true)
    setEventError(null)

    try {
      let image_url = undefined
      if (eventDraft.imageFile) {
        try {
          image_url = await uploadFile(eventDraft.imageFile)
        } catch (err) {
          console.error('upload failed', err)
        }
      }

      await fetchJson(`${API_BASE}/events/${eventDraft.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: eventDraft.name,
          description: eventDraft.description,
          date: eventDraft.date,
          responsible: eventDraft.responsible,
          audience: eventDraft.audience,
          event_type_id: eventDraft.event_type_id || null,
          ...(image_url !== undefined ? { image_url } : {}),
        }),
      })

      await mutateEvents()
      setIsEditingEvent(false)
    } catch (saveError) {
      setEventError(saveError.message)
    } finally {
      setEventSaving(false)
    }
  }

  async function handleDeleteEvent() {
    if (!eventDraft) {
      return
    }

    setEventSaving(true)
    setEventError(null)

    try {
      await fetchJson(`${API_BASE}/events/${eventDraft.id}`, { method: 'DELETE' })
      setSelectedEventId(null)
      setEventDraft(null)
      setIsEditingEvent(false)
      await mutateEvents()
    } catch (deleteError) {
      setEventError(deleteError.message)
    } finally {
      setEventSaving(false)
    }
  }

  function handleEditEvent() {
    if (!selectedEvent) return
    setEventDraft({
      id: selectedEvent.id,
      name: selectedEvent.name || '',
      description: selectedEvent.description || '',
      date: toDateInputValue(selectedEvent.date),
      added_by: selectedEvent.added_by || '',
      responsible: selectedEvent.responsible || '',
      event_type_id: selectedEvent.event_type_id || '',
      audience: normalizeAudience(selectedEvent.audience),
    })
    setIsEditingEvent(true)
  }

  async function handleCreateUser(event) {
    event.preventDefault()
    setUserSaving(true)
    setUserError(null)

    try {
      const createdUser = await fetchJson(`${API_BASE}/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(userForm),
      })

      setUserForm(emptyUserForm)
      await mutateUsers()
      if (createdUser?.role === 'teacher') {
        await mutateTeachers()
      }
    } catch (createError) {
      setUserError(createError.message)
    } finally {
      setUserSaving(false)
    }
  }

  async function handleSaveUser(user) {
    const draft = userDrafts[user.id] || {}
    const payload = {}

    if (draft.role && draft.role !== user.role) {
      payload.role = draft.role
    }

    if (draft.password) {
      payload.password = draft.password
    }

    if (Object.keys(payload).length === 0) {
      return
    }

    setUserSaving(true)
    setUserError(null)

    try {
      const updatedUser = await fetchJson(`${API_BASE}/users/${user.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      setUserDrafts((current) => ({
        ...current,
        [user.id]: { role: updatedUser.role, password: '' },
      }))
      await mutateUsers()
      if (user.role !== updatedUser.role && (user.role === 'teacher' || updatedUser.role === 'teacher')) {
        await mutateTeachers()
      }
    } catch (saveError) {
      setUserError(saveError.message)
    } finally {
      setUserSaving(false)
    }
  }

  async function handleDeleteUser(userId) {
    setUserSaving(true)
    setUserError(null)

    try {
      await fetchJson(`${API_BASE}/users/${userId}`, { method: 'DELETE' })
      const deletedUser = (users || []).find((candidate) => String(candidate.id) === String(userId))
      setUserDrafts((current) => {
        const next = { ...current }
        delete next[userId]
        return next
      })
      await mutateUsers()
      if (deletedUser?.role === 'teacher') {
        await mutateTeachers()
      }
    } catch (deleteError) {
      setUserError(deleteError.message)
    } finally {
      setUserSaving(false)
    }
  }

  function selectMonth(month) {
    setSelectedMonth(month)
    setSelectedEventId(null)
    setViewMode('month')
    setActiveTab('timeline')
  }

  function selectEvent(event) {
    setSelectedYear(event.utc.year)
    setSelectedMonth(event.utc.month)
    setSelectedEventId(event.id)
    setActiveTab('timeline')
    setIsEditingEvent(false)
  }

  function selectViewMode(mode) {
    setViewMode(mode)

    if (mode === 'closest' && closestEvent) {
      setSelectedYear(closestEvent.utc.year)
      setSelectedMonth(closestEvent.utc.month)
      setSelectedEventId(closestEvent.id)
    }

    if (mode === 'all') {
      setSelectedEventId(null)
    }
  }

  function toggleTheme() {
    setTheme((currentTheme) => (currentTheme === 'dark' ? 'light' : 'dark'))
  }

  function openProfile() {
    setProfileOpen((current) => !current)
  }

  function getAvatarLabel(name) {
    return String(name || '?').trim().slice(0, 2).toUpperCase()
  }

  function renderAvatar(src, label, size = 'small') {
    if (src) {
      return <img className={`avatar avatar-${size}`} src={resolveImageUrl(src)} alt={label || 'awatar'} />
    }

    return <span className={`avatar avatar-${size} avatar-fallback`}>{getAvatarLabel(label)}</span>
  }

  function updateAudience(setter, currentAudience, key, value) {
    const nextAudience = {
      ...currentAudience,
      [key]: value,
    }

    if (key === 'all' && value) {
      nextAudience.loggedIn = false
      nextAudience.teachers = []
    }

    if ((key === 'loggedIn' || key === 'teachers') && (key !== 'all' && value)) {
      nextAudience.all = false
    }

    if (key === 'teachers' && Array.isArray(value)) {
      const teacherNames = (teachers || []).map((teacher) => teacher.username)
      if (teacherNames.length > 0 && teacherNames.every((teacherName) => value.includes(teacherName))) {
        nextAudience.loggedIn = true
      }
    }

    setter(nextAudience)
  }

  function getEventTypeAccent(event) {
    return event.event_type_color || event.event_type?.color || getEventAccent(event.id)
  }

  function getRoleLabel(role) {
    if (role === 'principal') return 'dyrektor'
    if (role === 'admin') return 'administrator'
    if (role === 'teacher') return 'nauczyciel'

    return role || 'nieznana rola'
  }

  function toggleTypeFilter(typeId) {
    const nextTypeId = String(typeId)
    const availableTypeIds = (eventTypes || []).map((eventType) => String(eventType.id))

    setTypeFilter((current) => {
      const selectedIds = (current.selectedIds || []).map(String)
      
      // If "all" is selected or no types are selected, clicking a type shows only that type
      if (current.all || selectedIds.length === 0) {
        return {
          all: false,
          selectedIds: [nextTypeId],
        }
      }

      // If the type is already selected, unselect it
      if (selectedIds.includes(nextTypeId)) {
        const nextSelectedIds = selectedIds.filter((candidate) => candidate !== nextTypeId)
        // If no types remain selected, select all
        return nextSelectedIds.length === 0
          ? { all: true, selectedIds: [] }
          : { all: false, selectedIds: nextSelectedIds }
      }

      // If the type is not selected, add it to the filter
      const nextSelectedIds = [...selectedIds, nextTypeId]
      return { all: false, selectedIds: nextSelectedIds }
    })
  }

  function resetTypeFilter() {
    setTypeFilter({ all: true, selectedIds: [] })
  }

  async function handleCreateEventType(event) {
    event.preventDefault()

    try {
      const created = await fetchJson(`${API_BASE}/event-types`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(eventTypeForm),
      })

      setEventTypeForm(emptyEventTypeForm)
      setEventTypeDrafts((current) => ({
        ...current,
        [created.id]: { name: created.name, color: created.color },
      }))
      setEventTypeError(null)
      await mutateEventTypes()
    } catch (createError) {
      setEventTypeError(createError.message)
    }
  }

  async function handleSaveEventType(eventType) {
    const draft = eventTypeDrafts[eventType.id] || { name: eventType.name, color: eventType.color }
    const payload = {}

    if (draft.name && draft.name !== eventType.name) {
      payload.name = draft.name
    }

    if (draft.color && draft.color !== eventType.color) {
      payload.color = draft.color
    }

    if (Object.keys(payload).length === 0) {
      return
    }

    try {
      const updated = await fetchJson(`${API_BASE}/event-types/${eventType.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      setEventTypeDrafts((current) => ({
        ...current,
        [updated.id]: { name: updated.name, color: updated.color },
      }))
      setEventTypeError(null)
      await mutateEventTypes()
    } catch (saveError) {
      setEventTypeError(saveError.message)
    }
  }

  async function handleDeleteEventType(eventTypeId) {
    if (!confirm('Usunąć ten typ wydarzenia? Powiązane wydarzenia staną się nieprzypisane.')) {
      return
    }

    try {
      await fetchJson(`${API_BASE}/event-types/${eventTypeId}`, { method: 'DELETE' })
      setEventTypeDrafts((current) => {
        const next = { ...current }
        delete next[eventTypeId]
        return next
      })
      setTypeFilter((current) => ({
        all: current.all || (current.selectedIds || []).filter((value) => String(value) !== String(eventTypeId)).length === 0,
        selectedIds: (current.selectedIds || []).filter((value) => String(value) !== String(eventTypeId)),
      }))
      setEventTypeError(null)
      await mutateEventTypes()
      await mutateEvents()
    } catch (deleteError) {
      setEventTypeError(deleteError.message)
    }
  }

  function renderEventFields(formValue, setFormValue, options = {}) {
    const audience = normalizeAudience(formValue.audience)

    return (
      <>
        <label>
          Grafika nagłówka
          <input
            type="file"
            accept="image/*"
            onChange={(event) => {
              const file = event.target.files && event.target.files[0]
              if (options.mode === 'create') {
                handleSelectAddImage(event)
              } else {
                setFormValue({
                  ...formValue,
                  imageFile: file || null,
                  imagePreview: file ? URL.createObjectURL(file) : null,
                })
              }
            }}
          />
        </label>
        {options.mode === 'create' && eventImagePreview ? <img className="detail-image" src={eventImagePreview} alt="Podgląd" /> : null}
        {options.mode === 'edit' && formValue.imagePreview ? <img className="detail-image" src={formValue.imagePreview} alt="Podgląd" /> : null}
        {!formValue.imagePreview && formValue.image_url ? <img className="detail-image" src={resolveImageUrl(formValue.image_url)} alt="Grafika wydarzenia" /> : null}
        <label>
          Nazwa
          <input value={formValue.name} onChange={(event) => setFormValue({ ...formValue, name: event.target.value })} required />
        </label>
        <label>
          Data
          <input type="date" value={formValue.date} onChange={(event) => setFormValue({ ...formValue, date: event.target.value })} required />
        </label>
        <label>
          Opis
          <textarea rows="4" value={formValue.description} onChange={(event) => setFormValue({ ...formValue, description: event.target.value })} />
        </label>
        <label>
          Odpowiedzialny
          <select value={formValue.responsible || ''} onChange={(event) => setFormValue({ ...formValue, responsible: event.target.value })}>
            <option value="">-</option>
            {(teachers || []).map((teacher) => (
              <option key={teacher.id} value={teacher.username}>{teacher.username}</option>
            ))}
          </select>
        </label>
        <label>
          Typ wydarzenia
          <select value={formValue.event_type_id || ''} onChange={(event) => setFormValue({ ...formValue, event_type_id: event.target.value })}>
            <option value="">Bez przypisania</option>
            {(eventTypes || []).map((eventType) => (
              <option key={eventType.id} value={eventType.id}>{eventType.name}</option>
            ))}
          </select>
        </label>
        <fieldset className="audience-fieldset">
          <legend>Kto może oglądać</legend>
          <label className="check-row">
            <input
              type="checkbox"
              checked={audience.all}
              onChange={(event) => updateAudience((nextAudience) => setFormValue({ ...formValue, audience: nextAudience }), audience, 'all', event.target.checked)}
            />
            Wszyscy
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={audience.loggedIn}
              onChange={(event) => {
                const checked = event.target.checked
                const nextTeachers = checked ? (teachers || []).map((teacher) => teacher.username) : audience.teachers
                updateAudience(
                  (nextAudience) => setFormValue({ ...formValue, audience: nextAudience }),
                  {
                    ...audience,
                    teachers: nextTeachers,
                  },
                  'loggedIn',
                  checked,
                )
              }}
            />
            Zalogowani
          </label>
          <div className="teachers-list">
            {(teachers || []).map((teacher) => (
              <label key={teacher.id} className="check-row">
                <input
                  type="checkbox"
                  checked={audience.teachers.includes(teacher.username)}
                  onChange={(event) => {
                    const nextTeachers = event.target.checked
                      ? [...audience.teachers, teacher.username]
                      : audience.teachers.filter((t) => t !== teacher.username)
                    updateAudience(
                      (nextAudience) => setFormValue({ ...formValue, audience: nextAudience }),
                      {
                        ...audience,
                        loggedIn: event.target.checked ? audience.loggedIn : false,
                        teachers: nextTeachers,
                      },
                      'teachers',
                      nextTeachers,
                    )
                  }}
                />
                {teacher.username}
              </label>
            ))}
          </div>
        </fieldset>
      </>
    )
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-brand">
          <h1>Kalendarz szkolny</h1>
          <p className="eyebrow">{currentUser ? `${currentUser.username} · ${getRoleLabel(currentUser.role)}` : 'Przeglądanie jako gość'}</p>
        </div>

        <nav className="topbar-nav" aria-label="Sekcje">
          <button type="button" className={`topbar-tab ${activeTab === 'timeline' ? 'active' : ''}`} onClick={showTimeline}>
            Oś czasu
          </button>
          {canAddEvents ? (
            <button type="button" className={`topbar-tab ${activeTab === 'add-event' ? 'active' : ''}`} onClick={() => openWindow('add-event')}>
              Dodaj wydarzenie
            </button>
          ) : null}
          {canAddEvents ? (
            <button type="button" className={`topbar-tab ${activeTab === 'types' ? 'active' : ''}`} onClick={() => openWindow('types')}>
              Typy
            </button>
          ) : null}
          {isPrincipal ? (
            <button type="button" className={`topbar-tab ${activeTab === 'users' ? 'active' : ''}`} onClick={() => openWindow('users')}>
              Użytkownicy
            </button>
          ) : null}
        </nav>

        <div className="topbar-actions">
          <button className="theme-toggle" type="button" onClick={toggleTheme} aria-label="Przełącz motyw">
            <span>{theme === 'dark' ? 'Ciemny' : 'Jasny'}</span>
            <span className="theme-toggle-dot" aria-hidden="true" />
          </button>
          <button className="profile-button" type="button" onClick={openProfile} aria-label="Otwórz profil">
            {currentUser ? renderAvatar(currentUser.profile_image_url, currentUser.username, 'small') : <span className="avatar avatar-small avatar-fallback">+</span>}
          </button>
        </div>
      </header>

      {profileOpen && (
        <section className="profile-popover panel">
          {currentUser ? (
            <>
              <div className="profile-head">
                {renderAvatar(currentUser.profile_image_url, currentUser.username, 'large')}
                <div>
                  <h3>{currentUser.username}</h3>
                  <p>{getRoleLabel(currentUser.role)}</p>
                </div>
              </div>
              <div className="profile-meta">
                <span>Utworzono</span>
                <strong>{formatUtcDate(currentUser.created_at, { month: 'short', day: 'numeric', year: 'numeric' })}</strong>
              </div>
              <button className="ghost-action" type="button" onClick={handleLogout}>
                Wyloguj
              </button>
            </>
          ) : (
            <form className="auth-form" onSubmit={handleLogin}>
              <div className="panel-head">
                <span>Zaloguj się</span>
              </div>
              <label>
                Nazwa użytkownika
                <input value={loginForm.username} onChange={(event) => setLoginForm({ ...loginForm, username: event.target.value })} />
              </label>
              <label>
                Hasło
                <input type="password" value={loginForm.password} onChange={(event) => setLoginForm({ ...loginForm, password: event.target.value })} />
              </label>
              <button type="submit" className="primary-action" disabled={authLoading}>
                {authLoading ? 'Logowanie...' : 'Zaloguj się'}
              </button>
              {authError && <p className="error-text">{authError}</p>}
            </form>
          )}
        </section>
      )}

      <main className="dashboard">
        <aside className="panel month-rail">
          <div className="panel-head month-rail-head">
            <span>{viewMode === 'month' ? `${monthEvents.length} w miesiącu` : `${timelineEvents.length} na widoku`}</span>
            <label className="year-select-wrap">
              <span className="sr-only">Wybierz rok</span>
              <select value={selectedYear} onChange={(event) => setSelectedYear(Number(event.target.value))}>
                {availableYears.map((year) => (
                  <option key={year} value={year}>
                    {year}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="month-list">
            {MONTHS.map((month, index) => {
              const count = visibleEvents.filter((event) => event.utc.year === selectedYear && event.utc.month === index).length
              const isActive = index === selectedMonth

              return (
                <button key={month} type="button" className={`month-item ${isActive ? 'active' : ''}`} onClick={() => selectMonth(index)}>
                  <span>{month}</span>
                  <strong>{count}</strong>
                </button>
              )
            })}
          </div>
        </aside>

        <section className="panel timeline-panel">
          <div className="panel-head timeline-head">
            <div>
              <h2>{viewMode === 'all' ? 'Wszystkie wydarzenia' : viewMode === 'closest' ? 'Najbliższe wydarzenia' : monthLabel}</h2>
            </div>
            <div className="split-actions timeline-view-actions">
              {VIEW_MODES.map((mode) => (
                <button key={mode.id} type="button" className={`tab ${viewMode === mode.id ? 'active' : ''}`} onClick={() => selectViewMode(mode.id)}>
                  {mode.label}
                </button>
              ))}
            </div>
          </div>
          <div className="timeline-export-bar">
            <div className="export-dropdown" ref={exportMenuRef}>
              <button type="button" className="secondary-action compact-action export-toggle" onClick={() => setExportMenuOpen((v) => !v)} aria-expanded={exportMenuOpen} aria-haspopup="menu">
                Eksportuj ▾
              </button>

              {exportMenuOpen ? (
                <div className="export-menu" role="menu">
                  <button type="button" className="export-menu-item" role="menuitem" onClick={exportXmlFromMenu}>
                    Eksportuj XML
                  </button>
                  <button type="button" className="export-menu-item" role="menuitem" onClick={exportHtmlFromMenu}>
                    Eksportuj HTML
                  </button>
                  <button type="button" className="export-menu-item" role="menuitem" onClick={exportHtmlWithImagesFromMenu}>
                    Eksportuj HTML (z obrazami)
                  </button>
                </div>
              ) : null}
            </div>

            <div className="export-dropdown" ref={importMenuRef}>
              <button type="button" className="secondary-action compact-action export-toggle" onClick={() => setImportMenuOpen((v) => !v)} aria-expanded={importMenuOpen} aria-haspopup="menu">
                Importuj ▾
              </button>

              {importMenuOpen ? (
                <div className="export-menu" role="menu">
                  {canAddEvents ? (
                    <button type="button" className="export-menu-item" role="menuitem" onClick={openImportFromMenu} disabled={timelineImporting}>
                      {timelineImporting ? 'Importowanie...' : 'Importuj XML'}
                    </button>
                  ) : (
                    <div className="export-menu-item" role="menuitem" aria-disabled>
                      Import dostępny tylko dla admina
                    </div>
                  )}
                </div>
              ) : null}
            </div>

            <input
              ref={timelineImportInputRef}
              type="file"
              accept=".xml,application/xml,text/xml"
              hidden
              onChange={handleImportTimelineFile}
            />
          </div>

          {(eventTypes || []).length > 0 ? (
            <div className="type-filter-bar">
              <button type="button" className={`type-chip ${typeFilter.all ? 'active' : ''}`} onClick={resetTypeFilter}>
                Wszystkie typy
              </button>
              {(eventTypes || []).map((eventType) => {
                const isActive = typeFilter.all || (typeFilter.selectedIds || []).map(String).includes(String(eventType.id))
                return (
                  <button
                    key={eventType.id}
                    type="button"
                    className={`type-chip ${isActive ? 'active' : ''}`}
                    onClick={() => toggleTypeFilter(eventType.id)}
                    style={{ '--type-color': eventType.color }}
                  >
                    <span className="type-swatch" aria-hidden="true" />
                    {eventType.name}
                  </button>
                )
              })}
            </div>
          ) : null}

          <div className="timeline-filter-grid">
            <label className="timeline-filter-control">
              Odpowiedzialny
              <select value={responsibleFilter} onChange={(event) => setResponsibleFilter(event.target.value)}>
                <option value="all">Wszyscy odpowiedzialni</option>
                <option value="unassigned">Nieprzypisane</option>
                {responsibleOptions.map((username) => (
                  <option key={username} value={username}>{username}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="timeline-list" ref={timelineListRef}>
            <div className="timeline-track">
              {timelineEvents.length > 0 ? (
                timelineEvents.map((event, idx) => {
                  const isPast = viewMode === 'closest' && new Date(event.date).getTime() < Date.now()
                  const isSelected = String(selectedEventId || defaultTimelineEvent?.id) === String(event.id)
                  const timelineAccent = getEventTypeAccent(event)
                  const timelineTint = event.event_type_color || 'transparent'
                  const side = idx % 2 === 0 ? 'left' : 'right'

                  return (
                    <button
                      key={event.id}
                      type="button"
                      className={`timeline-entry ${side} ${isPast ? 'past' : ''} ${isSelected ? 'selected' : ''}`}
                      style={{ '--timeline-accent': timelineAccent, '--timeline-tint': timelineTint }}
                      onClick={() => selectEvent(event)}
                    >
                      <div className="timeline-entry-content">
                        {event.image_url ? <img className="timeline-entry-image" src={resolveImageUrl(event.image_url)} alt={event.name} /> : null}
                        <div className="timeline-entry-header">
                          <strong>{event.name}</strong>
                          <span>{formatUtcDate(event.date, { month: 'short', day: 'numeric', year: 'numeric' })}</span>
                        </div>
                        <div className="timeline-entry-meta">
                          <span>{event.responsible || '—'}</span>
                          <span>{event.event_type_name || 'Bez przypisania'}</span>
                        </div>
                      </div>
                    </button>
                  )
                })
              ) : (
                <div className="overview-card">
                  <h3>Brak wydarzeń</h3>
                  <p>Brak wydarzeń dla tego widoku.</p>
                </div>
              )}
            </div>
          </div>
        </section>

        <aside className="panel detail-panel">
          <div className="panel-head">
            <span>Wydarzenie</span>
          </div>

          {defaultTimelineEvent ? (
            isEditingEvent && eventDraft ? (
              <form className="detail-card" onSubmit={handleSaveEvent}>
                <h3>Edytuj wydarzenie</h3>
                {renderEventFields(eventDraft, setEventDraft, { mode: 'edit' })}
                <p className="muted">Dodał: <strong>{eventDraft.added_by || 'Nieznany'}</strong></p>
                <div className="split-actions">
                  <button type="submit" className="primary-action" disabled={eventSaving}>
                    {eventSaving ? 'Zapisywanie...' : 'Zapisz'}
                  </button>
                  <button type="button" className="ghost-action danger" onClick={handleDeleteEvent} disabled={eventSaving}>
                    Usuń
                  </button>
                </div>
                {eventError && <p className="error-text">{eventError}</p>}
              </form>
            ) : (
              <article className="detail-card">
                <div className="split-actions">
                  <h3>{defaultTimelineEvent.name}</h3>
                  {isPrincipal ? (
                    <button type="button" className="secondary-action" onClick={handleEditEvent}>
                      Edytuj
                    </button>
                  ) : null}
                </div>
                {defaultTimelineEvent.image_url ? <img className="detail-image" src={resolveImageUrl(defaultTimelineEvent.image_url)} alt={`${defaultTimelineEvent.name} header`} /> : null}
                <p className="detail-date">{formatUtcDate(defaultTimelineEvent.date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</p>
                <p className="detail-copy">{defaultTimelineEvent.description || 'Brak opisu.'}</p>

                <dl className="detail-grid">
                  <div>
                    <dt>Odpowiedzialny</dt>
                    <dd>{defaultTimelineEvent.responsible || '—'}</dd>
                  </div>
                  <div>
                    <dt>Dodał</dt>
                    <dd>{defaultTimelineEvent.added_by || 'Nieznany'}</dd>
                  </div>
                  <div>
                    <dt>Widoczność</dt>
                    <dd>{audienceSummary(normalizeAudience(defaultTimelineEvent.audience))}</dd>
                  </div>
                  <div>
                    <dt>Typ</dt>
                    <dd>{defaultTimelineEvent.event_type_name || 'Bez przypisania'}</dd>
                  </div>
                  <div>
                    <dt>Utworzono</dt>
                    <dd>{formatUtcDate(defaultTimelineEvent.created_at, { month: 'short', day: 'numeric', year: 'numeric' })}</dd>
                  </div>
                  <div>
                    <dt>Id wydarzenia</dt>
                    <dd>#{defaultTimelineEvent.id}</dd>
                  </div>
                </dl>
              </article>
            )
          ) : (
            <div className="overview-card">
              <h3>Brak wydarzeń</h3>
              <p>Nic nie zostało jeszcze zaplanowane.</p>
            </div>
          )}
        </aside>
      </main>

      {activeTab === 'add-event' && canAddEvents && floatingWindows['add-event'].open ? (
        <section
          className="floating-window-shell"
          onPointerDown={() => setActiveTab('add-event')}
        >
          <div
            className="floating-window add-event-window"
            style={{ left: floatingWindows['add-event'].x, top: floatingWindows['add-event'].y, width: floatingWindows['add-event'].width, height: floatingWindows['add-event'].height }}
          >
            <header className="floating-window-head" onPointerDown={(event) => startWindowDrag('add-event', event)}>
              <div>
                <span className="window-kicker">Tworzenie</span>
                <h3>Nowe wydarzenie</h3>
              </div>
              <button type="button" className="window-close" onClick={() => closeWindow('add-event')} aria-label="Zamknij okno dodawania wydarzenia">
                ×
              </button>
            </header>

            <div className="floating-window-body">
              <form className="stack-form" onSubmit={handleAddEvent}>
                {renderEventFields(eventForm, setEventForm, { mode: 'create' })}
                <button type="submit" className="primary-action" disabled={eventSaving}>
                  {eventSaving ? 'Zapisywanie...' : 'Dodaj wydarzenie'}
                </button>
                {eventError && <p className="error-text">{eventError}</p>}
              </form>
            </div>
          </div>
        </section>
      ) : null}

      {activeTab === 'types' && canAddEvents && floatingWindows.types.open ? (
        <section className="floating-window-shell" onPointerDown={() => setActiveTab('types')}>
          <div
            className="floating-window types-window"
            style={{ left: floatingWindows.types.x, top: floatingWindows.types.y, width: floatingWindows.types.width, height: floatingWindows.types.height }}
          >
            <header className="floating-window-head" onPointerDown={(event) => startWindowDrag('types', event)}>
              <div>
                <span className="window-kicker">Zarządzanie</span>
                <h3>Typy wydarzeń</h3>
              </div>
              <button type="button" className="window-close" onClick={() => closeWindow('types')} aria-label="Zamknij okno typów wydarzeń">
                ×
              </button>
            </header>

            <div className="floating-window-body types-window-body">
              <section className="window-column panel form-panel">
                <div className="panel-head">
                  <span>Utwórz typ</span>
                </div>

                <form className="stack-form" onSubmit={handleCreateEventType}>
                  <label>
                    Nazwa
                    <input value={eventTypeForm.name} onChange={(event) => setEventTypeForm({ ...eventTypeForm, name: event.target.value })} required />
                  </label>
                  <label>
                    Kolor
                    <input type="color" value={eventTypeForm.color} onChange={(event) => setEventTypeForm({ ...eventTypeForm, color: event.target.value })} />
                  </label>
                  <button type="submit" className="primary-action">Utwórz typ</button>
                  {eventTypeError && <p className="error-text">{eventTypeError}</p>}
                </form>
              </section>

              <section className="window-column panel users-panel">
                <div className="panel-head">
                  <span>Typy</span>
                </div>

                <div className="type-list">
                  {(eventTypes || []).map((eventType) => {
                    const draft = eventTypeDrafts[eventType.id] || { name: eventType.name, color: eventType.color }

                    return (
                      <article key={eventType.id} className="type-row" style={{ '--type-color': draft.color || eventType.color }}>
                        <div className="type-row-main">
                          <span className="type-swatch" aria-hidden="true" />
                          <div className="type-row-fields">
                            <label>
                              Nazwa
                              <input
                                value={draft.name}
                                onChange={(event) => setEventTypeDrafts((current) => ({
                                  ...current,
                                  [eventType.id]: { ...draft, name: event.target.value },
                                }))}
                              />
                            </label>
                            <label>
                              Kolor
                              <input
                                type="color"
                                value={draft.color}
                                onChange={(event) => setEventTypeDrafts((current) => ({
                                  ...current,
                                  [eventType.id]: { ...draft, color: event.target.value },
                                }))}
                              />
                            </label>
                          </div>
                        </div>

                        <div className="split-actions">
                          <button type="button" className="primary-action" onClick={() => handleSaveEventType(eventType)}>
                            Zapisz
                          </button>
                          <button type="button" className="ghost-action danger" onClick={() => handleDeleteEventType(eventType.id)}>
                            Usuń
                          </button>
                        </div>
                      </article>
                    )
                  })}
                </div>
              </section>
            </div>
          </div>
        </section>
      ) : null}

      {activeTab === 'users' && isPrincipal && floatingWindows.users.open ? (
        <section className="floating-window-shell" onPointerDown={() => setActiveTab('users')}>
          <div
            className="floating-window users-window"
            style={{ left: floatingWindows.users.x, top: floatingWindows.users.y, width: floatingWindows.users.width, height: floatingWindows.users.height }}
          >
            <header className="floating-window-head" onPointerDown={(event) => startWindowDrag('users', event)}>
              <div>
                <span className="window-kicker">Administrator</span>
                <h3>Użytkownicy</h3>
              </div>
              <button type="button" className="window-close" onClick={() => closeWindow('users')} aria-label="Zamknij okno użytkowników">
                ×
              </button>
            </header>

            <div className="floating-window-body users-window-body">
              <section className="window-column panel form-panel">
                <div className="panel-head">
                  <span>Utwórz użytkownika</span>
                </div>

                <form className="stack-form" onSubmit={handleCreateUser}>
                  <label>
                    Nazwa użytkownika
                    <input value={userForm.username} onChange={(event) => setUserForm({ ...userForm, username: event.target.value })} required />
                  </label>
                  <label>
                    Hasło
                    <input type="password" value={userForm.password} onChange={(event) => setUserForm({ ...userForm, password: event.target.value })} required />
                  </label>
                  <label>
                    Rola
                    <select value={userForm.role} onChange={(event) => setUserForm({ ...userForm, role: event.target.value })}>
                      <option value="teacher">Nauczyciel</option>
                      <option value="admin">Administrator</option>
                      <option value="principal">Dyrektor</option>
                    </select>
                  </label>

                  <button type="submit" className="primary-action" disabled={userSaving}>
                    {userSaving ? 'Zapisywanie...' : 'Utwórz użytkownika'}
                  </button>
                  {userError && <p className="error-text">{userError}</p>}
                </form>
              </section>

              <section className="window-column panel users-panel">
                <div className="panel-head">
                  <span>Użytkownicy</span>
                </div>

                <div className="user-list">
                  {(users || []).map((user) => {
                    const draft = userDrafts[user.id] || { role: user.role, password: '' }

                    return (
                      <article key={user.id} className="user-row">
                        <div className="user-meta">
                          <div className="user-identity">
                            {renderAvatar(null, user.username)}
                            <strong>{user.username}</strong>
                          </div>
                          <span>{getRoleLabel(user.role)}</span>
                        </div>

                        <div className="user-controls">
                          <label>
                            Rola
                            <select value={draft.role} onChange={(event) => setUserDrafts((current) => ({ ...current, [user.id]: { ...draft, role: event.target.value } }))}>
                              <option value="teacher">Nauczyciel</option>
                              <option value="admin">Administrator</option>
                              <option value="principal">Dyrektor</option>
                            </select>
                          </label>
                          <label>
                            Hasło
                            <input
                              type="password"
                              value={draft.password}
                              onChange={(event) => setUserDrafts((current) => ({ ...current, [user.id]: { ...draft, password: event.target.value } }))}
                              placeholder="Zostaw puste, aby zachować"
                            />
                          </label>
                        </div>

                        <div className="split-actions">
                          <button type="button" className="primary-action" onClick={() => handleSaveUser(user)} disabled={userSaving}>
                            Zapisz
                          </button>
                          <button type="button" className="ghost-action danger" onClick={() => handleDeleteUser(user.id)} disabled={userSaving || user.id === currentUser.id}>
                            Usuń
                          </button>
                        </div>
                      </article>
                    )
                  })}
                </div>
              </section>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  )
}

async function uploadFile(file) {
  const fd = new FormData()
  fd.append('file', file)

  const res = await fetchJson(`${API_BASE}/upload`, {
    method: 'POST',
    body: fd,
  })

  return res.url
}

function resolveImageUrl(value) {
  if (!value) {
    return ''
  }

  if (/^https?:\/\//i.test(value)) {
    return value
  }

  if (value.startsWith('/')) {
    return `${API_BASE}${value}`
  }

  return `${API_BASE}/${value}`
}

function normalizeAudience(value) {
  const audience = value || {}

  return {
    all: Boolean(audience.all),
    loggedIn: Boolean(audience.loggedIn),
    teachers: Array.isArray(audience.teachers) ? audience.teachers : [],
  }
}

function audienceSummary(audience) {
  if (audience.all) return 'Wszyscy'
  if (audience.loggedIn) return 'Zalogowani'

  return audience.teachers.length > 0 ? audience.teachers.join(', ') : 'Brak odbiorców'
}
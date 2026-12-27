import type { BrowserContext, Request, Route, WebSocketRoute } from '@playwright/test'
import * as data from './data'

type Reply = Parameters<Route['fulfill']>[0]
/** Answers one request. Await something slow in it to stall the response. */
type Handler = (request: Request) => Reply | Promise<Reply>

const PRESENCE = '/api/presence/stream'
const TELEMETRY = '/api/telemetry/stream'

/**
 * Everything beyond the static build, faked at the network boundary: the edge
 * API, its WebSockets, the resume PDF and any outside host.
 *
 * Set the data fields before opening the page to change what the site is told;
 * use `on` to replace a whole response. A request nobody stubbed is blocked and
 * recorded in `unexpected`, which fails the test (see fixtures.ts).
 */
export class Backend {
  stats = data.stats
  guestLog = [...data.guestLog]
  telemetry = data.telemetry
  content: unknown = data.content
  users = 3
  /** The signed-in admin, or null when Cloudflare Access would turn them away. */
  admin: typeof data.admin | null = null
  /** Replaces window.__APP_ENV__; leave undefined to serve the built config.js. */
  runtimeConfig: Record<string, unknown> | undefined

  /** Every request that reached a stub, as "METHOD /path", in order. */
  readonly requests: string[] = []
  /** Requests that nothing stubbed, and files missing from the build ("404 /path"). */
  readonly unexpected: string[] = []
  /** Uncaught errors in the page. */
  readonly pageErrors: string[] = []

  private readonly sockets = new Map<string, Set<WebSocketRoute>>()
  private offline = false

  private readonly handlers = new Map<string, Handler>([
    ['POST /api/visit', () => ({ status: 204 })],
    ['GET /api/content', () => ({ json: this.content })],
    ['GET /api/stats', () => ({ json: this.stats })],
    ['GET /api/telemetry', () => ({ json: this.telemetry })],
    ['GET /api/guestbook', () => ({ json: { entries: this.guestLog } })],
    ['POST /api/guestbook', (request) => this.sign(request)],
    [
      'GET /api/admin/me',
      () => (this.admin ? { json: this.admin } : { status: 401, json: {} }),
    ],
    [
      'GET /resume/resume-dark.pdf',
      () => ({ contentType: 'application/pdf', body: data.resumePdf }),
    ],
  ])

  /**
   * Stub a request, or replace the default stub. The key is "METHOD /path"
   * without the query, or "METHOD https://host/path" for an outside host.
   */
  on(key: string, handler: Handler) {
    this.handlers.set(key, handler)
  }

  /** Every API call fails and no socket stays open, as with no Worker deployed. */
  goOffline() {
    this.offline = true
  }

  /** Push a new visitor count to the open page. */
  pushUsers(users: number) {
    this.users = users
    this.push(PRESENCE, { users })
  }

  /** Push a new telemetry snapshot to the open page. */
  pushTelemetry(telemetry: typeof data.telemetry) {
    this.telemetry = telemetry
    this.push(TELEMETRY, telemetry)
  }

  async attach(context: BrowserContext, baseURL: string) {
    const site = new URL(baseURL)
    await context.route('**/*', (route) => this.handle(route, site))
    await context.routeWebSocket(/.*/, (ws) => this.connect(ws, site))
    context.on('weberror', (e) => this.pageErrors.push(String(e.error())))
    context.on('response', (response) => {
      const url = new URL(response.url())
      const stubbed = this.handlers.has(`${response.request().method()} ${url.pathname}`)
      if (response.status() === 404 && url.origin === site.origin && !stubbed) {
        this.unexpected.push(`404 ${url.pathname}`)
      }
    })
  }

  private async handle(route: Route, site: URL) {
    const request = route.request()
    const url = new URL(request.url())
    const sameSite = url.origin === site.origin
    const key = `${request.method()} ${sameSite ? '' : url.origin}${url.pathname}`

    if (sameSite && url.pathname === '/config.js' && this.runtimeConfig) {
      return route.fulfill({
        contentType: 'application/javascript',
        body: `window.__APP_ENV__ = ${JSON.stringify(this.runtimeConfig)};`,
      })
    }

    const handler = this.handlers.get(key)
    if (handler) {
      this.requests.push(key)
      if (this.offline) return route.fulfill({ status: 503 })
      return route.fulfill(await handler(request))
    }

    // Paths the backend owns in production. The static server would answer them
    // with the app shell, so they must not fall through to it.
    const backendOwned = /^\/(api|resume|cdn-cgi)(\/|$)/.test(url.pathname)
    if (sameSite && !backendOwned) return route.continue()

    this.unexpected.push(key)
    return route.abort()
  }

  private connect(ws: WebSocketRoute, site: URL) {
    const url = new URL(ws.url())
    const greeting = {
      [PRESENCE]: () => ({ users: this.users }),
      [TELEMETRY]: () => this.telemetry,
    }[url.pathname]

    if (url.host !== site.host || !greeting) {
      this.unexpected.push(`WS ${ws.url()}`)
      void ws.close()
      return
    }
    if (this.offline) {
      void ws.close()
      return
    }
    const open = this.sockets.get(url.pathname) ?? new Set()
    this.sockets.set(url.pathname, open.add(ws))
    ws.onClose(() => void open.delete(ws))
    ws.send(JSON.stringify(greeting()))
  }

  private push(path: string, message: unknown) {
    const open = this.sockets.get(path)
    if (!open?.size) throw new Error(`the page has no open socket on ${path}`)
    for (const ws of open) ws.send(JSON.stringify(message))
  }

  private sign(request: Request): Reply {
    const { name, message } = request.postDataJSON() as { name: string; message: string }
    const entry = { id: 8, name, message, country: null, created_at: Date.now() }
    this.guestLog.unshift(entry)
    return { status: 201, json: { entry } }
  }
}

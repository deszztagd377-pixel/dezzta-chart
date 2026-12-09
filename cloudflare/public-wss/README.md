# DEZZTA CHART public WSS edge proxy

This Worker exposes a public `workers.dev` HTTPS/WSS hostname and forwards the existing production API contract to the FastAPI origin. It deliberately does **not** reimplement authentication, entitlement, one-time tickets, snapshots, replay, ACK, or provider lifecycle in a Durable Object. The existing backend remains the authority for those controls.

## Runtime configuration
- Set the Worker variable `PRODUCTION_ORIGIN_URL` to the existing publicly reachable HTTPS FastAPI origin. It must be a public DNS HTTPS origin with no path, credentials, query or fragment.
- Do not point the origin at this Worker or any `.workers.dev` host; loop protection rejects that.
- Set the backend CORS allowlist to the exact app origins. The edge proxy preserves the allowed request headers and forwards the existing backend paths.
- Keep Workers Paid disabled, observability disabled, preview URLs disabled, and do not add Durable Objects, KV, queues, paid monitoring, or a paid provider.
- `workers.dev` is enabled in the manifest; the Cloudflare account's existing Free-plan state remains an owner-side precondition. No deployment is performed by this change.

## Exposed paths
- `GET /health`
- `POST /v1/auth/websocket-ticket`
- `GET|POST /v1/owner/websocket/server`
- `GET /ws/market-data` (requires WebSocket upgrade)

The proxy allowlists routes, methods, query keys and upstream headers; rejects credentials in query strings; bounds control request bodies; rejects private/local or loop origins; and passes the upstream WebSocket handshake through. It does not invent a healthy provider state.

## Hard readiness boundary
A public WSS edge hostname can only connect to a reachable FastAPI origin. No production origin URL has been supplied or verified in repository evidence, so the Worker cannot yet be deployed as a working end-to-end WSS service. The existing backend also has no approved recurring-$0 production provider: Databento remains blocked and candidate crypto feeds still have unapproved display/redistribution rights. A successful edge handshake alone is not live market-data acceptance.

## Verified deployment check (2026-12-09)

The linked Vercel Hobby team has a FastAPI project named `dezzta-chart-ws-poc` and a READY deployment at `https://dezzta-chart-ws-poc.vercel.app`. This is **not** currently an eligible production origin: the project has SSO deployment protection enabled for all deployments, and its environment-variable listing is empty. Do not set `PRODUCTION_ORIGIN_URL` to this host or weaken its deployment protection as a shortcut. A reachable, deliberately public FastAPI origin with the required production configuration must be established and verified first.

Vercel WebSocket support is generally available, but this does not remove deployment protection, function-duration limits, Hobby usage quotas, or the need to verify the actual backend protocol and provider lifecycle. The Vercel POC is not evidence of a production live market-data feed.

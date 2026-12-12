# OHLCV Production Acceptance Gates

This checklist is the release gate for the native OHLCV WebSocket path. A passing unit or contract suite is not production acceptance.

## Required before enabling Server Master

- [ ] Exact source provider, dataset, publisher, and instrument mapping are identified.
- [ ] Provider terms explicitly permit the intended app display, persistence, replay, and redistribution. Record the applicable plan and written approval where required.
- [ ] Provider credentials and ingest secrets are configured as runtime secrets; no secret is committed to the repository or exposed to the browser.
- [ ] Production D1 migrations are applied and verified, including migration 0006.
- [ ] Native backend Worker has the required OHLCV Durable Object binding and the deployed version is verified.
- [ ] WSS origin has its authenticated backend Service Binding and the public ingress proxy is deployed with the intended hostname and route.
- [ ] Owner control API authenticates the Firebase owner and returns the same validated schema for GET and POST.
- [ ] Server Master remains OFF until every preceding gate passes.

## End-to-end acceptance evidence

- [ ] APK and web build identify the exact tested source commit.
- [ ] Authenticated app session obtains a one-time WSS ticket.
- [ ] WSS handshake succeeds through the public ingress to the intended origin.
- [ ] Snapshot, cursor replay, and subsequent live events are observed for the exact canonical series identity.
- [ ] Decimal values, nanosecond timestamps, ordering, and duplicate handling are validated against provider-originated events.
- [ ] Reconnect and ticket renewal are tested, including rejection when provider mapping or entitlement changes.
- [ ] OFF stops new provider ingestion, drains/closes active client sockets, and remains OFF after a fresh control-plane read.
- [ ] Logs and metrics confirm no continuing provider sessions or billable upstream activity after OFF.

## Current operational rule

Do not mark OHLCV WSS production-ready, enable the source-approval flags, or turn Server Master ON based only on local fixtures, mocked provider events, or a successful deployment. If provider redistribution rights or real credentials are unavailable, keep the production source disabled and report that dependency explicitly.

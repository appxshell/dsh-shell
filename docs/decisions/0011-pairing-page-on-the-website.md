# 0011 The pairing page is dsh.xshell.app/pair

2026-12-24. Superseded on 2027-01-01 by link's
[0023](https://github.com/appxshell/link/blob/main/docs/decisions/0023-one-pairing-code.md): a pairing code is scanned or
pasted inside the app, so no page and no site that names the app are needed.

## Context

link builds each pairing link on a page of the embedding app's own site
([link's 0016](https://github.com/appxshell/link/blob/main/docs/decisions/0016-pairing-link.md)). A phone opens DSH Shell
from the link only if that site names the app. link leaves the site to each app.

## Decision

DSH's pairing page is `https://dsh.xshell.app/pair`. It and the two verification files are part of `website/` and are
published with it.

## Why

DSH has that site anyway, so there is one site to publish, and people see a name they know when they scan.

Released apps and servers carry the address. Changing it later breaks scanning between old and new ones, so it is
settled before the first phone build.

The price: the page shares its site with the rest of the website, whose publishing now also decides whether pairing by
scanning works. The page itself still loads no scripts from elsewhere and sends nothing.

## Turned down

- A site only for pairing: separate from the website, but one more to run.

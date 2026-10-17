# Installable PWA with online writes and read-offline cache

The web client is an installable PWA. Ledger **writes** go to the API while online. Multi-device sharing is Postgres, not offline sync. Offline writes and conflict merge remain out of scope.

Ledger **reads** may be served from a persisted TanStack Query cache (IndexedDB) while offline, so a User who recently used the PWA online can browse a cached Month read-only. The service worker still precaches the app shell; that is separate from ledger data.

This updates the earlier “online-only in MVP” stance for reads only. ADR 0007’s mention of a screen-read snapshot shape is superseded for transport: clients load entity GETs plus an optional Month summary; the old snapshot type is not a shared domain contract.

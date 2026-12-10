# App update prompt — Add latest list

Add an “Add latest list” button that pulls a public domain catalogue and merges the new names into this app’s existing domain list. Do not replace the list. Do not invent a second list or a second store.

## Source

Fetch this URL with no cache:

```
https://intel.bestpokieslist.online/public/homepage-catalogue.json
```

```ts
const LATEST_URL = "https://intel.bestpokieslist.online/public/homepage-catalogue.json";
const res = await fetch(LATEST_URL, { cache: "no-cache" });
```

The body is:

```json
{
  "domains": [
    {
      "domain": "yeah96.com",
      "group": "new",
      "addedAt": "2026-12-01T00:00:00.000Z",
      "community": 0,
      "aliases": ["yeah96.net"]
    }
  ]
}
```

## Button behaviour

Place the button with the other list tools (add one, paste, import file). Label it **Add latest list**.

On tap:

1. Disable the button and show a spinner on it.
2. Clear the previous error.
3. Show: `Fetching the latest domain list…`
4. Fetch the URL above.
5. If the response is not ok, fail with `HTTP ${status}`.
6. Parse the JSON. If `domains` is missing or not an array, treat it as empty.
7. Keep only objects that have both `domain` and `addedAt`.
8. Sort those rows by `addedAt` descending (newest first).
9. Read from each kept row:
   - `domain` — string
   - `group` — string, or `""` if missing
   - `addedAt` — string
   - `community` — number, or `0` if missing
   - `aliases` — string array, or `[]` if missing
10. If nothing remains, fail with `Latest list returned no domains`.
11. Normalise each domain (lowercase, strip `https://`, path, and a leading `www.`).
12. Drop anything that is not a public hostname. Drop duplicates.
13. Merge into the app’s current domain list. Do not replace it.
14. On success, show: `Imported {added} new domain(s) from {total} in the latest list.`
    - `added` = how many were not already in the list
    - `total` = how many valid domains the catalogue returned
15. On failure, clear the fetching note and show the error, or `Could not load the latest domain list.` if there is none.
16. Always re-enable the button when the request finishes.

Do not sign in. Do not probe the sites. Do not touch passwords, sessions, or account data.

## Merge rules

- Start from the list the app already shows.
- If a domain is already in that list, leave it alone. Do not move it, restamp it, or change its group.
- Append each new domain at the end.
- Stamp a new domain with the current time, not the catalogue `addedAt`.
- Store it as a user-added / custom site.
- Save the full merged list in the same place the app already saves its domain list, so it survives a refresh and is used everywhere that list is read (main list, fetch, checks).
- If the save fails, add nothing and show the existing save error.

`group`, `community`, and `aliases` are read so the parse matches the live file. Do not store them. Only the domain is added.

## UI copy

Hint under the tools:

```
Add one domain, paste a list, import a .txt file, or pull the latest list.
```

Button label: `Add latest list`

Do not add a second “latest” tab or a raw JSON preview.

## Do not change

- Leave the existing add-one, paste, file import, check, and remove actions as they are.
- Do not replace the current list with the catalogue.
- Do not delete domains that are missing from the catalogue.
- Do not fetch on page load. This runs only when the button is pressed.

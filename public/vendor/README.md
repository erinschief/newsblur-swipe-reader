# Defuddle article parser

On Deck bundles [Defuddle](https://github.com/kepano/defuddle) 0.19.13 with
[LinkeDOM](https://github.com/WebReflection/linkedom) 0.18.15 for inert HTML parsing.
Both packages and the build tool are pinned in `package.json` and `package-lock.json`.

Rebuild from the repository root:

```sh
npm ci
npm run build:parser
```

The build uses esbuild 0.28.2 and `scripts/parser-entry.js` to produce the
self-contained ESM file `defuddle.js`. It is included in the app's offline shell;
there is no runtime CDN or hosted parser dependency.

The adapter uses LinkeDOM's private DOM classes. It prevents their document and
cloned documents from falling through to the live browser's style, layout, or
location APIs. HTML parsing cannot execute page scripts or fetch subresources.
Defuddle runs synchronously with `useAsync: false` and parser fetches disabled,
so optional third-party extraction fallbacks are not used. The publisher's base
elements are removed, and URLs resolve against the validated final publisher URL.

The app's existing rendering allowlist sanitizes extracted HTML before display.
Defuddle replaces the former Mozilla Readability and JSDOMParser modules.

Defuddle is MIT licensed; LinkeDOM is ISC licensed. Upstream dependency notices
and bundled license comments are retained in `defuddle-LICENSE.txt` and
`defuddle.js.LEGAL.txt`.

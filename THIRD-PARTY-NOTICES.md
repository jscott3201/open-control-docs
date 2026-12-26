# Third-party notices

This repository is dual-licensed under the Apache License, Version 2.0
([LICENSE-APACHE](LICENSE-APACHE)) or the MIT licence ([LICENSE-MIT](LICENSE-MIT)), at your option.
The material below is under another licence. The entry says what it is, where it sits, which licence
covers it and where that licence's text is kept.

## IBM Plex

`src/theme/fonts/` holds 18 font files of IBM Plex, unaltered, under the SIL Open Font License 1.1,
Copyright © 2017 IBM Corp. with Reserved Font Name "Plex". All 12 files of Plex Sans come from IBM's
npm package `@ibm/plex-sans` 2.0.0, and all six of Plex Mono from `@ibm/plex-mono` 2.5.0, each from
its folder `fonts/split/woff2/`. Both packages carry the same licence text. It is the
[`LICENSE.txt`](src/theme/fonts/LICENSE.txt) beside the fonts, and the site serves it beside them
too. [`SHA256SUMS`](src/theme/fonts/SHA256SUMS) pins every file, and `src/theme/theme.css` takes the
`unicode-range` of each part from the stylesheets beside the files in that folder.

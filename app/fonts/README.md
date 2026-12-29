# Bundled fonts

Baloo2-variable.ttf is the upstream Baloo 2 variable font from Google Fonts:
https://github.com/google/fonts/tree/main/ofl/baloo2

Copyright and SIL Open Font License are preserved in OFL-Baloo2.txt.
It is loaded through next/font/local, preserving --font-baloo-2 while removing
the build-time Google Fonts CSS dependency that failed in deployment 676ecb0.

The Latin WOFF2 files are unmodified Fontsource 6.0.1 assets from npm.
Archivo, Asap and DM Sans use the normal weight axis from
`@fontsource-variable/{archivo,asap,dm-sans}`. Pridi (400–700) and
Oswald (700) use `@fontsource/pridi` and `@fontsource/oswald`.
Each family includes its original license in OFL-<family>.txt.
Keep these files local so builds do not depend on Google Fonts URLs.

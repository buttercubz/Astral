#!/bin/sh
# Astral.app from a terminal: ./astral, ./astral --browser, ./astral --no-open, ./astral key create <name>
app="$(cd "$(dirname "$0")" && pwd)/Astral.app/Contents/MacOS/laufey_webview"
[ "$1" = key ] || exec "$app" "$@"
# What the window engine says of itself is not part of the answer.
said=$("$app" "$@")
code=$?
printf '%s\n' "$said" | sed '/^Runtime /d'
exit $code

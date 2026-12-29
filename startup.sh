#!/bin/sh
set -eu
cd "$(dirname "$0")"
# Reserve 8080 for the platform preview. A local checkout shares the machine with other services.
if [ "$PWD" = /workspace ]; then
  port=8080
  host=0.0.0.0
else
  port=${ZHIYU_PREVIEW_PORT:-8198}
  host=127.0.0.1
fi
if curl -sf -o /dev/null --max-time 2 "http://127.0.0.1:$port/"; then
  exit 0
fi
PATH="$PWD/node_modules/.bin:$PATH"
export PATH
setsid nohup npm run dev -- --host "$host" --port "$port" --strictPort >>.grok/dev.log 2>&1 </dev/null &

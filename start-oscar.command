#!/bin/bash
# Double-click this file in Finder to run the Job Application Assistant.
#
# It starts the backend and the frontend in production mode, waits for them to
# answer, and opens the browser. This Terminal window is the app: closing it
# (or pressing Ctrl-C) stops both servers. Running it again while the app is
# already up just reopens the browser.

set -u

# Finder launches scripts from the home folder, so move to the repo first.
# The path is resolved through any symlinks, so a shortcut somewhere handier
# (the Desktop, say) still finds the project rather than wherever it sits.
SELF="$(readlink -f "$0" 2>/dev/null || echo "$0")"
cd "$(dirname "$SELF")" || exit 1
ROOT="$PWD"
LOGS="$ROOT/logs"
mkdir -p "$LOGS"

# Overridable so the launcher can be exercised without disturbing servers
# already running on the usual ports.
BACKEND_PORT="${BACKEND_PORT:-8000}"
FRONTEND_PORT="${FRONTEND_PORT:-5173}"

# CORS in backend/main.py only allows localhost:5173/127.0.0.1:5173 - the
# frontend must be served from exactly that port, not wherever Vite would
# otherwise pick if it were free to wander.
DIST_MARKER="$ROOT/frontend/dist/index.html"
APP_URL="http://127.0.0.1:$FRONTEND_PORT"

# Filled in only for servers this script starts, so `stop` never kills a
# server that was already running when we arrived.
backend_pid=""
frontend_pid=""

kill_children() {
  for pid in "$backend_pid" "$frontend_pid"; do
    [ -n "$pid" ] && kill "$pid" 2>/dev/null
  done
  # Give them a moment to close their sockets, then insist. Without the second
  # pass a server that ignores TERM keeps its port and the next launch has to
  # reuse a half-dead process.
  sleep 2
  for pid in "$backend_pid" "$frontend_pid"; do
    [ -n "$pid" ] && kill -9 "$pid" 2>/dev/null
  done
}

stop() {
  echo ""
  echo "Stopping…"
  kill_children
  echo "Job Application Assistant stopped."
  exit 0
}
trap stop INT TERM HUP

fail() {
  # Whatever this run managed to start comes down too. Leaving it up would
  # hand the next launch a port that looks like a healthy server to reuse --
  # which is exactly the half-running state this script exists to avoid.
  kill_children
  echo ""
  echo "✕ $1"
  echo ""
  echo "Press any key to close this window."
  read -r -n 1
  exit 1
}

listening_on() {
  lsof -ti "TCP:$1" -sTCP:LISTEN >/dev/null 2>&1
}

# True when the thing holding a port is a dev server (`vite`/`uvicorn --reload`)
# rather than the production server this script starts. Reusing a dev server
# looks like it worked and then behaves like a different app, so it is worth
# refusing rather than papering over.
dev_server_on() {
  local pid parent cmd
  pid=$(lsof -ti "TCP:$1" -sTCP:LISTEN 2>/dev/null | head -1)
  [ -n "$pid" ] || return 1
  parent=$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ')
  cmd=$(ps -o command= -p "$pid" ${parent:+-p "$parent"} 2>/dev/null)
  echo "$cmd" | grep -q -- "--reload" && return 0
  echo "$cmd" | grep -q "vite" && ! echo "$cmd" | grep -qE "preview|build"
}

echo "Job Application Assistant"
echo "=========================="

# --- prerequisites ---------------------------------------------------------
[ -x "$ROOT/backend/.venv/bin/uvicorn" ] ||
  fail "The backend virtualenv is missing. In backend/, run: python3 -m venv .venv && .venv/bin/pip install -r requirements.txt"
[ -d "$ROOT/frontend/node_modules" ] ||
  fail "The frontend dependencies are missing. In frontend/, run: npm install"
[ -f "$ROOT/backend/.env" ] ||
  fail "backend/.env is missing. Copy backend/.env.example to backend/.env and set ANTHROPIC_API_KEY."

# A dev server on either port means the browser would show that instead of
# what this script starts -- and stopping this window would then take down
# only half of what is running. Say so rather than start a confusing mixture.
for port in "$BACKEND_PORT" "$FRONTEND_PORT"; do
  if dev_server_on "$port"; then
    fail "A development server (uvicorn --reload / npm run dev) is using port $port.
    Quit it first -- press Ctrl-C in the terminal running it -- then
    double-click this file again."
  fi
done

# --- backend ---------------------------------------------------------------
if listening_on "$BACKEND_PORT"; then
  echo "• Backend already running on port $BACKEND_PORT — leaving it alone."
else
  echo "• Starting the backend…"
  # No --reload: that is the dev-time file watcher, and it only reloads .py
  # files anyway, which is what makes .env edits look like they did nothing.
  (
    cd "$ROOT/backend" &&
      exec .venv/bin/uvicorn main:app --host 127.0.0.1 --port "$BACKEND_PORT"
  ) >"$LOGS/backend.log" 2>&1 &
  backend_pid=$!
fi

# --- frontend build, only when the build is older than the source ----------
# Everything under frontend/ except the dependency and build folders: configs
# and .env.local matter too, since VITE_* values are baked in at build time
# and a stale build would keep serving the old ones.
# tsbuildinfo and .DS_Store are excluded because they are rewritten on their
# own schedule; counting them would rebuild on every single launch.
newest_source=$(find "$ROOT/frontend" \
  \( -name node_modules -o -name dist \) -prune -o \
  -type f ! -name "*.tsbuildinfo" ! -name ".DS_Store" -newer "$DIST_MARKER" -print 2>/dev/null | head -1)
if [ ! -f "$DIST_MARKER" ] || [ -n "$newest_source" ]; then
  echo "• Building the frontend (first run, or the code changed)…"
  (cd "$ROOT/frontend" && node_modules/.bin/tsc -b && node_modules/.bin/vite build) >"$LOGS/frontend-build.log" 2>&1 ||
    fail "The frontend build failed. See logs/frontend-build.log"
fi

# --- frontend --------------------------------------------------------------
if listening_on "$FRONTEND_PORT"; then
  echo "• Frontend already running on port $FRONTEND_PORT — leaving it alone."
else
  echo "• Starting the frontend…"
  # `vite` directly rather than `npm run preview`: npm would sit between this
  # script and the real server, so stopping would kill the wrapper and leave
  # the server holding the port. --strictPort refuses to wander to another
  # port if 5173 is busy, which would silently break the backend's CORS.
  (
    cd "$ROOT/frontend" &&
      exec node_modules/.bin/vite preview --host 127.0.0.1 --port "$FRONTEND_PORT" --strictPort
  ) >"$LOGS/frontend.log" 2>&1 &
  frontend_pid=$!
fi

# --- wait for both to answer ----------------------------------------------
echo -n "• Waiting for the backend"
health=""
for _ in $(seq 1 60); do
  health=$(curl -fsS --max-time 2 "http://127.0.0.1:$BACKEND_PORT/health" 2>/dev/null) && break
  echo -n "."
  sleep 0.5
done
echo ""
[ -n "$health" ] || fail "The backend never answered. See logs/backend.log"

echo -n "• Waiting for the frontend"
for _ in $(seq 1 60); do
  curl -fsS --max-time 2 -o /dev/null "$APP_URL" 2>/dev/null && break
  echo -n "."
  sleep 0.5
done
echo ""
# Same guard as the backend has: without it a frontend that died on startup
# would still be announced as running, and the browser would open on nothing.
curl -fsS --max-time 2 -o /dev/null "$APP_URL" 2>/dev/null ||
  fail "The frontend never answered. See logs/frontend.log"

echo ""
echo "  backend: $health"
echo ""

open "$APP_URL"
echo "Job Application Assistant is running at $APP_URL"
echo "Close this window (or press Ctrl-C) to stop it."
echo ""

# Idle here so the trap can fire; `wait` alone would exit if nothing was
# started by this run.
while true; do sleep 3600 & wait $!; done

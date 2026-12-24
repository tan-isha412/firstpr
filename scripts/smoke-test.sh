#!/usr/bin/env bash
set -euo pipefail
BASE_URL="${BASE_URL:-http://localhost:5000}"
FAILED=0
echo "Waiting for $BASE_URL ..."
for i in $(seq 1 30); do
  if curl -sf -o /dev/null "$BASE_URL/health"; then
    echo "API is up"
    break
  fi
  if [ "$i" -eq 30 ]; then
    echo "API did not start after 60 seconds"
    exit 1
  fi
  sleep 2
done

check() {
  local method="$1" path="$2" expected="$3" body="${4:-}"
  local actual

  if [ -n "$body" ]; then
    actual=$(curl -s -o /dev/null -w "%{http_code}" -X "$method" "$BASE_URL$path" \
      -H "Content-Type: application/json" -d "$body") || true
  else
    actual=$(curl -s -o /dev/null -w "%{http_code}" -X "$method" "$BASE_URL$path") || true
  fi

  if [ "$actual" = "$expected" ]; then
    echo "✅ $method $path → $actual"
  else
    echo "❌ $method $path → got $actual, expected $expected"
    FAILED=$((FAILED + 1))
  fi
}

check GET  /health              200

# /health must also say the database works (on Day 12 it said "ok" while every login failed)
health=$(curl -s "$BASE_URL/health") || true
if echo "$health" | grep -q '"db":"up"'; then
  echo "✅ database reachable"
else
  echo "❌ database: $health"
  FAILED=$((FAILED + 1))
fi
check GET  /random              404
check GET  /api/contributions   401
check GET  /api/auth/me         401
check POST /api/issues/explain  401 '{}'
check GET  /api/auth/github     302
check GET  "/api/issues/feed?language=cobol"  400
check GET  "/api/issues/feed?page=51"         400
check PATCH /api/auth/me        401 '{}'
check POST /api/contributions   401 '{}'
check POST /api/contributions/000000000000000000000000/chat 401 '{"message":"hi"}'
check GET  "/api/repos/status?repo=a/b"      401

# Day 21: security headers on every response, and a form post is refused before anything runs
headers=$(curl -s -D - -o /dev/null "$BASE_URL/health") || true
for h in "x-content-type-options: nosniff" "content-security-policy:" "x-request-id:"; do
  if echo "$headers" | grep -qi "^$h"; then echo "✅ header $h"; else echo "❌ missing header $h"; FAILED=$((FAILED + 1)); fi
done
form=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE_URL/api/contributions" -d "url=x") || true
if [ "$form" = "415" ]; then echo "✅ form POST → 415"; else echo "❌ form POST → $form, expected 415"; FAILED=$((FAILED + 1)); fi

echo ""
if [ "$FAILED" -gt 0 ]; then
  echo "$FAILED check(s) failed"
  exit 1
fi
echo "All checks passed"



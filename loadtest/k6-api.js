// Day 21 load test (k6). Answers "how many people can use FirstPR at once on one t3.micro?"
// without spending Gemini or GitHub quota: it only hits endpoints that are served from MongoDB
// or from the server's 10-minute feed cache.
//
// Run it against a LOCAL copy, never production (it is meant to push the server until it slows down):
//   docker compose up -d --build
//   k6 run loadtest/k6-api.js                                  # anonymous traffic only
//   TOKEN=<a test user's JWT> k6 run loadtest/k6-api.js        # plus signed-in pages
// Make a test token for a seeded test user with:
//   cd server && node -e "require('dotenv').config();console.log(require('./services/authService').signToken({_id:'<test user id>'}))"
//
// On a local stack, raise API_RATE_LIMIT (e.g. 100000) in server/.env first, or the IP limiter
// is what you measure. Read the results: http_req_duration p(95) and http_req_failed.
import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE = __ENV.BASE_URL || 'http://localhost:5000';
const TOKEN = __ENV.TOKEN || '';

export const options = {
    scenarios: {
        ramp: {
            executor: 'ramping-vus',
            startVUs: 0,
            stages: [
                { duration: '30s', target: 20 },    // a normal evening
                { duration: '1m', target: 50 },     // a busy launch day
                { duration: '1m', target: 100 },    // a Reddit/LinkedIn post doing well
                { duration: '30s', target: 0 },
            ],
        },
    },
    thresholds: {
        http_req_failed: ['rate<0.01'],          // under 1% errors
        http_req_duration: ['p(95)<800'],         // 95% of requests under 0.8 s
    },
};

const auth = TOKEN ? { headers: { Cookie: `token=${TOKEN}` } } : {};

export default function ()
{
    // What a visitor does: open the feed, switch language, sometimes load more.
    const lang = ['javascript', 'python', 'typescript'][Math.floor(Math.random() * 3)];
    check(http.get(`${BASE}/api/issues/feed?language=${lang}`), { 'feed 200': (r) => r.status === 200 });
    if (Math.random() < 0.3) http.get(`${BASE}/api/issues/feed?language=${lang}&page=2`);

    if (TOKEN)
    {
        check(http.get(`${BASE}/api/auth/me`, auth), { 'me 200': (r) => r.status === 200 });
        check(http.get(`${BASE}/api/contributions`, auth), { 'my issues 200': (r) => r.status === 200 });
    }
    check(http.get(`${BASE}/health`), { 'health 200': (r) => r.status === 200 });
    sleep(1 + Math.random() * 2);                 // people read between clicks
}

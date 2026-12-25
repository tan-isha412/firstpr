// Day 21: small security middlewares used by app.js.
const crypto = require('crypto');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

// One JSON line per request, for CloudWatch Logs Insights. Logs the PATH only, never the query
// string: the GitHub login callback carries ?code=...&state=..., which must not end up in logs.
function requestLog(req, res, next)
{
    req.id = crypto.randomUUID();
    res.set('X-Request-Id', req.id);
    const started = process.hrtime.bigint();
    res.on('finish', () =>
    {
        if (req.path === '/health') return;                          // the uptime check every minute is noise
        console.log(JSON.stringify({
            t: new Date().toISOString(),
            id: req.id,
            method: req.method,
            path: req.originalUrl.split('?')[0],
            status: res.statusCode,
            ms: Number((process.hrtime.bigint() - started) / 1000000n),
            user: req.user ? String(req.user._id) : undefined,
            ip: req.ip,
        }));
    });
    next();
}

// Requests that change data must send JSON. An HTML form on another site can only send
// form-encoded or text/plain bodies, so this is a second line of defence against CSRF,
// next to the SameSite=Lax cookie.
function requireJson(req, res, next)
{
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method))
    {
        const type = req.headers['content-type'];
        const hasBody = Number(req.headers['content-length'] || 0) > 0 || Boolean(req.headers['transfer-encoding']);
        if ((type || hasBody) && !/^application\/json\b/i.test(type || ''))
            return res.status(415).json({ message: 'Send JSON (Content-Type: application/json)' });
    }
    next();
}

// Everyone, by IP: a loose cap that only stops abuse. A whole college can share one IP (NAT),
// so this stays high; the real per-person limits are below and in the daily AI quota.
const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: Number(process.env.API_RATE_LIMIT) || 1000,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { message: 'Too many requests from this network. Please wait a few minutes.' },
});

// AI endpoints, per signed-in user (not per IP, for the same NAT reason).
// Must come after requireLogin so req.user is set.
const aiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: Number(process.env.AI_RATE_LIMIT) || 20,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => (req.user ? `user:${req.user._id}` : ipKeyGenerator(req.ip)),
    message: { message: 'Too many AI requests in a short time. Please wait a few minutes.' },
});

// File searches run by themselves when a Coach page opens, so they cost no AI uses. But each new one is a
// Gemini embedding from the free daily limit everyone shares, so one user can't start them without end.
// Failed searches don't count.
const FILE_SEARCHES_PER_DAY = 30;
const fileSearchLimiter = rateLimit({
    windowMs: 24 * 60 * 60 * 1000,
    limit: FILE_SEARCHES_PER_DAY,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skipFailedRequests: true,
    keyGenerator: (req) => `user:${req.user._id}`,               // after requireLogin
    message: { message: 'You searched the code for many issues today. Please try this one again tomorrow.' },
});

// The Coach page checks its issue on GitHub each time it opens. All users share FirstPR's GitHub token,
// so one user can't use it up by reloading.
const ISSUE_CHECKS = 30;
const issueCheckLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: ISSUE_CHECKS,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => `user:${req.user._id}`,               // after requireLogin
    message: { message: 'Too many checks in a short time. Please wait a few minutes.' },
});

// Fail fast on a broken deploy: without these the API can't work at all.
// Other missing settings only switch a feature off, so they are warnings.
function checkEnv()
{
    const missing = ['MONGO_URI', 'JWT_SECRET'].filter((k) => !process.env[k]);
    if (missing.length && process.env.NODE_ENV === 'production')
    {
        console.error(`Missing required settings: ${missing.join(', ')}`);
        process.exit(1);
    }
    const optional = ['GEMINI_API_KEY', 'GEMINI_MODEL', 'GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'GITHUB_CALLBACK_URL', 'CLIENT_URL'];
    const off = [...missing, ...optional.filter((k) => !process.env[k])];
    if (off.length) console.warn(`Not set (some features won't work): ${off.join(', ')}`);
    if (process.env.JWT_SECRET && process.env.JWT_SECRET.length < 32)
        console.warn('JWT_SECRET is shorter than 32 characters; use a long random value');
}

module.exports = { requestLog, requireJson, apiLimiter, aiLimiter, fileSearchLimiter, FILE_SEARCHES_PER_DAY, issueCheckLimiter, ISSUE_CHECKS, checkEnv };

// Day 21: check every request's input in one place, before any controller runs.
// validate({ body, query, params }) takes zod schemas. A mismatch → 400 with a readable message.
// The parsed body (trimmed, with defaults) replaces req.body. Express 5 makes req.query read-only,
// so query and params are only checked; controllers keep reading them as before.
const { z } = require('zod');
const { FEED_LANGUAGES } = require('../services/githubService');

const describe = (error) => error.issues
    .map((i) => `${i.path.join('.') || 'input'}: ${i.message}`)
    .join(', ');

function validate({ body, query, params } = {})
{
    return (req, res, next) =>
    {
        for (const [part, schema] of [['params', params], ['query', query], ['body', body]])
        {
            if (!schema) continue;
            const result = schema.safeParse(req[part] ?? {});
            if (!result.success) return res.status(400).json({ message: describe(result.error) });
            if (part === 'body') req.body = result.data;
        }
        next();
    };
}

// Shared pieces
const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'not a valid id');
// GitHub owners are letters, digits and dashes; repo names add . and _ (but are never "." or "..",
// which would turn an API URL like /repos/../etc into a different path).
const OWNER = '[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})';
const NAME = '(?!\\.\\.?(?:[/?#]|$))[\\w.-]{1,100}';
const issueUrl = z.string().trim().max(300)
    .regex(new RegExp(`^https?://(?:www\\.)?github\\.com/${OWNER}/${NAME}/issues/\\d+/?(?:[?#].*)?$`), 'must be a GitHub issue link');
const repoName = z.string().trim().max(140).regex(new RegExp(`^${OWNER}/${NAME}$`), 'must look like owner/name');
const STATUSES = ['saved', 'working', 'pr_opened', 'merged'];

const schemas = {
    idParam: z.object({ id: objectId }),
    saveIssue: z.object({ url: issueUrl }).strict(),
    updateStatus: z.object({ status: z.enum(STATUSES) }).strict(),
    listContributions: z.object({ status: z.enum(STATUSES).optional() }),
    explain: z.object({ url: issueUrl, regenerate: z.boolean().optional().default(false) }).strict(),
    chat: z.object({ message: z.string().trim().min(1, 'type a question').max(1000, 'keep it under 1000 characters') }).strict(),
    feed: z.object({
        language: z.enum(FEED_LANGUAGES).optional(),
        page: z.string().regex(/^\d{1,2}$/, 'must be a number').optional(),
        stars: z.enum(['10', '100', '1000']).optional(),
        hideClaimed: z.enum(['0', '1']).optional(),
        hideQuiet: z.enum(['0', '1']).optional(),
        preview: z.enum(['0', '1']).optional(),       // the landing page: only the best few
    }),
    repoBody: z.object({ repo: repoName }).strict(),
    repoQuery: z.object({ repo: repoName }),
    empty: z.object({}).strict(),
};

module.exports = { validate, schemas };

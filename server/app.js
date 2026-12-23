require('dotenv').config({ quiet: true });
const express = require('express');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const mongoose = require('mongoose');
const { requestLog, requireJson, apiLimiter, checkEnv } = require('./middleware/security');
const User = require('./models/User');

const databaseConnect = require('./configs/db');
const contributionRoutes = require('./routes/contributions');
const issueRoutes=require('./routes/issues');
const authRoutes=require('./routes/auth');
const notFound = require('./middleware/notFound');
const errorHandler = require('./middleware/error');

const app = express();
app.set('trust proxy', 2);

// 1. Security headers (Day 21): HSTS, no sniffing, no framing, a strict CSP for anything served here.
app.use(helmet());

// 2. One JSON log line per request (path only, never the query string)
app.use(requestLog);

// 3. Parse JSON bodies (small: nothing we accept is bigger than a 1000-character question) and cookies
app.use(express.json({ limit: '20kb' }));
app.use(cookieParser());

app.use('/api', apiLimiter, requireJson, (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
// 3. Routes
// GET /health: is the API up AND can it really use the database?
// deploy.sh, the smoke test and UptimeRobot all call this.
app.get('/health', async (req, res) => {
  // 1 = connected. 0 = disconnected, 2 = connecting, 3 = disconnecting.
  if (mongoose.connection.readyState !== 1)
    return res.status(503).json({ status: 'degraded', db: 'down' });
  try {
    await User.findOne().select('_id').lean().maxTimeMS(2000);
    res.json({ status: 'ok', db: 'up' });
  } catch {
    res.status(503).json({ status: 'degraded', db: 'error' });
  }
});
app.use('/api/contributions', contributionRoutes);
app.use('/api/issues',issueRoutes);
app.use('/api/auth',authRoutes);
app.use('/api/repos', require('./routes/repos'));
// 4. Nothing matched -> 404
app.use(notFound);

// 5. Something threw -> error handler (always last)
app.use(errorHandler);

async function startServer() {
  checkEnv();
  await databaseConnect();
  const PORT = process.env.PORT || 5000;
  app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
  require('./services/githubService').keepFeedWarm();   // feed answers from memory, never waits on GitHub
}

// Day 18: tests import the app without starting a server or connecting to the real database.
if (require.main === module) startServer();
module.exports = app;

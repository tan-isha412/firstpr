require('dotenv').config();
const express = require('express');
const cookieParser = require('cookie-parser'); 

const databaseConnect = require('./configs/db');
const contributionRoutes = require('./routes/contributions');
const issueRoutes=require('./routes/issues');
const authRoutes=require('./routes/auth');
const notFound = require('./middleware/notFound');
const errorHandler = require('./middleware/error');

const app = express();
app.set('trust proxy', 1);

// 1. Parse JSON bodies
app.use(express.json());
app.use(cookieParser()); // FIX 20: like express.json() fills req.body, this fills req.cookies

// 2. Log every request
app.use((req, res, next) => {
  console.log(`${req.method} ${req.originalUrl}`);
  next();
});
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
// 3. Routes
app.get('/health', (req, res) => res.json({ status: 'ok' }));
app.use('/api/contributions', contributionRoutes);
app.use('/api/issues',issueRoutes);
app.use('/api/auth',authRoutes);
app.use('/api/repos', require('./routes/repos'));
// 4. Nothing matched -> 404
app.use(notFound);

// 5. Something threw -> error handler (always last)
app.use(errorHandler);

async function startServer() {
  await databaseConnect();
  const PORT = process.env.PORT || 5000;
  app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
}

startServer();

const { rateLimit } = require('express-rate-limit');
const rateLimiter = rateLimit({
  windowMs: 60 * 1000 * 15, 
  max: 20, 
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Rate limit exceeded. Please wait before requesting another hint." },
});

module.exports={rateLimiter};

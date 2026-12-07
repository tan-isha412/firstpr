const jwt = require('jsonwebtoken');
const User = require('../models/User'); // Import your Mongoose User model

const requireLogin = async (req, res, next) => {
  const token = req.cookies?.token;
  if (!token) {
    return res.status(401).json({ message: 'Authentication required. Please log in.' });
  }
  try {
    // 1. Verify and decode the token to get the ID
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    // 2. Fetch the user from MongoDB (exclude the password field!)
    const user = await User.findById(decoded.sub);
    // 3. Check if the user still exists in the database
    if (!user) {
      return res.status(401).json({ message: 'User no longer exists.' });
    }
    // 4. Attach the full user document to the request object
    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ message: 'Invalid or expired token.' });
  }
};

module.exports = requireLogin;

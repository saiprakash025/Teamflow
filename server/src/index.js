// server/src/index.js

require('dotenv').config(); // Load .env variables

const app = require('./app');
const { connectDB } = require('./utils/db');

if (!process.env.JWT_SECRET) {
  console.error('JWT_SECRET is not set in environment variables');
  process.exit(1);
}

connectDB();

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(` Server listening on port ${PORT}`);
});

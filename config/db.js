const mongoose = require('mongoose');

const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/RuleCanvasDB';

// [Exp 6] Connect Express application to MongoDB via Mongoose
async function connectDB() {
  if (mongoose.connection.readyState === 1) return;
  await mongoose.connect(MONGO_URI);
  console.log(`MongoDB connected: ${MONGO_URI}`);
}

module.exports = { connectDB, MONGO_URI };

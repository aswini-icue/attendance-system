const mongoose = require('mongoose');

async function connectDB() {
  mongoose.set('strictQuery', true);
  // MONGODB_URI is what the Vercel MongoDB Atlas integration sets
  const uri = process.env.MONGO_URI || process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGO_URI is not set');
  const conn = await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10000,
  });
  console.log(`MongoDB connected: ${conn.connection.host}`);
  return conn;
}

module.exports = connectDB;

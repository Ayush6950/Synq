import dotenv from 'dotenv';
dotenv.config();

import http from 'node:http';
import app from './app.js';
import prisma from './lib/prisma.js';
import { initSocketServer } from './realtime/socket.js';

const PORT = process.env.PORT || 5000;

async function startServer() {
  try {
    await prisma.$connect();
    console.log('✅ Database connected successfully');

    const httpServer = http.createServer(app);
    initSocketServer(httpServer);
    console.log('⚡ Socket.io gateway initialized');

    httpServer.listen(PORT, () => {
      console.log(`🚀 Synq Server running on http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error('❌ Database connection failed:', error);
    process.exit(1);
  }
}

startServer();

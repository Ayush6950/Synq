import dotenv from "dotenv";
dotenv.config();

import app from "./app.js";
import prisma from "./lib/prisma.js"; // <-- Point to src/lib/prisma.js
import { createServer } from "node:http";
import { Server as SocketServer } from "socket.io";
import { attachDrawingSockets } from "./modules/drawings/drawing.socket.js";

const PORT = process.env.PORT || 5000;
const httpServer = createServer(app);
const io = new SocketServer(httpServer, {
  cors: {
    origin: process.env.FRONTEND_URL || "http://localhost:3000",
    credentials: true,
  },
  maxHttpBufferSize: 2_000_000,
});
attachDrawingSockets(io);

async function startServer() {
  try {
    await prisma.$connect();
    console.log("✅ Database connected successfully");

    httpServer.listen(PORT, () => {
      console.log(`🚀 Synq Server running on http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error("❌ Database connection failed:", error);
    process.exit(1);
  }
}

startServer();

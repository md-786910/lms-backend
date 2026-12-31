const { Server } = require("socket.io");
const redisConfig = require("./redis");
const redis = redisConfig.redisClient;
let io;

function initSocket(server) {
  io = new Server(server, {
    path: "/realtime",
    cors: {
      origin: "*", // TODO: restrict in production
      methods: ["GET", "POST"],
    },
  });

  io.on("connection", async (socket) => {
    const socketId = socket.id;
    const userId = socket.handshake.query.userId ?? null;
    const companyId = socket.handshake.query.companyId ?? null;

    console.log(
      `[Socket Connected] ${socketId} user=${userId} company=${companyId}`
    );

    if (!userId) {
      console.warn(`❌ No userId provided. Disconnecting socket: ${socketId}`);
      socket.disconnect(true);
      return;
    }

    // Every open tab joins, so all of them get live updates (also after a reconnect)
    socket.join(`user:${userId}`);
    if (companyId) socket.join(`company:${companyId}`);

    // Who is online, kept in Redis. Live updates don't depend on it.
    const remember = async (work) => {
      try {
        await work();
      } catch (error) {
        console.error("Could not update the socket record in Redis:", error.message);
      }
    };

    socket.on("disconnect", () =>
      remember(async () => {
        await redis.del(`socket:${socketId}`);
        // A newer tab may own this record by now
        if ((await redis.get(`user:${userId}:socket`)) === socketId) {
          await redis.del(`user:${userId}:socket`);
        }
      })
    );

    // Handle socket errors
    socket.on("error", (error) => {
      console.error(`[Socket Error] ID: ${socketId}`, error);
    });

    await remember(async () => {
      await redis.set(`socket:${socketId}`, userId, { EX: 60 * 60 });
      await redis.set(`user:${userId}:socket`, socketId);
    });
  });

  return io;
}

function getSocketIO() {
  if (!io) {
    throw new Error(
      "Socket.IO not initialized. Call initSocket(server) first."
    );
  }
  return io;
}

// Broadcast to all sockets in a company room
const emitToCompany = (companyId, event, payload) => {
  getSocketIO().to(`company:${companyId}`).emit(event, payload);
};

// Emit to a specific user, in every tab they have open
async function emitToUser(userId, event, payload) {
  try {
    const room = `user:${userId}`;
    if (!getSocketIO().sockets.adapter.rooms.has(room)) return false;
    getSocketIO().to(room).emit(event, payload);
    return true;
  } catch (error) {
    console.error("Error notifying user:", error);
    return false;
  }
}

module.exports = {
  initSocket,
  emitToCompany,
  emitToUser,
};

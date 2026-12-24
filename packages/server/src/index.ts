import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import path from 'path';
import { RoomManager } from './room';
import { GameEngine } from './game';
import { setupSockets } from './sockets';

const PORT = Number(process.env.PORT || 4000);
const CLIENT_DIST = path.resolve(__dirname, '../../client/dist');

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
  path: '/socket.io'
});

app.use(express.static(CLIENT_DIST));
app.get('*', (_req, res) => {
  res.sendFile(path.join(CLIENT_DIST, 'index.html'));
});

const roomManager = new RoomManager();
const gameEngine = new GameEngine(roomManager);

setupSockets(io, roomManager, gameEngine);

httpServer.listen(PORT, () => {
  console.log(`Bunker server listening on :${PORT}`);
});

process.on('SIGTERM', () => {
  roomManager.stop();
  httpServer.close();
});

import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';

const app = express();
app.use(cors({ origin: '*' }));

const server = createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});

interface DroneSyncState {
  id: 'Alpha-1' | 'Bravo-2';
  x: number;
  y: number;
  vx: number;
  vy: number;
  heading: number;
  speedKts: number;
  battery: number;
  flightMode: string;
  targetId: string | null;
}

const droneStates: { [key: string]: DroneSyncState } = {};
const connectedRoles = new Map<string, 'HOST' | 'CLIENT'>();

io.on('connection', (socket) => {
  console.log(`Client connected: ${socket.id}`);
  const role = [...connectedRoles.values()].includes('HOST') ? 'CLIENT' : 'HOST';
  const squad = role === 'HOST' ? 'ALPHA' : 'BRAVO';
  const defaultDroneId = role === 'HOST' ? 'alpha-1' : 'bravo-2';
  connectedRoles.set(socket.id, role);
  socket.emit('role_assigned', { role, squad, defaultDroneId });
  io.emit('player_count', connectedRoles.size);

  socket.on('sync_state', (state: unknown) => {
    if (connectedRoles.get(socket.id) === 'HOST') {
      socket.broadcast.emit('sync_state', state);
    }
  });

  socket.on('remote_input', (payload: unknown) => {
    if (connectedRoles.get(socket.id) === 'CLIENT') {
      socket.broadcast.emit('remote_input', payload);
    }
  });

  socket.on('drone:update', (data: DroneSyncState) => {
    droneStates[data.id] = data;
    socket.broadcast.emit('drone:sync', data);
  });

  socket.on('disconnect', () => {
    const disconnectedRole = connectedRoles.get(socket.id);
    connectedRoles.delete(socket.id);
    if (disconnectedRole === 'HOST') {
      const nextHostId = connectedRoles.keys().next().value as string | undefined;
      if (nextHostId) {
        connectedRoles.set(nextHostId, 'HOST');
        io.to(nextHostId).emit('role_assigned', {
          role: 'HOST',
          squad: 'ALPHA',
          defaultDroneId: 'alpha-1',
        });
      }
    }
    console.log(`Client disconnected: ${socket.id}`);
    io.emit('player_count', connectedRoles.size);
  });
});

const PORT = Number(process.env.PORT) || 4000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Aegis Engine Server running on port ${PORT}`);
});

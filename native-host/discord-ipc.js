'use strict';

const net = require('net');
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');

const OPCODES = {
  HANDSHAKE: 0,
  FRAME: 1,
  CLOSE: 2,
  PING: 3,
  PONG: 4,
};

/**
 * Encode a Discord IPC packet: 4-byte LE opcode + 4-byte LE payload length + UTF-8 JSON.
 */
function encodeIpcPacket(opcode, payload) {
  const data = Buffer.from(JSON.stringify(payload), 'utf8');
  const header = Buffer.alloc(8);
  header.writeInt32LE(opcode, 0);
  header.writeInt32LE(data.length, 4);
  return Buffer.concat([header, data]);
}

/**
 * Stateful decoder for Discord IPC byte stream.
 */
class IpcPacketDecoder {
  constructor() {
    this.buffer = Buffer.alloc(0);
  }

  push(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    const packets = [];

    while (this.buffer.length >= 8) {
      const opcode = this.buffer.readInt32LE(0);
      const length = this.buffer.readInt32LE(4);
      if (length < 0 || length > 16 * 1024 * 1024) {
        this.buffer = Buffer.alloc(0);
        throw new Error(`Invalid Discord IPC packet length: ${length}`);
      }
      if (this.buffer.length < 8 + length) {
        break;
      }
      const raw = this.buffer.subarray(8, 8 + length).toString('utf8');
      this.buffer = this.buffer.subarray(8 + length);
      let data = null;
      try {
        data = JSON.parse(raw);
      } catch {
        data = { raw };
      }
      packets.push({ opcode, data });
    }

    return packets;
  }
}

/**
 * Encode a Firefox/WebExtension Native Messaging frame: 4-byte LE uint32 length + UTF-8 JSON.
 */
function encodeNativeMessage(message) {
  const json = Buffer.from(JSON.stringify(message), 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32LE(json.length, 0);
  return Buffer.concat([header, json]);
}

/**
 * Stateful decoder for WebExtension Native Messaging stdin stream.
 */
class NativeMessageDecoder {
  constructor() {
    this.buffer = Buffer.alloc(0);
  }

  push(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    const messages = [];

    while (this.buffer.length >= 4) {
      const length = this.buffer.readUInt32LE(0);
      if (length > 10 * 1024 * 1024) {
        this.buffer = Buffer.alloc(0);
        throw new Error(`Native message too large: ${length}`);
      }
      if (this.buffer.length < 4 + length) {
        break;
      }
      const raw = this.buffer.subarray(4, 4 + length).toString('utf8');
      this.buffer = this.buffer.subarray(4 + length);
      messages.push(JSON.parse(raw));
    }

    return messages;
  }
}

/**
 * Discover candidate Discord IPC socket/pipe paths across macOS, Linux, and Windows.
 */
function getDiscordIpcCandidates(customSocketPath) {
  if (customSocketPath) {
    return [customSocketPath];
  }

  if (process.platform === 'win32') {
    const pipes = [];
    for (let i = 0; i < 10; i++) {
      pipes.push(`\\\\?\\pipe\\discord-ipc-${i}`);
    }
    return pipes;
  }

  const dirs = new Set();
  for (const envVar of ['XDG_RUNTIME_DIR', 'TMPDIR', 'TMP', 'TEMP']) {
    if (process.env[envVar]) {
      dirs.add(process.env[envVar]);
    }
  }
  dirs.add(os.tmpdir());
  dirs.add('/tmp');

  // Linux Snap / Flatpak Discord socket locations
  const xdg = process.env.XDG_RUNTIME_DIR;
  if (xdg) {
    dirs.add(path.join(xdg, 'app', 'com.discordapp.Discord'));
    dirs.add(path.join(xdg, 'snap.discord'));
    dirs.add(path.join(xdg, 'discord-ipc'));
  }

  // macOS fallback: when launched by a GUI browser, TMPDIR is usually set,
  // but check os.tmpdir() and /tmp regardless.
  const candidates = [];
  for (const dir of dirs) {
    const cleanDir = dir.replace(/\/+$/, '');
    for (let i = 0; i < 10; i++) {
      const sock = path.join(cleanDir, `discord-ipc-${i}`);
      if (fs.existsSync(sock)) {
        candidates.push(sock);
      }
    }
  }

  // Fallback to default paths even if fs.existsSync missed a virtual path
  if (candidates.length === 0) {
    const fallbackDir = (process.env.TMPDIR || os.tmpdir() || '/tmp').replace(/\/+$/, '');
    for (let i = 0; i < 10; i++) {
      candidates.push(path.join(fallbackDir, `discord-ipc-${i}`));
    }
  }

  return candidates;
}

/**
 * Zero-dependency Discord Local IPC Client.
 */
class DiscordIpcClient extends EventEmitter {
  constructor(options = {}) {
    super();
    this.clientId = options.clientId || null;
    this.customSocketPath = options.socketPath || null;
    this.logger = options.logger || (() => {});
    this.socket = null;
    this.decoder = new IpcPacketDecoder();
    this.connected = false;
    this.ready = false;
    this.connecting = false;
    this.user = null;
    this.lastActivity = undefined; // undefined = none set, null = cleared, object = active
    this.reconnectTimer = null;
    this.destroyed = false;
  }

  async connect(clientId) {
    if (clientId) {
      this.clientId = String(clientId).trim();
    }
    if (!this.clientId) {
      throw new Error('Missing Discord Client ID');
    }
    if (this.destroyed) return false;
    if (this.connecting) return false;

    this.connecting = true;
    this.clearReconnectTimer();

    const candidates = getDiscordIpcCandidates(this.customSocketPath);
    for (const sockPath of candidates) {
      const ok = await this._tryConnectSocket(sockPath);
      if (ok) {
        this.connecting = false;
        return true;
      }
    }

    this.connecting = false;
    this.emit('status', this.getStatus('Discord non détecté (en attente)'));
    this.scheduleReconnect();
    return false;
  }

  _tryConnectSocket(sockPath) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (result) => {
        if (!settled) {
          settled = true;
          resolve(result);
        }
      };

      const socket = net.createConnection(sockPath);
      const timeout = setTimeout(() => {
        socket.destroy();
        done(false);
      }, 2000);

      socket.once('connect', () => {
        clearTimeout(timeout);
        this.socket = socket;
        this.decoder = new IpcPacketDecoder();
        this.connected = true;
        this.ready = false;
        this.logger(`Connected to Discord IPC at ${sockPath}`);

        socket.on('data', (chunk) => this._handleData(chunk));
        socket.on('close', () => this._handleClose(socket));
        socket.on('error', (err) => {
          this.logger(`Discord IPC socket error: ${err.message}`);
        });

        // Send Handshake (Opcode 0)
        try {
          socket.write(
            encodeIpcPacket(OPCODES.HANDSHAKE, {
              v: 1,
              client_id: this.clientId,
            })
          );
          done(true);
        } catch (err) {
          this.logger(`Handshake write failed: ${err.message}`);
          socket.destroy();
          done(false);
        }
      });

      socket.once('error', () => {
        clearTimeout(timeout);
        socket.destroy();
        done(false);
      });
    });
  }

  _handleData(chunk) {
    let packets;
    try {
      packets = this.decoder.push(chunk);
    } catch (err) {
      this.logger(`Packet decode error: ${err.message}`);
      this.disconnect(false);
      this.scheduleReconnect();
      return;
    }

    for (const pkt of packets) {
      if (pkt.opcode === OPCODES.PING) {
        this._writeRaw(encodeIpcPacket(OPCODES.PONG, pkt.data || {}));
        continue;
      }

      if (pkt.opcode === OPCODES.CLOSE) {
        this.logger(`Discord closed IPC: ${JSON.stringify(pkt.data)}`);
        const code = pkt.data && pkt.data.code;
        const message = (pkt.data && pkt.data.message) || 'Connexion fermée par Discord';
        this.emit('error_info', { code, message });
        this.disconnect(false);
        this.scheduleReconnect(code === 4000 ? 10000 : 4000);
        return;
      }

      if (pkt.opcode === OPCODES.FRAME && pkt.data) {
        const msg = pkt.data;
        if (msg.cmd === 'DISPATCH' && msg.evt === 'READY') {
          this.ready = true;
          this.user = (msg.data && msg.data.user) || null;
          this.logger(
            `Discord IPC READY as ${this.user ? this.user.username : 'unknown'} (client_id=${this.clientId})`
          );
          this.emit('ready', this.user);
          this.emit('status', this.getStatus('Connecté à Discord'));

          // Immediately replay last activity if present
          if (this.lastActivity !== undefined) {
            this._sendActivity(this.lastActivity);
          }
        } else if (msg.evt === 'ERROR') {
          this.logger(`Discord RPC ERROR: ${JSON.stringify(msg.data)}`);
          this.emit('error_info', msg.data || { message: 'Erreur RPC Discord' });
        }
      }
    }
  }

  _handleClose(closedSocket) {
    if (this.socket !== closedSocket) return;
    this.logger('Discord IPC connection closed');
    this.socket = null;
    this.connected = false;
    this.ready = false;
    this.emit('status', this.getStatus('Déconnecté de Discord'));
    if (!this.destroyed && this.clientId) {
      this.scheduleReconnect();
    }
  }

  _writeRaw(buf) {
    if (!this.socket || this.socket.destroyed) return false;
    try {
      this.socket.write(buf);
      return true;
    } catch (err) {
      this.logger(`Socket write failed: ${err.message}`);
      return false;
    }
  }

  async setClientId(newClientId) {
    const trimmed = newClientId ? String(newClientId).trim() : null;
    if (trimmed === this.clientId && this.connected) {
      return;
    }
    this.clientId = trimmed;
    this.disconnect(false);
    if (this.clientId) {
      await this.connect(this.clientId);
    } else {
      this.emit('status', this.getStatus('Client ID Discord non configuré'));
    }
  }

  setActivity(activity) {
    this.lastActivity = activity || null;
    if (!this.ready) {
      if (this.clientId && !this.connected && !this.connecting) {
        this.connect(this.clientId).catch(() => {});
      }
      return false;
    }
    return this._sendActivity(this.lastActivity);
  }

  clearActivity() {
    this.lastActivity = null;
    if (!this.ready) return false;
    return this._sendActivity(null);
  }

  _sendActivity(activity) {
    const args = {
      pid: process.pid,
    };
    if (activity) {
      args.activity = activity;
    }
    const payload = {
      cmd: 'SET_ACTIVITY',
      args,
      nonce: crypto.randomUUID(),
    };
    return this._writeRaw(encodeIpcPacket(OPCODES.FRAME, payload));
  }

  scheduleReconnect(delayMs = 4000) {
    if (this.destroyed || !this.clientId) return;
    this.clearReconnectTimer();
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect(this.clientId).catch(() => {});
    }, delayMs);
    if (this.reconnectTimer.unref) {
      this.reconnectTimer.unref();
    }
  }

  clearReconnectTimer() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  getStatus(message) {
    return {
      connected: this.connected && this.ready,
      clientId: this.clientId,
      user: this.user
        ? {
            id: this.user.id,
            username: this.user.username,
            global_name: this.user.global_name || this.user.username,
          }
        : null,
      message: message || (this.ready ? 'Connecté à Discord' : 'En attente de Discord'),
    };
  }

  disconnect(destroy = false) {
    if (destroy) {
      this.destroyed = true;
    }
    this.clearReconnectTimer();
    if (this.socket) {
      const s = this.socket;
      this.socket = null;
      this.connected = false;
      this.ready = false;
      try {
        s.destroy();
      } catch {
        // ignore
      }
    }
  }
}

module.exports = {
  OPCODES,
  encodeIpcPacket,
  IpcPacketDecoder,
  encodeNativeMessage,
  NativeMessageDecoder,
  getDiscordIpcCandidates,
  DiscordIpcClient,
};

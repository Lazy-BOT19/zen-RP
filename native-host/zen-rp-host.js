#!/usr/bin/env node
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  DiscordIpcClient,
  NativeMessageDecoder,
  encodeNativeMessage,
} = require('./discord-ipc');

const LOG_PATH = path.join(os.tmpdir(), 'zen-rp-host.log');
const MAX_LOG_BYTES = 512 * 1024;

function log(message) {
  try {
    if (fs.existsSync(LOG_PATH) && fs.statSync(LOG_PATH).size > MAX_LOG_BYTES) {
      fs.writeFileSync(LOG_PATH, '');
    }
    const line = `[${new Date().toISOString()}] ${message}\n`;
    fs.appendFileSync(LOG_PATH, line);
  } catch {
    // Ignore logging failures
  }
}

function sendNative(obj) {
  try {
    process.stdout.write(encodeNativeMessage(obj));
  } catch (err) {
    log(`Failed to write native message: ${err.message}`);
  }
}

const ipc = new DiscordIpcClient({
  socketPath: process.env.ZEN_RP_DISCORD_SOCKET || null,
  logger: log,
});

ipc.on('status', (status) => {
  sendNative({ type: 'STATUS', ...status });
});

ipc.on('error_info', (error) => {
  sendNative({ type: 'ERROR', error });
});

const decoder = new NativeMessageDecoder();

async function handleMessage(msg) {
  if (!msg || typeof msg !== 'object') return;

  switch (msg.type) {
    case 'INIT': {
      log(`Received INIT (clientId=${msg.clientId || 'none'})`);
      if (msg.clientId) {
        await ipc.setClientId(msg.clientId);
      } else {
        sendNative({
          type: 'STATUS',
          ...ipc.getStatus('Client ID Discord non configuré'),
        });
      }
      break;
    }

    case 'SET_ACTIVITY': {
      const requestedClientId = msg.clientId ? String(msg.clientId).trim() : ipc.clientId;
      if (!requestedClientId) {
        sendNative({
          type: 'STATUS',
          ...ipc.getStatus('Client ID Discord non configuré'),
        });
        return;
      }

      if (requestedClientId !== ipc.clientId) {
        log(`Switching Discord client_id to ${requestedClientId}`);
        ipc.lastActivity = msg.activity || null;
        await ipc.setClientId(requestedClientId);
      } else {
        ipc.setActivity(msg.activity || null);
      }
      break;
    }

    case 'CLEAR_ACTIVITY': {
      ipc.clearActivity();
      break;
    }

    case 'STATUS': {
      sendNative({ type: 'STATUS', ...ipc.getStatus() });
      break;
    }

    case 'PING': {
      sendNative({ type: 'PONG', status: ipc.getStatus() });
      break;
    }

    default:
      log(`Unknown message type: ${msg.type}`);
  }
}

let queue = Promise.resolve();

process.stdin.on('data', (chunk) => {
  let messages;
  try {
    messages = decoder.push(chunk);
  } catch (err) {
    log(`Native decode error: ${err.message}`);
    return;
  }

  for (const msg of messages) {
    queue = queue
      .then(() => handleMessage(msg))
      .catch((err) => {
        log(`Message handling error: ${err.message}`);
        sendNative({ type: 'ERROR', error: { message: err.message } });
      });
  }
});

function shutdown() {
  log('Native host shutting down');
  try {
    ipc.clearActivity();
  } catch {
    // ignore
  }
  ipc.disconnect(true);
  process.exit(0);
}

process.stdin.on('end', shutdown);
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

log(`Zen-RP Native Messaging Host started (pid=${process.pid}, node=${process.version})`);
sendNative({
  type: 'HOST_READY',
  version: '1.0.0',
  pid: process.pid,
});

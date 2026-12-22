'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const {
  OPCODES,
  encodeIpcPacket,
  IpcPacketDecoder,
  encodeNativeMessage,
  NativeMessageDecoder,
} = require('../native-host/discord-ipc');

test('End-to-end Native Messaging Host <-> Mock Discord IPC socket', async () => {
  const sockPath = path.join(os.tmpdir(), `zen-rp-test-${process.pid}-${Date.now()}.sock`);
  if (fs.existsSync(sockPath)) fs.unlinkSync(sockPath);

  const receivedDiscordPackets = [];
  let waitResolve = null;
  const waitForPackets = (count) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`Timed out waiting for ${count} Discord packets (got ${receivedDiscordPackets.length})`)),
        5000
      );
      const check = () => {
        if (receivedDiscordPackets.length >= count) {
          clearTimeout(timer);
          resolve();
        } else {
          waitResolve = check;
        }
      };
      check();
    });

  // Start mock Discord IPC Unix socket server
  const server = net.createServer((socket) => {
    const decoder = new IpcPacketDecoder();
    socket.on('data', (chunk) => {
      const pkts = decoder.push(chunk);
      for (const pkt of pkts) {
        receivedDiscordPackets.push(pkt);
        if (pkt.opcode === OPCODES.HANDSHAKE) {
          socket.write(
            encodeIpcPacket(OPCODES.FRAME, {
              cmd: 'DISPATCH',
              evt: 'READY',
              data: {
                user: { id: '42', username: 'testuser', global_name: 'TestUser' },
              },
            })
          );
        }
        if (waitResolve) waitResolve();
      }
    });
  });

  await new Promise((resolve) => server.listen(sockPath, resolve));

  // Spawn real zen-rp-host.js connected to our mock Discord socket
  const hostPath = path.join(__dirname, '..', 'native-host', 'zen-rp-host.js');
  const child = spawn(process.execPath, [hostPath], {
    env: Object.assign({}, process.env, { ZEN_RP_DISCORD_SOCKET: sockPath }),
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  const nativeOut = [];
  const nativeDecoder = new NativeMessageDecoder();
  let nativeWaitResolve = null;
  const waitForNative = (predicate) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for native response')), 5000);
      const check = () => {
        const hit = nativeOut.find(predicate);
        if (hit) {
          clearTimeout(timer);
          resolve(hit);
        } else {
          nativeWaitResolve = check;
        }
      };
      check();
    });

  child.stdout.on('data', (chunk) => {
    const msgs = nativeDecoder.push(chunk);
    nativeOut.push(...msgs);
    if (nativeWaitResolve) nativeWaitResolve();
  });

  try {
    // 1. Host sends HOST_READY
    const readyMsg = await waitForNative((m) => m.type === 'HOST_READY');
    assert.equal(readyMsg.type, 'HOST_READY');

    // 2. Send INIT with Client ID
    child.stdin.write(encodeNativeMessage({ type: 'INIT', clientId: '999888777666' }));
    const statusMsg = await waitForNative((m) => m.type === 'STATUS' && m.connected === true);
    assert.equal(statusMsg.user.username, 'testuser');

    // 3. Send SET_ACTIVITY
    child.stdin.write(
      encodeNativeMessage({
        type: 'SET_ACTIVITY',
        clientId: '999888777666',
        activity: {
          type: 2,
          details: 'Starboy',
          state: 'The Weeknd · ▶ En lecture',
          timestamps: { start: 1770000000, end: 1770000230 },
        },
      })
    );

    // Expect HANDSHAKE + SET_ACTIVITY
    await waitForPackets(2);
    assert.equal(receivedDiscordPackets[0].opcode, OPCODES.HANDSHAKE);
    assert.equal(receivedDiscordPackets[0].data.client_id, '999888777666');

    assert.equal(receivedDiscordPackets[1].opcode, OPCODES.FRAME);
    assert.equal(receivedDiscordPackets[1].data.cmd, 'SET_ACTIVITY');
    assert.equal(receivedDiscordPackets[1].data.args.activity.details, 'Starboy');
    assert.equal(receivedDiscordPackets[1].data.args.activity.type, 2);

    // 4. Send CLEAR_ACTIVITY
    child.stdin.write(encodeNativeMessage({ type: 'CLEAR_ACTIVITY' }));
    await waitForPackets(3);
    assert.equal(receivedDiscordPackets[2].data.cmd, 'SET_ACTIVITY');
    assert.equal(receivedDiscordPackets[2].data.args.activity, undefined);
  } finally {
    child.stdin.end();
    await new Promise((resolve) => child.once('exit', resolve));
    await new Promise((resolve) => server.close(resolve));
    if (fs.existsSync(sockPath)) fs.unlinkSync(sockPath);
  }
});

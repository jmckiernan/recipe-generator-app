// A tiny WebSocket server side (RFC 6455), enough for the fake Supabase Realtime:
// text frames, ping/pong and close. Written here so the e2e harness doesn't depend
// on a package the app doesn't declare.

import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

export interface WsConn {
  send(text: string): void;
  close(code?: number): void;
  readonly isOpen: boolean;
  onMessage: (text: string) => void;
  onClose: () => void;
}

function frame(opcode: number, payload: Buffer): Buffer {
  const len = payload.length;
  let header: Buffer;
  if (len < 126) {
    header = Buffer.from([0x80 | opcode, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

/** Completes the handshake on an HTTP upgrade and returns the connection. */
export function acceptWebSocket(req: IncomingMessage, socket: Duplex): WsConn | null {
  const key = req.headers['sec-websocket-key'];
  if (typeof key !== 'string') {
    socket.destroy();
    return null;
  }
  const accept = createHash('sha1').update(key + GUID).digest('base64');
  socket.write(
    ['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${accept}`, '', ''].join('\r\n'),
  );

  let open = true;
  let buf = Buffer.alloc(0);
  let fragments: Buffer[] = [];
  let fragOpcode = 0;

  const conn: WsConn = {
    get isOpen() {
      return open;
    },
    send(text: string) {
      if (!open) return;
      socket.write(frame(0x1, Buffer.from(text, 'utf8')));
    },
    close(code = 1000) {
      if (!open) return;
      open = false;
      const p = Buffer.alloc(2);
      p.writeUInt16BE(code, 0);
      try {
        socket.write(frame(0x8, p));
        socket.end();
      } catch {
        socket.destroy();
      }
    },
    onMessage: () => {},
    onClose: () => {},
  };

  const finish = () => {
    if (open) {
      open = false;
    }
    conn.onClose();
  };

  socket.on('data', (chunk: Buffer) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (buf.length < 2) return;
      const b0 = buf[0];
      const b1 = buf[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        len = Number(buf.readBigUInt64BE(2));
        offset = 10;
      }
      const maskLen = masked ? 4 : 0;
      if (buf.length < offset + maskLen + len) return;
      const mask = masked ? buf.subarray(offset, offset + 4) : null;
      const payload = Buffer.from(buf.subarray(offset + maskLen, offset + maskLen + len));
      if (mask) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
      buf = buf.subarray(offset + maskLen + len);

      if (opcode === 0x8) {
        // Close: answer and end.
        if (open) {
          open = false;
          try {
            socket.write(frame(0x8, payload.subarray(0, 2)));
            socket.end();
          } catch {
            socket.destroy();
          }
        }
        return;
      }
      if (opcode === 0x9) {
        if (open) socket.write(frame(0xa, payload));
        continue;
      }
      if (opcode === 0xa) continue;
      if (opcode === 0x1 || opcode === 0x2) {
        if (fin) {
          if (opcode === 0x1) conn.onMessage(payload.toString('utf8'));
        } else {
          fragOpcode = opcode;
          fragments = [payload];
        }
        continue;
      }
      if (opcode === 0x0) {
        fragments.push(payload);
        if (fin) {
          const whole = Buffer.concat(fragments);
          fragments = [];
          if (fragOpcode === 0x1) conn.onMessage(whole.toString('utf8'));
        }
      }
    }
  });
  socket.on('close', finish);
  socket.on('error', () => socket.destroy());
  return conn;
}

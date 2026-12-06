declare module "ws" {
  import { EventEmitter } from "events";
  import type { IncomingMessage, Server as HttpServer } from "http";
  import type { Duplex } from "stream";

  export class WebSocket extends EventEmitter {
    static readonly CONNECTING: 0;
    static readonly OPEN: 1;
    static readonly CLOSING: 2;
    static readonly CLOSED: 3;
    readonly readyState: number;
    constructor(address: string | URL, options?: Record<string, any>);
    send(data: any, cb?: (err?: Error) => void): void;
    close(code?: number, data?: string | Buffer): void;
  }

  export class WebSocketServer extends EventEmitter {
    constructor(options?: { noServer?: boolean; server?: HttpServer; path?: string });
    handleUpgrade(
      request: IncomingMessage,
      socket: Duplex,
      upgradeHead: Buffer,
      callback: (client: WebSocket, request: IncomingMessage) => void
    ): void;
    close(cb?: (err?: Error) => void): void;
  }

  export default WebSocket;
}

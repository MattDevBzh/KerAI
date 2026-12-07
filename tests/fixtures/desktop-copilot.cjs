// Local, unauthenticated stdio peer for the packaged Copilot SDK diagnostic.
const { appendFileSync } = require('node:fs');
const {
  createMessageConnection,
  StreamMessageReader,
  StreamMessageWriter,
} = require('vscode-jsonrpc/node');
const connection = createMessageConnection(
  new StreamMessageReader(process.stdin),
  new StreamMessageWriter(process.stdout),
);
connection.onRequest((method) => {
  appendFileSync(process.env.KERAI_SMOKE_RPC_LOG, method + '\n');
  switch (method) {
    case 'connect':
    case 'ping':
      return { protocolVersion: 4 };
    case 'status.get':
      return { version: 'desktop-smoke', protocolVersion: 4 };
    case 'auth.getStatus':
      return { isAuthenticated: false };
    default:
      throw new Error('Unsupported diagnostic method ' + method);
  }
});
connection.listen();

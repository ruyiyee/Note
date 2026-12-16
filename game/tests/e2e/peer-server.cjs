// Local PeerJS matchmaking server for browser tests (the real game uses the free public one).
const { PeerServer } = require('peer');
const port = Number(process.env.PEER_PORT || 9000);
PeerServer({ port, host: '127.0.0.1', path: '/' }, () => console.log('peer server on', port));

/* ============================================
   Network - PeerJS P2P Connections
   製作人：喵魔人
   ============================================ */

const Network = (() => {
    let peer = null;
    let connections = new Map(); // peerId -> { conn, playerData, isSpectator }
    let hostConnection = null;   // Client only: connection to host
    let isHost = false;
    let spectators = new Set();  // Track spectator peer IDs
    let myPeerId = '';
    let onMessageCallback = null;
    let onPlayerJoinCallback = null;
    let onPlayerLeaveCallback = null;
    let onConnectionReadyCallback = null;

    /**
     * Fixed room code - all players on the same server auto-join
     */
    const FIXED_ROOM_CODE = 'MEOW-ROOM';

    function generateRoomCode() {
        return FIXED_ROOM_CODE;
    }

    /**
     * Initialize as HOST
     */
    function createHost() {
        return new Promise((resolve, reject) => {
            const roomCode = generateRoomCode();
            peer = new Peer(roomCode, CONFIG.PEER_CONFIG);

            peer.on('open', (id) => {
                myPeerId = id;
                isHost = true;
                console.log('[Network] Host created:', id);

                // Listen for incoming connections
                peer.on('connection', handleIncomingConnection);

                resolve(id);
            });

            peer.on('error', (err) => {
                console.error('[Network] Host error:', err);
                if (err.type === 'unavailable-id') {
                    // Room code collision, retry
                    peer.destroy();
                    createHost().then(resolve).catch(reject);
                } else {
                    reject(err);
                }
            });
        });
    }

    /**
     * Handle incoming connection (HOST side)
     */
    function handleIncomingConnection(conn) {
        console.log('[Network] Incoming connection:', conn.peer);

        conn.on('open', () => {
            connections.set(conn.peer, { conn, playerData: null, isSpectator: false });
            console.log('[Network] Connection opened:', conn.peer);
        });

        conn.on('data', (data) => {
            handleMessage(conn.peer, data);
        });

        conn.on('close', () => {
            const entry = connections.get(conn.peer);
            const playerData = entry?.playerData;
            const wasSpectator = entry?.isSpectator || spectators.has(conn.peer);
            spectators.delete(conn.peer);
            connections.delete(conn.peer);
            console.log('[Network] Connection closed:', conn.peer, wasSpectator ? '(spectator)' : '');
            if (onPlayerLeaveCallback) {
                onPlayerLeaveCallback(conn.peer, playerData, wasSpectator);
            }
        });

        conn.on('error', (err) => {
            console.error('[Network] Connection error:', conn.peer, err);
        });
    }

    /**
     * Connect to HOST (CLIENT side)
     */
    function connectToHost(roomCode, playerData) {
        return new Promise((resolve, reject) => {
            peer = new Peer(undefined, CONFIG.PEER_CONFIG);

            peer.on('open', (id) => {
                myPeerId = id;
                isHost = false;
                console.log('[Network] Client created:', id);

                const conn = peer.connect(roomCode, { reliable: true });

                conn.on('open', () => {
                    hostConnection = conn;
                    // Send join message
                    sendToHost({
                        type: CONFIG.MSG.PLAYER_JOIN,
                        data: { ...playerData, peerId: id }
                    });
                    resolve(id);
                });

                conn.on('data', (data) => {
                    handleMessage('host', data);
                });

                conn.on('close', () => {
                    console.log('[Network] Disconnected from host');
                    hostConnection = null;
                    if (onPlayerLeaveCallback) {
                        onPlayerLeaveCallback('host', null);
                    }
                });

                conn.on('error', (err) => {
                    console.error('[Network] Connection to host error:', err);
                    reject(err);
                });
            });

            peer.on('error', (err) => {
                console.error('[Network] Client error:', err);
                reject(err);
            });

            // Timeout
            setTimeout(() => {
                if (!hostConnection) {
                    reject(new Error('連線逾時，請確認房間代碼是否正確'));
                }
            }, 15000);
        });
    }

    /**
     * Handle incoming message
     */
    function handleMessage(fromPeerId, message) {
        if (!message || !message.type) return;

        // Host: store player data on join
        if (isHost && message.type === CONFIG.MSG.PLAYER_JOIN) {
            const connEntry = connections.get(fromPeerId);
            if (connEntry) {
                connEntry.playerData = message.data;
                if (onPlayerJoinCallback) {
                    onPlayerJoinCallback(fromPeerId, message.data);
                }
            }
            return;
        }

        if (onMessageCallback) {
            onMessageCallback(fromPeerId, message);
        }
    }

    /**
     * Send message to HOST (client only)
     */
    function sendToHost(message) {
        if (hostConnection && hostConnection.open) {
            hostConnection.send(message);
        }
    }

    /**
     * Send message to a specific peer (host only)
     */
    function sendToPeer(peerId, message) {
        const entry = connections.get(peerId);
        if (entry && entry.conn.open) {
            entry.conn.send(message);
        }
    }

    /**
     * Broadcast message to all connected peers (host only)
     * @param {boolean} includeSpectators - Whether to include spectators (default true)
     */
    function broadcast(message, excludePeerId = null, includeSpectators = true) {
        connections.forEach((entry, peerId) => {
            if (peerId !== excludePeerId && entry.conn.open) {
                if (!includeSpectators && entry.isSpectator) return;
                entry.conn.send(message);
            }
        });
    }

    /**
     * Get all connected player data
     */
    function getConnectedPlayers() {
        const players = [];
        connections.forEach((entry, peerId) => {
            if (entry.playerData) {
                players.push({ peerId, ...entry.playerData });
            }
        });
        return players;
    }

    /**
     * Check if a specific peer is currently connected
     */
    function isPeerConnected(peerId) {
        // Host is always "connected" to itself
        if (isHost && peerId === myPeerId) return true;
        const entry = connections.get(peerId);
        return entry && entry.conn && entry.conn.open;
    }

    /**
     * Get connection count
     */
    function getConnectionCount() {
        return connections.size;
    }

    /**
     * Spectator management (host only)
     */
    function addSpectator(peerId) {
        const entry = connections.get(peerId);
        if (entry) {
            entry.isSpectator = true;
            spectators.add(peerId);
        }
    }

    function removeSpectator(peerId) {
        spectators.delete(peerId);
        const entry = connections.get(peerId);
        if (entry) entry.isSpectator = false;
    }

    function getSpectatorCount() {
        return spectators.size;
    }

    function isSpectatorPeer(peerId) {
        return spectators.has(peerId);
    }

    /**
     * Cleanup
     */
    function destroy() {
        if (peer) {
            peer.destroy();
            peer = null;
        }
        connections.clear();
        spectators.clear();
        hostConnection = null;
        isHost = false;
        myPeerId = '';
    }

    /**
     * Set callback handlers
     */
    function onMessage(cb) { onMessageCallback = cb; }
    function onPlayerJoin(cb) { onPlayerJoinCallback = cb; }
    function onPlayerLeave(cb) { onPlayerLeaveCallback = cb; }

    return {
        createHost,
        connectToHost,
        sendToHost,
        sendToPeer,
        broadcast,
        getConnectedPlayers,
        isPeerConnected,
        getConnectionCount,
        addSpectator,
        removeSpectator,
        getSpectatorCount,
        isSpectatorPeer,
        destroy,
        onMessage,
        onPlayerJoin,
        onPlayerLeave,
        generateRoomCode,
        get isHost() { return isHost; },
        get myPeerId() { return myPeerId; },
        get peer() { return peer; }
    };
})();

/* ============================================
   Game State Machine
   製作人：喵魔人
   ============================================ */

const GameState = (() => {
    // Game phases
    const PHASE = {
        LOBBY: 'lobby',
        STORY_INTRO: 'story_intro',
        PLAYING: 'playing',
        VOTING: 'voting',
        GAME_OVER: 'game_over'
    };

    let state = {
        phase: PHASE.LOBBY,
        players: [],        // { id, peerId, name, avatar, characterId, characterName, publicDesc, privateSecret, isKiller, isAlive, location }
        myPlayerId: null,
        myPlayerIndex: -1,

        story: null,         // Full story data from AI
        map: [],             // { id, name, description, has_clue, icon }
        traps: {},           // locationId -> { setBy, description }
        cluesFound: [],

        // Voting
        currentVote: null,   // { accuserId, accusedId, reason, votes: { playerId: bool } }

        // Game log
        chatMessages: [],

        // Turn tracking
        turnCount: 0,
        lastNarrative: ''
    };

    function getState() {
        return { ...state };
    }

    function getPhase() {
        return state.phase;
    }

    function setPhase(phase) {
        state.phase = phase;
    }

    /**
     * Initialize game with story data from AI
     */
    function initGame(storyData, players, myPeerId) {
        state.story = storyData;
        state.phase = PHASE.STORY_INTRO;
        state.turnCount = 0;
        state.cluesFound = [];
        state.traps = {};
        state.chatMessages = [];
        state.currentVote = null;

        // Map locations
        state.map = (storyData.map || []).map(loc => ({
            ...loc,
            icon: CONFIG.LOCATION_ICONS[loc.name] || CONFIG.DEFAULT_LOCATION_ICON
        }));

        // Assign characters to players
        const characters = storyData.characters || [];
        state.players = players.map((p, idx) => {
            const char = characters[idx] || {};
            return {
                id: char.id || `char_${idx + 1}`,
                peerId: p.peerId,
                name: p.nickname,
                avatar: p.avatar || CONFIG.AVATARS[idx],
                characterId: char.id || `char_${idx + 1}`,
                characterName: char.name || p.nickname,
                publicDesc: char.public_desc || '',
                privateSecret: char.private_secret || '',
                isKiller: char.is_killer || false,
                isAlive: true,
                location: state.map[0]?.id || 'loc_1', // Everyone starts at first location
                motive: char.motive || ''
            };
        });

        // Find my player (null for spectators)
        if (myPeerId) {
            const myPlayer = state.players.find(p => p.peerId === myPeerId);
            if (myPlayer) {
                state.myPlayerId = myPlayer.id;
                state.myPlayerIndex = state.players.indexOf(myPlayer);
            }
        } else {
            state.myPlayerId = null;
            state.myPlayerIndex = -1;
        }
    }

    /**
     * Get my player data
     */
    function getMyPlayer() {
        if (!state.myPlayerId) return null; // Spectator
        return state.players.find(p => p.id === state.myPlayerId);
    }

    /**
     * Am I the killer?
     */
    function amIKiller() {
        const me = getMyPlayer();
        return me ? me.isKiller : false;
    }

    /**
     * Get alive players
     */
    function getAlivePlayers() {
        return state.players.filter(p => p.isAlive);
    }

    /**
     * Get dead players
     */
    function getDeadPlayers() {
        return state.players.filter(p => !p.isAlive);
    }

    /**
     * Get player by ID
     */
    function getPlayerById(id) {
        return state.players.find(p => p.id === id);
    }

    /**
     * Get player by peer ID
     */
    function getPlayerByPeerId(peerId) {
        return state.players.find(p => p.peerId === peerId);
    }

    /**
     * Get players at a location
     */
    function getPlayersAtLocation(locationId) {
        return state.players.filter(p => p.isAlive && p.location === locationId);
    }

    /**
     * Move player to location
     */
    function movePlayer(playerId, locationId) {
        const player = getPlayerById(playerId);
        if (player && player.isAlive) {
            player.location = locationId;
        }
    }

    /**
     * Kill a player
     */
    function killPlayer(playerId) {
        const player = getPlayerById(playerId);
        if (player) {
            player.isAlive = false;
        }
    }

    /**
     * Set a trap at location (killer only)
     */
    function setTrap(locationId, killerId, description) {
        state.traps[locationId] = { setBy: killerId, description: description || '神秘陷阱' };
    }

    /**
     * Check if location has a trap
     */
    function hasTrap(locationId) {
        return !!state.traps[locationId];
    }

    /**
     * Remove trap
     */
    function removeTrap(locationId) {
        delete state.traps[locationId];
    }

    /**
     * Add clue
     */
    function addClue(clue) {
        if (clue && !state.cluesFound.includes(clue)) {
            state.cluesFound.push(clue);
        }
    }

    /**
     * Start a vote
     */
    function startVote(accuserId, accusedId, reason) {
        state.currentVote = {
            accuserId,
            accusedId,
            reason,
            votes: {}
        };
        state.phase = PHASE.VOTING;
    }

    /**
     * Cast a vote
     */
    function castVote(playerId, agree) {
        if (state.currentVote) {
            state.currentVote.votes[playerId] = agree;
        }
    }

    /**
     * Get vote result
     * Returns: { passed: bool, agreeCount, disagreeCount, total }
     */
    function getVoteResult() {
        if (!state.currentVote) return null;

        const votes = state.currentVote.votes;
        const alivePlayers = getAlivePlayers();
        // Accused player cannot vote — exclude them from voter count
        const voters = alivePlayers.filter(p => p.id !== state.currentVote.accusedId);
        const totalVoters = voters.length;
        const votesCast = Object.keys(votes).length;
        const agreeCount = Object.values(votes).filter(v => v === true).length;
        const disagreeCount = Object.values(votes).filter(v => v === false).length;

        return {
            allVoted: votesCast >= totalVoters,
            passed: agreeCount > totalVoters / 2,
            agreeCount,
            disagreeCount,
            totalVoters,
            votesCast
        };
    }

    /**
     * End vote
     */
    function endVote() {
        state.currentVote = null;
        state.phase = PHASE.PLAYING;
    }

    /**
     * Check win conditions
     * Returns: null | 'killer_wins' | 'innocents_win'
     */
    function checkWinCondition() {
        const alive = getAlivePlayers();
        const aliveKiller = alive.find(p => p.isKiller);

        // Killer voted out
        if (!aliveKiller) {
            return 'innocents_win';
        }

        // Only 2 people left (killer + 1 other)
        if (alive.length <= 2 && aliveKiller) {
            return 'killer_wins';
        }

        return null;
    }

    /**
     * Get killer info (for game over)
     */
    function getKiller() {
        return state.players.find(p => p.isKiller);
    }

    /**
     * Get location info
     */
    function getLocation(locationId) {
        return state.map.find(l => l.id === locationId);
    }

    /**
     * Get all locations
     */
    function getLocations() {
        return state.map;
    }

    /**
     * Add chat message
     */
    function addChatMessage(msg) {
        state.chatMessages.push({
            ...msg,
            timestamp: Date.now()
        });
    }

    /**
     * Increment turn
     */
    function nextTurn() {
        state.turnCount++;
    }

    /**
     * Export minimal state for syncing
     */
    function exportSyncState() {
        return {
            phase: state.phase,
            players: state.players.map(p => ({
                id: p.id,
                peerId: p.peerId,
                name: p.name,
                avatar: p.avatar,
                characterId: p.characterId,
                characterName: p.characterName,
                publicDesc: p.publicDesc,
                isAlive: p.isAlive,
                location: p.location
            })),
            map: state.map,
            cluesFound: state.cluesFound,
            turnCount: state.turnCount,
            currentVote: state.currentVote
        };
    }

    /**
     * Import sync state (client side)
     */
    function importSyncState(syncData) {
        if (syncData.phase) state.phase = syncData.phase;
        if (syncData.map) state.map = syncData.map;
        if (syncData.cluesFound) state.cluesFound = syncData.cluesFound;
        if (syncData.turnCount) state.turnCount = syncData.turnCount;
        if (syncData.currentVote) state.currentVote = syncData.currentVote;

        // Update player positions and alive status
        if (syncData.players) {
            syncData.players.forEach(sp => {
                const local = state.players.find(p => p.id === sp.id);
                if (local) {
                    local.isAlive = sp.isAlive;
                    local.location = sp.location;
                }
            });
        }
    }

    return {
        PHASE,
        getState,
        getPhase,
        setPhase,
        initGame,
        getMyPlayer,
        amIKiller,
        getAlivePlayers,
        getDeadPlayers,
        getPlayerById,
        getPlayerByPeerId,
        getPlayersAtLocation,
        movePlayer,
        killPlayer,
        setTrap,
        hasTrap,
        removeTrap,
        addClue,
        startVote,
        castVote,
        getVoteResult,
        endVote,
        checkWinCondition,
        getKiller,
        getLocation,
        getLocations,
        addChatMessage,
        nextTurn,
        exportSyncState,
        importSyncState
    };
})();

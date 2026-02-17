/* ============================================
   Config & Constants
   製作人：喵魔人
   ============================================ */

const CONFIG = {
    // Game
    MIN_PLAYERS: 4,
    MAX_PLAYERS: 9,
    DEFAULT_MODEL: 'arcee-ai/trinity-large-preview:free',
    OPENROUTER_API_URL: 'https://openrouter.ai/api/v1/chat/completions',

    // Player avatars pool
    AVATARS: ['🐱', '🦊', '🐻', '🐰', '🐸', '🦉', '🐧', '🐙', '🦋', '🐺'],

    // Location icons
    LOCATION_ICONS: {
        '大廳': '🏛️',
        '廚房': '🍳',
        '書房': '📚',
        '臥室': '🛏️',
        '地下室': '🕳️',
        '花園': '🌿',
        '閣樓': '🏚️',
        '密室': '🔐',
        '酒窖': '🍷',
        '陽台': '🌙',
        '走廊': '🚪',
        '浴室': '🚿',
        '車庫': '🚗',
        '圖書館': '📖',
        '實驗室': '🧪'
    },

    // Default fallback icon
    DEFAULT_LOCATION_ICON: '📍',

    // LocalStorage keys
    LS_API_KEY: 'meowMurder_apiKey',
    LS_MODEL: 'meowMurder_model',
    LS_NICKNAME: 'meowMurder_nickname',

    // PeerJS config
    PEER_CONFIG: {
        debug: 0,
        config: {
            iceServers: [
                { urls: 'stun:stun.l.google.com:19302' },
                { urls: 'stun:stun1.l.google.com:19302' }
            ]
        }
    },

    // Message types for P2P communication
    MSG: {
        // Lobby
        PLAYER_JOIN: 'player_join',
        PLAYER_LIST: 'player_list',
        GAME_START: 'game_start',
        PLAYER_KICK: 'player_kick',

        // Game
        CHAT: 'chat',
        NARRATOR: 'narrator',
        PRIVATE: 'private',
        MOVE: 'move',
        INVESTIGATE: 'investigate',
        DEATH: 'death',
        SET_TRAP: 'set_trap',
        ATTEMPT_KILL: 'attempt_kill',

        // Voting
        ACCUSATION: 'accusation',
        VOTE_START: 'vote_start',
        VOTE_CAST: 'vote_cast',
        VOTE_RESULT: 'vote_result',

        // Game Over
        GAME_OVER: 'game_over',

        // State sync
        STATE_SYNC: 'state_sync',
        PLAYER_ACTION: 'player_action',

        // Reconnect
        RECONNECT: 'reconnect',
        RECONNECT_OK: 'reconnect_ok',

        // Script generation progress
        SCRIPT_PROGRESS: 'script_progress',

        // Voice chat
        VOICE_READY: 'voice_ready'
    }
};

// Freeze config
Object.freeze(CONFIG);
Object.freeze(CONFIG.MSG);

// Spectator message types (separate from frozen CONFIG.MSG)
const SPECTATOR_MSG = {
    SPECTATOR_ACCEPT: 'spectator_accept',
    SPECTATOR_COUNT: 'spectator_count'
};
Object.freeze(SPECTATOR_MSG);

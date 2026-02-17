/* ============================================
   App - Main Entry Point & Screen Management
   製作人：喵魔人
   ============================================ */

const App = (() => {
    let maxPlayers = 4;
    let lobbyPlayers = [];
    let myPlayerData = null;
    let isSpectator = false;
    let spectatorCount = 0;
    let spectatorPeers = new Set(); // Host only: track spectator peer IDs

    /**
     * Initialize the app
     */
    function init() {
        // Load saved settings
        const savedApiKey = localStorage.getItem(CONFIG.LS_API_KEY);
        const savedModel = localStorage.getItem(CONFIG.LS_MODEL);
        const savedNickname = localStorage.getItem(CONFIG.LS_NICKNAME);

        if (savedApiKey) document.getElementById('api-key').value = savedApiKey;
        if (savedModel) document.getElementById('ai-model').value = savedModel;
        if (savedNickname) {
            document.getElementById('host-nickname').value = savedNickname;
            document.getElementById('join-nickname').value = savedNickname;
        }

        // Render player count selector
        renderPlayerCountSelector();

        // Auto-fill fixed room code for join screen
        document.getElementById('join-room-id').value = 'MEOW-ROOM';

        // Set up network handlers
        Network.onPlayerJoin(handlePlayerJoin);
        Network.onPlayerLeave(handlePlayerLeave);
    }

    /**
     * Render player count buttons (4-9)
     */
    function renderPlayerCountSelector() {
        const container = document.getElementById('player-count-selector');
        if (!container) return;

        container.innerHTML = '';
        for (let i = CONFIG.MIN_PLAYERS; i <= CONFIG.MAX_PLAYERS; i++) {
            const btn = document.createElement('button');
            btn.className = `player-count-btn${i === maxPlayers ? ' selected' : ''}`;
            btn.textContent = i;
            btn.onclick = () => selectPlayerCount(i);
            container.appendChild(btn);
        }
    }

    /**
     * Select player count
     */
    function selectPlayerCount(count) {
        maxPlayers = count;
        document.querySelectorAll('.player-count-btn').forEach(btn => {
            btn.classList.toggle('selected', parseInt(btn.textContent) === count);
        });
    }

    /**
     * Show a screen, hide all others
     */
    function showScreen(screenId) {
        document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
        const target = document.getElementById(screenId);
        if (target) {
            target.classList.add('active');
            // Force game layout to flex
            if (screenId === 'screen-game') {
                target.style.display = 'flex';
                target.style.alignItems = 'stretch';
            }
        }
    }

    /**
     * Toggle API key visibility
     */
    function toggleApiKeyVisibility() {
        const input = document.getElementById('api-key');
        input.type = input.type === 'password' ? 'text' : 'password';
    }

    /**
     * Create room (Host)
     */
    async function createRoom() {
        const nickname = document.getElementById('host-nickname').value.trim();
        const apiKey = document.getElementById('api-key').value.trim();
        const aiModel = document.getElementById('ai-model').value.trim();

        if (!nickname) { UI.toast('請輸入你的暱稱', 'error'); return; }
        if (!apiKey) { UI.toast('請輸入 OpenRouter API Key', 'error'); return; }

        // Save settings
        localStorage.setItem(CONFIG.LS_API_KEY, apiKey);
        localStorage.setItem(CONFIG.LS_MODEL, aiModel || CONFIG.DEFAULT_MODEL);
        localStorage.setItem(CONFIG.LS_NICKNAME, nickname);

        // Set AI credentials
        AIService.setCredentials(apiKey, aiModel || CONFIG.DEFAULT_MODEL);

        // My player data
        myPlayerData = {
            nickname: nickname,
            avatar: CONFIG.AVATARS[0],
            isHost: true
        };

        try {
            UI.toast('正在建立房間...', 'info');
            const roomCode = await Network.createHost();

            // Add myself to lobby
            lobbyPlayers = [{ ...myPlayerData, peerId: Network.myPeerId }];

            // Show lobby
            showScreen('screen-lobby');
            document.getElementById('lobby-host-controls').style.display = 'block';

            // Show join URL for players
            const joinUrl = window.location.origin + window.location.pathname;
            document.getElementById('lobby-join-url').textContent = joinUrl;

            // Generate QR Code with join URL
            generateQRCode(joinUrl);

            // Render players
            UI.renderLobbyPlayers(lobbyPlayers, maxPlayers);

            UI.toast('房間建立成功！等待玩家加入', 'success');

        } catch (err) {
            UI.toast('建立房間失敗：' + err.message, 'error');
            console.error('[App] Create room failed:', err);
        }
    }

    /**
     * Generate QR Code for room
     */
    function generateQRCode(joinUrl) {
        const container = document.getElementById('qr-code-container');
        if (!container || typeof QRCode === 'undefined') return;

        container.innerHTML = '';

        const canvas = document.createElement('canvas');
        container.appendChild(canvas);

        QRCode.toCanvas(canvas, joinUrl, {
            width: 200,
            margin: 2,
            color: {
                dark: '#eaeaea',
                light: '#1a1a2e'
            }
        });
    }

    /**
     * Join room (Client)
     */
    async function joinRoom() {
        const nickname = document.getElementById('join-nickname').value.trim();
        const roomCode = 'MEOW-ROOM';

        if (!nickname) { UI.toast('請輸入你的暱稱', 'error'); return; }

        localStorage.setItem(CONFIG.LS_NICKNAME, nickname);

        myPlayerData = {
            nickname: nickname,
            avatar: CONFIG.AVATARS[1 + Math.floor(Math.random() * (CONFIG.AVATARS.length - 1))],
            isHost: false
        };

        const statusEl = document.getElementById('join-status');

        try {
            statusEl.className = 'status-message info';
            statusEl.textContent = '正在連線至房間...';

            await Network.connectToHost(roomCode, myPlayerData);

            statusEl.className = 'status-message success';
            statusEl.textContent = '連線成功！等待房主開始遊戲...';

            // Show lobby
            showScreen('screen-lobby');
            document.getElementById('lobby-join-url').textContent = window.location.origin + window.location.pathname;
            document.getElementById('lobby-host-controls').style.display = 'none';

        } catch (err) {
            statusEl.className = 'status-message error';
            statusEl.textContent = '連線失敗：' + err.message;
            console.error('[App] Join room failed:', err);
        }
    }

    /**
     * Copy room code to clipboard
     */
    function copyRoomCode() {
        const url = document.getElementById('lobby-join-url').textContent;
        navigator.clipboard.writeText(url).then(() => {
            UI.toast('連線網址已複製！', 'success');
        }).catch(() => {
            UI.toast('複製失敗，請手動複製', 'error');
        });
    }

    /**
     * Handle player join (host only)
     * Supports reconnection: if a player with the same nickname joins during a game,
     * restore their previous state.
     */
    function handlePlayerJoin(peerId, playerData) {
        const phase = GameState.getPhase();

        // Game is in progress - check for reconnection
        if (phase === GameState.PHASE.PLAYING || phase === GameState.PHASE.VOTING) {
            const state = GameState.getState();
            const existingPlayer = state.players.find(
                p => p.name === playerData.nickname
            );

            if (existingPlayer) {
                // Reconnection! Update peerId
                existingPlayer.peerId = peerId;

                // Find the matching lobbyPlayer and update peerId
                const lobbyP = lobbyPlayers.find(p => p.nickname === playerData.nickname);
                if (lobbyP) lobbyP.peerId = peerId;

                // Build a sanitized story for this player
                const storyData = state.story;
                const charIdx = state.players.indexOf(existingPlayer);
                const char = storyData.characters[charIdx];

                const playerStory = {
                    ...storyData,
                    characters: storyData.characters.map((c, cidx) => ({
                        ...c,
                        private_secret: cidx === charIdx ? c.private_secret : '',
                        is_killer: cidx === charIdx ? c.is_killer : false,
                        motive: cidx === charIdx ? c.motive : ''
                    })),
                    backstory: char && char.is_killer ? storyData.backstory : ''
                };

                // Send full game state to reconnecting player
                Network.sendToPeer(peerId, {
                    type: CONFIG.MSG.RECONNECT_OK,
                    data: {
                        story: playerStory,
                        players: lobbyPlayers,
                        myPeerId: peerId,
                        syncState: GameState.exportSyncState(),
                        chatHistory: state.chatMessages.slice(-30)
                    }
                });

                UI.toast(`${playerData.nickname} reconnected!`, 'success');
                UI.addChatMessage('system', `${existingPlayer.characterName} reconnected`);
                Network.broadcast({
                    type: CONFIG.MSG.NARRATOR,
                    data: { text: `${existingPlayer.characterName} reconnected`, msgType: 'system' }
                }, peerId);
                return;
            }

            // Not a known player during active game - convert to spectator
            convertToSpectator(peerId, playerData);
            return;
        }

        // Normal lobby join
        if (lobbyPlayers.length >= maxPlayers) {
            // Room is full - convert to spectator
            convertToSpectator(peerId, playerData);
            return;
        }

        // Assign avatar
        const usedAvatars = lobbyPlayers.map(p => p.avatar);
        const availableAvatar = CONFIG.AVATARS.find(a => !usedAvatars.includes(a)) || '🐱';
        playerData.avatar = availableAvatar;
        playerData.peerId = peerId;

        lobbyPlayers.push(playerData);

        UI.toast(`${playerData.nickname} joined!`, 'success');
        UI.renderLobbyPlayers(lobbyPlayers, maxPlayers);

        // Broadcast updated player list to everyone
        Network.broadcast({
            type: CONFIG.MSG.PLAYER_LIST,
            data: { players: lobbyPlayers, maxPlayers }
        });
    }

    /**
     * Handle player leave
     */
    function handlePlayerLeave(peerId, playerData, wasSpectator) {
        // Check if this was a spectator
        if (wasSpectator || spectatorPeers.has(peerId)) {
            spectatorPeers.delete(peerId);
            Network.removeSpectator(peerId);
            if (Network.isHost) {
                broadcastSpectatorCount();
            }
            return;
        }

        lobbyPlayers = lobbyPlayers.filter(p => p.peerId !== peerId);

        if (playerData) {
            UI.toast(`${playerData.nickname} 離開了房間`, 'info');
        }

        UI.renderLobbyPlayers(lobbyPlayers, maxPlayers);

        // Broadcast updated list
        if (Network.isHost) {
            Network.broadcast({
                type: CONFIG.MSG.PLAYER_LIST,
                data: { players: lobbyPlayers, maxPlayers }
            });
        }
    }

    /**
     * Convert a joining player to spectator mode (host only)
     */
    function convertToSpectator(peerId, playerData) {
        Network.addSpectator(peerId);
        spectatorPeers.add(peerId);

        const phase = GameState.getPhase();
        const isGameActive = phase === GameState.PHASE.PLAYING || phase === GameState.PHASE.VOTING;

        if (isGameActive) {
            const state = GameState.getState();
            Network.sendToPeer(peerId, {
                type: SPECTATOR_MSG.SPECTATOR_ACCEPT,
                data: {
                    mode: 'game',
                    spectatorCount: spectatorPeers.size,
                    gameState: {
                        phase: state.phase,
                        theme: state.story?.theme || '',
                        players: state.players.map(p => ({
                            characterName: p.characterName,
                            avatar: p.avatar,
                            isAlive: p.isAlive,
                            location: p.location
                        })),
                        locations: state.map,
                        chatHistory: state.chatMessages
                            .filter(msg => msg.type !== 'private')
                            .slice(-30)
                    }
                }
            });
        } else {
            // Lobby is full — spectate the lobby
            Network.sendToPeer(peerId, {
                type: SPECTATOR_MSG.SPECTATOR_ACCEPT,
                data: {
                    mode: 'lobby',
                    spectatorCount: spectatorPeers.size,
                    lobbyState: {
                        players: lobbyPlayers,
                        maxPlayers: maxPlayers
                    }
                }
            });
        }

        broadcastSpectatorCount();
        UI.toast(`${playerData.nickname} joined as spectator`, 'info');
    }

    /**
     * Broadcast spectator count to all connected peers (host only)
     */
    function broadcastSpectatorCount() {
        const count = spectatorPeers.size;
        Network.broadcast({
            type: SPECTATOR_MSG.SPECTATOR_COUNT,
            data: { count }
        });
        // Update host's own display
        spectatorCount = count;
        updateSpectatorCountDisplay();
    }

    /**
     * Initialize spectator lobby view (client side)
     */
    function initSpectatorLobbyView(lobbyState) {
        lobbyPlayers = lobbyState.players;
        maxPlayers = lobbyState.maxPlayers;
        document.getElementById('lobby-host-controls').style.display = 'none';
        UI.renderLobbyPlayers(lobbyPlayers, maxPlayers);
        showSpectatorBadge('lobby');
        updateSpectatorCountDisplay();
    }

    /**
     * Initialize spectator game view (client side)
     */
    function initSpectatorGameView(gameState) {
        showScreen('screen-game');

        const spectatorStory = {
            theme: gameState.theme,
            intro: '',
            map: gameState.locations,
            characters: gameState.players.map(p => ({
                id: p.characterName,
                name: p.characterName,
                public_desc: '',
                private_secret: '',
                is_killer: false,
                motive: ''
            }))
        };

        const spectatorPlayers = gameState.players.map(p => ({
            nickname: p.characterName,
            avatar: p.avatar,
            peerId: 'spectator'
        }));

        Game.initSpectator(spectatorStory, spectatorPlayers, gameState);
        showSpectatorBadge('game');
        updateSpectatorCountDisplay();

        // Replay chat history
        if (gameState.chatHistory) {
            gameState.chatHistory.forEach(msg => {
                UI.addChatMessage(msg.type || 'system', msg.content || '', msg.sender || '', msg.avatar || '');
            });
        }
    }

    /**
     * Show spectator badge on header
     */
    function showSpectatorBadge(screen) {
        if (screen === 'game') {
            const header = document.getElementById('chat-room-title');
            if (header && !document.getElementById('spectator-badge')) {
                const badge = document.createElement('span');
                badge.id = 'spectator-badge';
                badge.className = 'spectator-badge';
                badge.textContent = '👁️ 觀戰模式';
                header.appendChild(badge);
            }
        } else if (screen === 'lobby') {
            const header = document.querySelector('.lobby-header h2');
            if (header && !document.getElementById('spectator-badge')) {
                const badge = document.createElement('span');
                badge.id = 'spectator-badge';
                badge.className = 'spectator-badge';
                badge.textContent = '👁️ 觀戰中';
                header.appendChild(badge);
            }
        }
    }

    /**
     * Update spectator count display on screen
     */
    function updateSpectatorCountDisplay() {
        // Lobby screen
        const lobbyEl = document.getElementById('spectator-count-lobby');
        if (lobbyEl) {
            if (spectatorCount > 0) {
                lobbyEl.textContent = `👁️ ${spectatorCount} 人觀看中`;
                lobbyEl.style.display = 'inline-block';
            } else {
                lobbyEl.style.display = 'none';
            }
        }

        // Game screen
        const gameEl = document.getElementById('spectator-count-game');
        if (gameEl) {
            if (spectatorCount > 0) {
                gameEl.textContent = `👁️ ${spectatorCount}`;
                gameEl.style.display = 'inline-block';
            } else {
                gameEl.style.display = 'none';
            }
        }
    }

    /**
     * Start the game (host only)
     */
    /**
     * Show/update script generation progress
     */
    function showScriptProgress(percent, phase, elapsedSec) {
        const overlay = document.getElementById('script-progress-overlay');
        if (!overlay) return;
        overlay.style.display = 'flex';

        const bar = document.getElementById('script-progress-bar');
        const percentEl = document.getElementById('script-progress-percent');
        const timeEl = document.getElementById('script-progress-time');
        const phaseEl = document.getElementById('script-progress-phase');

        if (bar) bar.style.width = percent + '%';
        if (percentEl) percentEl.textContent = Math.round(percent) + '%';
        if (phaseEl) phaseEl.textContent = phase;

        if (timeEl) {
            if (percent > 5 && elapsedSec > 2) {
                const estimatedTotal = elapsedSec / (percent / 100);
                const remaining = Math.max(0, Math.round(estimatedTotal - elapsedSec));
                timeEl.textContent = `預估剩餘時間：${remaining} 秒`;
            } else {
                timeEl.textContent = '預估剩餘時間：計算中...';
            }
        }
    }

    function hideScriptProgress() {
        const overlay = document.getElementById('script-progress-overlay');
        if (overlay) overlay.style.display = 'none';
    }

    async function startGame() {
        if (lobbyPlayers.length < CONFIG.MIN_PLAYERS) {
            UI.toast(`至少需要 ${CONFIG.MIN_PLAYERS} 位玩家才能開始`, 'error');
            return;
        }

        const startBtn = document.getElementById('btn-start-game');
        startBtn.disabled = true;
        startBtn.textContent = '🔄 AI 正在創作劇本...';

        // Show progress bar for host
        const startTime = Date.now();
        showScriptProgress(0, '正在喚醒 AI 編劇...', 0);

        // Broadcast progress to all clients
        function broadcastProgress(percent, phase) {
            const elapsedSec = (Date.now() - startTime) / 1000;
            showScriptProgress(percent, phase, elapsedSec);
            Network.broadcast({
                type: CONFIG.MSG.SCRIPT_PROGRESS,
                data: { percent, phase, elapsedSec }
            });
        }

        // Simulate progress stages while waiting for AI
        const progressPhases = [
            { at: 5, phase: '正在分析玩家角色組合...' },
            { at: 15, phase: '正在構思核心事件與動機...' },
            { at: 25, phase: '正在編織角色間的恩怨情仇...' },
            { at: 40, phase: '正在設計懸疑線索鏈...' },
            { at: 55, phase: '正在撰寫百億級劇本細節...' },
            { at: 70, phase: '正在打磨角色秘密與伏筆...' },
            { at: 82, phase: '正在建構場景地圖...' },
            { at: 90, phase: '最終潤飾中，即將完成...' }
        ];

        let currentPhaseIdx = 0;
        let currentPercent = 0;
        const progressInterval = setInterval(() => {
            const elapsed = (Date.now() - startTime) / 1000;
            // Auto-advance progress based on time (estimate ~30-60s for AI)
            const timePercent = Math.min(92, (elapsed / 50) * 92);

            // Also advance by phases
            if (currentPhaseIdx < progressPhases.length) {
                const nextPhase = progressPhases[currentPhaseIdx];
                if (timePercent >= nextPhase.at || elapsed > (currentPhaseIdx + 1) * 5) {
                    currentPercent = Math.max(currentPercent, nextPhase.at);
                    broadcastProgress(currentPercent, nextPhase.phase);
                    currentPhaseIdx++;
                } else {
                    // Smooth increment between phases
                    currentPercent = Math.max(currentPercent, Math.min(timePercent, nextPhase.at - 1));
                    broadcastProgress(currentPercent, progressPhases[Math.max(0, currentPhaseIdx - 1)]?.phase || '正在創作中...');
                }
            }
        }, 1500);

        try {
            // Call AI to generate story
            const playerNames = lobbyPlayers.map(p => p.nickname);
            const storyData = await AIService.generateStory(lobbyPlayers.length, playerNames);

            clearInterval(progressInterval);
            broadcastProgress(95, '劇本生成完成！正在分配角色...');

            // ===== Validate and fix character data =====
            if (!storyData.characters || !Array.isArray(storyData.characters)) {
                throw new Error('AI 未回傳角色資料');
            }

            // Trim to player count if AI returned extra
            if (storyData.characters.length > lobbyPlayers.length) {
                storyData.characters = storyData.characters.slice(0, lobbyPlayers.length);
            }

            if (storyData.characters.length < lobbyPlayers.length) {
                throw new Error(`AI 回傳的角色數量不足：需要 ${lobbyPlayers.length} 個，只收到 ${storyData.characters.length} 個`);
            }

            // Ensure every character has a unique id
            const usedIds = new Set();
            storyData.characters.forEach((char, idx) => {
                if (!char.id || usedIds.has(char.id)) {
                    char.id = `char_${idx + 1}`;
                }
                usedIds.add(char.id);
            });

            // Ensure exactly one killer
            const killers = storyData.characters.filter(c => c.is_killer === true);
            if (killers.length === 0) {
                // No killer assigned — pick a random non-first character
                const killerIdx = 1 + Math.floor(Math.random() * (storyData.characters.length - 1));
                storyData.characters[killerIdx].is_killer = true;
                console.warn('[App] No killer in AI response, forced char index', killerIdx);
            } else if (killers.length > 1) {
                // Multiple killers — keep only the first one
                let foundFirst = false;
                storyData.characters.forEach(c => {
                    if (c.is_killer) {
                        if (foundFirst) {
                            c.is_killer = false;
                        }
                        foundFirst = true;
                    }
                });
                console.warn('[App] Multiple killers in AI response, kept only first');
            }

            // Ensure every character has required fields
            storyData.characters.forEach((char, idx) => {
                if (!char.name) char.name = `角色${idx + 1}`;
                if (!char.public_desc) char.public_desc = '身份不明的神秘人物';
                if (!char.private_secret) char.private_secret = '你隱約記得一些過去的事，但選擇了沉默。';
                if (!char.motive) char.motive = '';
                // Map player_name to ensure correct match
                char.player_name = lobbyPlayers[idx].nickname;
            });

            // Prepare per-player data
            lobbyPlayers.forEach((player, idx) => {
                const char = storyData.characters[idx];
                player.characterId = char.id;
                player.characterName = char.name;
            });

            broadcastProgress(100, '準備進入遊戲...');

            // Brief delay to show 100%
            await new Promise(r => setTimeout(r, 800));
            hideScriptProgress();
            Network.broadcast({ type: CONFIG.MSG.SCRIPT_PROGRESS, data: { percent: 100, phase: 'done' } });

            // Switch to game screen locally
            showScreen('screen-game');

            // Initialize game for host
            Game.init(storyData, lobbyPlayers, Network.myPeerId);

            // Send game start to each player with their specific data
            lobbyPlayers.forEach((player, idx) => {
                if (player.peerId === Network.myPeerId) return; // skip self

                const char = storyData.characters[idx];

                // Create a sanitized story for this player
                // (hide other players' private secrets and killer identity from non-killers)
                const playerStory = {
                    ...storyData,
                    characters: storyData.characters.map((c, cidx) => ({
                        ...c,
                        private_secret: cidx === idx ? c.private_secret : '',
                        is_killer: cidx === idx ? c.is_killer : false,
                        motive: cidx === idx ? c.motive : ''
                    })),
                    backstory: char.is_killer ? storyData.backstory : ''
                };

                Network.sendToPeer(player.peerId, {
                    type: CONFIG.MSG.GAME_START,
                    data: {
                        story: playerStory,
                        players: lobbyPlayers,
                        myPeerId: player.peerId
                    }
                });
            });

            // Notify lobby spectators to transition to game view
            if (spectatorPeers.size > 0) {
                const state = GameState.getState();
                spectatorPeers.forEach(specPeerId => {
                    Network.sendToPeer(specPeerId, {
                        type: SPECTATOR_MSG.SPECTATOR_ACCEPT,
                        data: {
                            mode: 'game',
                            spectatorCount: spectatorPeers.size,
                            gameState: {
                                phase: state.phase,
                                theme: storyData.theme || '',
                                players: state.players.map(p => ({
                                    characterName: p.characterName,
                                    avatar: p.avatar,
                                    isAlive: p.isAlive,
                                    location: p.location
                                })),
                                locations: state.map,
                                chatHistory: []
                            }
                        }
                    });
                });
            }

        } catch (err) {
            clearInterval(progressInterval);
            hideScriptProgress();
            Network.broadcast({ type: CONFIG.MSG.SCRIPT_PROGRESS, data: { percent: 0, phase: 'error' } });
            console.error('[App] Start game failed:', err);
            UI.toast('遊戲啟動失敗：' + err.message, 'error');
            startBtn.disabled = false;
            startBtn.textContent = '⚔️ 所有人已就位，開始遊戲！';
        }
    }

    /**
     * Unified message handler for all network messages (both host and client)
     */
    function setupMessageHandler() {
        Network.onMessage((from, message) => {
            const { type, data } = message;

            switch (type) {
                case CONFIG.MSG.PLAYER_LIST:
                    lobbyPlayers = data.players;
                    maxPlayers = data.maxPlayers;
                    UI.renderLobbyPlayers(lobbyPlayers, maxPlayers);
                    break;

                case CONFIG.MSG.SCRIPT_PROGRESS:
                    if (data.phase === 'done' || data.phase === 'error') {
                        hideScriptProgress();
                    } else {
                        showScriptProgress(data.percent, data.phase, data.elapsedSec || 0);
                    }
                    break;

                case CONFIG.MSG.GAME_START:
                    hideScriptProgress();
                    showScreen('screen-game');
                    Game.init(data.story, data.players, data.myPeerId);
                    break;

                case CONFIG.MSG.RECONNECT_OK:
                    showScreen('screen-game');
                    Game.init(data.story, data.players, data.myPeerId);
                    // Restore synced state (positions, alive status, etc.)
                    if (data.syncState) {
                        GameState.importSyncState(data.syncState);
                        Game.renderGameUI();
                    }
                    // Replay recent chat history
                    if (data.chatHistory) {
                        data.chatHistory.forEach(msg => {
                            UI.addChatMessage(msg.type || 'system', msg.content || '', msg.sender || '', msg.avatar || '');
                        });
                    }
                    UI.addChatMessage('system', 'Reconnected successfully! Game resumed.');
                    break;

                case CONFIG.MSG.PLAYER_KICK:
                    UI.toast(data.reason || '你被踢出房間', 'error');
                    showScreen('screen-join');
                    break;

                case SPECTATOR_MSG.SPECTATOR_ACCEPT:
                    isSpectator = true;
                    spectatorCount = data.spectatorCount || 0;
                    if (data.mode === 'game' && data.gameState) {
                        initSpectatorGameView(data.gameState);
                    } else if (data.mode === 'lobby' && data.lobbyState) {
                        showScreen('screen-lobby');
                        initSpectatorLobbyView(data.lobbyState);
                    }
                    break;

                case SPECTATOR_MSG.SPECTATOR_COUNT:
                    spectatorCount = data.count;
                    updateSpectatorCountDisplay();
                    break;

                default:
                    Game.handleNetworkMessage(from, message);
                    break;
            }
        });
    }

    // Initialize on DOM ready
    document.addEventListener('DOMContentLoaded', () => {
        init();
        setupMessageHandler();
    });

    return {
        showScreen,
        toggleApiKeyVisibility,
        createRoom,
        joinRoom,
        copyRoomCode,
        startGame,
        get isSpectator() { return isSpectator; }
    };
})();

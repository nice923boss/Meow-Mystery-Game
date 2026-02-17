/* ============================================
   Game Logic - Main Game Loop
   製作人：喵魔人
   ============================================ */

const Game = (() => {
    let sidebarOpen = true;
    let isProcessing = false;
    let isSpectatorMode = false;

    /**
     * Initialize game after receiving story data
     */
    function init(storyData, players, myPeerId) {
        GameState.initGame(storyData, players, myPeerId);

        const myPlayer = GameState.getMyPlayer();

        // Update UI
        UI.updatePlayerIdentity(myPlayer);
        renderGameUI();

        // Show story intro
        UI.addChatMessage('system', '🐾 喵魔人偵探社：百億懸疑劇本殺 ─ 遊戲開始！');
        UI.addChatMessage('narrator', storyData.intro || '故事開始了...');

        // Show character info
        if (myPlayer) {
            UI.addChatMessage('private',
                `你的角色：${myPlayer.characterName}\n\n` +
                `公開身份：${myPlayer.publicDesc}\n\n` +
                `🔒 私密秘密：${myPlayer.privateSecret}\n\n` +
                (myPlayer.isKiller ?
                    '⚠️ 你是兇手！你可以在地點設置陷阱或暗殺落單的玩家。\n殺到只剩2人即可獲勝！' :
                    '🕵️ 你是調查者！找出並投票淘汰兇手才能獲勝！')
            );
        }

        // Switch phase
        GameState.setPhase(GameState.PHASE.PLAYING);

        // Set chat room title
        document.getElementById('chat-room-title').textContent =
            `📖 ${storyData.theme || '謎霧莊園'}`;

        // Host: generate character introductions
        if (Network.isHost && storyData.characters) {
            generateAndBroadcastIntroductions(storyData.characters);
        }

    }

    /**
     * Initialize game in spectator mode (read-only view)
     */
    function initSpectator(storyData, players, gameState) {
        isSpectatorMode = true;

        GameState.initGame(storyData, players, null);
        GameState.setPhase(GameState.PHASE.PLAYING);

        // Apply alive/location state from snapshot
        if (gameState && gameState.players) {
            gameState.players.forEach((p, idx) => {
                const statePlayer = GameState.getState().players[idx];
                if (statePlayer) {
                    statePlayer.isAlive = p.isAlive;
                    statePlayer.location = p.location;
                }
            });
        }

        UI.updateSpectatorIdentity();
        renderGameUI();

        document.getElementById('chat-room-title').textContent =
            `📖 ${storyData.theme || '謎霧莊園'}`;

        // Hide all interactive elements
        const chatInput = document.querySelector('.chat-input-area');
        if (chatInput) chatInput.style.display = 'none';

        document.querySelectorAll('.action-buttons').forEach(el => {
            el.style.display = 'none';
        });

        const alertSection = document.querySelector('.sidebar-section-alert');
        if (alertSection) alertSection.style.display = 'none';

        document.getElementById('killer-panel').style.display = 'none';

        const locList = document.getElementById('location-list');
        if (locList) {
            locList.style.pointerEvents = 'none';
            locList.style.opacity = '0.7';
        }

        UI.addChatMessage('system', '👁️ 你正在觀戰模式，可以觀看遊戲但無法互動。');
    }

    /**
     * Generate character self-introductions and broadcast to all (host only)
     */
    async function generateAndBroadcastIntroductions(characters) {
        try {
            UI.addChatMessage('loading', '');
            const result = await AIService.generateIntroductions(characters);
            UI.removeLoading();

            if (result.introductions && Array.isArray(result.introductions)) {
                result.introductions.forEach(intro => {
                    // Find the player corresponding to this character
                    const player = GameState.getState().players.find(
                        p => p.id === intro.character_id
                    );
                    const avatar = player ? player.avatar : '🐱';
                    const name = intro.character_name || (player ? player.characterName : '???');

                    // Show on host
                    UI.addChatMessage('other', intro.speech, name, avatar);

                    // Broadcast to all clients
                    Network.broadcast({
                        type: CONFIG.MSG.CHAT,
                        data: {
                            playerId: intro.character_id,
                            playerName: name,
                            avatar: avatar,
                            text: intro.speech
                        }
                    });
                });
            }

            // Show narrator transition
            if (result.narrator_transition) {
                broadcastNarrative(result.narrator_transition);
            }

        } catch (err) {
            UI.removeLoading();
            console.error('[Game] Failed to generate introductions:', err);
            // Fallback: just show a system message
            UI.addChatMessage('system', '所有角色已就位，開始探索吧！');
        }
    }

    /**
     * Render all game UI elements
     */
    function renderGameUI() {
        const myPlayer = GameState.getMyPlayer();
        const state = GameState.getState();

        UI.renderLocations(
            GameState.getLocations(),
            myPlayer?.location,
            state.traps,
            myPlayer?.isKiller
        );

        UI.renderAlivePlayers(state.players, state.myPlayerId);
    }

    /**
     * Move to a location
     */
    async function moveTo(locationId) {
        if (isSpectatorMode || isProcessing) return;
        const myPlayer = GameState.getMyPlayer();
        if (!myPlayer || !myPlayer.isAlive) return;
        if (myPlayer.location === locationId) {
            UI.toast('你已經在這個地點了', 'info');
            return;
        }

        const location = GameState.getLocation(locationId);
        if (!location) return;

        isProcessing = true;

        // Update local state
        GameState.movePlayer(myPlayer.id, locationId);

        // Show move message once locally
        UI.addChatMessage('system', `你移動到了「${location.name}」`);
        renderGameUI();

        // Notify host/peers
        if (Network.isHost) {
            await hostProcessMove(myPlayer, location);
        } else {
            Network.sendToHost({
                type: CONFIG.MSG.MOVE,
                data: { playerId: myPlayer.id, locationId }
            });
        }

        isProcessing = false;
    }

    /**
     * Host: process a player's move
     */
    async function hostProcessMove(player, location) {
        // Broadcast move to all players
        Network.broadcast({
            type: CONFIG.MSG.MOVE,
            data: { playerId: player.id, locationId: location.id }
        });

        // Check for traps
        if (GameState.hasTrap(location.id) && !player.isKiller) {
            // Trap triggered!
            await handleTrapTrigger(player, location);
        } else {
            // Normal move narrative
            try {
                UI.addChatMessage('loading', '');
                const context = `玩家「${player.characterName}」移動到了「${location.name}」。${location.description || ''}
目前「${location.name}」有以下玩家：${GameState.getPlayersAtLocation(location.id).map(p => p.characterName).join('、')}`;

                const result = await AIService.processAction(context);
                UI.removeLoading();

                if (result.narrative) {
                    broadcastNarrative(result.narrative);
                }

                // Send private info
                if (result.private_info) {
                    sendPrivateInfo(result.private_info);
                }

                processStateUpdates(result.state_updates);
            } catch (err) {
                UI.removeLoading();
                console.error('[Game] AI error on move:', err);
            }
        }
    }

    /**
     * Handle trap trigger
     */
    async function handleTrapTrigger(victim, location) {
        const killer = GameState.getKiller();
        if (!killer) return;

        try {
            UI.addChatMessage('loading', '');
            const result = await AIService.generateDeathScene(
                victim.characterName,
                killer.characterName,
                location.name,
                '陷阱觸發'
            );
            UI.removeLoading();

            // Kill the player
            GameState.killPlayer(victim.id);
            GameState.removeTrap(location.id);

            // Show death on host locally
            UI.addChatMessage('death', result.narrative);

            // Broadcast death to clients (they will display it via DEATH handler)
            Network.broadcast({
                type: CONFIG.MSG.DEATH,
                data: {
                    victimId: victim.id,
                    narrative: result.narrative,
                    private_info: result.private_info
                }
            });

            // Send private info
            if (result.private_info) {
                sendPrivateInfo(result.private_info);
            }

            renderGameUI();
            checkAndHandleWinCondition();

        } catch (err) {
            UI.removeLoading();
            console.error('[Game] AI error on trap:', err);
        }
    }

    /**
     * Investigate current location
     */
    async function investigate() {
        if (isSpectatorMode || isProcessing) return;
        const myPlayer = GameState.getMyPlayer();
        if (!myPlayer || !myPlayer.isAlive) return;

        isProcessing = true;
        const location = GameState.getLocation(myPlayer.location);

        if (Network.isHost) {
            await hostProcessInvestigation(myPlayer, location);
        } else {
            Network.sendToHost({
                type: CONFIG.MSG.INVESTIGATE,
                data: { playerId: myPlayer.id, locationId: myPlayer.location }
            });
            UI.addChatMessage('system', `正在調查「${location.name}」...`);
        }

        isProcessing = false;
    }

    /**
     * Host: process investigation
     */
    async function hostProcessInvestigation(player, location) {
        try {
            UI.addChatMessage('loading', '');

            const gameContext = {
                alivePlayers: GameState.getAlivePlayers().map(p => p.characterName),
                deadPlayers: GameState.getDeadPlayers().map(p => p.characterName),
                clues: GameState.getState().cluesFound
            };

            const result = await AIService.processInvestigation(
                player.id, player.characterName, location.name, gameContext
            );
            UI.removeLoading();

            if (result.narrative) {
                broadcastNarrative(result.narrative);
            }

            if (result.private_info) {
                sendPrivateInfo(result.private_info);
            }

            processStateUpdates(result.state_updates);

        } catch (err) {
            UI.removeLoading();
            console.error('[Game] AI error on investigate:', err);
            UI.addChatMessage('system', '調查暫時沒有發現...');
        }
    }

    /**
     * View clues found so far
     */
    function talkToNPC() {
        if (isSpectatorMode) return;
        const clues = GameState.getState().cluesFound;
        if (clues.length === 0) {
            UI.addChatMessage('private', '目前還沒有發現任何線索。試著調查不同的地點吧！');
        } else {
            UI.addChatMessage('private', '📋 已發現的線索：\n\n' + clues.map((c, i) => `${i + 1}. ${c}`).join('\n'));
        }
    }

    /**
     * Set trap (killer only)
     */
    async function setTrap() {
        if (isSpectatorMode || isProcessing) return;
        const myPlayer = GameState.getMyPlayer();
        if (!myPlayer || !myPlayer.isKiller || !myPlayer.isAlive) return;

        const location = GameState.getLocation(myPlayer.location);
        if (!location) return;

        if (GameState.hasTrap(myPlayer.location)) {
            UI.toast('此地已經有陷阱了', 'info');
            return;
        }

        // Check if other players are at same location (can't set trap if watched)
        const othersHere = GameState.getPlayersAtLocation(myPlayer.location)
            .filter(p => p.id !== myPlayer.id);
        if (othersHere.length > 0) {
            UI.toast('有其他人在場，無法設置陷阱！', 'error');
            return;
        }

        isProcessing = true;

        GameState.setTrap(myPlayer.location, myPlayer.id, `${location.name}的致命陷阱`);

        if (Network.isHost) {
            // Silently set trap, only broadcast to host state
            UI.addChatMessage('private', `⚠️ 你在「${location.name}」設置了陷阱。下一個非兇手角色進入此地將會觸發陷阱。`);
        } else {
            Network.sendToHost({
                type: CONFIG.MSG.SET_TRAP,
                data: { playerId: myPlayer.id, locationId: myPlayer.location }
            });
            UI.addChatMessage('private', `⚠️ 你在「${location.name}」設置了陷阱。`);
        }

        renderGameUI();
        isProcessing = false;
    }

    /**
     * Attempt to kill (killer only, must be alone with victim)
     */
    async function attemptKill() {
        if (isSpectatorMode || isProcessing) return;
        const myPlayer = GameState.getMyPlayer();
        if (!myPlayer || !myPlayer.isKiller || !myPlayer.isAlive) return;

        const playersHere = GameState.getPlayersAtLocation(myPlayer.location)
            .filter(p => p.id !== myPlayer.id && p.isAlive);

        if (playersHere.length === 0) {
            UI.toast('此地沒有其他人可以暗殺', 'error');
            return;
        }

        if (playersHere.length > 1) {
            UI.toast('有太多人在場，無法暗殺！需要與目標獨處', 'error');
            return;
        }

        // Exactly one other player - attempt kill
        const victim = playersHere[0];
        isProcessing = true;

        if (Network.isHost) {
            await hostProcessKill(myPlayer, victim);
        } else {
            Network.sendToHost({
                type: CONFIG.MSG.ATTEMPT_KILL,
                data: { killerId: myPlayer.id, victimId: victim.id }
            });
        }

        isProcessing = false;
    }

    /**
     * Host: process direct kill
     */
    async function hostProcessKill(killer, victim) {
        const location = GameState.getLocation(killer.location);

        try {
            UI.addChatMessage('loading', '');
            const result = await AIService.generateDeathScene(
                victim.characterName,
                killer.characterName,
                location.name,
                '兇手趁獨處時暗殺'
            );
            UI.removeLoading();

            GameState.killPlayer(victim.id);

            // Show death on host locally
            UI.addChatMessage('death', result.narrative);

            // Broadcast death to clients
            Network.broadcast({
                type: CONFIG.MSG.DEATH,
                data: {
                    victimId: victim.id,
                    narrative: result.narrative,
                    private_info: result.private_info
                }
            });

            if (result.private_info) {
                sendPrivateInfo(result.private_info);
            }

            renderGameUI();
            checkAndHandleWinCondition();

        } catch (err) {
            UI.removeLoading();
            console.error('[Game] AI error on kill:', err);
        }
    }

    /**
     * Send a chat message
     */
    function sendMessage() {
        if (isSpectatorMode) return;
        const input = document.getElementById('chat-input');
        const text = input.value.trim();
        if (!text) return;

        const myPlayer = GameState.getMyPlayer();
        if (!myPlayer) return;

        input.value = '';

        // Show locally
        UI.addChatMessage('self', text, myPlayer.characterName, myPlayer.avatar);

        // Send to others
        const msgData = {
            type: CONFIG.MSG.CHAT,
            data: {
                playerId: myPlayer.id,
                playerName: myPlayer.characterName,
                avatar: myPlayer.avatar,
                text: text
            }
        };

        if (Network.isHost) {
            Network.broadcast(msgData);

            // Optionally have AI respond to chat
            if (text.startsWith('/') || text.includes('?') || text.includes('？')) {
                handleAIChat(myPlayer, text);
            }
        } else {
            Network.sendToHost(msgData);
        }
    }

    /**
     * AI responds to player chat (host only)
     */
    async function handleAIChat(player, text) {
        try {
            UI.addChatMessage('loading', '');
            const context = `玩家「${player.characterName}」（位於「${GameState.getLocation(player.location)?.name || '未知'}」）說了：「${text}」
請以旁白身份回應，可以提供環境描述、氣氛營造或提示。`;

            const result = await AIService.processAction(context);
            UI.removeLoading();

            if (result.narrative) {
                broadcastNarrative(result.narrative);
            }
            if (result.private_info) {
                sendPrivateInfo(result.private_info);
            }
            processStateUpdates(result.state_updates);

        } catch (err) {
            UI.removeLoading();
        }
    }

    /**
     * Open accusation modal
     */
    function openAccusation() {
        if (isSpectatorMode) return;
        const myPlayer = GameState.getMyPlayer();
        if (!myPlayer || !myPlayer.isAlive) return;

        if (GameState.getPhase() === GameState.PHASE.VOTING) {
            UI.toast('目前正在投票中', 'info');
            return;
        }

        UI.renderSuspectList(GameState.getState().players, myPlayer.id);
        UI.clearSelectedSuspect();
        document.getElementById('accusation-reason').value = '';
        document.getElementById('modal-accusation').style.display = 'flex';
    }

    /**
     * Close accusation modal
     */
    function closeAccusation() {
        document.getElementById('modal-accusation').style.display = 'none';
    }

    /**
     * Submit accusation
     */
    function submitAccusation() {
        const suspectId = UI.getSelectedSuspect();
        const reason = document.getElementById('accusation-reason').value.trim();

        if (!suspectId) {
            UI.toast('請選擇你懷疑的對象', 'error');
            return;
        }
        if (!reason) {
            UI.toast('請填寫懷疑的原因', 'error');
            return;
        }

        const myPlayer = GameState.getMyPlayer();
        const suspect = GameState.getPlayerById(suspectId);

        closeAccusation();

        // Start vote
        const voteData = {
            type: CONFIG.MSG.VOTE_START,
            data: {
                accuserId: myPlayer.id,
                accuserName: myPlayer.characterName,
                accusedId: suspectId,
                accusedName: suspect.characterName,
                reason: reason
            }
        };

        if (Network.isHost) {
            GameState.startVote(myPlayer.id, suspectId, reason);
            Network.broadcast(voteData);
            handleVoteStart(voteData.data);
        } else {
            Network.sendToHost(voteData);
            // Show vote UI locally for the accuser client
            handleVoteStart(voteData.data);
        }
    }

    /**
     * Handle vote start
     */
    function handleVoteStart(data) {
        UI.addChatMessage('vote',
            `${data.accuserName} 發起了投票：懷疑「${data.accusedName}」是兇手！\n理由：${data.reason}`);

        // Spectators only see the chat message, not the voting modal
        if (isSpectatorMode) return;

        const myPlayer = GameState.getMyPlayer();
        if (!myPlayer || !myPlayer.isAlive) return;

        // Show voting modal
        const isAccused = data.accusedId === myPlayer.id;
        UI.showVotingModal(data.accuserName, data.accusedName, data.reason, isAccused);

        // If I'm the accuser, auto-vote agree
        if (data.accuserId === myPlayer.id) {
            vote(true);
        }
    }

    /**
     * Cast vote
     */
    function vote(agree) {
        if (isSpectatorMode) return;
        const myPlayer = GameState.getMyPlayer();
        if (!myPlayer) return;

        // Accused player cannot vote
        const currentVote = GameState.getState().currentVote;
        if (currentVote && currentVote.accusedId === myPlayer.id) return;

        // Hide vote buttons
        document.getElementById('voting-actions').style.display = 'none';

        const voteMsg = {
            type: CONFIG.MSG.VOTE_CAST,
            data: {
                playerId: myPlayer.id,
                playerName: myPlayer.characterName,
                agree: agree
            }
        };

        if (Network.isHost) {
            GameState.castVote(myPlayer.id, agree);
            Network.broadcast(voteMsg);
            UI.addChatMessage('system', `${myPlayer.characterName} 投了${agree ? '同意' : '反對'}票`);
            checkVoteResult();
        } else {
            Network.sendToHost(voteMsg);
            // Show own vote locally
            UI.addChatMessage('system', `${myPlayer.characterName} 投了${agree ? '同意' : '反對'}票`);
        }
    }

    /**
     * Check if all votes are in (host only)
     * Auto-casts agree votes for offline/disconnected players to prevent deadlock
     */
    function checkVoteResult() {
        // Auto-vote agree for offline players
        const state = GameState.getState();
        if (state.currentVote) {
            const alivePlayers = GameState.getAlivePlayers();
            const voters = alivePlayers.filter(p => p.id !== state.currentVote.accusedId);
            voters.forEach(player => {
                // Skip if already voted
                if (state.currentVote.votes.hasOwnProperty(player.id)) return;
                // Skip host (host is always online)
                if (player.peerId === Network.myPeerId) return;
                // Check if peer is disconnected
                if (!Network.isPeerConnected(player.peerId)) {
                    GameState.castVote(player.id, true);
                    UI.addChatMessage('system', `${player.characterName} 已離線，自動視為同意票`);
                    Network.broadcast({
                        type: CONFIG.MSG.VOTE_CAST,
                        data: {
                            playerId: player.id,
                            playerName: player.characterName,
                            agree: true
                        }
                    });
                }
            });
        }

        const result = GameState.getVoteResult();
        if (!result) return;

        UI.updateVotingStatus(result);

        // Broadcast status
        Network.broadcast({
            type: CONFIG.MSG.VOTE_CAST,
            data: {
                status: result
            }
        });

        if (result.allVoted) {
            finishVote(result);
        }
    }

    /**
     * Finish the vote (host only)
     */
    async function finishVote(result) {
        const state = GameState.getState();
        const accused = GameState.getPlayerById(state.currentVote.accusedId);

        const voteResultData = {
            type: CONFIG.MSG.VOTE_RESULT,
            data: {
                passed: result.passed,
                accusedId: state.currentVote.accusedId,
                accusedName: accused.characterName,
                agreeCount: result.agreeCount,
                disagreeCount: result.disagreeCount
            }
        };

        if (result.passed) {
            // Eliminate the accused
            GameState.killPlayer(accused.id);

            UI.addChatMessage('death',
                `投票結果：${result.agreeCount} 票同意 / ${result.disagreeCount} 票反對\n` +
                `「${accused.characterName}」被淘汰了！`);

            Network.broadcast(voteResultData);

            // Check if accused was the killer
            if (accused.isKiller) {
                // Innocents win!
                await handleInnocentsWin(accused);
            } else {
                UI.addChatMessage('system', `「${accused.characterName}」不是兇手...兇手仍在潛伏中！`);
                GameState.endVote();
                checkAndHandleWinCondition();
            }
        } else {
            UI.addChatMessage('vote',
                `投票結果：${result.agreeCount} 票同意 / ${result.disagreeCount} 票反對\n` +
                `未達半數，投票未通過。「${accused.characterName}」繼續留下。`);

            Network.broadcast(voteResultData);
            GameState.endVote();
        }

        UI.hideVotingModal();
        renderGameUI();
    }

    /**
     * Handle innocents win
     */
    async function handleInnocentsWin(killer) {
        GameState.setPhase(GameState.PHASE.GAME_OVER);

        try {
            UI.addChatMessage('loading', '');
            const result = await AIService.generateArrestScene(
                killer.characterName,
                `兇手是${killer.characterName}，動機：${killer.motive || '未知'}`
            );
            UI.removeLoading();

            const narrative = result.narrative || '兇手被逮捕了...';

            Network.broadcast({
                type: CONFIG.MSG.GAME_OVER,
                data: { result: 'innocents_win', narrative }
            });

            UI.addChatMessage('narrator', narrative);

            setTimeout(() => {
                UI.showGameOver('innocents_win', narrative);
            }, 5000);

        } catch (err) {
            UI.removeLoading();
            UI.showGameOver('innocents_win', '🎉 兇手被成功淘汰！生存者獲得了勝利！');
        }
    }

    /**
     * Handle killer wins
     */
    async function handleKillerWins() {
        GameState.setPhase(GameState.PHASE.GAME_OVER);

        try {
            UI.addChatMessage('loading', '');
            const killer = GameState.getKiller();
            const storyContext = `兇手「${killer.characterName}」殺到只剩自己和最後一名倖存者。
故事背景：${GameState.getState().story?.backstory || ''}
兇手動機：${killer.motive || ''}`;

            const result = await AIService.generateKillerReveal(storyContext);
            UI.removeLoading();

            const narrative = result.narrative || '兇手攤牌了...';

            Network.broadcast({
                type: CONFIG.MSG.GAME_OVER,
                data: { result: 'killer_wins', narrative }
            });

            UI.addChatMessage('narrator', narrative);

            setTimeout(() => {
                UI.showGameOver('killer_wins', narrative);
            }, 8000);

        } catch (err) {
            UI.removeLoading();
            UI.showGameOver('killer_wins', '🔪 兇手成功殺害了所有人...');
        }
    }

    /**
     * Check and handle win condition
     */
    function checkAndHandleWinCondition() {
        const result = GameState.checkWinCondition();
        if (result === 'killer_wins') {
            handleKillerWins();
        } else if (result === 'innocents_win') {
            const killer = GameState.getKiller();
            handleInnocentsWin(killer);
        }
    }

    /**
     * Broadcast narrative to all players
     */
    function broadcastNarrative(text, type = 'narrator') {
        UI.addChatMessage(type === 'death' ? 'death' : 'narrator', text);
        Network.broadcast({
            type: CONFIG.MSG.NARRATOR,
            data: { text, msgType: type }
        });
    }

    /**
     * Send private info to specific players
     */
    function sendPrivateInfo(privateInfo) {
        if (!privateInfo) return;

        Object.entries(privateInfo).forEach(([charId, info]) => {
            if (!info) return;

            const player = GameState.getPlayerById(charId);
            if (!player) return;

            if (player.id === GameState.getState().myPlayerId) {
                // It's for me (host)
                UI.addChatMessage('private', info);
            } else {
                // Send to specific peer
                Network.sendToPeer(player.peerId, {
                    type: CONFIG.MSG.PRIVATE,
                    data: { text: info }
                });
            }
        });
    }

    /**
     * Process state updates from AI
     */
    function processStateUpdates(updates) {
        if (!updates) return;

        if (updates.deaths) {
            updates.deaths.forEach(id => GameState.killPlayer(id));
        }

        if (updates.location_changes) {
            Object.entries(updates.location_changes).forEach(([playerId, locId]) => {
                GameState.movePlayer(playerId, locId);
            });
        }

        if (updates.clues_revealed) {
            updates.clues_revealed.forEach(clue => GameState.addClue(clue));
        }

        renderGameUI();
    }

    /**
     * Handle incoming network messages (for both host and client)
     */
    function handleNetworkMessage(fromPeerId, message) {
        const { type, data } = message;

        switch (type) {
            case CONFIG.MSG.CHAT: {
                const myPlayer = GameState.getMyPlayer();
                if (isSpectatorMode || data.playerId !== myPlayer?.id) {
                    UI.addChatMessage('other', data.text, data.playerName, data.avatar);
                }
                // Host: relay to other clients
                if (Network.isHost) {
                    Network.broadcast(message, fromPeerId);
                }
                break;
            }

            case CONFIG.MSG.NARRATOR:
                UI.addChatMessage(data.msgType === 'death' ? 'death' : 'narrator', data.text);
                break;

            case CONFIG.MSG.PRIVATE:
                if (!isSpectatorMode) {
                    UI.addChatMessage('private', data.text);
                }
                break;

            case CONFIG.MSG.MOVE: {
                const myPlayer = GameState.getMyPlayer();
                const isMe = data.playerId === myPlayer?.id;

                GameState.movePlayer(data.playerId, data.locationId);

                // Only show move message if it's someone else moving
                if (!isMe) {
                    const mover = GameState.getPlayerById(data.playerId);
                    const loc = GameState.getLocation(data.locationId);
                    if (mover && loc) {
                        UI.addChatMessage('system', `${mover.characterName} 移動到了「${loc.name}」`);
                    }
                }

                // Host: relay to other clients and process AI
                if (Network.isHost && fromPeerId !== 'host') {
                    Network.broadcast(message, fromPeerId);
                    const mover = GameState.getPlayerById(data.playerId);
                    const loc = GameState.getLocation(data.locationId);
                    if (mover && loc) {
                        hostProcessMove(mover, loc);
                    }
                }
                renderGameUI();
                break;
            }

            case CONFIG.MSG.INVESTIGATE: {
                if (Network.isHost) {
                    const player = GameState.getPlayerById(data.playerId);
                    const loc = GameState.getLocation(data.locationId);
                    if (player && loc) {
                        hostProcessInvestigation(player, loc);
                    }
                }
                break;
            }

            case CONFIG.MSG.SET_TRAP: {
                if (Network.isHost) {
                    const loc = GameState.getLocation(data.locationId);
                    GameState.setTrap(data.locationId, data.playerId, `${loc?.name || ''}的致命陷阱`);
                }
                break;
            }

            case CONFIG.MSG.ATTEMPT_KILL: {
                if (Network.isHost) {
                    const killer = GameState.getPlayerById(data.killerId);
                    const victim = GameState.getPlayerById(data.victimId);
                    if (killer && victim) {
                        hostProcessKill(killer, victim);
                    }
                }
                break;
            }

            case CONFIG.MSG.DEATH: {
                GameState.killPlayer(data.victimId);
                if (data.narrative) {
                    UI.addChatMessage('death', data.narrative);
                }
                if (data.private_info && !isSpectatorMode) {
                    const myPlayer = GameState.getMyPlayer();
                    if (myPlayer && data.private_info[myPlayer.id]) {
                        UI.addChatMessage('private', data.private_info[myPlayer.id]);
                    }
                }
                renderGameUI();
                break;
            }

            case CONFIG.MSG.VOTE_START: {
                // Host: relay vote to all other clients
                if (Network.isHost) {
                    GameState.startVote(data.accuserId, data.accusedId, data.reason);
                    Network.broadcast(message, fromPeerId);
                }
                handleVoteStart(data);
                break;
            }

            case CONFIG.MSG.VOTE_CAST: {
                if (Network.isHost && data.playerId) {
                    // Host: record vote, broadcast to all other clients, check result
                    GameState.castVote(data.playerId, data.agree);
                    UI.addChatMessage('system', `${data.playerName} 投了${data.agree ? '同意' : '反對'}票`);
                    Network.broadcast(message, fromPeerId);
                    checkVoteResult();
                } else if (!Network.isHost && data.playerId) {
                    // Client: received another player's vote relayed by host
                    UI.addChatMessage('system', `${data.playerName} 投了${data.agree ? '同意' : '反對'}票`);
                } else if (data.status) {
                    UI.updateVotingStatus(data.status);
                }
                break;
            }

            case CONFIG.MSG.VOTE_RESULT: {
                if (!data.passed) {
                    UI.addChatMessage('vote',
                        `投票未通過（${data.agreeCount}票同意/${data.disagreeCount}票反對），${data.accusedName} 繼續留下。`);
                    GameState.endVote();
                } else {
                    GameState.killPlayer(data.accusedId);
                    UI.addChatMessage('death',
                        `投票通過！「${data.accusedName}」被淘汰了！`);
                }
                UI.hideVotingModal();
                renderGameUI();
                break;
            }

            case CONFIG.MSG.GAME_OVER: {
                GameState.setPhase(GameState.PHASE.GAME_OVER);
                UI.addChatMessage('narrator', data.narrative);
                setTimeout(() => {
                    UI.showGameOver(data.result, data.narrative);
                }, 5000);
                break;
            }

            case CONFIG.MSG.STATE_SYNC: {
                GameState.importSyncState(data);
                renderGameUI();
                break;
            }
        }
    }

    /**
     * Toggle sidebar on mobile
     */
    function toggleSidebar() {
        const sidebar = document.getElementById('game-sidebar');
        const overlay = document.getElementById('sidebar-overlay');
        sidebarOpen = !sidebarOpen;
        sidebar.classList.toggle('open', sidebarOpen);
        if (overlay) overlay.classList.toggle('active', sidebarOpen);
    }

    return {
        init,
        initSpectator,
        renderGameUI,
        moveTo,
        investigate,
        talkToNPC,
        setTrap,
        attemptKill,
        sendMessage,
        openAccusation,
        closeAccusation,
        submitAccusation,
        vote,
        handleNetworkMessage,
        toggleSidebar,
        handleVoteStart,
        hostProcessMove,
        hostProcessInvestigation,
        hostProcessKill
    };
})();

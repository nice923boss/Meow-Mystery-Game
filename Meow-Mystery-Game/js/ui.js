/* ============================================
   UI Rendering Functions
   製作人：喵魔人
   ============================================ */

const UI = (() => {

    /**
     * Add a chat message to the UI
     */
    function addChatMessage(type, content, sender = '', avatar = '', extra = {}) {
        const container = document.getElementById('chat-messages');
        if (!container) return;

        // Store in GameState for reconnection replay (host only)
        if (type !== 'loading') {
            GameState.addChatMessage({ type, content, sender, avatar });
        }

        const msgEl = document.createElement('div');
        msgEl.className = `chat-msg ${type} animate-fade-in`;

        switch (type) {
            case 'narrator':
                msgEl.innerHTML = `
                    <div class="msg-content" style="width:100%">
                        <div class="msg-sender">🔮 旁白</div>
                        <div class="msg-bubble">${escapeHtml(content).replace(/\n/g, '<br>')}</div>
                    </div>`;
                break;

            case 'self':
                msgEl.innerHTML = `
                    <div class="msg-content">
                        <div class="msg-sender">${escapeHtml(sender)}</div>
                        <div class="msg-bubble">${escapeHtml(content).replace(/\n/g, '<br>')}</div>
                    </div>
                    <div class="msg-avatar">${avatar}</div>`;
                break;

            case 'other':
                msgEl.innerHTML = `
                    <div class="msg-avatar">${avatar}</div>
                    <div class="msg-content">
                        <div class="msg-sender">${escapeHtml(sender)}</div>
                        <div class="msg-bubble">${escapeHtml(content).replace(/\n/g, '<br>')}</div>
                    </div>`;
                break;

            case 'system':
                msgEl.innerHTML = `
                    <div class="msg-bubble">${escapeHtml(content)}</div>`;
                break;

            case 'death':
                msgEl.innerHTML = `
                    <div class="msg-bubble">💀 ${escapeHtml(content)}</div>`;
                break;

            case 'private':
                msgEl.innerHTML = `
                    <div class="msg-bubble">${escapeHtml(content).replace(/\n/g, '<br>')}</div>`;
                break;

            case 'vote':
                msgEl.innerHTML = `
                    <div class="msg-bubble">🗳️ ${escapeHtml(content)}</div>`;
                break;

            case 'loading':
                msgEl.innerHTML = `
                    <div class="msg-bubble">
                        <div class="loading-dot"></div>
                        <div class="loading-dot"></div>
                        <div class="loading-dot"></div>
                    </div>`;
                msgEl.id = 'loading-indicator';
                break;
        }

        container.appendChild(msgEl);
        container.scrollTop = container.scrollHeight;
    }

    /**
     * Remove loading indicator
     */
    function removeLoading() {
        const el = document.getElementById('loading-indicator');
        if (el) el.remove();
    }

    /**
     * Render lobby player slots
     */
    function renderLobbyPlayers(players, maxPlayers) {
        const container = document.getElementById('lobby-players');
        if (!container) return;

        container.innerHTML = '';

        for (let i = 0; i < maxPlayers; i++) {
            const player = players[i];
            const slot = document.createElement('div');

            if (player) {
                slot.className = 'player-slot occupied animate-fade-in';
                slot.innerHTML = `
                    <div class="slot-avatar">${player.avatar}</div>
                    <div class="slot-name">${escapeHtml(player.nickname)}</div>
                    <div class="slot-status">✅ 已就位</div>`;
            } else {
                slot.className = 'player-slot empty';
                slot.innerHTML = `
                    <div class="slot-avatar">❓</div>
                    <div class="slot-name">等待中...</div>
                    <div class="slot-status">空位</div>`;
            }

            container.appendChild(slot);
        }

        // Update status
        const status = document.getElementById('lobby-status');
        if (status) {
            status.textContent = `${players.length} / ${maxPlayers} 位玩家已加入`;
            if (players.length >= maxPlayers) {
                status.textContent = '✅ 所有玩家已就位！房主可以開始遊戲';
                status.style.animation = 'none';
                status.style.color = 'var(--accent-green)';
            }
        }

        // Enable start button if enough players
        const startBtn = document.getElementById('btn-start-game');
        if (startBtn) {
            startBtn.disabled = players.length < CONFIG.MIN_PLAYERS;
        }
    }

    /**
     * Render location list in sidebar
     */
    function renderLocations(locations, currentLocationId, traps, isKiller) {
        const container = document.getElementById('location-list');
        if (!container) return;

        container.innerHTML = '';

        locations.forEach(loc => {
            const btn = document.createElement('button');
            const isCurrent = loc.id === currentLocationId;
            const hasTrap = isKiller && traps[loc.id];
            const playersHere = GameState.getPlayersAtLocation(loc.id);

            btn.className = `location-btn${isCurrent ? ' current' : ''}${hasTrap ? ' has-trap' : ''}`;
            btn.onclick = () => Game.moveTo(loc.id);

            const icon = loc.icon || CONFIG.LOCATION_ICONS[loc.name] || CONFIG.DEFAULT_LOCATION_ICON;
            const playerCount = playersHere.length;

            btn.innerHTML = `
                <span class="location-icon">${icon}</span>
                <span class="location-name">${escapeHtml(loc.name)}</span>
                ${playerCount > 0 ? `<span class="location-players">👤${playerCount}</span>` : ''}
                ${hasTrap ? '<span style="color:var(--danger)">⚠️</span>' : ''}`;

            container.appendChild(btn);
        });

        // Update current location display
        const currentLoc = locations.find(l => l.id === currentLocationId);
        const currentLocEl = document.getElementById('current-location');
        if (currentLocEl && currentLoc) {
            currentLocEl.textContent = `${currentLoc.icon || '📍'} ${currentLoc.name}`;
        }
    }

    /**
     * Render alive players list
     */
    function renderAlivePlayers(players, myPlayerId) {
        const container = document.getElementById('alive-players-list');
        if (!container) return;

        container.innerHTML = '';

        players.forEach(p => {
            const item = document.createElement('div');
            item.className = `alive-player-item${p.isAlive ? '' : ' dead'}`;

            const loc = GameState.getLocation(p.location);
            const locName = loc ? loc.name : '???';

            item.innerHTML = `
                <span class="player-item-avatar">${p.avatar}</span>
                <span class="player-item-name">${escapeHtml(p.characterName)}${myPlayerId && p.id === myPlayerId ? ' (你)' : ''}</span>
                <span class="player-item-status ${p.isAlive ? 'alive' : 'dead'}">
                    ${p.isAlive ? '存活' : '💀 已死亡'}
                </span>`;

            container.appendChild(item);
        });
    }

    /**
     * Render suspect list in accusation modal
     */
    function renderSuspectList(players, myPlayerId) {
        const container = document.getElementById('suspect-list');
        if (!container) return;

        container.innerHTML = '';

        players.filter(p => p.isAlive && p.id !== myPlayerId).forEach(p => {
            const btn = document.createElement('button');
            btn.className = 'suspect-btn';
            btn.dataset.playerId = p.id;
            btn.onclick = () => selectSuspect(p.id);
            btn.innerHTML = `
                <span class="suspect-avatar">${p.avatar}</span>
                <span>${escapeHtml(p.characterName)}</span>`;
            container.appendChild(btn);
        });
    }

    let selectedSuspectId = null;

    function selectSuspect(playerId) {
        selectedSuspectId = playerId;
        document.querySelectorAll('.suspect-btn').forEach(btn => {
            btn.classList.toggle('selected', btn.dataset.playerId === playerId);
        });
    }

    function getSelectedSuspect() {
        return selectedSuspectId;
    }

    function clearSelectedSuspect() {
        selectedSuspectId = null;
    }

    /**
     * Show voting modal
     */
    function showVotingModal(accuserName, accusedName, reason, isAccused = false) {
        const info = document.getElementById('voting-info');
        if (info) {
            info.innerHTML = `
                <p style="font-size:var(--font-base);color:var(--text-secondary);">
                    <strong>${escapeHtml(accuserName)}</strong> 舉報了
                </p>
                <div class="accused-name">${escapeHtml(accusedName)}</div>
                <div class="accusation-text">
                    <strong>理由：</strong>${escapeHtml(reason)}
                </div>`;
        }

        document.getElementById('voting-status').textContent = '';
        const actionsEl = document.getElementById('voting-actions');

        if (isAccused) {
            // Accused cannot vote — show waiting message
            actionsEl.innerHTML = `<div style="text-align:center;padding:var(--space-lg);color:var(--text-muted);font-size:var(--font-lg);">
                ⏳ 你被指控為兇手，無法參與投票。<br>等待其他人投票結果...
            </div>`;
            actionsEl.style.display = 'block';
        } else {
            // Normal voter — show vote buttons
            actionsEl.innerHTML = `
                <button class="btn btn-danger btn-xl" onclick="Game.vote(true)">✅ 同意淘汰</button>
                <button class="btn btn-secondary btn-xl" onclick="Game.vote(false)">❌ 反對淘汰</button>`;
            actionsEl.style.display = 'flex';
        }

        document.getElementById('modal-voting').style.display = 'flex';
    }

    /**
     * Update voting status display
     */
    function updateVotingStatus(voteResult) {
        const status = document.getElementById('voting-status');
        if (status) {
            status.textContent = `投票進度：${voteResult.votesCast} / ${voteResult.totalVoters} （同意 ${voteResult.agreeCount} / 反對 ${voteResult.disagreeCount}）`;
        }
    }

    /**
     * Hide voting modal
     */
    function hideVotingModal() {
        document.getElementById('modal-voting').style.display = 'none';
    }

    /**
     * Update player identity in sidebar
     */
    function updatePlayerIdentity(player) {
        if (!player) return;

        document.getElementById('my-avatar').textContent = player.avatar;
        document.getElementById('my-name').textContent = player.characterName;

        const badge = document.getElementById('my-role-badge');
        if (player.isKiller) {
            badge.textContent = '🔪 兇手';
            badge.className = 'player-role-badge killer';
        } else {
            badge.textContent = '🕵️ 調查者';
            badge.className = 'player-role-badge innocent';
        }

        // Show/hide killer panel
        document.getElementById('killer-panel').style.display = player.isKiller ? 'block' : 'none';
    }

    /**
     * Update sidebar identity for spectator mode
     */
    function updateSpectatorIdentity() {
        document.getElementById('my-avatar').textContent = '👁️';
        document.getElementById('my-name').textContent = '觀眾';

        const badge = document.getElementById('my-role-badge');
        badge.textContent = '👁️ 觀戰模式';
        badge.className = 'player-role-badge spectator';

        document.getElementById('killer-panel').style.display = 'none';
    }

    /**
     * Show game over screen
     */
    function showGameOver(result, narrative) {
        const content = document.getElementById('gameover-content');
        if (!content) return;

        const isKillerWin = result === 'killer_wins';

        content.innerHTML = `
            <h1 style="color:${isKillerWin ? 'var(--danger)' : 'var(--accent-green)'}">
                ${isKillerWin ? '🔪 兇手獲勝' : '🎉 生存者獲勝'}
            </h1>
            <h2 style="color:var(--text-secondary);margin-bottom:var(--space-lg);">
                ${isKillerWin ? '黑暗吞噬了一切...' : '真相終將大白！'}
            </h2>
            <div class="result-text">${escapeHtml(narrative).replace(/\n/g, '<br>')}</div>`;

        App.showScreen('screen-gameover');
    }

    /**
     * Escape HTML
     */
    function escapeHtml(text) {
        if (!text) return '';
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    /**
     * Show a toast notification
     */
    function toast(message, type = 'info') {
        const toast = document.createElement('div');
        toast.className = `status-message ${type} animate-fade-in`;
        toast.style.cssText = 'position:fixed;top:20px;right:20px;z-index:9999;max-width:400px;box-shadow:var(--shadow);';
        toast.textContent = message;
        document.body.appendChild(toast);

        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transition = 'opacity 0.5s';
            setTimeout(() => toast.remove(), 500);
        }, 3000);
    }

    return {
        addChatMessage,
        removeLoading,
        renderLobbyPlayers,
        renderLocations,
        renderAlivePlayers,
        renderSuspectList,
        selectSuspect,
        getSelectedSuspect,
        clearSelectedSuspect,
        showVotingModal,
        updateVotingStatus,
        hideVotingModal,
        updatePlayerIdentity,
        updateSpectatorIdentity,
        showGameOver,
        toast,
        escapeHtml
    };
})();

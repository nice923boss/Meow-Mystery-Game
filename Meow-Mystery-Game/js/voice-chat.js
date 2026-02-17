/* ============================================
   Voice Chat - WebRTC Audio Mesh via PeerJS
   製作人：喵魔人
   ============================================ */

const VoiceChat = (() => {
    let localStream = null;
    let calls = new Map(); // peerId -> MediaConnection
    let isMuted = false;
    let isEnabled = false;
    let knownVoicePeers = new Set(); // peer IDs that have voice enabled

    /**
     * Initialize voice chat - request microphone permission
     */
    async function init() {
        try {
            localStream = await navigator.mediaDevices.getUserMedia({
                audio: {
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true
                },
                video: false
            });
            isEnabled = true;
            updateUI();
            return true;
        } catch (err) {
            console.error('[VoiceChat] Microphone access denied:', err);
            isEnabled = false;
            updateUI();
            UI.toast('麥克風權限被拒絕，無法使用語音', 'error');
            return false;
        }
    }

    /**
     * Call a specific peer
     */
    function callPeer(peerId) {
        if (!localStream || !Network.peer) return;
        if (calls.has(peerId)) return; // Already in call
        if (peerId === Network.myPeerId) return; // Don't call self

        console.log('[VoiceChat] Calling peer:', peerId);
        const call = Network.peer.call(peerId, localStream);
        if (!call) return;

        setupCall(call);
    }

    /**
     * Answer an incoming call
     */
    function answerCall(call) {
        if (!localStream) {
            // Try to init first, then answer
            init().then(ok => {
                if (ok && localStream) {
                    call.answer(localStream);
                    setupCall(call);
                    // Now that we have voice, announce to everyone
                    announceVoiceReady();
                }
            });
            return;
        }
        console.log('[VoiceChat] Answering call from:', call.peer);
        call.answer(localStream);
        setupCall(call);
    }

    /**
     * Setup a call's event handlers and audio playback
     */
    function setupCall(call) {
        calls.set(call.peer, call);

        call.on('stream', (remoteStream) => {
            console.log('[VoiceChat] Got stream from:', call.peer);
            playRemoteStream(call.peer, remoteStream);
        });

        call.on('close', () => {
            removeRemoteStream(call.peer);
            calls.delete(call.peer);
        });

        call.on('error', (err) => {
            console.error('[VoiceChat] Call error:', call.peer, err);
            removeRemoteStream(call.peer);
            calls.delete(call.peer);
        });
    }

    /**
     * Play remote audio stream
     */
    function playRemoteStream(peerId, stream) {
        removeRemoteStream(peerId);

        const audio = document.createElement('audio');
        audio.id = `voice-audio-${peerId}`;
        audio.srcObject = stream;
        audio.autoplay = true;
        audio.playsInline = true;
        // Volume set to 1.0, users control via device volume
        audio.volume = 1.0;

        let container = document.getElementById('voice-audio-container');
        if (!container) {
            container = document.createElement('div');
            container.id = 'voice-audio-container';
            container.style.display = 'none';
            document.body.appendChild(container);
        }
        container.appendChild(audio);

        // Some browsers need a play() call after autoplay
        audio.play().catch(e => console.warn('[VoiceChat] Audio play failed:', e));
    }

    /**
     * Remove remote audio stream
     */
    function removeRemoteStream(peerId) {
        const el = document.getElementById(`voice-audio-${peerId}`);
        if (el) {
            el.srcObject = null;
            el.remove();
        }
    }

    /**
     * Toggle mute/unmute
     */
    function toggleMute() {
        if (!localStream) return;
        isMuted = !isMuted;
        localStream.getAudioTracks().forEach(track => {
            track.enabled = !isMuted;
        });
        updateUI();
    }

    /**
     * Announce to host that this peer has voice ready
     * Host will relay this to all other peers so they can initiate calls
     */
    function announceVoiceReady() {
        const msg = {
            type: CONFIG.MSG.VOICE_READY,
            data: { peerId: Network.myPeerId }
        };

        if (Network.isHost) {
            // Host: add self, broadcast to all clients
            knownVoicePeers.add(Network.myPeerId);
            Network.broadcast(msg);
        } else {
            // Client: send to host for relay
            Network.sendToHost(msg);
        }
    }

    /**
     * Handle VOICE_READY message from network
     * Called by Game.handleNetworkMessage or App message handler
     */
    function handleVoiceReady(fromPeerId, data) {
        const voicePeerId = data.peerId;
        knownVoicePeers.add(voicePeerId);

        // If host, relay to all other clients so everyone knows
        if (Network.isHost && fromPeerId !== 'host') {
            Network.broadcast({
                type: CONFIG.MSG.VOICE_READY,
                data: { peerId: voicePeerId }
            }, fromPeerId);
        }

        // If I have voice enabled, call this new voice peer
        if (isEnabled && localStream && voicePeerId !== Network.myPeerId) {
            // Small delay to let the other peer finish setup
            setTimeout(() => callPeer(voicePeerId), 500);
        }
    }

    /**
     * Listen for incoming calls on the peer
     */
    function listenForCalls() {
        if (!Network.peer) return;
        Network.peer.on('call', (call) => {
            answerCall(call);
        });
    }

    /**
     * Update the voice chat UI button states
     */
    function updateUI() {
        const muteBtn = document.getElementById('voice-mute-btn');
        if (!muteBtn) return;

        if (!isEnabled) {
            muteBtn.textContent = '🎙️ 開啟語音';
            muteBtn.className = 'btn btn-action voice-btn voice-off';
        } else if (isMuted) {
            muteBtn.textContent = '🔇 已靜音';
            muteBtn.className = 'btn btn-action voice-btn voice-muted';
        } else {
            muteBtn.textContent = '🔊 語音中';
            muteBtn.className = 'btn btn-action voice-btn voice-active';
        }
    }

    /**
     * Handle button click — init if not enabled, toggle mute if enabled
     */
    async function handleToggle() {
        if (!isEnabled) {
            const ok = await init();
            if (ok) {
                listenForCalls();
                // Announce that we have voice ready
                announceVoiceReady();
                // Call all known voice-ready peers
                knownVoicePeers.forEach(peerId => {
                    if (peerId !== Network.myPeerId) {
                        callPeer(peerId);
                    }
                });
            }
        } else {
            toggleMute();
        }
    }

    /**
     * Cleanup all calls
     */
    function destroy() {
        calls.forEach(call => call.close());
        calls.clear();
        knownVoicePeers.clear();
        if (localStream) {
            localStream.getTracks().forEach(t => t.stop());
            localStream = null;
        }
        isEnabled = false;
        isMuted = false;
    }

    return {
        init,
        callPeer,
        answerCall,
        connectAll: announceVoiceReady,
        listenForCalls,
        toggleMute,
        handleToggle,
        handleVoiceReady,
        destroy,
        get isEnabled() { return isEnabled; },
        get isMuted() { return isMuted; }
    };
})();

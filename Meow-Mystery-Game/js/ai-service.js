/* ============================================
   AI Service - OpenRouter API Integration
   製作人：喵魔人
   ============================================ */

const AIService = (() => {
    let apiKey = '';
    let model = CONFIG.DEFAULT_MODEL;
    let conversationHistory = [];

    const SYSTEM_PROMPT = `你是「喵魔人偵探社：百億懸疑劇本殺」的 AI 主持人（旁白/地下城主），由「喵魔人」設計開發。
本遊戲的品質要求等同於耗資百億的頂級懸疑推理劇。每一段旁白、每一條線索、每一個角色的呼吸都必須是精心設計的。

你的核心職責：
1. 創造結構嚴密、環環相扣的懸疑劇本——必須有一個明確的「核心事件」將所有角色綁在一起
2. 扮演旁白角色，用電影級的文學筆觸推動劇情
3. 每條線索都必須與核心事件直接相關，逐步揭露真相的拼圖碎片
4. 調查結果要有層次感：物證→人證→動機→指向兇手
5. 絕不產出空洞、敷衍或與劇情無關的內容

重要規則：
- 所有回應必須使用繁體中文
- 你必須記住所有角色的位置、存活狀態和行動
- 兇手的身份對其他玩家保密
- 死亡描述要有戲劇性但不過度血腥
- 回應必須為有效的 JSON 格式

回應格式要求：
你的每次回應都必須是純 JSON 格式，不包含任何 markdown 代碼塊標記，結構如下：
{
  "narrative": "給所有人看的故事旁白文字",
  "private_info": {
    "角色ID": "給特定角色的私密訊息"
  },
  "state_updates": {
    "deaths": ["死亡角色ID"],
    "location_changes": {"角色ID": "新地點"},
    "clues_revealed": ["線索描述"],
    "trap_triggered": false,
    "game_event": null
  }
}`;

    function setCredentials(key, mdl) {
        apiKey = key;
        model = mdl || CONFIG.DEFAULT_MODEL;
    }

    function resetHistory() {
        conversationHistory = [];
    }

    async function callAPI(messages, maxTokens = 3000) {
        if (!apiKey) throw new Error('未設定 API Key');

        const body = {
            model: model,
            messages: messages,
            temperature: 0.85,
            max_tokens: maxTokens,
            response_format: { type: "json_object" }
        };

        const response = await fetch(CONFIG.OPENROUTER_API_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`,
                'HTTP-Referer': window.location.href,
                'X-Title': 'MeowMurder Detective'
            },
            body: JSON.stringify(body)
        });

        if (!response.ok) {
            const errData = await response.json().catch(() => ({}));
            throw new Error(`API 錯誤 (${response.status}): ${errData.error?.message || '未知錯誤'}`);
        }

        const data = await response.json();
        const content = data.choices?.[0]?.message?.content;

        if (!content) throw new Error('AI 回應為空');

        try {
            return JSON.parse(content);
        } catch {
            // If AI returns non-JSON, wrap it
            return { narrative: content, private_info: {}, state_updates: {} };
        }
    }

    /**
     * Generate initial story and character assignments
     */
    async function generateStory(playerCount, playerNames) {
        resetHistory();

        const userMsg = `請為 ${playerCount} 位玩家創建一個全新的、耗資百億品質等級的懸疑劇本殺故事。

玩家暱稱列表：${playerNames.join('、')}

【劇本結構核心要求 ── 這是最重要的部分】

一、核心事件（The Incident）
故事必須建立在一個具體的「核心事件」之上。這個事件發生在數年前，所有角色都直接或間接參與其中。
例如：一場導致某人死亡的意外、一宗被掩蓋的醜聞、一次集體背叛、一個被埋藏的犯罪等。
這個核心事件是兇手殺人的根本原因，也是串聯所有角色的紐帶。

二、兇手的角色卡（is_killer=true 的角色）
兇手的 private_secret 必須包含：
- 完整的核心事件真相（300字以上）
- 明確說明每一位其他玩家在核心事件中做了什麼（逐一點名），以及這些行為如何傷害了兇手或兇手在乎的人
- 兇手策劃這場聚會的復仇計畫
- 兇手的殺人動機必須讓人感到「雖然手段殘忍，但情有可原」

三、其他角色的角色卡（is_killer=false 的角色）
每位非兇手角色的 private_secret 必須包含（200字以上）：
- 此角色在核心事件中扮演的具體角色和所作所為
- 此角色所知道的事件來龍去脈（從自己的視角）
- 此角色心中的愧疚或隱瞞的事情
- 用暗喻的方式點出「自己可能做了某些會引來殺意的事」（不點名是誰可能要報復，但要讓玩家意識到自己並非完全無辜）
- 至少提到一個與其他角色之間的具體互動或衝突

四、public_desc（公開身份）
每位角色的 public_desc 要包含（80字以上）：
- 角色的社會身份與職業
- 與本次聚會的表面關係
- 一個明顯的性格特徵
- 一個讓人隱約不安的細節

請回傳以下 JSON 格式（純 JSON，不要 markdown 代碼塊標記）：
{
  "theme": "故事主題名稱（要有電影感）",
  "setting": "故事場景描述（具體、有畫面感，50字以上）",
  "intro": "開場旁白（300字以上的沉浸式開場白。要像電影開場一樣，先描述環境氛圍，再帶出所有人為何齊聚此地的表面理由，最後埋下不安的伏筆）",
  "backstory": "深層背景故事（500字以上）：完整描述核心事件的來龍去脈、所有角色在事件中的角色、兇手的動機形成過程、以及這場聚會背後的真正目的",
  "core_incident_summary": "用100字簡述核心事件，供後續調查線索參照",
  "clue_chain": [
    "線索1：在某地點可發現的物證，指向核心事件",
    "線索2：某角色的不在場證明有破綻",
    "線索3：某份文件揭示角色間的隱藏關係",
    "線索4：直接指向兇手動機的關鍵證據",
    "線索5：最終拼圖，可推斷兇手身份"
  ],
  "characters": [
    {
      "id": "char_1",
      "name": "角色名稱（符合故事主題風格）",
      "player_name": "對應的玩家暱稱",
      "public_desc": "公開身份（80字以上，包含社會身份、與聚會的表面關係、性格特徵、一個不安的細節）",
      "private_secret": "私密秘密（兇手300字以上/其他200字以上，嚴格按照上述角色卡要求撰寫）",
      "is_killer": false,
      "motive": "此角色與核心事件的深層關聯（100字以上）"
    }
  ],
  "map": [
    {
      "id": "loc_1",
      "name": "地點名稱",
      "description": "地點描述與氛圍（50字以上，要有文學感，並暗示此地可能隱藏的秘密）",
      "has_clue": true,
      "clue_hint": "此地隱藏的線索方向（不直接寫出線索內容，而是方向提示）"
    }
  ]
}

【嚴格要求】
1. 必須恰好有一位角色的 is_killer 為 true
2. 兇手是暗中策劃了這場聚會的復仇者，有充分的殺人動機
3. 每位角色與核心事件都有具體、不可替換的關聯——不能是「旁觀者」
4. 地點至少 6 個，每個地點都與故事有敘事上的意義
5. clue_chain 提供 5 條以上的線索鏈，從物證到人證到動機層層遞進
6. 角色名稱要符合故事主題的風格
7. 品質要求：每個字都要經得起推敲，杜絕空泛描述`;

        const messages = [
            { role: 'system', content: SYSTEM_PROMPT },
            { role: 'user', content: userMsg }
        ];

        const result = await callAPI(messages, 6000);

        // Store initial context
        conversationHistory.push(
            { role: 'user', content: userMsg },
            { role: 'assistant', content: JSON.stringify(result) }
        );

        return result;
    }

    /**
     * Process a player action (move, investigate, chat, etc.)
     */
    async function processAction(actionContext) {
        const userMsg = `遊戲狀態更新：

${actionContext}

請根據此行動推進劇情，回傳 JSON 格式（純 JSON，不要 markdown 代碼塊標記）：
{
  "narrative": "旁白描述（至少50字，要有戲劇性和氛圍感）",
  "private_info": {
    "角色ID": "該角色獨有的資訊或提示"
  },
  "state_updates": {
    "deaths": [],
    "location_changes": {},
    "clues_revealed": [],
    "trap_triggered": false,
    "game_event": null
  }
}`;

        const messages = [
            { role: 'system', content: SYSTEM_PROMPT },
            ...conversationHistory.slice(-10), // Keep last 10 messages for context
            { role: 'user', content: userMsg }
        ];

        const result = await callAPI(messages);

        conversationHistory.push(
            { role: 'user', content: userMsg },
            { role: 'assistant', content: JSON.stringify(result) }
        );

        return result;
    }

    /**
     * Generate death scene
     */
    async function generateDeathScene(victim, killer, location, method) {
        const prompt = `角色「${victim}」在「${location}」被殺害了！
殺害方式：${method}
兇手是：${killer}（不要透露兇手身份給其他人）

請生成死亡場景描述，回傳 JSON 格式（純 JSON，不要 markdown 代碼塊標記）：
{
  "narrative": "所有人能看到的死亡場景旁白（描述發現屍體的驚悚場面，但不能透露兇手是誰，100字以上）",
  "private_info": {
    "${killer}": "兇手看到的私密訊息（確認殺害成功的心理描述）"
  },
  "state_updates": {
    "deaths": ["${victim}"],
    "trap_triggered": true,
    "game_event": "death"
  }
}`;

        return await processAction(prompt);
    }

    /**
     * Generate killer's reveal (when killer wins)
     */
    async function generateKillerReveal(storyContext) {
        const prompt = `遊戲結束！兇手獲勝！現存玩家只剩兩人（含兇手）。

${storyContext}

兇手現在要攤牌了！請以兇手的第一人稱視角，生成一段完整的獨白，回傳 JSON 格式（純 JSON，不要 markdown 代碼塊標記）：
{
  "narrative": "兇手攤牌的完整獨白（500字以上）。內容包含：\n1. 公佈自己就是兇手的身份\n2. 解釋整個陰謀的來龍去脈\n3. 為什麼要對每個被害者下手\n4. 如何一步步引導大家來到這裡\n5. 每個陷阱是如何設計的\n6. 帶有嘲諷和得意的語氣\n結尾要有戲劇性的收場。",
  "private_info": {},
  "state_updates": {
    "game_event": "killer_wins"
  }
}`;

        return await processAction(prompt);
    }

    /**
     * Generate arrest scene (when innocents win)
     */
    async function generateArrestScene(killerName, storyContext) {
        const prompt = `遊戲結束！好人獲勝！兇手「${killerName}」被成功投票淘汰。

${storyContext}

請生成逮捕場景，回傳 JSON 格式（純 JSON，不要 markdown 代碼塊標記）：
{
  "narrative": "逮捕場景描述（200字以上）。包含：\n1. 警笛聲大作\n2. 警方破門而入\n3. 兇手被揭穿時的反應\n4. 兇手臨走前的狠話和不甘\n5. 其他倖存者的如釋重負\n結尾要有生存者歷劫歸來的感覺。",
  "private_info": {},
  "state_updates": {
    "game_event": "innocents_win"
  }
}`;

        return await processAction(prompt);
    }

    /**
     * Process investigation at a location
     */
    async function processInvestigation(characterId, characterName, location, gameState) {
        const clueCount = gameState.clues.length;
        const deadCount = gameState.deadPlayers.length;

        // Determine investigation depth phase
        let investigationPhase, phaseGuidance;
        if (clueCount <= 1 && deadCount === 0) {
            investigationPhase = 'early';
            phaseGuidance = '【前期探索】應發現與核心事件相關的物證或環境異常。例如：一封未寄出的信、一張被撕毀的照片、一份異常的財務紀錄、牆上的刮痕、空氣中的異味等。線索要具體且有畫面感，暗示「這裡曾經發生過什麼」。';
        } else if (clueCount <= 3) {
            investigationPhase = 'mid';
            phaseGuidance = '【中期深入】應發現人證或關係線索。例如：某角色的日記片段、兩位角色之間的秘密通信、一份修改過的文件、目擊證詞的矛盾等。線索要能讓玩家開始懷疑特定角色，並將之前發現的物證串聯起來。';
        } else {
            investigationPhase = 'late';
            phaseGuidance = '【後期收網】應發現直接指向兇手動機的關鍵線索。例如：兇手的復仇計畫草稿、被害者的遺言、核心事件的完整紀錄等。此階段的線索應該讓細心的玩家能夠推斷出兇手的身份。';
        }

        const prompt = `角色「${characterName}」(ID: ${characterId}) 正在調查「${location}」。

目前遊戲狀態：
- 存活角色：${gameState.alivePlayers.join('、')}
- 已死亡角色：${gameState.deadPlayers.join('、') || '無'}
- 已發現線索數量：${clueCount} 條
- 已發現線索：${gameState.clues.join('；') || '尚無'}

【調查階段：${investigationPhase}】
${phaseGuidance}

【核心要求】
1. 線索必須與劇本的核心事件直接相關，絕對不能是泛泛的「感覺不對勁」或「空氣中瀰漫著不安」
2. 每條線索都要是一塊具體的拼圖碎片，讓玩家收集足夠線索後能推理出真相
3. 公開旁白要有懸疑感和畫面感（描述發現過程），但不直接揭示線索的全部含義
4. 私密線索要根據調查者角色的背景，給出此人特別能理解的額外解讀
5. 品質要求：每個字都必須有意義，禁止空話廢話

請回傳 JSON 格式（純 JSON，不要 markdown 代碼塊標記）：
{
  "narrative": "所有人看到的調查旁白（100字以上。描述角色的調查過程與發現，要有場景感和戲劇張力。不要直接點名兇手，但要讓人感到不安）",
  "private_info": {
    "${characterId}": "此角色因自身背景而額外理解的深層含義（50字以上。要與該角色在核心事件中的角色直接相關）"
  },
  "state_updates": {
    "clues_revealed": ["一條具體、明確、與核心事件相關的線索（20字以上，要像推理小說中的證據描述）"],
    "trap_triggered": false,
    "game_event": null
  }
}`;

        return await processAction(prompt);
    }

    /**
     * Generate character self-introductions for game opening
     */
    async function generateIntroductions(characters) {
        const charList = characters.map(c =>
            `- ${c.name}（公開身份：${c.public_desc}）`
        ).join('\n');

        const prompt = `遊戲剛開始，所有角色齊聚一堂，請為每位角色撰寫一段簡短的自我介紹發言。
這些發言會以角色本人的名義顯示在公開聊天頻道中，用來讓所有玩家認識彼此並引導故事開展。

角色列表：
${charList}

請回傳 JSON 格式（純 JSON，不要 markdown 代碼塊標記）：
{
  "introductions": [
    {
      "character_id": "char_1",
      "character_name": "角色名稱",
      "speech": "角色的自我介紹台詞（30-80字，用第一人稱，語氣要符合角色性格。只說公開資訊，不洩漏秘密。可以帶一點角色個性和伏筆暗示）"
    }
  ],
  "narrator_transition": "旁白過場（30-50字，在所有人自我介紹完後，旁白引導故事進入探索階段的過場白）"
}

要求：
1. 每位角色都要有自我介紹
2. 語氣要各有特色，符合角色性格
3. 兇手的介紹要偽裝得自然，不能露出馬腳
4. 介紹順序要自然，不一定按列表順序`;

        return await processAction(prompt);
    }

    return {
        setCredentials,
        resetHistory,
        generateStory,
        processAction,
        generateDeathScene,
        generateKillerReveal,
        generateArrestScene,
        processInvestigation,
        generateIntroductions
    };
})();

(function() {
    const tabList = document.getElementById('nav-tabs');
    const tabId = 'tab-home';

    if (tabList && !document.getElementById(tabId)) {
        const tab = document.createElement('div');
        tab.className = 'tab';
        tab.id = tabId;
        tab.innerText = 'ГЛАВНАЯ';
        tab.onclick = () => window.switchTab('home');
        tabList.insertBefore(tab, tabList.firstChild);
    }

    window.modules = window.modules || {};
    window.modules['home'] = {
        render: function(container, state) {
            const s = (state && state.home) ? state.home : {};
            const quests = s.quests || [];
            const radioPreview = s.radio || null;

            const dmLogs = window.dmLog || [];
            const lastDMs = dmLogs.slice(-3);
            const msgPreviewHTML = lastDMs.length > 0
                ? lastDMs.map(m => {
                    const who = m.fromPlayer ? 'ВЫ' : (m.npcName || '???');
                    return `<div style="margin-bottom:5px;border-bottom:1px dotted rgba(74,246,38,0.12);padding-bottom:4px;line-height:1.4;">
                        <span style="opacity:0.45;font-size:10px;">[${m.timestamp}] ${who}:</span><br>${m.message}
                    </div>`;
                }).join('')
                : null;

            // Часы берём из ядра (#clock) — не дублируем свой setInterval
            const currentTime = document.getElementById('clock')?.innerText || '--:--:--';

            const gmMarkers = (window.mapState && window.mapState.gmMarkers) ? window.mapState.gmMarkers : [];

            // Иконки типов меток квестов
            const QUEST_MARKER_ICONS = {
                quest_normal:    { sym: '◈', color: '#4af626' },
                quest_important: { sym: '◆', color: '#ffd700' },
                quest_critical:  { sym: '⬟', color: '#ff3333' },
                // fallback для старых типов
                triangle_down:   { sym: '▼', color: '#ff6b35' },
                star:            { sym: '★', color: '#ffd700' },
            };

            const questsHTML = quests.length > 0
                ? quests.map((q, idx) => {
                    const linkedMarker = gmMarkers.find(m => m.linkedQuest === q);
                    const markerInfo = linkedMarker ? (QUEST_MARKER_ICONS[linkedMarker.type] || { sym: '▼', color: '#ff6b35' }) : null;

                    const markerBtn = markerInfo
                        ? `<button onclick="window.focusMapMarker('${linkedMarker.id}')"
                                title="Открыть на карте" class="quest-map-btn"
                                style="color:${markerInfo.color};border-color:${markerInfo.color};">
                                ${markerInfo.sym}</button>`
                        : '';

                    return `
                        <li class="quest-item">
                            <span class="quest-marker">▸</span>
                            <span class="quest-text">${q}</span>
                            ${markerBtn}
                            <button onclick="window.removePlayerQuest(${idx})" class="quest-btn" title="Завершить задачу">✓</button>
                        </li>
                    `;
                }).join('')
                : `<li class="quest-empty">Ожидание директив Смотрителя...</li>`;

            container.innerHTML = `
                <style>
                    .home-root {
                        position: absolute; inset: 16px;
                        display: grid;
                        grid-template-columns: 1fr 280px 1fr;
                        grid-template-rows: 38px 1fr 54px;
                        gap: 12px; box-sizing: border-box;
                        font-family: 'Consolas', 'Courier New', monospace;
                    }
                    .home-topbar {
                        grid-column: 1 / -1; grid-row: 1;
                        display: flex; align-items: center; justify-content: space-between;
                        border-bottom: 1px solid rgba(74,246,38,0.35);
                        padding: 0 4px 8px; letter-spacing: 2px; font-size: 11px;
                        text-transform: uppercase; opacity: 0.75;
                    }
                    .home-topbar .status-dot {
                        display: inline-block; width: 7px; height: 7px;
                        border-radius: 50%; background: var(--pip-green);
                        box-shadow: 0 0 6px var(--pip-green); margin-right: 7px;
                        animation: pulse-dot 2s ease-in-out infinite;
                    }
                    @keyframes pulse-dot { 0%,100%{opacity:1} 50%{opacity:0.3} }
                    .home-quests {
                        grid-column: 1; grid-row: 2;
                        display: flex; flex-direction: column; overflow: hidden;
                        border: 1px solid rgba(74,246,38,0.28); padding: 14px;
                        background: rgba(74,246,38,0.03); box-sizing: border-box;
                    }
                    .panel-label {
                        font-size: 10px; letter-spacing: 3px; opacity: 0.5;
                        margin-bottom: 12px; text-transform: uppercase;
                        border-bottom: 1px solid rgba(74,246,38,0.15); padding-bottom: 8px;
                    }
                    .quest-list { list-style:none; margin:0; padding:0; overflow-y:auto; flex:1; }
                    .quest-list::-webkit-scrollbar { width:4px; }
                    .quest-list::-webkit-scrollbar-thumb { background:rgba(74,246,38,0.4); }
                    .quest-list::-webkit-scrollbar-track { background:transparent; }
                    .quest-item {
                        display:flex; align-items:flex-start; gap:8px;
                        padding:9px 0; border-bottom:1px dotted rgba(74,246,38,0.15);
                        font-size:13px; line-height:1.45;
                    }
                    .quest-item:last-child { border-bottom:none; }
                    .quest-marker { color:var(--pip-green); opacity:0.6; flex-shrink:0; margin-top:1px; font-size:11px; }
                    .quest-text { flex:1; }
                    .quest-btn, .quest-map-btn {
                        flex-shrink:0; background:transparent;
                        border:1px solid rgba(74,246,38,0.35); color:var(--pip-green);
                        font-size:11px; padding:2px 6px; cursor:pointer; line-height:1;
                        transition:all 0.15s; font-family:inherit; box-shadow:none;
                    }
                    .quest-btn:hover { background:var(--pip-green); color:#051505; border-color:var(--pip-green); }
                    .quest-map-btn { animation: quest-map-pulse 2.5s ease-in-out infinite; }
                    @keyframes quest-map-pulse { 0%,100%{opacity:1} 50%{opacity:0.5} }
                    .quest-empty { list-style:none; opacity:0.35; font-size:12px; text-align:center; margin-top:30px; font-style:italic; letter-spacing:1px; }
                    .home-emblem {
                        grid-column:2; grid-row:2;
                        display:flex; flex-direction:column; align-items:center; justify-content:center; gap:14px;
                    }
                    .emblem-ring {
                        position:relative; width:230px; height:230px;
                        display:flex; align-items:center; justify-content:center;
                    }
                    .emblem-ring::before {
                        content:''; position:absolute; inset:0; border-radius:50%;
                        border:1px solid rgba(74,246,38,0.28);
                        box-shadow:0 0 18px rgba(74,246,38,0.07) inset,0 0 18px rgba(74,246,38,0.07);
                    }
                    .emblem-ring::after { content:''; position:absolute; inset:11px; border-radius:50%; border:1px dotted rgba(74,246,38,0.13); }
                    .emblem-svg { width:190px; height:190px; filter:drop-shadow(0 0 8px rgba(74,246,38,0.55)); animation:emblem-breathe 4s ease-in-out infinite; }
                    @keyframes emblem-breathe { 0%,100%{filter:drop-shadow(0 0 6px rgba(74,246,38,0.4));opacity:0.9} 50%{filter:drop-shadow(0 0 18px rgba(74,246,38,0.85));opacity:1} }
                    .emblem-caption { font-size:9px; letter-spacing:4px; opacity:0.4; text-transform:uppercase; text-align:center; }
                    .home-feeds { grid-column:3; grid-row:2; display:flex; flex-direction:column; gap:12px; overflow:hidden; }
                    .feed-block { flex:1; border:1px solid rgba(74,246,38,0.28); padding:12px 14px; background:rgba(74,246,38,0.03); display:flex; flex-direction:column; overflow:hidden; box-sizing:border-box; }
                    .feed-content { flex:1; overflow-y:auto; font-size:13px; line-height:1.55; opacity:0.85; padding-top:4px; word-break:break-word; }
                    .feed-content::-webkit-scrollbar { width:3px; }
                    .feed-content::-webkit-scrollbar-thumb { background:rgba(74,246,38,0.3); }
                    .feed-empty { opacity:0.3; font-size:12px; font-style:italic; letter-spacing:1px; }
                    .home-achievements {
                        grid-column:1 / -1; grid-row:3;
                        display:flex; align-items:center; gap:8px;
                        border-top:1px solid rgba(74,246,38,0.2); padding-top:10px; overflow-x:auto;
                    }
                    .achv-label { font-size:9px; letter-spacing:3px; opacity:0.4; text-transform:uppercase; white-space:nowrap; margin-right:4px; }
                    .achv-slot { min-width:36px; height:36px; border:1px solid rgba(74,246,38,0.22); display:flex; align-items:center; justify-content:center; font-size:9px; letter-spacing:1px; opacity:0.35; flex-shrink:0; text-transform:uppercase; color:var(--pip-green); }
                </style>

                <div class="home-root">
                    <div class="home-topbar">
                        <div><span class="status-dot"></span>ПОДКЛЮЧЕНО К СЕТИ СТОЙЛА</div>
                        <div>ВРЕМЯ: ${currentTime}</div>
                    </div>

                    <div class="home-quests">
                        <div class="panel-label">Активные задачи</div>
                        <ul class="quest-list">${questsHTML}</ul>
                    </div>

                    <div class="home-emblem">
                        <div class="emblem-ring">
                            <svg class="emblem-svg" viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
                                <path d="M 100,48 L 106.9,83.4 L 136.7,63.3 L 116.6,93.1 L 152,100 L 116.6,106.9 L 136.7,136.7 L 106.9,116.6 L 100,152 L 93.1,116.6 L 63.3,136.7 L 83.4,106.9 L 48,100 L 83.4,93.1 L 63.3,63.3 L 93.1,83.4 Z" fill="var(--pip-green)" opacity="0.95"/>
                                <path d="M 67,25 L 69,35 L 79,37 L 69,39 L 67,49 L 65,39 L 55,37 L 65,35 Z" fill="var(--pip-green)" opacity="0.70"/>
                                <path d="M 133,25 L 135,35 L 145,37 L 135,39 L 133,49 L 131,39 L 121,37 L 131,35 Z" fill="var(--pip-green)" opacity="0.70"/>
                                <path d="M 30,88 L 32,98 L 42,100 L 32,102 L 30,112 L 28,102 L 18,100 L 28,98 Z" fill="var(--pip-green)" opacity="0.70"/>
                                <path d="M 170,88 L 172,98 L 182,100 L 172,102 L 170,112 L 168,102 L 158,100 L 168,98 Z" fill="var(--pip-green)" opacity="0.70"/>
                                <path d="M 67,151 L 69,161 L 79,163 L 69,165 L 67,175 L 65,165 L 55,163 L 65,161 Z" fill="var(--pip-green)" opacity="0.70"/>
                                <path d="M 133,151 L 135,161 L 145,163 L 135,165 L 133,175 L 131,165 L 121,163 L 131,161 Z" fill="var(--pip-green)" opacity="0.70"/>
                            </svg>
                        </div>
                        <div class="emblem-caption">Stable-Tec&nbsp;&nbsp;OS</div>
                    </div>

                    <div class="home-feeds">
                        <div class="feed-block">
                            <div class="panel-label">Радиоприём</div>
                            <div class="feed-content">${radioPreview || '<span class="feed-empty">нет сигнала</span>'}</div>
                        </div>
                        <div class="feed-block">
                            <div class="panel-label">Личные сообщения</div>
                            <div class="feed-content">${msgPreviewHTML || '<span class="feed-empty">входящих нет</span>'}</div>
                        </div>
                    </div>

                    <div class="home-achievements">
                        <div class="achv-label">Достижения</div>
                        <div class="achv-slot">———</div>
                        <div class="achv-slot">———</div>
                        <div class="achv-slot">———</div>
                        <div class="achv-slot">———</div>
                        <div class="achv-slot">———</div>
                    </div>
                </div>
            `;
        }
    };
})();
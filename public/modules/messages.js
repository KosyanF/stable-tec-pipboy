// ==========================================
// МОДУЛЬ ЛИЧНЫХ СООБЩЕНИЙ (ЧАТЫ + НОРМАЛЬНЫЕ НЕПРОЧИТАННЫЕ)
// ==========================================

(function () {

    const tabList = document.getElementById('nav-tabs');
    const tabId = 'tab-messages';

    if (tabList && !document.getElementById(tabId)) {
        const tab = document.createElement('div');
        tab.className = 'tab';
        tab.id = tabId;
        tab.innerHTML = `
    <span>ПОЧТА</span>
    <span id="mail-badge"
        style="
            font-size:11px;
            background:var(--pip-green);
            color:#000;
            padding:2px 6px;
            display:none;
            border-radius:10px;
            min-width:18px;
            text-align:center;
        ">
    </span>
`;
        tab.onclick = () => window.switchTab('messages');
        tabList.appendChild(tab);
    }

    window.modules = window.modules || {};

    let activeChat = null;
    let lastSeenMap = JSON.parse(localStorage.getItem('pipboy_lastSeen') || '{}'); // запоминаем индекс последнего просмотренного сообщения

    function updateMailBadge(grouped) {
        const badge = document.getElementById('mail-badge');
        if (!badge) return;

        let totalUnread = 0;

        for (const npc in grouped) {
            const seenIndex = lastSeenMap[npc] ?? -1;
            const unread = grouped[npc].length - (seenIndex + 1);
            if (unread > 0) totalUnread += unread;
        }

        if (totalUnread > 0) {
            badge.style.display = 'inline-block';
            badge.textContent = totalUnread;
        } else {
            badge.style.display = 'none';
        }
    }

    function recalcBadgeFromLog() {

    const logs = window.dmLog || [];
    const grouped = {};

    logs.forEach(msg => {
        const npc = msg.npcName;
        if (!npc) return;
        if (!grouped[npc]) grouped[npc] = [];
        grouped[npc].push(msg);
    });

    updateMailBadge(grouped);
}

    window.modules['messages'] = {
        render: function (container) {

            const logs = window.dmLog || [];

            const grouped = {};
            logs.forEach(msg => {
                const npc = msg.npcName;
                if (!npc) return;
                if (!grouped[npc]) grouped[npc] = [];
                grouped[npc].push(msg);
            });

            const npcList = Object.keys(grouped).sort((a, b) => {
                const aLast = grouped[a][grouped[a].length - 1];
                const bLast = grouped[b][grouped[b].length - 1];
                return bLast.timestamp.localeCompare(aLast.timestamp);
            });

            if (!activeChat && npcList.length > 0) {
    activeChat = npcList[0];

    // сразу помечаем как прочитанный
    lastSeenMap[activeChat] = grouped[activeChat].length - 1;
    localStorage.setItem('pipboy_lastSeen', JSON.stringify(lastSeenMap));
}

            // фиксируем, что текущий чат просмотрен полностью
            if (activeChat && grouped[activeChat]) {
                lastSeenMap[activeChat] = grouped[activeChat].length - 1;
                localStorage.setItem('pipboy_lastSeen', JSON.stringify(lastSeenMap));
            }

            function updateMailBadge(grouped) {
    const badge = document.getElementById('mail-badge');
    if (!badge) return;

    let totalUnread = 0;

    for (const npc in grouped) {
        const seenIndex = lastSeenMap[npc] ?? -1;
        const unread = grouped[npc].length - (seenIndex + 1);
        if (unread > 0) totalUnread += unread;
    }

    if (totalUnread > 0) {
        badge.style.display = 'inline-flex';
        badge.style.alignItems = 'center';
        badge.style.justifyContent = 'center';
        badge.textContent = totalUnread;
    } else {
        badge.textContent = '';
        badge.style.display = 'none';
    }
}

            const chatListHTML = npcList.map(npc => {

                const seenIndex = lastSeenMap[npc] ?? -1;
                const unread = grouped[npc].length - (seenIndex + 1);
                const isActive = npc === activeChat;

                return `
                    <div onclick="selectChat('${npc}')"
                        style="
                            padding:10px;
                            cursor:pointer;
                            border-bottom:1px solid rgba(74,246,38,0.2);
                            background:${isActive ? 'rgba(74,246,38,0.15)' : 'transparent'};
                            display:flex;
                            justify-content:space-between;
                            align-items:center;
                        ">
                        <span>${npc}</span>
                        ${unread > 0 ? `<span style="background:var(--pip-green);color:#000;padding:2px 6px;font-size:11px;">${unread}</span>` : ''}
                    </div>
                `;
            }).join('') || `<div style="opacity:0.5;padding:10px;">Нет диалогов</div>`;

            const activeMessages = grouped[activeChat] || [];

            const messagesHTML = activeMessages.map(m => {
                const align = m.fromPlayer ? 'flex-end' : 'flex-start';
                const bg = m.fromPlayer ? 'rgba(74,246,38,0.2)' : 'rgba(0,0,0,0.4)';

                return `
                    <div style="display:flex;justify-content:${align};margin-bottom:8px;">
                        <div style="
                            max-width:70%;
                            padding:8px 12px;
                            border:1px solid var(--pip-green);
                            background:${bg};
                            font-size:14px;
                        ">
                            <div style="opacity:0.6;font-size:11px;margin-bottom:3px;">[${m.timestamp}]</div>
                            ${m.message}
                        </div>
                    </div>
                `;
            }).join('');

            container.innerHTML = `
                <div style="position:absolute;top:20px;bottom:20px;left:20px;right:20px;display:flex;border:1px solid var(--pip-green);background:rgba(5,21,5,0.6);box-shadow:0 0 10px rgba(74,246,38,0.1) inset;">

                    <div style="width:220px;border-right:1px solid var(--pip-green);overflow-y:auto;">
                        <div style="padding:10px;font-weight:bold;border-bottom:1px solid var(--pip-green);">
                            ДИАЛОГИ
                        </div>
                        ${chatListHTML}
                    </div>

                    <div style="flex:1;display:flex;flex-direction:column;">

                        <div style="padding:10px;border-bottom:1px solid var(--pip-green);font-weight:bold;">
                            ${activeChat || 'Нет выбранного диалога'}
                        </div>

                        <div id="chat-scroll" style="flex:1;overflow-y:auto;padding:10px;">
                            ${messagesHTML || '<div style="opacity:0.5;">Сообщений нет</div>'}
                        </div>

                        <div style="border-top:1px solid var(--pip-green);padding:10px;">
                            <div style="display:flex;gap:10px;">
                                <input type="text" id="player-reply-input" placeholder="Введите сообщение..." style="flex:1;">
                                <button onclick="sendReply()" style="padding:6px 15px;">ОТПРАВИТЬ</button>
                            </div>
                        </div>

                    </div>

                </div>
            `;

            updateMailBadge(grouped);

            setTimeout(() => {
                const scrollBox = document.getElementById('chat-scroll');
                if (scrollBox) scrollBox.scrollTop = scrollBox.scrollHeight;
            }, 0);
        }
    };

    window.selectChat = function (npc) {

    activeChat = npc;

    const logs = window.dmLog || [];
    const grouped = {};

    logs.forEach(msg => {
        const name = msg.npcName;
        if (!name) return;
        if (!grouped[name]) grouped[name] = [];
        grouped[name].push(msg);
    });

    if (grouped[npc]) {
        lastSeenMap[npc] = grouped[npc].length - 1;
        localStorage.setItem('pipboy_lastSeen', JSON.stringify(lastSeenMap));
    }

    if (window.currentTab === 'messages') {
        window.modules['messages'].render(
            document.getElementById('module-content')
        );
    }

    if (window.recalcMailBadge) {
        window.recalcMailBadge();
    }
};

    window.sendReply = function () {
        const input = document.getElementById('player-reply-input');
        if (!input || !activeChat) return;

        const text = input.value.trim();
        if (!text) return;

        if (window.sendPlayerReply) {
            window.sendPlayerReply(text, activeChat);
        }

        input.value = '';
    };

    window.recalcMailBadge = function () {
    const logs = window.dmLog || [];
    const grouped = {};

    logs.forEach(msg => {
        const npc = msg.npcName;
        if (!npc) return;
        if (!grouped[npc]) grouped[npc] = [];
        grouped[npc].push(msg);
    });

    updateMailBadge(grouped);
};

})();
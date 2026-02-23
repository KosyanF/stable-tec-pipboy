// Модуль Радио (Широковещательный приемник)
(function() {
    // 1. Создаем вкладку в навигации
    const tabList = document.getElementById('nav-tabs');
    const tabId = 'tab-radio';
    
    // Добавляем вкладку "РАДИО", если ее еще нет
    if (tabList && !document.getElementById(tabId)) {
        const tab = document.createElement('div');
        tab.className = 'tab';
        tab.id = tabId;
        tab.innerText = 'РАДИО';
        tab.onclick = () => window.switchTab('radio');
        tabList.appendChild(tab); // Добавляем в конец списка вкладок
    }

    // 2. Регистрируем модуль в глобальном объекте modules
    window.modules = window.modules || {};
    window.modules['radio'] = {
        render: function(container, state) {
            // Берем историю радио из глобального массива, который обновляется в index.html
            const logs = window.radioLog || [];
            
            // Переворачиваем массив, чтобы новые сообщения были сверху
            const reversedLogs = [...logs].reverse();
            
            // Формируем HTML для каждого сообщения
            let logHTML = reversedLogs.map(l => {
                const senderName = l.sender || 'НЕИЗВЕСТНЫЙ';
                return `
                <div style="margin-bottom: 15px; border-left: 3px solid var(--pip-green); padding-left: 15px; background: rgba(74, 246, 38, 0.05); padding-top: 5px; padding-bottom: 5px;">
                    <div style="font-size: 0.85em; opacity: 0.7; border-bottom: 1px dotted rgba(74, 246, 38, 0.4); padding-bottom: 3px; margin-bottom: 5px;">
                        [${l.timestamp}] ПЕРЕДАТЧИК: <span style="font-weight: bold; color: #fff;">${senderName.toUpperCase()}</span>
                    </div>
                    <div style="font-size: 1.1em; line-height: 1.4;">${l.message}</div>
                </div>
                `;
            }).join('');

            // Если эфир пуст
            if (logs.length === 0) {
                logHTML = `<div style="text-align: center; opacity: 0.5; margin-top: 40px; font-size: 1.2em;">[ ЭФИР ПУСТ. СИГНАЛОВ НЕ ОБНАРУЖЕНО ]</div>`;
            }

            // ИСПРАВЛЕНИЕ: Делаем родительский контейнер опорным для абсолютного позиционирования
            container.style.position = 'relative';

            // 3. Рендерим HTML модуля 
            // ИСПРАВЛЕНИЕ: Абсолютное позиционирование (top/bottom/left/right) жестко фиксирует рамку 
            // в пределах видимого экрана, не позволяя ей бесконечно растягиваться вниз.
            container.innerHTML = `
                <div style="position: absolute; top: 20px; bottom: 20px; left: 20px; right: 20px; display: flex; flex-direction: column; overflow: hidden; border: 1px solid var(--pip-green); padding: 15px; box-sizing: border-box; background: rgba(5, 21, 5, 0.6); box-shadow: 0 0 10px rgba(74, 246, 38, 0.1) inset;">
                    <h2 style="text-align: center; border-bottom: 2px solid var(--pip-green); padding-bottom: 10px; margin-top: 0; letter-spacing: 2px; flex-shrink: 0;">РАДИОПРИЕМНИК ПИП-БОЯ</h2>
                    
                    <div id="radio-log-container" style="flex: 1 1 auto; overflow-y: auto; padding: 15px; margin-top: 15px; border: 1px dashed var(--pip-green); background: rgba(0, 0, 0, 0.4); box-shadow: 0 0 5px rgba(0,0,0,0.5) inset;">
                        ${logHTML}
                    </div>
                </div>
            `;
        }
    };
})();
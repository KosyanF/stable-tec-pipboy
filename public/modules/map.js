// ==========================================
// МОДУЛЬ КАРТЫ — Pip-Buck OS v4 (оптимизированный)
//
// Ключевые решения производительности:
// 1. DOM карты кэшируется — img не пересоздаётся при переключении вкладок
// 2. Слой маркеров вынесен ЗА трансформируемый inner — браузер не перерисовывает
//    текстуру карты при обновлении маркеров
// 3. Позиции маркеров пересчитываются из нормализованных координат напрямую в экранные px
//    с учётом текущей трансформации (translate + scale)
// 4. ResizeObserver с debounce 80ms — нет фризов при ресайзе окна
// 5. will-change: transform на canvas-inner — GPU слой, нет CPU repaint при pan/zoom
// 6. Обновление маркеров — только позиции (style.left/top), не innerHTML
// ==========================================

(function () {

    // ── ВКЛАДКА ──
    const tabList = document.getElementById('nav-tabs');
    if (tabList && !document.getElementById('tab-map')) {
        const tab = document.createElement('div');
        tab.className = 'tab';
        tab.id        = 'tab-map';
        tab.innerText = 'КАРТА';
        tab.onclick   = () => window.switchTab('map');
        const radioTab = document.getElementById('tab-radio');
        if (radioTab && radioTab.nextSibling) tabList.insertBefore(tab, radioTab.nextSibling);
        else tabList.appendChild(tab);
    }

    window.modules = window.modules || {};

    // ── ПЕРСИСТЕНТНОЕ СОСТОЯНИЕ ──
    let playerMarkers   = JSON.parse(localStorage.getItem('pipboy_player_markers') || '[]');
    let selectedType    = 'circle';
    let focusedMarkerId = null;
    let mapOffsetX      = 0;
    let mapOffsetY      = 0;
    let mapScale        = 1;
    let deleteMode      = false;

    // Кэш DOM — создаём один раз, переиспользуем
    let _cachedWrap     = null;   // #map-canvas-wrap
    let _cachedInner    = null;   // #map-canvas-inner
    let _cachedLayer    = null;   // #map-markers-overlay (вне inner!)
    let _cachedImg      = null;   // #map-img
    let _imgReady       = false;  // naturalWidth доступен
    let _resizeTimer    = null;
    let _resizeObserver = null;
    let _interactionInited = false;

    // Кэш DOM маркеров: id → element, чтобы не пересоздавать
    const _markerEls = new Map();

    const PLAYER_MARKER_TYPES = {
        circle:  { label: '●  ТОЧКА', svg: (c) => `<circle cx="${c}" cy="${c}" r="${c*0.55}" fill="currentColor"/>` },
        diamond: { label: '◆  РОМБ',  svg: (c) => `<polygon points="${c},${c*0.2} ${c*1.8},${c} ${c},${c*1.8} ${c*0.2},${c}" fill="currentColor"/>` },
        cross:   { label: '✛  КРЕСТ', svg: (c) => `<rect x="${c*0.35}" y="${c*0.05}" width="${c*0.3}" height="${c*0.9}" fill="currentColor"/><rect x="${c*0.05}" y="${c*0.35}" width="${c*0.9}" height="${c*0.3}" fill="currentColor"/>` },
    };

    const GM_TYPES_DISPLAY = {
        triangle_down:'▼', skull:'☠', star:'★',
        exclamation:'!', eye:'◉', flag:'⚑', cross_gm:'✛',
    };

    window.mapState = window.mapState || { gmMarkers: [] };

    // ── СОКЕТ (один раз) ──
    if (!window._mapSocketInited) {
        window._mapSocketInited = true;
        socket.on('map_init',            (d)  => { window.mapState.gmMarkers = d.gmMarkers||[]; syncMarkers(); });
        socket.on('map_gm_marker_add',   (m)  => { window.mapState.gmMarkers.push(m); syncMarkers(); refreshHomeIfNeeded(); });
        socket.on('map_gm_marker_remove',(id) => { window.mapState.gmMarkers = window.mapState.gmMarkers.filter(m=>m.id!==id); syncMarkers(); refreshHomeIfNeeded(); });
        socket.on('map_gm_markers_all',  (ms) => { window.mapState.gmMarkers = ms; syncMarkers(); refreshHomeIfNeeded(); });
    }

    function refreshHomeIfNeeded() {
        if (window.currentTab === 'home' && window.modules['home'])
            window.modules['home'].render(document.getElementById('module-content'), window.myState);
    }

    // ── ГЕОМЕТРИЯ ──

    // Реальный прямоугольник img в px (object-fit:contain → letterbox)
    function getImgRect() {
        if (!_cachedWrap || !_cachedImg) return { left:0, top:0, width:1, height:1 };
        const cW = _cachedWrap.clientWidth, cH = _cachedWrap.clientHeight;
        const aspect = (_imgReady && _cachedImg.naturalWidth)
            ? _cachedImg.naturalWidth / _cachedImg.naturalHeight
            : 16/9;
        let iW, iH;
        if (cW / cH > aspect) { iH = cH; iW = cH * aspect; }
        else                   { iW = cW; iH = cW / aspect; }
        return { left:(cW-iW)/2, top:(cH-iH)/2, width:iW, height:iH };
    }

    // Нормализованные (0–1) → экранные px (в пространстве wrap, с учётом трансформации)
    function normToScreen(nx, ny) {
        const r = getImgRect();
        // Сначала в пространство inner (до transform)
        const localX = r.left + nx * r.width;
        const localY = r.top  + ny * r.height;
        // Применяем трансформацию (origin = 0,0)
        return {
            sx: localX * mapScale + mapOffsetX,
            sy: localY * mapScale + mapOffsetY,
        };
    }

    // Экранные px (относительно wrap) → нормализованные
    function screenToNorm(sx, sy) {
        const r = getImgRect();
        const localX = (sx - mapOffsetX) / mapScale;
        const localY = (sy - mapOffsetY) / mapScale;
        return { nx: (localX - r.left) / r.width, ny: (localY - r.top) / r.height };
    }

    // ── TRANSFORM ──

    function applyTransform() {
        if (_cachedInner)
            _cachedInner.style.transform = `translate(${mapOffsetX}px,${mapOffsetY}px) scale(${mapScale})`;
        positionAllMarkers(); // маркеры вне inner — двигаем их сами
    }

    // ── МАРКЕРЫ ──

    // Создать DOM-элемент маркера (один раз на маркер)
    function createMarkerEl(m) {
        const isGM = m.source === 'gm';
        const el = document.createElement('div');
        el.className = 'map-marker-overlay';
        el.dataset.id     = m.id;
        el.dataset.source = m.source;
        el.style.cssText  = `
            position:absolute;
            width:28px;height:28px;
            transform:translate(-50%,-50%);
            display:flex;align-items:center;justify-content:center;
            cursor:pointer;
            pointer-events:all;
            will-change:transform;
        `;

        if (isGM) {
            const color = m.color || '#ff6b35';
            const sym   = GM_TYPES_DISPLAY[m.type] || '●';
            el.innerHTML = `<span style="font-size:20px;color:${color};text-shadow:0 0 8px ${color};">${sym}</span>`;
        } else {
            const c  = 10;
            const td = PLAYER_MARKER_TYPES[m.type] || PLAYER_MARKER_TYPES.circle;
            el.innerHTML = `<svg width="20" height="20" viewBox="0 0 ${c*2} ${c*2}"
                style="fill:rgba(74,246,38,0.7);filter:drop-shadow(0 0 4px rgba(74,246,38,0.9));">
                ${td.svg(c)}</svg>`;
        }

        if (m.label) {
            const lbl = document.createElement('div');
            lbl.style.cssText = `
                position:absolute;bottom:calc(100% + 4px);left:50%;
                transform:translateX(-50%);white-space:nowrap;font-size:10px;
                background:rgba(5,21,5,0.93);border:1px solid rgba(74,246,38,0.45);
                padding:2px 7px;pointer-events:none;letter-spacing:0.5px;
            `;
            lbl.textContent = m.label;
            el.appendChild(lbl);
        }

        // Обработчики
        el.addEventListener('mousedown', e => e.stopPropagation());
        el.addEventListener('click', e => {
            e.stopPropagation();
            if (!deleteMode) return;
            if (m.source === 'player') {
                playerMarkers = playerMarkers.filter(pm => pm.id !== m.id);
                savePlayerMarkers();
                removeMarkerEl(m.id);
                updateDeleteBtn();
            }
        });

        return el;
    }

    function removeMarkerEl(id) {
        const el = _markerEls.get(id);
        if (el) { el.remove(); _markerEls.delete(id); }
    }

    // Синхронизация DOM маркеров с данными (добавляем новые, удаляем лишние)
    function syncMarkers() {
        if (!_cachedLayer) return;

        const allMarkers = [
            ...playerMarkers.map(m => ({ ...m, source:'player' })),
            ...(window.mapState.gmMarkers || []).map(m => ({ ...m, source:'gm' }))
        ];

        const currentIds = new Set(allMarkers.map(m => m.id));

        // Удалить элементы которых больше нет в данных
        for (const [id, el] of _markerEls) {
            if (!currentIds.has(id)) { el.remove(); _markerEls.delete(id); }
        }

        // Добавить новые
        for (const m of allMarkers) {
            if (!_markerEls.has(m.id)) {
                const el = createMarkerEl(m);
                _cachedLayer.appendChild(el);
                _markerEls.set(m.id, el);
            }
        }

        // Позиционировать все
        positionAllMarkers();
    }

    // Только обновить позиции (дёшево — только style.left/top)
    function positionAllMarkers() {
        if (!_cachedLayer || !_cachedWrap) return;
        const allMarkers = [
            ...playerMarkers.map(m => ({ ...m, source:'player' })),
            ...(window.mapState.gmMarkers || []).map(m => ({ ...m, source:'gm' }))
        ];
        for (const m of allMarkers) {
            const el = _markerEls.get(m.id);
            if (!el) continue;
            const { sx, sy } = normToScreen(m.nx, m.ny);
            el.style.left = sx + 'px';
            el.style.top  = sy + 'px';
        }
    }

    function savePlayerMarkers() {
        localStorage.setItem('pipboy_player_markers', JSON.stringify(playerMarkers));
    }

    // ── КНОПКИ ──

    function updateTypeButtons() {
        Object.keys(PLAYER_MARKER_TYPES).forEach(key => {
            const btn = document.getElementById(`maptype-${key}`);
            if (!btn) return;
            btn.style.background = key===selectedType ? 'var(--pip-green)' : 'transparent';
            btn.style.color      = key===selectedType ? '#051505' : 'var(--pip-green)';
        });
    }

    function updateDeleteBtn() {
        const btn   = document.getElementById('map-delete-mode-btn');
        const toast = document.getElementById('map-delete-toast');
        if (btn)   { btn.style.background = deleteMode ? '#ff3333':'transparent'; btn.style.color = deleteMode ? '#051505':'#ff3333'; }
        if (toast) { toast.style.display  = deleteMode ? 'block':'none'; }
    }

    // ── ПУБЛИЧНЫЕ ХЕЛПЕРЫ ──

    // Вычислить минимальный масштаб — карта заполняет контейнер целиком
    function getMinScale() {
        if (!_cachedWrap || !_cachedImg) return 0.1;
        const cW = _cachedWrap.clientWidth, cH = _cachedWrap.clientHeight;
        const aspect = (_imgReady && _cachedImg.naturalWidth)
            ? _cachedImg.naturalWidth / _cachedImg.naturalHeight : 16/9;
        // При scale=1 img занимает getImgRect().width x getImgRect().height в px
        // Нам нужно чтобы изображение заполнило контейнер — вписать его без letterbox
        let fitW = cW, fitH = cW / aspect;
        if (fitH < cH) { fitH = cH; fitW = cH * aspect; }
        const r = getImgRect();
        // min scale = то что нужно чтобы реальная часть img заполнила контейнер
        return Math.min(cW / r.width, cH / r.height) * 0.9; // 0.9 — небольшой отступ
    }

    window.mapZoom = function(delta) {
        const minS = getMinScale();
        mapScale = Math.max(minS, Math.min(20, mapScale + delta));
        applyTransform();
    };

    window.mapReset = function() {
        // Вписать карту по ширине контейнера, центрировать
        if (_cachedWrap) {
            const r = getImgRect();
            mapScale   = 1;
            mapOffsetX = 0;
            mapOffsetY = 0;
        } else {
            mapScale = 1; mapOffsetX = 0; mapOffsetY = 0;
        }
        applyTransform();
    };

    window.mapSelectType = function(type) {
        selectedType = type; updateTypeButtons();
    };

    window.mapToggleDeleteMode = function() {
        deleteMode = !deleteMode; updateDeleteBtn();
    };

    window.focusMapMarker = function(markerId) {
        focusedMarkerId = markerId;
        window.switchTab('map');
    };

    window.getQuestMarker = function(questText) {
        return (window.mapState.gmMarkers||[]).find(m => m.linkedQuest === questText) || null;
    };

    // ── ВЗАИМОДЕЙСТВИЕ (инициализируется один раз) ──

    function initMapInteraction() {
        if (_interactionInited) return;
        _interactionInited = true;

        const wrap = _cachedWrap;
        let clickMoved = false, dragStartX, dragStartY, dragStartOX, dragStartOY;

        wrap.addEventListener('mousedown', e => {
            if (e.button !== 0) return;
            clickMoved = false;
            dragStartX = e.clientX; dragStartY = e.clientY;
            dragStartOX = mapOffsetX; dragStartOY = mapOffsetY;

            const onMove = em => {
                const dx = em.clientX - dragStartX, dy = em.clientY - dragStartY;
                if (Math.abs(dx) > 5 || Math.abs(dy) > 5) {
                    clickMoved = true;
                    mapOffsetX = dragStartOX + dx; mapOffsetY = dragStartOY + dy;
                    applyTransform();
                }
            };
            const onUp = eu => {
                document.removeEventListener('mousemove', onMove);
                document.removeEventListener('mouseup', onUp);
                if (!clickMoved) handleMapClick(eu);
            };
            document.addEventListener('mousemove', onMove);
            document.addEventListener('mouseup', onUp);
        });

        wrap.addEventListener('wheel', e => {
            e.preventDefault();
            const rect = wrap.getBoundingClientRect();
            const mx = e.clientX - rect.left, my = e.clientY - rect.top;
            const delta = e.deltaY < 0 ? 0.15 : -0.15;
            const minS  = getMinScale();
            const ns    = Math.max(minS, Math.min(20, mapScale + delta));
            const ratio = ns / mapScale;
            mapOffsetX = mx - ratio * (mx - mapOffsetX);
            mapOffsetY = my - ratio * (my - mapOffsetY);
            mapScale   = ns;
            applyTransform();
        }, { passive: false });

        // ResizeObserver с debounce — только пересчёт позиций, не перестройка DOM
        _resizeObserver = new ResizeObserver(() => {
            clearTimeout(_resizeTimer);
            _resizeTimer = setTimeout(positionAllMarkers, 80);
        });
        _resizeObserver.observe(wrap);
    }

    function handleMapClick(e) {
        if (deleteMode) return;
        const rect = _cachedWrap.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const { nx, ny } = screenToNorm(sx, sy);
        if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return;

        const labelInput = document.getElementById('map-label-input');
        const label = labelInput ? labelInput.value.trim() : '';

        const marker = { id: 'pm_'+Date.now(), type: selectedType, nx, ny, label, source:'player' };
        playerMarkers.push({ id: marker.id, type: marker.type, nx, ny, label });
        savePlayerMarkers();
        if (labelInput) labelInput.value = '';

        // Добавляем маркер в DOM немедленно (без полного syncMarkers)
        const el = createMarkerEl(marker);
        _cachedLayer.appendChild(el);
        _markerEls.set(marker.id, el);
        const { sx: ex, sy: ey } = normToScreen(nx, ny);
        el.style.left = ex + 'px';
        el.style.top  = ey + 'px';
    }

    // ── ПОСТРОЕНИЕ DOM (один раз) ──

    function buildMapDOM(container) {
        // Создаём структуру
        const wrap = document.createElement('div');
        wrap.id = 'map-wrap';

        const typeButtonsHTML = Object.entries(PLAYER_MARKER_TYPES).map(([key, val]) => `
            <button id="maptype-${key}" onclick="window.mapSelectType('${key}')"
                style="padding:5px 10px;font-size:12px;margin:0;box-shadow:none;
                    background:${selectedType===key?'var(--pip-green)':'transparent'};
                    color:${selectedType===key?'#051505':'var(--pip-green)'};
                    border:1px solid var(--pip-green);cursor:pointer;font-family:inherit;">
                ${val.label}</button>
        `).join('');

        wrap.innerHTML = `
            <style>
                #map-wrap { position:absolute;inset:20px;display:flex;flex-direction:column;border:1px solid rgba(74,246,38,0.4);background:rgba(5,21,5,0.7);overflow:hidden;box-shadow:0 0 15px rgba(74,246,38,0.08) inset; }
                #map-toolbar { display:flex;align-items:center;gap:8px;padding:8px 14px;border-bottom:1px solid rgba(74,246,38,0.25);flex-shrink:0;flex-wrap:wrap; }
                .toolbar-label { font-size:10px;letter-spacing:2px;opacity:0.5;text-transform:uppercase; }
                #map-canvas-wrap { flex:1;position:relative;overflow:hidden;cursor:crosshair;background:#000; }
                #map-canvas-inner { position:absolute;width:100%;height:100%;transform-origin:0 0; }
                #map-img { position:absolute;top:0;left:0;width:100%;height:100%;object-fit:contain;opacity:0.88;pointer-events:none;user-select:none;image-rendering:-webkit-optimize-contrast;image-rendering:crisp-edges; }
                .scanline-map { position:absolute;inset:0;pointer-events:none;z-index:2;background:repeating-linear-gradient(0deg,transparent,transparent 3px,rgba(0,0,0,0.12) 3px,rgba(0,0,0,0.12) 4px); }
                #map-markers-overlay { position:absolute;inset:0;pointer-events:none;z-index:3;overflow:visible; }
                .map-marker-overlay { position:absolute; }
                #map-zoom-controls { position:absolute;right:12px;top:12px;display:flex;flex-direction:column;gap:4px;z-index:10; }
                #map-zoom-controls button { width:30px;height:30px;font-size:18px;padding:0;line-height:1;border:1px solid var(--pip-green);background:rgba(5,21,5,0.9);color:var(--pip-green);cursor:pointer;font-family:inherit;box-shadow:0 0 6px rgba(74,246,38,0.2);margin:0; }
                #map-zoom-controls button:hover { background:var(--pip-green);color:#051505; }
                #map-hint { position:absolute;bottom:10px;left:50%;transform:translateX(-50%);font-size:10px;opacity:0.3;letter-spacing:1px;pointer-events:none;white-space:nowrap; }
                #map-delete-toast { position:absolute;top:12px;left:50%;transform:translateX(-50%);background:rgba(255,51,51,0.15);border:1px solid #ff3333;color:#ff3333;padding:6px 16px;font-size:12px;letter-spacing:1px;display:none;z-index:20;pointer-events:none; }
                #map-label-input { background:transparent;border:1px solid var(--pip-green);color:var(--pip-green);padding:5px 8px;font-family:inherit;font-size:12px;width:160px;box-shadow:none;margin:0; }
                #map-label-input:focus { outline:none;background:rgba(74,246,38,0.07); }
                #map-delete-mode-btn { padding:5px 12px;font-size:12px;border:1px solid #ff3333;cursor:pointer;font-family:inherit;margin:0;box-shadow:none; }
            </style>
            <div id="map-toolbar">
                <span class="toolbar-label">Метка:</span>
                ${typeButtonsHTML}
                <input id="map-label-input" type="text" placeholder="Подпись (необязательно)" maxlength="30">
                <button id="map-delete-mode-btn" onclick="window.mapToggleDeleteMode()">✕ УДАЛИТЬ</button>
            </div>
            <div id="map-canvas-wrap">
                <div id="map-canvas-inner">
                    <img id="map-img" src="/map.webp" crossorigin="anonymous" alt="Карта" draggable="false">
                    <div class="scanline-map"></div>
                </div>
                <!-- Слой маркеров вне inner — не перерисовывается при transform карты -->
                <div id="map-markers-overlay"></div>
                <div id="map-zoom-controls">
                    <button onclick="window.mapZoom(0.25)">+</button>
                    <button onclick="window.mapZoom(-0.25)">−</button>
                    <button onclick="window.mapReset()" style="font-size:10px;">↺</button>
                </div>
                <div id="map-hint">ЛКМ — метка &nbsp;|&nbsp; зажать — перемещение &nbsp;|&nbsp; колесо — зум</div>
                <div id="map-delete-toast">РЕЖИМ УДАЛЕНИЯ: нажмите на свою метку</div>
            </div>`;

        container.appendChild(wrap);

        // Кэшируем ссылки
        _cachedWrap  = wrap.querySelector('#map-canvas-wrap');
        _cachedInner = wrap.querySelector('#map-canvas-inner');
        _cachedLayer = wrap.querySelector('#map-markers-overlay');
        _cachedImg   = wrap.querySelector('#map-img');

        _imgReady = _cachedImg.complete && !!_cachedImg.naturalWidth;
        if (!_imgReady) {
            _cachedImg.addEventListener('load', () => {
                _imgReady = true;
                positionAllMarkers();
            }, { once: true });
        }
    }

    // ── ГЛАВНЫЙ РЕНДЕР ──

    window.modules['map'] = {
        render: function (container) {
            socket.emit('map_request_init');

            // ── Кэширование DOM ──
            // Если карта уже построена и находится в другом контейнере — просто перемещаем
            const existingWrap = document.getElementById('map-wrap');
            if (existingWrap) {
                // Просто переносим в текущий container (он уже пустой после switchTab)
                container.innerHTML = '';
                // Перенести style тоже (он внутри map-wrap.innerHTML)
                container.appendChild(existingWrap);
            } else {
                container.innerHTML = '';
                buildMapDOM(container);
            }

            applyTransform();
            initMapInteraction();
            syncMarkers();
            updateDeleteBtn();
            updateTypeButtons();

            // Фокус на метке
            if (focusedMarkerId) {
                const allM = [...playerMarkers, ...(window.mapState.gmMarkers||[])];
                const target = allM.find(m => m.id === focusedMarkerId);
                if (target && _cachedWrap) {
                    mapScale   = 2.5;
                    const r    = getImgRect();
                    const lx   = r.left + target.nx * r.width;
                    const ly   = r.top  + target.ny * r.height;
                    mapOffsetX = _cachedWrap.clientWidth  / 2 - lx * mapScale;
                    mapOffsetY = _cachedWrap.clientHeight / 2 - ly * mapScale;
                    applyTransform();
                }
                focusedMarkerId = null;
            }
        }
    };

    socket.emit('map_request_init');

})();
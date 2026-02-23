// ==========================================
// Pip-Buck SERVER v7 (Карта + Метки)
// ==========================================

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

app.get('/admin', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

// ===== ПУТИ =====

const DATA_DIR = path.join(__dirname, 'data');
const RADIO_FILE    = path.join(DATA_DIR, 'radio.json');
const DM_FILE       = path.join(DATA_DIR, 'dm_history.json');
const PLAYERS_FILE  = path.join(DATA_DIR, 'players.json');
const MAP_FILE      = path.join(DATA_DIR, 'map_markers.json');

// ===== JSON УТИЛИТЫ =====

function ensureDataFiles() {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR);
    if (!fs.existsSync(RADIO_FILE))   fs.writeFileSync(RADIO_FILE,   JSON.stringify([]));
    if (!fs.existsSync(DM_FILE))      fs.writeFileSync(DM_FILE,      JSON.stringify({}));
    if (!fs.existsSync(PLAYERS_FILE)) fs.writeFileSync(PLAYERS_FILE, JSON.stringify({}));
    if (!fs.existsSync(MAP_FILE))     fs.writeFileSync(MAP_FILE,     JSON.stringify([]));
}

function loadJSON(filePath, fallback) {
    try {
        return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch (e) {
        console.error(`Ошибка чтения ${filePath}`, e);
        return fallback;
    }
}

function saveJSON(filePath, data) {
    try {
        fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
    } catch (e) {
        console.error(`Ошибка записи ${filePath}`, e);
    }
}

ensureDataFiles();

let radioHistory  = loadJSON(RADIO_FILE,   []);
let dmHistory     = loadJSON(DM_FILE,      {});
let playersState  = loadJSON(PLAYERS_FILE, {});
let gmMapMarkers  = loadJSON(MAP_FILE,     []);  // Метки GM на карте

let clients = {};

// ===== SOCKET =====

io.on('connection', (socket) => {

    // ===== УДАЛЕНИЕ ЛС (GM) =====
socket.on('gm_delete_dm', (data) => {
    const { playerId, index } = data;

    if (!playersState[playerId]) return;
    if (!dmHistory[playerId]) return;
    if (index < 0 || index >= dmHistory[playerId].length) return;

    dmHistory[playerId].splice(index, 1);
    saveJSON(DM_FILE, dmHistory);

    io.to(playerId).emit('dm_history', dmHistory[playerId]);
    io.emit('gm_update_dm', {
        playerId: playerId,
        history: dmHistory[playerId]
    });
});
    
    // ===== LOGIN ИГРОКА =====

    socket.on('player_login', (data) => {

        if (!data.username) {
            socket.emit('login_error', 'Введите имя.');
            return;
        }

        const username = data.username.trim();
        const playerId = username
            .toLowerCase()
    		.replace(/\s+/g, '_')
    		.replace(/[^\p{L}0-9_]/gu, '');

        if (playersState[playerId]) {
            playersState[playerId].username = username;
        } else {
            playersState[playerId] = {
                id: playerId,
                username: username,
                state: {}
            };
        }

        saveJSON(PLAYERS_FILE, playersState);

        socket.join(playerId);

        socket.emit('login_success', {
            id: playerId,
            username: username,
            state: playersState[playerId].state
        });

        socket.emit('radio_history', radioHistory);
        socket.emit('dm_history', dmHistory[playerId] || []);

        // Отправить метки карты GM при входе
        socket.emit('map_init', { gmMarkers: gmMapMarkers });

        io.emit('gm_update_players', playersState);
    });

    // ===== LOGIN GM =====

    socket.on('gm_login', (pass) => {
        if (pass === '1234' || pass === 'admin') {
            socket.emit('gm_login_success', { players: playersState });
            socket.emit('radio_history', radioHistory);
            socket.emit('gm_dm_history', dmHistory);
            socket.emit('map_init', { gmMarkers: gmMapMarkers });
        } else {
            socket.emit('login_error', 'ОШИБКА: ОТКАЗАНО В ДОСТУПЕ');
        }
    });

    // ===== ЗАПРОС ДАННЫХ КАРТЫ =====

    socket.on('map_request_init', () => {
        socket.emit('map_init', { gmMarkers: gmMapMarkers });
    });

    // ===== МЕТКИ GM НА КАРТЕ =====

    socket.on('gm_add_map_marker', (markerData) => {
        // linkedPlayers — массив ID (новый формат) или одиночный ID (совместимость)
        const linkedPlayers = Array.isArray(markerData.linkedPlayers)
            ? markerData.linkedPlayers
            : (markerData.linkedPlayer ? [markerData.linkedPlayer] : []);

        const marker = {
            id: 'gm_' + Date.now(),
            type: markerData.type || 'quest_normal',
            nx: markerData.nx,
            ny: markerData.ny,
            label: markerData.label || '',
            color: markerData.color || '#4af626',
            linkedQuest:   markerData.linkedQuest || null,
            linkedPlayers: linkedPlayers
        };

        gmMapMarkers.push(marker);
        saveJSON(MAP_FILE, gmMapMarkers);
        io.emit('map_gm_marker_add', marker);

        // Уведомить каждого привязанного игрока
        for (const pid of linkedPlayers) {
            io.to(pid).emit('server_event', {
                type: 'quest_marker_added',
                payload: { markerId: marker.id, questText: marker.linkedQuest }
            });
        }
    });

    socket.on('gm_remove_map_marker', (markerId) => {
        gmMapMarkers = gmMapMarkers.filter(m => m.id !== markerId);
        saveJSON(MAP_FILE, gmMapMarkers);
        io.emit('map_gm_marker_remove', markerId);
    });

    socket.on('gm_clear_map_markers', () => {
        gmMapMarkers = [];
        saveJSON(MAP_FILE, gmMapMarkers);
        io.emit('map_gm_markers_all', gmMapMarkers);
    });

    // ===== ОБНОВЛЕНИЕ STATE =====

    socket.on('gm_update_player', (data) => {
        const { playerId, newState } = data;

        if (playersState[playerId]) {

            if (!playersState[playerId].state)
                playersState[playerId].state = {};

            for (let moduleName in newState) {
                playersState[playerId].state[moduleName] = {
                    ...(playersState[playerId].state[moduleName] || {}),
                    ...newState[moduleName]
                };
            }

            saveJSON(PLAYERS_FILE, playersState);

            io.to(playerId).emit('server_event', {
                type: 'state_update',
                target: playerId,
                payload: playersState[playerId].state
            });

            io.emit('gm_update_players', playersState);
        }
    });

    socket.on('player_update_state', (data) => {
        const { playerId, newState } = data;

        if (playersState[playerId]) {

            if (!playersState[playerId].state)
                playersState[playerId].state = {};

            for (let moduleName in newState) {
                playersState[playerId].state[moduleName] = {
                    ...(playersState[playerId].state[moduleName] || {}),
                    ...newState[moduleName]
                };
            }

            saveJSON(PLAYERS_FILE, playersState);

            io.to(playerId).emit('server_event', {
                type: 'state_update',
                target: playerId,
                payload: playersState[playerId].state
            });

            io.emit('gm_update_players', playersState);
        }
    });

    // ===== ЛИЧНЫЕ СООБЩЕНИЯ =====

    socket.on('send_dm', (data) => {

        if (!data || !data.targetId) return;
        const targetId = data.targetId;

        const messageData = {
            npcName: data.npcName || "НЕИЗВЕСТНЫЙ",
            message: data.message || "",
            timestamp: new Date().toLocaleTimeString('ru-RU')
        };

        io.to(targetId).emit('receive_dm', messageData);

        if (!dmHistory[targetId]) dmHistory[targetId] = [];
        dmHistory[targetId].push(messageData);
        saveJSON(DM_FILE, dmHistory);

        io.emit('gm_update_dm', {
            playerId: targetId,
            history: dmHistory[targetId]
        });
    });

    socket.on('player_reply', (data) => {

        const playerId = data.playerId;
        if (!playersState[playerId]) return;

        const messageData = {
            npcName: data.targetNpc || "НЕИЗВЕСТНЫЙ",
            message: data.message || "",
            timestamp: new Date().toLocaleTimeString('ru-RU'),
            fromPlayer: true
        };

        if (!dmHistory[playerId]) dmHistory[playerId] = [];
        dmHistory[playerId].push(messageData);
        saveJSON(DM_FILE, dmHistory);

        io.to(playerId).emit('receive_dm', messageData);

        io.emit('gm_update_dm', {
            playerId: playerId,
            history: dmHistory[playerId]
        });
    });

    socket.on('gm_delete_player', (playerId) => {

        if (!playersState[playerId]) return;

        delete playersState[playerId];

        if (dmHistory[playerId]) {
            delete dmHistory[playerId];
            saveJSON(DM_FILE, dmHistory);
        }

        saveJSON(PLAYERS_FILE, playersState);
        io.emit('gm_update_players', playersState);
    });

    // ===== РАДИО =====

    socket.on('send_radio', (data) => {

        if (!data || !data.message) return;

        const radioMessage = {
            sender: data.sender || "СИСТЕМА СТОЙЛА",
            message: data.message,
            timestamp: new Date().toLocaleTimeString('ru-RU')
        };

        radioHistory.push(radioMessage);
        saveJSON(RADIO_FILE, radioHistory);

        io.emit('receive_radio', radioMessage);
    });

    socket.on('clear_radio_history', () => {
        radioHistory = [];
        saveJSON(RADIO_FILE, radioHistory);
        io.emit('radio_history', radioHistory);
    });

    // ===== МАРКЕРЫ (legacy) =====

    socket.on('add_marker', (markerData) => {
        io.emit('new_marker', markerData);
    });

    socket.on('disconnect', () => {
        if (clients[socket.id]) {
            delete clients[socket.id];
            io.emit('update_client_list', Object.values(clients));
        }
    });
});

	

// ===== ЗАПУСК =====

const PORT = 3000;
server.listen(PORT, () => {
    console.log(`\n=========================================`);
    console.log(`[SERVER] Stable-Tec Server / Pip-Buck v7 запущен`);
    console.log(`Игроки и GM: http://localhost:${PORT}`);
    console.log(`Пароль Оверсира: 1234 или admin`);
    console.log(`=========================================\n`);
});
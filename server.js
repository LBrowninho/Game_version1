const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');


const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });


let lobbies = {};


wss.on('connection', (ws) => {
    ws.on('message', (message) => {
        try {
            const data = JSON.parse(message);
            if (data.type === 'createLobby') {
                const lobbyId = Math.random().toString(36).substring(2, 8);
                lobbies[lobbyId] = {
                    players: {},
                    prompts: data.prompts || [],
                    state: { round: 0, phase: 'waiting', answers: {}, guesses: {}, scores: {} },
                    hostId: data.playerId
                };
                lobbies[lobbyId].players[data.playerId] = { name: data.name, ws };
                ws.send(JSON.stringify({ type: 'lobbyCreated', lobbyId }));
            } else if (data.type === 'joinLobby') {
                const lobby = lobbies[data.lobbyId];
                if (lobby) {
                    lobby.players[data.playerId] = { name: data.name, ws };
                    broadcastLobby(lobby, data.lobbyId);
                } else {
                    ws.send(JSON.stringify({ type: 'error', message: 'Lobby not found' }));
                }
            } else if (data.type === 'startRound') {
                const lobby = lobbies[data.lobbyId];
                if (lobby && lobby.hostId === data.playerId) {
                    lobby.state.phase = 'answering';
                    lobby.state.answers = {};
                    broadcastLobby(lobby, data.lobbyId, { type: 'newPrompt', prompt: lobby.prompts[lobby.state.round] });
                }
            } else if (data.type === 'submitAnswer') {
                const lobby = lobbies[data.lobbyId];
                if (lobby) {
                    lobby.state.answers[data.playerId] = data.answer;
                    checkAllAnswered(lobby, data.lobbyId);
                }
            } else if (data.type === 'submitGuesses') {
                const lobby = lobbies[data.lobbyId];
                if (lobby) {
                    lobby.state.guesses[data.playerId] = data.guesses;
                    checkAllGuessed(lobby, data.lobbyId);
                }
            }
        } catch (e) {
            console.error('Message error:', e);
        }
    });
});


function broadcastLobby(lobby, lobbyId, extra = null) {
    Object.entries(lobby.players).forEach(([pid, player]) => {
        try {
            player.ws.send(JSON.stringify({
                type: 'lobbyUpdate',
                lobbyId,
                players: Object.fromEntries(Object.entries(lobby.players).map(([id, p]) => [id, p.name])),
                state: lobby.state,
                ...(extra || {})
            }));
        } catch (e) {
            console.error('Send error:', e);
        }
    });
}


function checkAllAnswered(lobby, lobbyId) {
    if (Object.keys(lobby.state.answers).length === Object.keys(lobby.players).length) {
        lobby.state.phase = 'guessing';
        broadcastLobby(lobby, lobbyId, { type: 'guessPhase' });
    }
}


function checkAllGuessed(lobby, lobbyId) {
    if (Object.keys(lobby.state.guesses).length === Object.keys(lobby.players).length) {
        const answersArr = Object.entries(lobby.state.answers);
        const highest = answersArr.reduce((a, b) => (Number(b[1]) > Number(a[1]) ? b : a))[0];
        const lowest = answersArr.reduce((a, b) => (Number(b[1]) < Number(a[1]) ? b : a))[0];
        Object.keys(lobby.players).forEach(pid => {
            lobby.state.scores[pid] = lobby.state.scores[pid] || 0;
            const g = lobby.state.guesses[pid];
            if (g.highest === highest) lobby.state.scores[pid]++;
            if (g.lowest === lowest) lobby.state.scores[pid]++;
        });
        lobby.state.phase = 'reveal';
        broadcastLobby(lobby, lobbyId, { type: 'reveal', answers: lobby.state.answers, highest, lowest, scores: lobby.state.scores });
    }
}


app.use(express.static(path.join(__dirname, 'public')));


const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
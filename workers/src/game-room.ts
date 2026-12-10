import { DurableObject } from 'cloudflare:workers';
import type {
  GameState,
  Player,
  Question,
  WebSocketMessage,
  Env,
} from './types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function readJoinPayload(
  value: unknown
): { name: string; roomCode: string } | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.name !== 'string' ||
    typeof value.roomCode !== 'string' ||
    value.name.trim() === ''
  ) {
    return null;
  }
  return {
    name: value.name,
    roomCode: value.roomCode,
  };
}

function readAnswerPayload(value: unknown): { answerIndex: number } | null {
  if (!isRecord(value) || typeof value.answerIndex !== 'number') return null;
  if (!Number.isInteger(value.answerIndex) || value.answerIndex < 0) {
    return null;
  }
  return { answerIndex: value.answerIndex };
}

function readIconPayload(
  value: unknown
): { playerId: string; iconName: string } | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.playerId !== 'string' ||
    typeof value.iconName !== 'string' ||
    value.playerId === '' ||
    value.iconName.trim() === ''
  ) {
    return null;
  }
  return { playerId: value.playerId, iconName: value.iconName };
}

// Default questions - can be customized per game
const DEFAULT_QUESTIONS: Question[] = [
  {
    question: "What is Humza's favorite color?",
    options: ['Blue', 'Red', 'Green', 'Purple'],
    correctAnswer: 0,
    displayOrder: 0,
  },
  {
    question: 'In what year was Humza born?',
    options: ['1995', '1998', '2000', '2002'],
    correctAnswer: 1,
    displayOrder: 1,
  },
  {
    question: "What is Humza's favorite food?",
    options: ['Pizza', 'Biryani', 'Sushi', 'Tacos'],
    correctAnswer: 1,
    displayOrder: 2,
  },
  {
    question: "What is Humza's hobby?",
    options: ['Gaming', 'Reading', 'Cooking', 'Programming'],
    correctAnswer: 3,
    displayOrder: 3,
  },
  {
    question: "What's Humza's dream vacation destination?",
    options: ['Japan', 'Switzerland', 'Maldives', 'Iceland'],
    correctAnswer: 0,
    displayOrder: 4,
  },
];

export class GameRoom extends DurableObject<Env> {
  private sessions: Map<WebSocket, string>; // WebSocket -> playerId
  private gameState: GameState | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sessions = new Map();

    // Load game state from storage
    this.ctx.blockConcurrencyWhile(async () => {
      this.gameState =
        (await this.ctx.storage.get<GameState>('gameState')) || null;
    });
  }

  async fetch(request: Request): Promise<Response> {
    console.log('Durable Object fetch called with URL:', request.url);
    console.log('Request method:', request.method);
    console.log(
      'Request headers:',
      Object.fromEntries(request.headers.entries())
    );

    // Handle WebSocket upgrade
    const upgradeHeader = request.headers.get('Upgrade');
    console.log('Upgrade header:', upgradeHeader);

    if (upgradeHeader === 'websocket') {
      console.log('WebSocket upgrade request received in Durable Object');
      console.log('Creating WebSocket pair...');
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      console.log('WebSocket pair created, handling session...');

      await this.handleSession(server);
      console.log('Session handled, returning response...');

      return new Response(null, {
        status: 101,
        webSocket: client,
      });
    }

    // Handle HTTP requests
    const url = new URL(request.url);

    if (url.pathname === '/state' && request.method === 'GET') {
      return new Response(JSON.stringify(this.gameState), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response('Not found', { status: 404 });
  }

  async handleSession(webSocket: WebSocket) {
    console.log('=== Starting handleSession ===');
    console.log('Handling new WebSocket session');
    console.log('WebSocket readyState:', webSocket.readyState);
    console.log('WebSocket URL:', webSocket.url);
    console.log('WebSocket protocol:', webSocket.protocol);
    this.ctx.acceptWebSocket(webSocket);
    console.log('WebSocket accepted by state');

    // Send current game state to new connection
    if (this.gameState) {
      console.log('Sending initial game state to new connection');
      this.send(webSocket, {
        type: 'game-state-update',
        payload: this.getPublicGameState(),
      });
    } else {
      console.log('No game state available for new connection');
    }
  }

  // Handle incoming WebSocket messages (required by Durable Objects)
  async webSocketMessage(webSocket: WebSocket, message: string | ArrayBuffer) {
    try {
      console.log('=== webSocketMessage called ===');
      console.log('Received raw message:', message);
      console.log('Message type:', typeof message);
      console.log('WebSocket readyState:', webSocket.readyState);

      const data: WebSocketMessage = JSON.parse(message as string);
      console.log('Parsed message:', data);
      console.log('Message type:', data.type);
      console.log('Message payload:', data.payload);

      await this.handleMessage(webSocket, data);
      console.log('=== Message Processing Complete ===');
    } catch (error) {
      console.error('Error handling message:', error);
      console.error('Raw message that caused error:', message);
      this.send(webSocket, {
        type: 'error',
        payload: { message: 'Invalid message format' },
      });
    }
  }

  // Handle WebSocket close (required by Durable Objects)
  async webSocketClose(
    webSocket: WebSocket,
    code: number,
    reason: string,
    wasClean: boolean
  ) {
    console.log('=== webSocketClose called ===');
    console.log('Close code:', code);
    console.log('Close reason:', reason);
    console.log('Was clean:', wasClean);

    const playerId = this.playerIdFor(webSocket);
    const stillPresent =
      !!playerId &&
      !!this.gameState?.players.some(player => player.id === playerId);
    this.unbindPlayer(webSocket);
    if (stillPresent && this.gameState && playerId) {
      console.log('Removing player:', playerId);
      // Remove player
      this.gameState.players = this.gameState.players.filter(
        p => p.id !== playerId
      );
      await this.saveState();
      this.broadcast({
        type: 'game-state-update',
        payload: this.getPublicGameState(),
      });
    }
  }

  // Handle WebSocket errors (required by Durable Objects)
  async webSocketError(webSocket: WebSocket, error: unknown) {
    console.log('=== webSocketError called ===');
    console.error('WebSocket error:', error);
  }

  async handleMessage(webSocket: WebSocket, message: WebSocketMessage) {
    console.log('handleMessage called with:', message);
    switch (message.type) {
      case 'join-game': {
        console.log('Handling join-game message');
        const joinPayload = readJoinPayload(message.payload);
        if (!joinPayload) {
          this.send(webSocket, {
            type: 'error',
            payload: { message: 'Invalid join payload' },
          });
          break;
        }
        await this.handleJoinGame(webSocket, joinPayload);
        break;
      }
      case 'start-quiz':
        await this.handleStartQuiz(webSocket);
        break;
      case 'submit-answer': {
        const answerPayload = readAnswerPayload(message.payload);
        if (!answerPayload) {
          this.send(webSocket, {
            type: 'error',
            payload: { message: 'Invalid answer payload' },
          });
          break;
        }
        await this.handleSubmitAnswer(webSocket, answerPayload);
        break;
      }
      case 'reveal-answers':
        await this.handleRevealAnswers(webSocket);
        break;
      case 'next-question':
        console.log('Received next-question message');
        await this.handleNextQuestion(webSocket);
        break;
      case 'reset-game':
        await this.handleResetGame(webSocket);
        break;
      case 'update-player-icon': {
        const iconPayload = readIconPayload(message.payload);
        if (!iconPayload) {
          this.send(webSocket, {
            type: 'error',
            payload: { message: 'Invalid icon payload' },
          });
          break;
        }
        await this.handleUpdatePlayerIcon(webSocket, iconPayload);
        break;
      }
      case 'close-game':
        await this.handleCloseGame(webSocket);
        break;
      case 'leave-game':
        await this.handleLeaveGame(webSocket);
        break;
      default:
        this.send(webSocket, {
          type: 'error',
          payload: { message: 'Unknown message type' },
        });
    }
  }

  async handleJoinGame(
    webSocket: WebSocket,
    payload: { name: string; roomCode: string }
  ) {
    console.log('handleJoinGame called with payload:', payload);
    const { name, roomCode } = payload;
    const hasAdmin =
      this.gameState?.players.some(player => player.isAdmin) ?? false;
    const isAdmin = !hasAdmin;

    // Initialize game if it doesn't exist
    if (!this.gameState) {
      console.log('Initializing new game state');
      // For local development, skip database operations
      console.log('Skipping database load for local development');

      this.gameState = {
        gameId: crypto.randomUUID(),
        roomCode: roomCode || this.generateRoomCode(),
        hostName: isAdmin ? name : 'Host',
        players: [],
        currentQuestion: -1,
        isQuizActive: false,
        showResults: false,
        status: 'lobby',
        questions: DEFAULT_QUESTIONS,
        answers: {},
        createdAt: Date.now(),
      };
      console.log('Created new game state:', this.gameState);
    }

    const playerId = crypto.randomUUID();
    const player: Player = {
      id: playerId,
      socketId: null,
      name,
      score: 0,
      isAdmin,
      hasAnswered: false,
      joinedAt: Date.now(),
    };

    console.log('Adding player to game:', player);
    this.gameState.players.push(player);
    this.bindPlayer(webSocket, playerId);

    await this.saveState();

    // Send success to joining player
    console.log('Sending join-success to player:', playerId);
    this.send(webSocket, {
      type: 'join-success',
      payload: { playerId, isAdmin },
    });

    // Broadcast player joined event to all players (except the joining player)
    const otherSockets = this.ctx
      .getWebSockets()
      .filter(s => s !== webSocket);
    otherSockets.forEach(socket => {
      this.send(socket, {
        type: 'player-joined',
        payload: {
          playerName: name,
          gameState: this.getPublicGameState(),
        },
      });
    });

    // Broadcast updated state to all
    console.log('Broadcasting game state update');
    this.broadcast({
      type: 'game-state-update',
      payload: this.getPublicGameState(),
    });
  }

  async handleStartQuiz(webSocket: WebSocket) {
    const playerId = this.playerIdFor(webSocket);
    if (!this.gameState || !playerId) return;

    const player = this.gameState.players.find(p => p.id === playerId);
    if (!player || !player.isAdmin) {
      this.send(webSocket, {
        type: 'error',
        payload: { message: 'Only admin can start the quiz' },
      });
      return;
    }

    this.gameState.isQuizActive = true;
    this.gameState.currentQuestion = 0;
    this.gameState.status = 'active';
    this.gameState.showResults = false;
    this.gameState.answers = {};
    this.gameState.startedAt = Date.now();

    // Reset all players
    this.gameState.players.forEach(p => {
      p.hasAnswered = false;
      p.score = 0;
    });

    await this.saveState();

    this.broadcast({
      type: 'quiz-started',
      payload: {},
    });

    this.broadcast({
      type: 'game-state-update',
      payload: this.getPublicGameState(),
    });
  }

  async handleSubmitAnswer(
    webSocket: WebSocket,
    payload: { answerIndex: number }
  ) {
    const playerId = this.playerIdFor(webSocket);
    if (!this.gameState || !playerId) return;

    const player = this.gameState.players.find(p => p.id === playerId);
    if (
      !player ||
      player.hasAnswered ||
      !this.gameState.isQuizActive ||
      this.gameState.showResults
    ) {
      return;
    }

    player.hasAnswered = true;
    this.gameState.answers[playerId] = payload.answerIndex;

    await this.saveState();

    this.broadcast({
      type: 'game-state-update',
      payload: this.getPublicGameState(),
    });
  }

  async handleRevealAnswers(webSocket: WebSocket) {
    const playerId = this.playerIdFor(webSocket);
    if (!this.gameState || !playerId) return;

    const player = this.gameState.players.find(p => p.id === playerId);
    if (!player || !player.isAdmin) return;

    this.gameState.showResults = true;

    // Calculate scores
    const currentQuestion =
      this.gameState.questions[this.gameState.currentQuestion];
    Object.entries(this.gameState.answers).forEach(([pId, answerIndex]) => {
      const p = this.gameState!.players.find(player => player.id === pId);
      if (p && answerIndex === currentQuestion.correctAnswer) {
        p.score += 100;
      }
    });

    await this.saveState();

    this.broadcast({
      type: 'game-state-update',
      payload: this.getPublicGameState(),
    });
  }

  async handleNextQuestion(webSocket: WebSocket) {
    console.log('handleNextQuestion called');
    const playerId = this.playerIdFor(webSocket);
    if (!this.gameState || !playerId) {
      console.log('No game state or player ID');
      return;
    }

    const player = this.gameState.players.find(p => p.id === playerId);
    if (!player || !player.isAdmin) {
      console.log(
        'Player not found or not admin:',
        player?.name,
        player?.isAdmin
      );
      return;
    }

    console.log(
      'Current question:',
      this.gameState.currentQuestion,
      'Total questions:',
      this.gameState.questions.length
    );

    if (this.gameState.currentQuestion < this.gameState.questions.length - 1) {
      // Move to next question
      this.gameState.currentQuestion++;
      this.gameState.showResults = false;
      this.gameState.answers = {};
      this.gameState.players.forEach(p => (p.hasAnswered = false));
      console.log('Moved to question:', this.gameState.currentQuestion);
    } else {
      // Quiz ended
      console.log('Quiz ended - all questions completed');
      this.gameState.isQuizActive = false;
      this.gameState.status = 'completed';
      this.gameState.endedAt = Date.now();

      this.broadcast({
        type: 'quiz-ended',
        payload: {},
      });
    }

    await this.saveState();
    console.log('Game state saved');

    this.broadcast({
      type: 'game-state-update',
      payload: this.getPublicGameState(),
    });
    console.log('Game state broadcasted');
  }

  async handleResetGame(webSocket: WebSocket) {
    const playerId = this.playerIdFor(webSocket);
    if (!this.gameState || !playerId) return;

    const player = this.gameState.players.find(p => p.id === playerId);
    if (!player || !player.isAdmin) return;

    this.gameState.currentQuestion = -1;
    this.gameState.isQuizActive = false;
    this.gameState.showResults = false;
    this.gameState.status = 'lobby';
    this.gameState.answers = {};
    this.gameState.players.forEach(p => {
      p.hasAnswered = false;
      p.score = 0;
    });

    await this.saveState();

    this.broadcast({
      type: 'game-state-update',
      payload: this.getPublicGameState(),
    });
  }

  getPublicGameState() {
    if (!this.gameState) return null;

    const currentQ = this.gameState.questions[this.gameState.currentQuestion];

    return {
      players: this.gameState.players.map(p => ({
        id: p.id,
        name: p.name,
        score: p.score,
        isAdmin: p.isAdmin,
        hasAnswered: p.hasAnswered,
        iconName: p.iconName,
      })),
      currentQuestion: this.gameState.currentQuestion,
      isQuizActive: this.gameState.isQuizActive,
      showResults: this.gameState.showResults,
      totalQuestions: this.gameState.questions.length,
      question: currentQ
        ? {
            question: currentQ.question,
            options: currentQ.options,
            correctAnswer: this.gameState.showResults
              ? currentQ.correctAnswer
              : null,
          }
        : null,
      answers: this.gameState.answers,
      roomCode: this.gameState.roomCode,
    };
  }

  async handleUpdatePlayerIcon(
    webSocket: WebSocket,
    payload: { playerId: string; iconName: string }
  ) {
    console.log('Handling update-player-icon:', payload);

    const sessionPlayerId = this.playerIdFor(webSocket);
    if (!this.gameState || sessionPlayerId !== payload.playerId) {
      this.send(webSocket, {
        type: 'error',
        payload: {
          message: this.gameState
            ? 'You can only update your own icon'
            : 'Game not initialized',
        },
      });
      return;
    }

    // Find the player and update their icon
    const playerIndex = this.gameState.players.findIndex(
      p => p.id === payload.playerId
    );
    if (playerIndex === -1) {
      this.send(webSocket, {
        type: 'error',
        payload: { message: 'Player not found' },
      });
      return;
    }

    // Update the player's icon
    this.gameState.players[playerIndex].iconName = payload.iconName;

    // Save the updated state
    await this.saveState();

    // Broadcast the updated game state to all players
    this.broadcast({
      type: 'game-state-update',
      payload: this.getPublicGameState(),
    });

    console.log(
      'Player icon updated successfully:',
      payload.playerId,
      payload.iconName
    );
  }

  async handleCloseGame(webSocket: WebSocket) {
    console.log('Handling close-game request');

    if (!this.gameState) {
      this.send(webSocket, {
        type: 'error',
        payload: { message: 'Game not initialized' },
      });
      return;
    }

    // Get the player ID from the sessions Map
    const playerId = this.playerIdFor(webSocket);
    if (!playerId) {
      this.send(webSocket, {
        type: 'error',
        payload: { message: 'Player not found in session' },
      });
      return;
    }

    // Find the player in the game state
    const requester = this.gameState.players.find(p => p.id === playerId);
    if (!requester || !requester.isAdmin) {
      this.send(webSocket, {
        type: 'error',
        payload: { message: 'Only admins can close the game' },
      });
      return;
    }

    // Update game status to completed
    this.gameState.status = 'completed';
    this.gameState.endedAt = Date.now();
    this.gameState.isQuizActive = false;

    // Save the updated state
    await this.saveState();

    // Broadcast game closure to all players
    this.broadcast({
      type: 'game-closed',
      payload: {
        message: 'Game has been closed by the host',
        gameState: this.getPublicGameState(),
      },
    });

    // Close all WebSocket connections
    const sockets = this.ctx.getWebSockets();
    sockets.forEach(socket => {
      socket.close(1000, 'Game closed by host');
    });

    console.log('Game closed successfully by admin:', requester.name);
  }

  async saveState() {
    if (this.gameState) {
      await this.ctx.storage.put('gameState', this.gameState);
    }
  }

  broadcast(message: WebSocketMessage) {
    const sockets = this.ctx.getWebSockets();
    sockets.forEach(socket => {
      this.send(socket, message);
    });
  }

  private bindPlayer(webSocket: WebSocket, playerId: string) {
    this.sessions.set(webSocket, playerId);
    webSocket.serializeAttachment({ playerId });
  }

  private unbindPlayer(webSocket: WebSocket) {
    this.sessions.delete(webSocket);
    webSocket.serializeAttachment(null);
  }

  private playerIdFor(webSocket: WebSocket): string | null {
    const cached = this.sessions.get(webSocket);
    if (cached) return cached;

    const attached = webSocket.deserializeAttachment() as {
      playerId?: unknown;
    } | null;
    if (attached && typeof attached.playerId === 'string') {
      this.sessions.set(webSocket, attached.playerId);
      return attached.playerId;
    }
    return null;
  }

  getSocketId(webSocket: WebSocket): string | null {
    // Since we're using WebSocket objects as keys in the sessions Map,
    // we need to find the player ID associated with this WebSocket
    return this.playerIdFor(webSocket) || null;
  }

  async handleLeaveGame(webSocket: WebSocket) {
    console.log('Handling leave-game request');

    if (!this.gameState) {
      this.send(webSocket, {
        type: 'error',
        payload: { message: 'Game not initialized' },
      });
      return;
    }

    // Get the player leaving
    const playerId = this.playerIdFor(webSocket);
    if (!playerId) {
      this.send(webSocket, {
        type: 'error',
        payload: { message: 'Player not found in session' },
      });
      return;
    }

    const leaver = this.gameState.players.find(p => p.id === playerId);

    if (!leaver) {
      this.send(webSocket, {
        type: 'error',
        payload: { message: 'Player not found' },
      });
      return;
    }

    console.log('Player leaving:', leaver.name);

    // Remove the player from the game
    this.gameState.players = this.gameState.players.filter(
      p => p.id !== playerId
    );

    this.unbindPlayer(webSocket);

    // If the leaving player was an admin and there are other players, promote another player to admin
    if (leaver.isAdmin && this.gameState.players.length > 0) {
      // Find the first non-admin player and make them admin
      const newAdminIndex = this.gameState.players.findIndex(p => !p.isAdmin);
      if (newAdminIndex !== -1) {
        this.gameState.players[newAdminIndex].isAdmin = true;
        console.log(
          'Promoted new admin:',
          this.gameState.players[newAdminIndex].name
        );
      }
    }

    // Save the updated state
    await this.saveState();

    // Broadcast player left message to remaining players
    this.broadcast({
      type: 'player-left',
      payload: {
        message: `${leaver.name} has left the game`,
        playerName: leaver.name,
        gameState: this.getPublicGameState(),
      },
    });

    // Close the WebSocket connection for the leaving player
    webSocket.close(1000, 'Player left game');

    console.log('Player left successfully:', leaver.name);
  }

  send(socket: WebSocket, message: WebSocketMessage) {
    try {
      console.log('Sending message to client:', message);
      console.log('WebSocket readyState:', socket.readyState);
      const messageStr = JSON.stringify(message);
      console.log('Serialized message:', messageStr);
      socket.send(messageStr);
      console.log('Message sent successfully');
    } catch (error) {
      console.error('Error sending message:', error);
      console.error('Message that failed to send:', message);
    }
  }

  generateRoomCode(): string {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
  }
}

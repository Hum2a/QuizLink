import { GameRoom } from './game-room';
import {
  AdminAPI,
  type QuestionBankItem,
  type QuizTemplate,
} from './admin-api';
import { Auth } from './auth';
import { UserAuth } from './user-auth';
import { Database } from './database';
import type { Env } from './types';

export { GameRoom };

// CORS headers
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Handle CORS preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders });
    }

    // WebSocket upgrade for game rooms
    if (url.pathname.startsWith('/game/')) {
      console.log('WebSocket request received for path:', url.pathname);
      console.log('Request method:', request.method);
      console.log(
        'Request headers:',
        Object.fromEntries(request.headers.entries())
      );

      const upgradeHeader = request.headers.get('Upgrade');
      const connectionHeader = request.headers.get('Connection');
      console.log('Upgrade header:', upgradeHeader);
      console.log('Connection header:', connectionHeader);

      const roomCode = url.pathname.split('/')[2];
      console.log('Extracted room code:', roomCode);

      if (!roomCode) {
        console.log('No room code found, returning 400');
        return new Response('Room code required', { status: 400 });
      }

      // Get or create Durable Object for this room
      const id = env.GAME_ROOM.idFromName(roomCode);
      const stub = env.GAME_ROOM.get(id);
      console.log('Created Durable Object stub for room:', roomCode);

      // Forward request to Durable Object
      console.log('Forwarding request to Durable Object');
      return stub.fetch(request);
    }

    // Health check
    if (url.pathname === '/health') {
      return new Response(
        JSON.stringify({ status: 'ok', timestamp: Date.now() }),
        {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    // Debug endpoint to test database connection
    if (url.pathname === '/debug/db' && request.method === 'GET') {
      try {
        if (!env.DATABASE_URL) {
          return new Response(
            JSON.stringify({
              error: 'DATABASE_URL not configured',
              status: 'error',
            }),
            {
              status: 500,
              headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            }
          );
        }

        const db = new Database(env.DATABASE_URL);
        const result = await db.sql`SELECT 1 as test`;

        return new Response(
          JSON.stringify({
            status: 'ok',
            database: 'connected',
            testQuery: result[0],
          }),
          {
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          }
        );
      } catch (error) {
        return new Response(
          JSON.stringify({
            status: 'error',
            error: error instanceof Error ? error.message : 'Unknown error',
            database: 'failed',
          }),
          {
            status: 500,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          }
        );
      }
    }

    // API endpoints for game management
    if (url.pathname === '/api/create-room' && request.method === 'POST') {
      try {
        const body = (await request.json()) as {
          hostName: string;
          quizId?: string;
          roomCode?: string;
        };

        // For local development, skip database operations
        const roomCode =
          body.roomCode ||
          'LOCAL' + Math.random().toString(36).substr(2, 5).toUpperCase();

        console.log(
          'Creating game with room code:',
          roomCode,
          'host:',
          body.hostName
        );

        // For local development, just return success without database operations
        const gameId = 'local-' + Date.now();
        console.log('Game created successfully with ID:', gameId);

        return new Response(
          JSON.stringify({
            roomCode,
            gameId,
            success: true,
          }),
          {
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          }
        );
      } catch (error) {
        console.error('Create room error:', error);
        return new Response(
          JSON.stringify({
            error: 'Failed to create game room',
            details: error instanceof Error ? error.message : 'Unknown error',
          }),
          {
            status: 500,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          }
        );
      }
    }

    // Validate room exists
    if (
      url.pathname.startsWith('/api/validate-room/') &&
      request.method === 'GET'
    ) {
      const roomCode = url.pathname.split('/')[3];
      if (!roomCode) {
        return new Response(JSON.stringify({ error: 'Room code required' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      // For local development, always return that room exists
      return new Response(
        JSON.stringify({
          exists: true,
          roomCode,
          hostName: 'Local Host',
          status: 'lobby',
        }),
        {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    // Get room state (for debugging)
    if (url.pathname.startsWith('/api/room/') && request.method === 'GET') {
      const roomCode = url.pathname.split('/')[3];
      if (!roomCode) {
        return new Response('Room code required', { status: 400 });
      }

      const id = env.GAME_ROOM.idFromName(roomCode);
      const stub = env.GAME_ROOM.get(id);

      return stub.fetch(new Request(`${url.origin}/state`));
    }

    // Admin auth endpoints (public)
    if (url.pathname.startsWith('/api/auth/admin/') && env.DATABASE_URL) {
      return handleAuthAPI(request, url, env);
    }

    if (
      !env.JWT_SECRET &&
      (url.pathname.startsWith('/api/auth/user/') ||
        url.pathname.startsWith('/api/user/') ||
        url.pathname.startsWith('/api/social/') ||
        (url.pathname.startsWith('/api/admin/') &&
          !url.pathname.startsWith('/api/auth/admin/')))
    ) {
      return new Response(
        JSON.stringify({ error: 'Server auth is not configured' }),
        {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    // User auth endpoints (public)
    if (url.pathname.startsWith('/api/auth/user/')) {
      return handleUserAuthAPI(request, url, env);
    }

    // Legacy auth redirect
    if (url.pathname.startsWith('/api/auth/') && env.DATABASE_URL) {
      return handleAuthAPI(request, url, env);
    }

    // User quiz API endpoints (protected)
    if (url.pathname.startsWith('/api/user/') && env.DATABASE_URL) {
      return handleUserAPI(request, url, env);
    }

    // Social API endpoints (protected)
    if (url.pathname.startsWith('/api/social/') && env.DATABASE_URL) {
      return handleSocialAPI(request, url, env);
    }

    // Admin API endpoints (protected)
    if (url.pathname.startsWith('/api/admin/') && env.DATABASE_URL) {
      return handleAdminAPI(request, url, env);
    }

    // Root path handler
    if (url.pathname === '/') {
      return new Response(
        JSON.stringify({
          message: 'QuizLink API is running!',
          version: '1.0.0',
          endpoints: {
            health: '/health',
            debug: '/debug/db',
            createRoom: '/api/create-room',
            validateRoom: '/api/validate-room/{code}',
            userAuth: '/api/auth/user/*',
            adminAuth: '/api/auth/admin/*',
            websocket: '/game/{roomCode}',
          },
        }),
        {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    return new Response('Not found', {
      status: 404,
      headers: corsHeaders,
    });
  },
};

async function handleAuthAPI(
  request: Request,
  url: URL,
  env: Env
): Promise<Response> {
  const auth = new Auth(env.DATABASE_URL);

  try {
    // POST /api/auth/register - Register new user
    if (url.pathname === '/api/auth/register' && request.method === 'POST') {
      const body = (await request.json()) as {
        email: string;
        password: string;
        name: string;
      };

      if (!body.email || !body.password || !body.name) {
        return new Response(
          JSON.stringify({ error: 'Missing required fields' }),
          {
            status: 400,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          }
        );
      }

      try {
        const user = await auth.register(body.email, body.password, body.name);
        const token = await auth.generateToken(user);

        return new Response(JSON.stringify({ user, token }), {
          status: 201,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      } catch (error) {
        return new Response(
          JSON.stringify({ error: (error as Error).message }),
          {
            status: 400,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          }
        );
      }
    }

    // POST /api/auth/login - Login user
    if (url.pathname === '/api/auth/login' && request.method === 'POST') {
      const body = (await request.json()) as {
        email: string;
        password: string;
      };

      if (!body.email || !body.password) {
        return new Response(
          JSON.stringify({ error: 'Missing email or password' }),
          {
            status: 400,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          }
        );
      }

      const result = await auth.login(body.email, body.password);

      if (!result) {
        return new Response(
          JSON.stringify({ error: 'Invalid email or password' }),
          {
            status: 401,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          }
        );
      }

      return new Response(JSON.stringify(result), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // GET /api/auth/me - Get current user
    if (url.pathname === '/api/auth/me' && request.method === 'GET') {
      const token = auth.extractToken(request);

      if (!token) {
        return new Response(JSON.stringify({ error: 'No token provided' }), {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const user = await auth.getUserFromToken(token);

      if (!user) {
        return new Response(JSON.stringify({ error: 'Invalid token' }), {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      return new Response(JSON.stringify({ user }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ error: 'Endpoint not found' }), {
      status: 404,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error) {
    console.error('Auth API error:', error);
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
}

async function handleUserAuthAPI(
  request: Request,
  url: URL,
  env: Env
): Promise<Response> {
  try {
    const userAuth = new UserAuth(env.DATABASE_URL, env.JWT_SECRET);
    // POST /api/auth/user/register
    if (
      url.pathname === '/api/auth/user/register' &&
      request.method === 'POST'
    ) {
      const body = (await request.json()) as {
        email: string;
        password: string;
        username: string;
        display_name: string;
      };

      if (
        !body.email ||
        !body.password ||
        !body.username ||
        !body.display_name
      ) {
        return new Response(
          JSON.stringify({ error: 'Missing required fields' }),
          {
            status: 400,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          }
        );
      }

      if (body.password.length < 6) {
        return new Response(
          JSON.stringify({ error: 'Password must be at least 6 characters' }),
          {
            status: 400,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          }
        );
      }

      try {
        const result = await userAuth.register(
          body.email,
          body.password,
          body.username,
          body.display_name
        );
        return new Response(JSON.stringify(result), {
          status: 201,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      } catch (error) {
        return new Response(
          JSON.stringify({ error: (error as Error).message }),
          {
            status: 400,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          }
        );
      }
    }

    // POST /api/auth/user/login
    if (url.pathname === '/api/auth/user/login' && request.method === 'POST') {
      try {
        const body = (await request.json()) as {
          emailOrUsername: string;
          password: string;
        };

        console.log('Login attempt for:', body.emailOrUsername);

        if (!body.emailOrUsername || !body.password) {
          return new Response(
            JSON.stringify({ error: 'Missing credentials' }),
            {
              status: 400,
              headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            }
          );
        }

        const result = await userAuth.login(
          body.emailOrUsername,
          body.password
        );

        if (!result) {
          console.log('Login failed for:', body.emailOrUsername);
          return new Response(
            JSON.stringify({ error: 'Invalid credentials' }),
            {
              status: 401,
              headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            }
          );
        }

        console.log('Login successful for:', body.emailOrUsername);

        return new Response(JSON.stringify(result), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      } catch (error) {
        console.error('Login error:', error);
        return new Response(
          JSON.stringify({
            error: 'Login failed',
            details: error instanceof Error ? error.message : 'Unknown error',
          }),
          {
            status: 500,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          }
        );
      }
    }

    // GET /api/auth/user/me
    if (url.pathname === '/api/auth/user/me' && request.method === 'GET') {
      const token = userAuth.extractToken(request);

      if (!token) {
        return new Response(JSON.stringify({ error: 'No token provided' }), {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const user = await userAuth.getUserFromToken(token);

      if (!user) {
        return new Response(JSON.stringify({ error: 'Invalid token' }), {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      return new Response(JSON.stringify({ user }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // GET /api/auth/user/profile
    if (url.pathname === '/api/auth/user/profile' && request.method === 'GET') {
      const token = userAuth.extractToken(request);

      if (!token) {
        return new Response(JSON.stringify({ error: 'No token provided' }), {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const payload = await userAuth.verifyToken(token);
      if (!payload) {
        return new Response(JSON.stringify({ error: 'Invalid token' }), {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const profile = await userAuth.getUserProfile(payload.userId);

      if (!profile) {
        return new Response(JSON.stringify({ error: 'User not found' }), {
          status: 404,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      return new Response(JSON.stringify(profile), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // POST /api/auth/user/request-password-reset
    if (
      url.pathname === '/api/auth/user/request-password-reset' &&
      request.method === 'POST'
    ) {
      const body = (await request.json()) as { email: string };

      if (!body.email) {
        return new Response(JSON.stringify({ error: 'Email is required' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      try {
        const result = await userAuth.requestPasswordReset(body.email);
        return new Response(JSON.stringify(result), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      } catch {
        return new Response(
          JSON.stringify({ error: 'Failed to process password reset request' }),
          {
            status: 500,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          }
        );
      }
    }

    // POST /api/auth/user/reset-password
    if (
      url.pathname === '/api/auth/user/reset-password' &&
      request.method === 'POST'
    ) {
      const body = (await request.json()) as {
        token: string;
        password: string;
      };

      if (!body.token || !body.password) {
        return new Response(
          JSON.stringify({ error: 'Token and password are required' }),
          {
            status: 400,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          }
        );
      }

      try {
        const result = await userAuth.resetPassword(body.token, body.password);
        return new Response(JSON.stringify(result), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      } catch {
        return new Response(
          JSON.stringify({ error: 'Failed to reset password' }),
          {
            status: 500,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          }
        );
      }
    }

    return new Response(JSON.stringify({ error: 'Endpoint not found' }), {
      status: 404,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error) {
    console.error('User auth API error:', error);
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
}

async function handleUserAPI(
  request: Request,
  url: URL,
  env: Env
): Promise<Response> {
  // Verify user authentication
  const userAuth = new UserAuth(env.DATABASE_URL, env.JWT_SECRET);
  const token = userAuth.extractToken(request);

  if (!token) {
    return new Response(JSON.stringify({ error: 'Authentication required' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const payload = await userAuth.verifyToken(token);

  if (!payload) {
    return new Response(JSON.stringify({ error: 'Invalid or expired token' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const adminAPI = new AdminAPI(env.DATABASE_URL);
  const pathParts = url.pathname.split('/');

  try {
    // GET /api/user/quizzes - Get user's quizzes
    if (url.pathname === '/api/user/quizzes' && request.method === 'GET') {
      const quizzes = await adminAPI.getUserQuizzes(payload.userId);
      return new Response(JSON.stringify(quizzes), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // GET /api/user/quizzes/public - Get public quizzes
    if (
      url.pathname === '/api/user/quizzes/public' &&
      request.method === 'GET'
    ) {
      const quizzes = await adminAPI.getPublicQuizzes();
      return new Response(JSON.stringify(quizzes), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // GET /api/user/quizzes/:id - Get specific quiz
    if (
      pathParts[3] === 'quizzes' &&
      pathParts[4] &&
      request.method === 'GET' &&
      !pathParts[5]
    ) {
      const quiz = await adminAPI.getQuizTemplate(pathParts[4]);
      if (!quiz) {
        return new Response(JSON.stringify({ error: 'Quiz not found' }), {
          status: 404,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify(quiz), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // POST /api/user/quizzes - Create quiz
    if (url.pathname === '/api/user/quizzes' && request.method === 'POST') {
      const body = (await request.json()) as Omit<
        QuizTemplate,
        'id' | 'created_at' | 'updated_at' | 'times_played' | 'created_by'
      >;
      const id = await adminAPI.createQuizTemplate(body, payload.userId);
      return new Response(JSON.stringify({ id }), {
        status: 201,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // PUT /api/user/quizzes/:id - Update quiz
    if (
      pathParts[3] === 'quizzes' &&
      pathParts[4] &&
      request.method === 'PUT'
    ) {
      const body = (await request.json()) as Partial<QuizTemplate>;
      await adminAPI.updateQuizTemplate(pathParts[4], body);
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // DELETE /api/user/quizzes/:id - Delete quiz
    if (
      pathParts[3] === 'quizzes' &&
      pathParts[4] &&
      request.method === 'DELETE'
    ) {
      await adminAPI.deleteQuizTemplate(pathParts[4]);
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // GET /api/user/quizzes/:id/questions - Get quiz questions
    if (
      pathParts[3] === 'quizzes' &&
      pathParts[4] &&
      pathParts[5] === 'questions' &&
      request.method === 'GET'
    ) {
      const questions = await adminAPI.getQuizQuestions(pathParts[4]);
      return new Response(JSON.stringify(questions), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // POST /api/user/quizzes/:id/questions - Add question
    if (
      pathParts[3] === 'quizzes' &&
      pathParts[4] &&
      pathParts[5] === 'questions' &&
      request.method === 'POST'
    ) {
      const body = (await request.json()) as Omit<QuestionBankItem, 'id'>;
      body.quiz_template_id = pathParts[4];
      const id = await adminAPI.addQuestion(body);
      return new Response(JSON.stringify({ id }), {
        status: 201,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // PUT /api/user/questions/:id - Update question
    if (
      pathParts[3] === 'questions' &&
      pathParts[4] &&
      request.method === 'PUT'
    ) {
      const body = (await request.json()) as Partial<QuestionBankItem>;
      await adminAPI.updateQuestion(pathParts[4], body);
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // DELETE /api/user/questions/:id - Delete question
    if (
      pathParts[3] === 'questions' &&
      pathParts[4] &&
      request.method === 'DELETE'
    ) {
      await adminAPI.deleteQuestion(pathParts[4]);
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // GET /api/user/permissions - Get user permissions and roles
    if (url.pathname === '/api/user/permissions' && request.method === 'GET') {
      const { RolePermissions } = await import('./role-permissions');
      const rolePermissions = new RolePermissions(env.DATABASE_URL);

      const userRoles = await rolePermissions.getUserRoles(payload.userId);
      const user = await userAuth.getUserFromToken(token);

      return new Response(
        JSON.stringify({
          user_id: payload.userId,
          email: user?.email,
          username: user?.username,
          display_name: user?.display_name,
          roles: userRoles,
        }),
        {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    return new Response(JSON.stringify({ error: 'Endpoint not found' }), {
      status: 404,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error) {
    console.error('User API error:', error);
    return new Response(
      JSON.stringify({
        error: 'Internal server error',
        message: (error as Error).message,
      }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }
}

async function handleAdminAPI(
  request: Request,
  url: URL,
  env: Env
): Promise<Response> {
  // Verify authentication
  const userAuth = new UserAuth(env.DATABASE_URL, env.JWT_SECRET);
  const token = userAuth.extractToken(request);

  if (!token) {
    return new Response(JSON.stringify({ error: 'Authentication required' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const payload = await userAuth.verifyToken(token);

  if (!payload) {
    return new Response(JSON.stringify({ error: 'Invalid or expired token' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  // Check if user has admin/developer role
  const { RolePermissions } = await import('./role-permissions');
  const rolePermissions = new RolePermissions(env.DATABASE_URL);
  const userRoles = await rolePermissions.getUserRoles(payload.userId);

  const hasAdminAccess = userRoles.some(
    role => role.name === 'admin' || role.name === 'developer'
  );

  if (!hasAdminAccess) {
    return new Response(JSON.stringify({ error: 'Admin access required' }), {
      status: 403,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const adminAPI = new AdminAPI(env.DATABASE_URL);
  const pathParts = url.pathname.split('/');

  try {
    // GET /api/admin/quizzes - Get all quiz templates
    if (url.pathname === '/api/admin/quizzes' && request.method === 'GET') {
      const quizzes = await adminAPI.getAllQuizTemplates();
      return new Response(JSON.stringify(quizzes), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // GET /api/admin/quizzes/:id - Get specific quiz template
    if (
      pathParts[3] === 'quizzes' &&
      pathParts[4] &&
      request.method === 'GET'
    ) {
      const quiz = await adminAPI.getQuizTemplate(pathParts[4]);
      if (!quiz) {
        return new Response(JSON.stringify({ error: 'Quiz not found' }), {
          status: 404,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify(quiz), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // POST /api/admin/quizzes - Create quiz template
    if (url.pathname === '/api/admin/quizzes' && request.method === 'POST') {
      const body = (await request.json()) as Omit<
        QuizTemplate,
        'id' | 'created_at' | 'updated_at' | 'times_played' | 'created_by'
      >;
      const id = await adminAPI.createQuizTemplate(body);
      return new Response(JSON.stringify({ id }), {
        status: 201,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // PUT /api/admin/quizzes/:id - Update quiz template
    if (
      pathParts[3] === 'quizzes' &&
      pathParts[4] &&
      request.method === 'PUT'
    ) {
      const body = (await request.json()) as Partial<QuizTemplate>;
      await adminAPI.updateQuizTemplate(pathParts[4], body);
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // DELETE /api/admin/quizzes/:id - Delete quiz template
    if (
      pathParts[3] === 'quizzes' &&
      pathParts[4] &&
      request.method === 'DELETE'
    ) {
      await adminAPI.deleteQuizTemplate(pathParts[4]);
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // GET /api/admin/quizzes/:id/questions - Get quiz questions
    if (
      pathParts[3] === 'quizzes' &&
      pathParts[4] &&
      pathParts[5] === 'questions' &&
      request.method === 'GET'
    ) {
      const questions = await adminAPI.getQuizQuestions(pathParts[4]);
      return new Response(JSON.stringify(questions), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // POST /api/admin/quizzes/:id/questions - Add question
    if (
      pathParts[3] === 'quizzes' &&
      pathParts[4] &&
      pathParts[5] === 'questions' &&
      request.method === 'POST'
    ) {
      const body = (await request.json()) as Omit<QuestionBankItem, 'id'>;
      body.quiz_template_id = pathParts[4];
      const id = await adminAPI.addQuestion(body);
      return new Response(JSON.stringify({ id }), {
        status: 201,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // PUT /api/admin/questions/:id - Update question
    if (
      pathParts[3] === 'questions' &&
      pathParts[4] &&
      request.method === 'PUT'
    ) {
      const body = (await request.json()) as Partial<QuestionBankItem>;
      await adminAPI.updateQuestion(pathParts[4], body);
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // DELETE /api/admin/questions/:id - Delete question
    if (
      pathParts[3] === 'questions' &&
      pathParts[4] &&
      request.method === 'DELETE'
    ) {
      await adminAPI.deleteQuestion(pathParts[4]);
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // POST /api/admin/quizzes/:id/reorder - Reorder questions
    if (
      pathParts[3] === 'quizzes' &&
      pathParts[4] &&
      pathParts[5] === 'reorder' &&
      request.method === 'POST'
    ) {
      const body = (await request.json()) as { questionIds: string[] };
      await adminAPI.reorderQuestions(pathParts[4], body.questionIds);
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // GET /api/admin/quizzes/:id/analytics - Get quiz analytics
    if (
      pathParts[3] === 'quizzes' &&
      pathParts[4] &&
      pathParts[5] === 'analytics' &&
      request.method === 'GET'
    ) {
      const analytics = await adminAPI.getQuizAnalytics(pathParts[4]);
      return new Response(JSON.stringify(analytics), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // GET /api/admin/categories - Get all categories
    if (url.pathname === '/api/admin/categories' && request.method === 'GET') {
      const categories = await adminAPI.getCategories();
      return new Response(JSON.stringify(categories), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // User Management Endpoints
    // GET /api/admin/users - Get all users with their roles (alias for users-with-roles)
    if (url.pathname === '/api/admin/users' && request.method === 'GET') {
      const { RolePermissions } = await import('./role-permissions');
      const rolePermissions = new RolePermissions(env.DATABASE_URL);
      const users = await rolePermissions.getUsersWithRoles();
      return new Response(JSON.stringify({ users }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Role Management Endpoints
    const { RolePermissions } = await import('./role-permissions');
    const rolePermissions = new RolePermissions(env.DATABASE_URL);

    // GET /api/admin/users-with-roles - Get all users with their roles
    if (
      url.pathname === '/api/admin/users-with-roles' &&
      request.method === 'GET'
    ) {
      const users = await rolePermissions.getUsersWithRoles();
      return new Response(JSON.stringify(users), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // GET /api/admin/roles - Get all roles
    if (url.pathname === '/api/admin/roles' && request.method === 'GET') {
      const roles = await rolePermissions.getAllRoles();
      return new Response(JSON.stringify(roles), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // POST /api/admin/assign-role - Assign role to user
    if (
      url.pathname === '/api/admin/assign-role' &&
      request.method === 'POST'
    ) {
      const body = (await request.json()) as {
        userId: string;
        roleName: string;
      };
      await rolePermissions.assignRole(
        body.userId,
        body.roleName,
        payload.userId
      );
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // POST /api/admin/users/assign-role - Assign role to user (alternative endpoint)
    if (
      url.pathname === '/api/admin/users/assign-role' &&
      request.method === 'POST'
    ) {
      const body = (await request.json()) as {
        userId: string;
        roleName: string;
      };
      await rolePermissions.assignRole(
        body.userId,
        body.roleName,
        payload.userId
      );
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // DELETE /api/admin/remove-role - Remove role from user
    if (
      url.pathname === '/api/admin/remove-role' &&
      request.method === 'DELETE'
    ) {
      const body = (await request.json()) as {
        userId: string;
        roleName: string;
      };
      await rolePermissions.removeRole(body.userId, body.roleName);
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // POST /api/admin/users/remove-role - Remove role from user (alternative endpoint)
    if (
      url.pathname === '/api/admin/users/remove-role' &&
      request.method === 'POST'
    ) {
      const body = (await request.json()) as {
        userId: string;
        roleName: string;
      };
      await rolePermissions.removeRole(body.userId, body.roleName);
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ error: 'Endpoint not found' }), {
      status: 404,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error) {
    console.error('Admin API error:', error);
    return new Response(
      JSON.stringify({
        error: 'Internal server error',
        message: (error as Error).message,
      }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }
}

// Social API handler
async function handleSocialAPI(
  request: Request,
  url: URL,
  env: Env
): Promise<Response> {
  const userAuth = new UserAuth(env.DATABASE_URL, env.JWT_SECRET);
  const token = userAuth.extractToken(request);

  if (!token) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const payload = await userAuth.getUserFromToken(token);
  if (!payload) {
    return new Response(JSON.stringify({ error: 'Invalid token' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const pathParts = url.pathname.split('/');
  const db = new Database(env.DATABASE_URL);

  try {
    // Friends endpoints
    // GET /api/social/friends - Get user's friends
    if (url.pathname === '/api/social/friends' && request.method === 'GET') {
      const friends = await db.sql`
        SELECT f.id, f.friend_id, f.status, f.created_at, f.accepted_at,
               u.username, u.display_name, u.avatar_url, u.is_online, u.last_active
        FROM friends f
        JOIN users u ON f.friend_id = u.id
        WHERE f.user_id = ${payload.id} AND f.status = 'accepted'
        ORDER BY u.is_online DESC, u.last_active DESC
      `;

      return new Response(JSON.stringify(friends), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // GET /api/social/friend-requests - Get friend requests
    if (
      url.pathname === '/api/social/friend-requests' &&
      request.method === 'GET'
    ) {
      const requests = await db.sql`
        SELECT fr.id, fr.from_user_id, fr.message, fr.created_at,
               u.username, u.display_name, u.avatar_url
        FROM friend_requests fr
        JOIN users u ON fr.from_user_id = u.id
        WHERE fr.to_user_id = ${payload.id} AND fr.status = 'pending'
        ORDER BY fr.created_at DESC
      `;

      return new Response(JSON.stringify(requests), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // POST /api/social/friend-requests - Send friend request
    if (
      url.pathname === '/api/social/friend-requests' &&
      request.method === 'POST'
    ) {
      const body = (await request.json()) as {
        toUserId: string;
        message?: string;
      };

      // Check if users exist
      const toUser = await db.sql`
        SELECT id, username, display_name FROM users WHERE id = ${body.toUserId}
      `;

      if (toUser.length === 0) {
        return new Response(JSON.stringify({ error: 'User not found' }), {
          status: 404,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      // Check if already friends or request exists
      const existing = await db.sql`
        SELECT id FROM friends
        WHERE (user_id = ${payload.id} AND friend_id = ${body.toUserId})
           OR (user_id = ${body.toUserId} AND friend_id = ${payload.id})
      `;

      if (existing.length > 0) {
        return new Response(
          JSON.stringify({ error: 'Already friends or request pending' }),
          {
            status: 400,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          }
        );
      }

      // Create friend request
      const requestId = await db.sql`
        INSERT INTO friend_requests (from_user_id, to_user_id, message)
        VALUES (${payload.id}, ${body.toUserId}, ${body.message || null})
        RETURNING id
      `;

      // Add notification
      await db.sql`
        SELECT add_notification(
          ${body.toUserId},
          'friend_request',
          'New Friend Request',
          'You have a new friend request',
          json_build_object('requestId', ${requestId[0].id})::jsonb
        )
      `;

      return new Response(
        JSON.stringify({ success: true, requestId: requestId[0].id }),
        {
          status: 201,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    // PUT /api/social/friend-requests/:id/accept - Accept friend request
    if (pathParts[4] === 'accept' && request.method === 'PUT') {
      const requestId = pathParts[3];

      // Get the request
      const friendRequest = await db.sql`
        SELECT * FROM friend_requests
        WHERE id = ${requestId} AND to_user_id = ${payload.id} AND status = 'pending'
      `;

      if (friendRequest.length === 0) {
        return new Response(
          JSON.stringify({ error: 'Friend request not found' }),
          {
            status: 404,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          }
        );
      }

      const request = friendRequest[0];

      // Update request status
      await db.sql`
        UPDATE friend_requests
        SET status = 'accepted', responded_at = NOW()
        WHERE id = ${requestId}
      `;

      // Create friend relationships
      await db.sql`
        INSERT INTO friends (user_id, friend_id, status, accepted_at)
        VALUES
          (${request.from_user_id}, ${request.to_user_id}, 'accepted', NOW()),
          (${request.to_user_id}, ${request.from_user_id}, 'accepted', NOW())
      `;

      // Update friend counts
      await db.sql`
        UPDATE user_social_stats
        SET friends_count = friends_count + 1
        WHERE user_id IN (${request.from_user_id}, ${request.to_user_id})
      `;

      // Add notification to requester
      await db.sql`
        SELECT add_notification(
          ${request.from_user_id},
          'friend_accepted',
          'Friend Request Accepted',
          'Your friend request was accepted'
        )
      `;

      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // PUT /api/social/friend-requests/:id/decline - Decline friend request
    if (pathParts[4] === 'decline' && request.method === 'PUT') {
      const requestId = pathParts[3];

      await db.sql`
        UPDATE friend_requests
        SET status = 'declined', responded_at = NOW()
        WHERE id = ${requestId} AND to_user_id = ${payload.id}
      `;

      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // DELETE /api/social/friends/:id - Remove friend
    if (
      pathParts[3] === 'friends' &&
      pathParts[4] &&
      request.method === 'DELETE'
    ) {
      const friendId = pathParts[4];

      // Remove friend relationships
      await db.sql`
        DELETE FROM friends
        WHERE (user_id = ${payload.id} AND friend_id = ${friendId})
           OR (user_id = ${friendId} AND friend_id = ${payload.id})
      `;

      // Update friend counts
      await db.sql`
        UPDATE user_social_stats
        SET friends_count = GREATEST(friends_count - 1, 0)
        WHERE user_id IN (${payload.id}, ${friendId})
      `;

      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Social feed endpoints
    // GET /api/social/feed - Get social feed
    if (url.pathname === '/api/social/feed' && request.method === 'GET') {
      const limit = parseInt(url.searchParams.get('limit') || '20');

      const feed = await db.sql`
        SELECT sa.id, sa.user_id, sa.activity_type, sa.activity_data, sa.created_at,
               u.username, u.display_name, u.avatar_url
        FROM social_activities sa
        JOIN users u ON sa.user_id = u.id
        WHERE sa.is_public = true
        ORDER BY sa.created_at DESC
        LIMIT ${limit}
      `;

      return new Response(JSON.stringify(feed), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // POST /api/social/activities - Add social activity
    if (
      url.pathname === '/api/social/activities' &&
      request.method === 'POST'
    ) {
      const body = (await request.json()) as {
        activityType: string;
        activityData: unknown;
        isPublic?: boolean;
      };

      const activityId = await db.sql`
        SELECT add_social_activity(
          ${payload.id},
          ${body.activityType},
          ${JSON.stringify(body.activityData)}::jsonb,
          ${body.isPublic ?? true}
        )
      `;

      return new Response(
        JSON.stringify({
          success: true,
          activityId: activityId[0].add_social_activity,
        }),
        {
          status: 201,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    // Notifications endpoints
    // GET /api/social/notifications - Get notifications
    if (
      url.pathname === '/api/social/notifications' &&
      request.method === 'GET'
    ) {
      const notifications = await db.sql`
        SELECT * FROM notifications
        WHERE user_id = ${payload.id}
        ORDER BY created_at DESC
        LIMIT 50
      `;

      return new Response(JSON.stringify(notifications), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // PUT /api/social/notifications/:id/read - Mark notification as read
    if (pathParts[4] === 'read' && request.method === 'PUT') {
      const notificationId = pathParts[3];

      await db.sql`
        UPDATE notifications
        SET read = true
        WHERE id = ${notificationId} AND user_id = ${payload.id}
      `;

      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // PUT /api/social/notifications/read-all - Mark all notifications as read
    if (
      url.pathname === '/api/social/notifications/read-all' &&
      request.method === 'PUT'
    ) {
      await db.sql`
        UPDATE notifications
        SET read = true
        WHERE user_id = ${payload.id} AND read = false
      `;

      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Leaderboard endpoints
    // GET /api/social/leaderboard - Get leaderboard
    if (
      url.pathname === '/api/social/leaderboard' &&
      request.method === 'GET'
    ) {
      const timeFrame = url.searchParams.get('timeFrame') || 'all-time';
      const category = url.searchParams.get('category');
      const difficulty = url.searchParams.get('difficulty');

      // Update leaderboard
      await db.sql`
        SELECT update_leaderboard(${timeFrame}, ${category || null}, ${
        difficulty || null
      })
      `;

      const leaderboard = await db.sql`
        SELECT l.user_id, l.score, l.rank, l.last_played,
               u.username, u.display_name, u.avatar_url
        FROM leaderboards l
        JOIN users u ON l.user_id = u.id
        WHERE l.time_frame = ${timeFrame}
        AND (${category || null} IS NULL OR l.category = ${category})
        AND (${difficulty || null} IS NULL OR l.difficulty = ${difficulty})
        ORDER BY l.rank ASC
        LIMIT 100
      `;

      return new Response(JSON.stringify(leaderboard), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // GET /api/social/stats - Get user social stats
    if (url.pathname === '/api/social/stats' && request.method === 'GET') {
      const stats = await db.sql`
        SELECT * FROM user_social_stats
        WHERE user_id = ${payload.id}
      `;

      if (stats.length === 0) {
        // Create default stats
        await db.sql`
          INSERT INTO user_social_stats (user_id)
          VALUES (${payload.id})
        `;

        const newStats = await db.sql`
          SELECT * FROM user_social_stats
          WHERE user_id = ${payload.id}
        `;

        return new Response(JSON.stringify(newStats[0]), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      return new Response(JSON.stringify(stats[0]), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // PUT /api/social/stats - Update user social stats
    if (url.pathname === '/api/social/stats' && request.method === 'PUT') {
      const body = (await request.json()) as {
        totalQuizzesPlayed?: number;
        totalScore?: number;
        achievementsUnlocked?: number;
        friendsCount?: number;
        currentStreak?: number;
      };

      await db.sql`
        SELECT update_social_stats(
          ${payload.id},
          ${body.totalQuizzesPlayed || 0},
          ${body.totalScore || 0},
          ${body.achievementsUnlocked || 0},
          ${body.friendsCount || 0},
          ${body.currentStreak || 0}
        )
      `;

      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(
      JSON.stringify({ error: 'Social endpoint not found' }),
      {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  } catch (error) {
    console.error('Social API error:', error);
    return new Response(
      JSON.stringify({
        error: 'Internal server error',
        message: (error as Error).message,
      }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }
}

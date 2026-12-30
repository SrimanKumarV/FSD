const EventEmitter = require('events');
const socketHandler = require('../socket/socketHandler');

describe('Socket.IO presence coalescing buffer', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  function createFakeIo() {
    const emitted = [];
    const handlers = {};
    const io = {
      use: () => {},
      on: (event, fn) => {
        handlers[event] = fn;
      },
      to: () => ({ emit: () => {} }),
      emit: (event, payload) => {
        emitted.push({ event, payload });
      },
      sockets: { sockets: new Map() }
    };
    return { io, emitted, handlers };
  }

  function createFakeSocket(id, userId, name = 'Test User') {
    const s = new EventEmitter();
    s.id = id;
    s.user = { _id: { toString: () => userId }, name, role: 'student' };
    s.join = () => {};
    return s;
  }

  test('coalesces rapid user:away / user:back / user:presence emits per user into one flush', async () => {
    jest.useFakeTimers();
    const { io, emitted, handlers } = createFakeIo();
    const coordMock = {
      setActiveSession: jest.fn(async () => ({ becameOnline: true, presence: { status: 'online', activeSessions: 1 } })),
      updateSessionAvailability: jest.fn(async (_u, _s, avail) => ({ status: avail, availability: avail, activeSessions: 1 })),
      getUserPresence: jest.fn(async () => ({ status: 'online', availability: 'online', userName: 'Alice', activeSessions: 1 })),
      getActiveUsers: jest.fn(async () => []),
      removeActiveSession: jest.fn(async () => ({ stillOnline: false, remainingSessions: 0 })),
    };

    socketHandler(io, { coordinationRedis: coordMock, presenceFlushIntervalMs: 1200 });
    const sock = createFakeSocket('s1', 'u1', 'Alice');
    handlers.connection(sock);

    // Flush initial async connection microtasks
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    // Trigger rapid away/back toggling before flush window expires
    for (const listener of sock.listeners('user:away')) await listener();
    for (const listener of sock.listeners('user:back')) await listener();
    for (const listener of sock.listeners('user:away')) await listener();

    // Nothing globally emitted yet during the 1200 ms coalescing window
    expect(emitted.filter((e) => e.event === 'user:away' || e.event === 'user:presence')).toHaveLength(0);

    // Advance past coalescing window
    jest.advanceTimersByTime(1250);

    const awayEmits = emitted.filter((e) => e.event === 'user:away');
    const presenceEmits = emitted.filter((e) => e.event === 'user:presence');
    expect(awayEmits).toHaveLength(1);
    expect(presenceEmits).toHaveLength(1);
    expect(presenceEmits[0].payload).toMatchObject({
      userId: 'u1',
      status: 'away',
      availability: 'away',
      activeSessions: 1,
    });

    const stats = io._getCommunicationStats();
    expect(stats.presenceEmitsQueued).toBeGreaterThan(stats.presenceEmitsFlushed);
    expect(stats.presenceFlushes).toBe(1);
  });
});

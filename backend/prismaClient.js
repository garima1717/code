const { PrismaClient } = require("@prisma/client");

// Mock client database fallback to prevent app crashes when PostgreSQL is not running
class MockPrisma {
  constructor() {
    this.user = {
      findUnique: async ({ where }) => this._findUser(where),
      findMany: async () => this.users,
      create: async ({ data }) => {
        const u = { id: this.users.length + 1, createdAt: new Date(), bio: "", phone: "", github: "", website: "", avatar: "", ...data };
        this.users.push(u);
        return u;
      },
      update: async ({ where, data }) => {
        const u = await this._findUser(where);
        if (u) Object.assign(u, data);
        return u;
      },
    };
    
    this.room = {
      findUnique: async ({ where, include }) => {
        const r = this.rooms.find(x => x.roomId === where.roomId);
        if (r && include?.tasks) {
          return { ...r, tasks: this.tasks.filter(t => t.roomId === r.roomId) };
        }
        return r;
      },
      findMany: async ({ where, include }) => {
        let list = this.rooms;
        if (where?.createdBy) list = list.filter(x => x.createdBy === String(where.createdBy));
        if (include?.tasks) {
          list = list.map(r => ({ ...r, tasks: this.tasks.filter(t => t.roomId === r.roomId) }));
        }
        return list;
      },
      create: async ({ data }) => {
        const { tasks, ...roomData } = data;
        const r = { id: this.rooms.length + 1, createdAt: new Date(), code: "", members: [], ...roomData };
        this.rooms.push(r);
        return r;
      },
      update: async ({ where, data }) => {
        const r = this.rooms.find(x => x.roomId === where.roomId);
        if (r) Object.assign(r, data);
        return r;
      },
      delete: async ({ where }) => {
        const idx = this.rooms.findIndex(x => x.roomId === where.roomId);
        if (idx !== -1) {
          const r = this.rooms[idx];
          this.rooms.splice(idx, 1);
          return r;
        }
        return null;
      }
    };
    
    this.task = {
      create: async ({ data }) => {
        const t = { id: this.tasks.length + 1, done: false, ...data };
        this.tasks.push(t);
        return t;
      },
      update: async ({ where, data }) => {
        const t = this.tasks.find(x => x.id === where.id);
        if (t) Object.assign(t, data);
        return t;
      }
    };

    // Initial mock data
    this.users = [];
    this.rooms = [
      { id: 1, roomId: "PRISMA-1", projectName: "Prisma Tutorial Room", language: "javascript", code: "// Welcome to Prisma + PostgreSQL CRUD!\nconst prisma = new PrismaClient();\n", createdBy: "system", members: [] }
    ];
    this.tasks = [
      { id: 1, title: "Learn PostgreSQL CRUD operations", assignee: "User", done: true, roomId: "PRISMA-1" },
      { id: 2, title: "Deep dive into PRISMA models and relationships", assignee: "User", done: false, roomId: "PRISMA-1" }
    ];
  }

  _findUser(where) {
    if (where.username) return this.users.find(u => u.username === where.username);
    if (where.email) return this.users.find(u => u.email === where.email);
    if (where.id) return this.users.find(u => u.id === Number(where.id) || u.id === where.id);
    return null;
  }
}

let prisma;
let isMock = false;

if (!process.env.DATABASE_URL) {
  console.log("⚠️  DATABASE_URL not found in env. Initializing Mock Prisma Client.");
  prisma = new MockPrisma();
  isMock = true;
} else {
  try {
    prisma = new PrismaClient();
    console.log("🔌 Prisma Client initialized with PostgreSQL database url.");
  } catch (err) {
    console.error("❌ Failed to initialize Prisma Client, using Mock client: ", err.message);
    prisma = new MockPrisma();
    isMock = true;
  }
}

module.exports = {
  prisma,
  isMock: () => isMock
};

/* ============================================================
   CodeSync — Backend Server
   Covers: Middleware, Body-parser, MongoDB/Mongoose, Sessions,
           Cookies, Bcrypt, JWT, Passport.js, Socket.io, EJS
   ============================================================ */

require("dotenv").config();
const express        = require("express");
const http           = require("http");
const socketIO       = require("socket.io");
const cors           = require("cors");
const morgan         = require("morgan");
const bodyParser     = require("body-parser");
const bcrypt         = require("bcryptjs");
const jwt            = require("jsonwebtoken");
const passport       = require("passport");
const LocalStrategy  = require("passport-local").Strategy;
const session        = require("express-session");
const MongoStore     = require("connect-mongo");
const path           = require("path");

const USE_MOCK_MONGO = process.env.USE_MOCK_MONGO === "true";
const mongoose       = USE_MOCK_MONGO ? require("./mongooseMock") : require("mongoose");
console.log("DEBUG: USE_MOCK_MONGO =", USE_MOCK_MONGO, "mongoose =", mongoose === require("./mongooseMock") ? "MOCK" : "REAL");

const app    = express();
const server = http.createServer(app);
const PORT       = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET || "codesync_jwt_secret_key";
const MONGO_URI  = process.env.MONGO_URI || "mongodb://localhost:27017/codesync";
const FRONTEND_URLS = [
  process.env.FRONTEND_URL,
  "http://localhost:5173",
  "http://localhost:5174",
  "http://localhost:64423",
  "http://localhost:3000"
];

const io     = socketIO(server, {
  cors: { origin: FRONTEND_URLS, methods: ["GET", "POST"] }
});

/* ============================================================
   1. CONNECT TO MONGODB
   ============================================================ */
mongoose.connect(MONGO_URI)
  .then(() => console.log("✅ MongoDB connected"))
  .catch(err => console.log("❌ MongoDB error:", err));

/* ============================================================
   2. MONGOOSE MODELS (ODM)
   ============================================================ */

// User Schema
const userSchema = new mongoose.Schema({
  username:  { type: String, required: true, unique: true },
  email:     { type: String, required: true, unique: true },
  password:  { type: String, required: true },
  createdAt: { type: Date, default: Date.now }
});
const User = mongoose.model("User", userSchema);

// Room Schema
const roomSchema = new mongoose.Schema({
  roomId:      { type: String, required: true, unique: true },
  projectName: { type: String, default: "Untitled" },
  language:    { type: String, default: "javascript" },
  code:        { type: String, default: "" },
  createdBy:   { type: String },
  members:     [String],
  tasks:       [{ title: String, assignee: String, done: Boolean }],
  createdAt:   { type: Date, default: Date.now }
});
const Room = mongoose.model("Room", roomSchema);

// Message Schema
const messageSchema = new mongoose.Schema({
  roomId:    { type: String, required: true },
  username:  { type: String, required: true },
  message:   { type: String, required: true },
  timestamp: { type: Date, default: Date.now }
});
const Message = mongoose.model("Message", messageSchema);

/* ============================================================
   3. APPLICATION-LEVEL MIDDLEWARE
   ============================================================ */
app.use(cors({ origin: FRONTEND_URLS, credentials: true }));
app.use(morgan("dev"));                          // logs: GET /login 200 5ms
app.use(bodyParser.json());                      // parses JSON bodies
app.use(bodyParser.urlencoded({ extended: true })); // parses form data

/* ============================================================
   4. SESSION MIDDLEWARE (express-session + connect-mongo)
   ============================================================ */
const sessionOptions = {
  secret:            process.env.SESSION_SECRET || "codesync_session_secret",
  resave:            false,
  saveUninitialized: false,
  cookie:            { maxAge: 1000 * 60 * 60 * 24, httpOnly: true } // 1 day
};

if (USE_MOCK_MONGO) {
  console.log("⚠️  Using Express Session In-Memory Store.");
  sessionOptions.store = new session.MemoryStore();
} else {
  sessionOptions.store = MongoStore.create({ mongoUrl: MONGO_URI });
}

app.use(session(sessionOptions));

/* ============================================================
   5. PASSPORT.JS — Authentication Middleware
   ============================================================ */
app.use(passport.initialize());
app.use(passport.session());

// Local Strategy — checks username + password
passport.use(new LocalStrategy(async (username, password, done) => {
  try {
    const user = await User.findOne({ username });
    if (!user) return done(null, false, { message: "User not found" });

    // Bcrypt compare
    const match = await bcrypt.compare(password, user.password);
    if (!match) return done(null, false, { message: "Wrong password" });

    return done(null, user);
  } catch (err) {
    return done(err);
  }
}));

// Serialize — store user id in session
passport.serializeUser((user, done) => done(null, user._id));

// Deserialize — fetch user from DB using session id
passport.deserializeUser(async (id, done) => {
  try {
    const user = await User.findById(id);
    done(null, user);
  } catch (err) {
    done(err);
  }
});

/* ============================================================
   6. EJS TEMPLATE ENGINE (SSR)
   ============================================================ */
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

/* ============================================================
   7. JWT MIDDLEWARE — protects API routes
   ============================================================ */
const verifyToken = (req, res, next) => {
  const authHeader = req.headers["authorization"];
  const token      = authHeader && authHeader.split(" ")[1]; // Bearer <token>
  if (!token) return res.status(401).json({ error: "No token provided" });

  jwt.verify(token, JWT_SECRET, (err, decoded) => {
    if (err) return res.status(403).json({ error: "Invalid token" });
    req.userId = decoded.id;
    next();
  });
};

/* ============================================================
   8. ROUTER-LEVEL MIDDLEWARE
   ============================================================ */
const authRouter = express.Router();
const roomRouter = express.Router();

// Apply logger to auth routes only
authRouter.use((req, res, next) => {
  console.log(`[AUTH ROUTE] ${req.method} ${req.path} at ${new Date().toISOString()}`);
  next();
});

/* ============================================================
   9. AUTH ROUTES — Register, Login, Logout
   ============================================================ */

// Register — bcrypt hashes password before saving
authRouter.post("/register", async (req, res) => {
  try {
    console.log(req.body,'req.body')
    const { username, email, password } = req.body;

    // Check if user exists
    const exists = await User.findOne({ $or: [{ username }, { email }] });
    if (exists) return res.status(400).json({ error: "User already exists" });

    // Hash password with bcrypt (salt rounds = 10)
    const hashedPassword = await bcrypt.hash(password, 10);

    const user = await User.create({ username, email, password: hashedPassword });

    // Generate JWT token
    const token = jwt.sign({ id: user._id, username: user.username }, JWT_SECRET, { expiresIn: "7d" });

    res.status(201).json({ message: "Registered successfully", token, username: user.username });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Login — passport local strategy + JWT
authRouter.post("/login", (req, res, next) => {
  passport.authenticate("local", (err, user, info) => {
    if (err)   return next(err);
    if (!user) return res.status(401).json({ error: info.message });

    // Log the user into the session
    req.logIn(user, (err) => {
      if (err) return next(err);

      // Also generate JWT for frontend
      const token = jwt.sign({ id: user._id, username: user.username }, JWT_SECRET, { expiresIn: "7d" });

      res.json({ message: "Login successful", token, username: user.username });
    });
  })(req, res, next);
});

// Logout
authRouter.post("/logout", (req, res) => {
  req.logout((err) => {
    if (err) return res.status(500).json({ error: err.message });
    req.session.destroy();
    res.json({ message: "Logged out" });
  });
});

// Get current user (protected by JWT)
authRouter.get("/me", verifyToken, async (req, res) => {
  try {
    const user = await User.findById(req.userId).select("-password");
    res.json(user);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ============================================================
   10. ROOM ROUTES
   ============================================================ */

// Create room
roomRouter.post("/create", verifyToken, async (req, res) => {
  try {
    const { roomId, projectName, language, members, tasks } = req.body;
    const room = await Room.create({ roomId, projectName, language, members, tasks, createdBy: req.userId });
    res.status(201).json({ message: "Room created", room });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get room info
roomRouter.get("/:roomId", async (req, res) => {
  try {
    const room = await Room.findOne({ roomId: req.params.roomId });
    if (!room) return res.status(404).json({ error: "Room not found" });
    res.json(room);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Save code to DB
roomRouter.post("/:roomId/save", verifyToken, async (req, res) => {
  try {
    const room = await Room.findOneAndUpdate(
      { roomId: req.params.roomId },
      { code: req.body.code },
      { new: true }
    );
    res.json({ message: "Code saved", room });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get all rooms (protected)
roomRouter.get("/", verifyToken, async (req, res) => {
  try {
    const rooms = await Room.find({ createdBy: req.userId });
    res.json(rooms);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ============================================================
   11. MOUNT ROUTERS
   ============================================================ */
app.use("/api/auth", authRouter);
app.use("/api/rooms", roomRouter);
app.use("/api/prisma", require("./routes/prismaRoutes"));
app.use("/api/upload", require("./routes/uploadRoutes"));

/* ============================================================
   12. EJS SERVER-SIDE RENDERED ROUTE (SSR demo)
   ============================================================ */
app.get("/room-info/:roomId", async (req, res) => {
  try {
    const room = await Room.findOne({ roomId: req.params.roomId });
    // Renders views/room.ejs with data — this is SSR
    res.render("room", { room: room || null, roomId: req.params.roomId });
  } catch (err) {
    res.status(500).send("Server error");
  }
});

// Session demo route — shows cookies/session in action
app.get("/session-demo", (req, res) => {
  if (!req.session.visits) req.session.visits = 0;
  req.session.visits++;
  res.json({
    message:    "Session working!",
    visits:     req.session.visits,
    sessionId:  req.sessionID,
    cookie:     req.session.cookie
  });
});

/* ============================================================
   13. ERROR-HANDLING MIDDLEWARE (must have 4 params)
   ============================================================ */
app.use((err, req, res, next) => {
  console.error("❌ Error:", err.message);
  res.status(err.status || 500).json({ error: err.message || "Internal server error" });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: "Route not found" });
});

/* ============================================================
   14. SOCKET.IO — Full Duplex Communication
   ============================================================ */
const rooms = {}; // stores active room data in memory

io.on("connection", (socket) => {
  console.log(`🔌 Socket connected: ${socket.id}`);

  // User joins a room
  socket.on("join", async ({ roomId, username }) => {
    socket.join(roomId);

    // Add to in-memory room
    if (!rooms[roomId]) rooms[roomId] = { clients: [], code: "" };

    // Load code from MongoDB if exists
    try {
      const room = await Room.findOne({ roomId });
      if (room && room.code) rooms[roomId].code = room.code;
    } catch (err) {
      console.log("Room not in DB yet, using memory");
    }

    // Add client if not already present
    const alreadyIn = rooms[roomId].clients.find(c => c.socketId === socket.id);
    if (!alreadyIn) {
      rooms[roomId].clients.push({ socketId: socket.id, username });
    }

    // Send current code + client list to the joining user
    socket.emit("joined", {
      clients: rooms[roomId].clients,
      code:    rooms[roomId].code,
    });

    // Notify everyone else
    socket.to(roomId).emit("client-joined", {
      clients:  rooms[roomId].clients,
      username,
    });

    console.log(`👤 ${username} joined room ${roomId}`);
  });

  // Code change — broadcast to everyone else in the room
  socket.on("code-change", ({ roomId, fileId, code }) => {
    if (rooms[roomId]) rooms[roomId].code = code;
    socket.to(roomId).emit("code-change", { fileId, code });
  });

  // Cursor position broadcast
  socket.on("cursor-move", ({ roomId, username, fileId, line, col }) => {
    socket.to(roomId).emit("cursor-move", { username, fileId, line, col });
  });

  // Track which file is active for each collaborator
  socket.on("file-focus", ({ roomId, fileId, username }) => {
    if (rooms[roomId]) {
      const client = rooms[roomId].clients.find(c => c.socketId === socket.id);
      if (client) {
        client.activeFileId = fileId;
      }
    }
    socket.to(roomId).emit("client-file-focus", { socketId: socket.id, username, fileId });
  });

  // Disconnect
  socket.on("disconnect", () => {
    console.log(`🔌 Socket disconnected: ${socket.id}`);

    // Remove from all rooms
    for (const roomId in rooms) {
      const before = rooms[roomId].clients.length;
      rooms[roomId].clients = rooms[roomId].clients.filter(c => c.socketId !== socket.id);

      if (rooms[roomId].clients.length < before) {
        const username = "A user";
        io.to(roomId).emit("client-left", {
          clients:  rooms[roomId].clients,
          username,
        });
      }

      // Clean up empty rooms from memory
      if (rooms[roomId].clients.length === 0) {
        delete rooms[roomId];
      }
    }
  });
});

/* ============================================================
   15. START SERVER
   ============================================================ */
if (process.env.NODE_ENV !== "test") {
  server.listen(PORT, () => {
    console.log(`🚀 Server running on http://localhost:${PORT}`);
    console.log(`📡 Socket.io ready`);
    console.log(`🗄️  MongoDB: ${MONGO_URI}`);
  });
}

module.exports = { app, server };
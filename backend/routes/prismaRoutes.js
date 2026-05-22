const express = require("express");
const router = express.Router();
const { prisma, isMock } = require("../prismaClient");

// Apply verifyToken middleware if active in server, else simple bypass for dashboard compatibility
const verifyToken = (req, res, next) => {
  const authHeader = req.headers["authorization"];
  const token = authHeader && authHeader.split(" ")[1];
  if (!token) {
    // If auth is bypassed or missing, default to a simulated developer ID
    req.userId = "dev_user_1";
    req.username = "Developer";
    return next();
  }
  const jwt = require("jsonwebtoken");
  const JWT_SECRET = process.env.JWT_SECRET || "codesync_jwt_secret_key";
  jwt.verify(token, JWT_SECRET, (err, decoded) => {
    if (err) return res.status(403).json({ error: "Invalid token" });
    req.userId = String(decoded.id);
    req.username = decoded.username;
    next();
  });
};

/* ── 1. GET ALL ROOMS (READ) ── */
router.get("/rooms", verifyToken, async (req, res) => {
  try {
    const rooms = await prisma.room.findMany({
      where: { createdBy: req.userId },
      include: { tasks: true }
    });
    res.json({
      success: true,
      database: isMock() ? "Mock In-Memory" : "PostgreSQL",
      data: rooms
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ── 2. CREATE A NEW ROOM (CREATE) ── */
router.post("/rooms", verifyToken, async (req, res) => {
  try {
    const { roomId, projectName, language, code, tasks } = req.body;
    
    // Creating nested relation: Room and its Tasks in one transaction
    const newRoom = await prisma.room.create({
      data: {
        roomId,
        projectName: projectName || "Untitled Project",
        language: language || "javascript",
        code: code || "",
        createdBy: req.userId,
        // Nested relation creation
        tasks: {
          create: (tasks || []).map(t => ({
            title: t.title,
            assignee: t.assignee || req.username,
            done: t.done || false
          }))
        }
      },
      include: { tasks: true }
    });

    res.status(201).json({
      success: true,
      message: "Room created via Prisma",
      data: newRoom
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ── 3. UPDATE ROOM & TASKS (UPDATE) ── */
router.put("/rooms/:roomId", verifyToken, async (req, res) => {
  try {
    const { roomId } = req.params;
    const { projectName, language, code, tasks } = req.body;

    // Update main room data and perform nested updates
    const updatedRoom = await prisma.room.update({
      where: { roomId },
      data: {
        projectName,
        language,
        code,
      },
      include: { tasks: true }
    });

    // If task changes were submitted, update/create them
    if (tasks && Array.isArray(tasks)) {
      for (const t of tasks) {
        if (t.id) {
          await prisma.task.update({
            where: { id: Number(t.id) },
            data: { done: t.done, assignee: t.assignee, title: t.title }
          });
        } else {
          await prisma.task.create({
            data: { title: t.title, assignee: t.assignee, done: t.done, roomId }
          });
        }
      }
    }

    const finalRoom = await prisma.room.findUnique({
      where: { roomId },
      include: { tasks: true }
    });

    res.json({
      success: true,
      message: "Room and tasks updated via Prisma",
      data: finalRoom
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ── 4. DELETE A ROOM (DELETE) ── */
router.delete("/rooms/:roomId", verifyToken, async (req, res) => {
  try {
    const { roomId } = req.params;

    // Because Cascade is defined in Prisma schema: deleting Room automatically deletes tasks in SQL
    await prisma.room.delete({
      where: { roomId }
    });

    res.json({
      success: true,
      message: `Room ${roomId} and its tasks deleted successfully via Prisma Cascade`
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ── 5. INTERACTIVE QUERY SIMULATOR (For Learning) ── */
router.post("/run-query", verifyToken, async (req, res) => {
  const { queryType, params } = req.body;
  
  let result = null;
  let codeSnippet = "";
  let sqlSnippet = "";

  try {
    switch (queryType) {
      case "findMany":
        codeSnippet = `await prisma.room.findMany({\n  where: { language: "${params.language || "javascript"}" },\n  include: { tasks: true }\n});`;
        sqlSnippet = `SELECT * FROM "Room" \nLEFT JOIN "Task" ON "Room"."roomId" = "Task"."roomId"\nWHERE "Room"."language" = '${params.language || "javascript"}';`;
        result = await prisma.room.findMany({
          where: { language: params.language || "javascript" },
          include: { tasks: true }
        });
        break;

      case "findUnique":
        codeSnippet = `await prisma.room.findUnique({\n  where: { roomId: "${params.roomId || "PRISMA-1"}" },\n  include: { tasks: true }\n});`;
        sqlSnippet = `SELECT * FROM "Room" \nLEFT JOIN "Task" ON "Room"."roomId" = "Task"."roomId"\nWHERE "Room"."roomId" = '${params.roomId || "PRISMA-1"}' LIMIT 1;`;
        result = await prisma.room.findUnique({
          where: { roomId: params.roomId || "PRISMA-1" },
          include: { tasks: true }
        });
        break;

      case "create":
        const newId = `PR-MOCK-${Math.floor(Math.random() * 900) + 100}`;
        codeSnippet = `await prisma.room.create({\n  data: {\n    roomId: "${newId}",\n    projectName: "${params.projectName || "Demo Prisma"}",\n    language: "${params.language || "javascript"}",\n    createdBy: "${req.userId}"\n  }\n});`;
        sqlSnippet = `INSERT INTO "Room" ("roomId", "projectName", "language", "createdBy", "createdAt")\nVALUES ('${newId}', '${params.projectName || "Demo Prisma"}', '${params.language || "javascript"}', '${req.userId}', NOW())\nRETURNING *;`;
        result = await prisma.room.create({
          data: {
            roomId: newId,
            projectName: params.projectName || "Demo Prisma",
            language: params.language || "javascript",
            createdBy: req.userId
          }
        });
        break;

      case "update":
        codeSnippet = `await prisma.room.update({\n  where: { roomId: "${params.roomId || "PRISMA-1"}" },\n  data: { projectName: "${params.projectName || "Updated Name"}" }\n});`;
        sqlSnippet = `UPDATE "Room" SET "projectName" = '${params.projectName || "Updated Name"}'\nWHERE "roomId" = '${params.roomId || "PRISMA-1"}'\nRETURNING *;`;
        result = await prisma.room.update({
          where: { roomId: params.roomId || "PRISMA-1" },
          data: { projectName: params.projectName || "Updated Name" }
        });
        break;

      default:
        throw new Error("Invalid query type selected.");
    }

    res.json({
      success: true,
      queryType,
      codeSnippet,
      sqlSnippet,
      database: isMock() ? "Mock Memory" : "PostgreSQL",
      result
    });

  } catch (err) {
    res.status(400).json({
      success: false,
      codeSnippet,
      sqlSnippet,
      error: err.message
    });
  }
});

module.exports = router;

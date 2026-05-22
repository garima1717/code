const request = require("supertest");
const { app } = require("../server");
const mongoose = require("mongoose");

// Retrieve model reference
const User = mongoose.model("User");

describe("🔐 Authentication Endpoint Unit Tests", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterAll(async () => {
    // Close the connection so Jest can exit cleanly
    await mongoose.connection.close();
  });

  describe("🚀 POST /api/auth/register", () => {
    it("should register a new developer and return a verification JWT token", async () => {
      // Mock user existence check -> not found
      jest.spyOn(User, "findOne").mockResolvedValue(null);
      // Mock user creation success
      jest.spyOn(User, "create").mockResolvedValue({
        _id: "mock_postgres_prisma_id_999",
        username: "clover_coder",
        email: "clover@gmail.com",
        password: "hashed_dummy_password"
      });

      const res = await request(app)
        .post("/api/auth/register")
        .send({
          username: "clover_coder",
          email: "clover@gmail.com",
          password: "coolpassword321"
        });

      expect(res.status).toBe(201);
      expect(res.body).toHaveProperty("token");
      expect(res.body.username).toBe("clover_coder");
      expect(res.body.message).toBe("Registered successfully");
    });

    it("should return 400 Bad Request if username or email is already taken", async () => {
      // Mock existing user found
      jest.spyOn(User, "findOne").mockResolvedValue({ username: "clover_coder" });

      const res = await request(app)
        .post("/api/auth/register")
        .send({
          username: "clover_coder",
          email: "clover@gmail.com",
          password: "coolpassword321"
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("User already exists");
    });
  });

  describe("🔑 POST /api/auth/login", () => {
    it("should return 401 Unauthorized for non-existent users", async () => {
      // User not found in database
      jest.spyOn(User, "findOne").mockResolvedValue(null);

      const res = await request(app)
        .post("/api/auth/login")
        .send({
          username: "unknown_hacker",
          password: "guess_password"
        });

      expect(res.status).toBe(401);
      expect(res.body.error).toBe("User not found");
    });
  });
});

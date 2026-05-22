const express = require("express");
const router = express.Router();
const multer = require("multer");
const cloudinary = require("cloudinary").v2;
const { Readable } = require("stream");

// Configure Multer for memory storage (crucial for serverless environments like Vercel)
const storage = multer.memoryStorage();
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 } // 5MB limit
});

// Configure Cloudinary
const isCloudinaryConfigured = !!(
  process.env.CLOUDINARY_CLOUD_NAME &&
  process.env.CLOUDINARY_API_KEY &&
  process.env.CLOUDINARY_API_SECRET
);

if (isCloudinaryConfigured) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key:    process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
  });
  console.log("☁️  Cloudinary SDK configured successfully");
} else {
  console.log("⚠️  Cloudinary keys not detected in env. Image upload will fall back to simulated Base64 URIs.");
}

/* ── 1. AVATAR UPLOAD ROUTE ── */
router.post("/avatar", upload.single("avatar"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No image file provided" });
    }

    console.log(`📁 Received upload request: filename=${req.file.originalname}, size=${req.file.size} bytes, mime=${req.file.mimetype}`);

    if (isCloudinaryConfigured) {
      // Pipe memory buffer to Cloudinary API using stream
      const uploadStream = cloudinary.uploader.upload_stream(
        { folder: "codesync_avatars", resource_type: "image" },
        (error, result) => {
          if (error) {
            console.error("❌ Cloudinary upload error:", error);
            return res.status(500).json({ error: "Cloudinary upload failed: " + error.message });
          }
          console.log("✅ Cloudinary upload success:", result.secure_url);
          res.json({
            success: true,
            provider: "Cloudinary",
            url: result.secure_url,
            mimetype: req.file.mimetype,
            size: req.file.size,
            name: req.file.originalname,
            metadata: {
              width: result.width,
              height: result.height,
              format: result.format
            }
          });
        }
      );

      const readable = new Readable();
      readable._read = () => {};
      readable.push(req.file.buffer);
      readable.push(null);
      readable.pipe(uploadStream);

    } else {
      // Fallback: Convert buffer to data URI to simulate cloud storage locally
      const base64Data = req.file.buffer.toString("base64");
      const simulatedUrl = `data:${req.file.mimetype};base64,${base64Data}`;
      
      console.log("ℹ️ Simulated local upload via Base64 conversion");
      
      // Delay slightly to simulate network latency
      setTimeout(() => {
        res.json({
          success: true,
          provider: "Local base64 simulator",
          url: simulatedUrl,
          mimetype: req.file.mimetype,
          size: req.file.size,
          name: req.file.originalname,
          metadata: {
            width: 300,
            height: 300,
            format: req.file.mimetype.split("/")[1]
          }
        });
      }, 1000);
    }
  } catch (err) {
    console.error("Upload route error:", err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;

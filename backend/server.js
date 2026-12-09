const express = require("express");
const cors = require("cors");
const multer = require("multer");
const path = require("path");
const {
  PutObjectCommand,
  ListObjectsV2Command,
  HeadObjectCommand,
  GetObjectCommand,
} = require("@aws-sdk/client-s3");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");
const { randomUUID } = require("crypto");

require("dotenv").config({ path: path.join(__dirname, ".env") });

const { s3, getMissingAwsEnvVars } = require("./s3");

const app = express();
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;
const UUID_PREFIX_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-/i;

app.use(
  cors({
    origin: process.env.CORS_ORIGIN || "*",
  })
);
app.use(express.json());

// File upload configuration (stored in memory before streaming to S3)
const storage = multer.memoryStorage();

const upload = multer({
  storage,
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
  },
});

function sanitizeFilename(originalname) {
  const baseName = path.basename(originalname || "file").trim();
  return baseName || "file";
}

function decodeOriginalName(rawMetadataValue, fallbackKey) {
  if (rawMetadataValue) {
    try {
      return decodeURIComponent(rawMetadataValue);
    } catch {
      return rawMetadataValue;
    }
  }
  return path.basename(fallbackKey).replace(UUID_PREFIX_REGEX, "") || fallbackKey;
}

function buildContentDisposition(disposition, filename) {
  const asciiFallback = filename.replace(/[^\x20-\x7E]|["\\]/g, "_");
  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(
    filename
  )}`;
}

function requireAwsConfig(req, res, next) {
  const missing = getMissingAwsEnvVars();
  if (missing.length > 0) {
    return res.status(500).json({
      status: "error",
      message: `Server AWS configuration incomplete. Missing: ${missing.join(", ")}`,
    });
  }
  return next();
}

function handleSingleUpload(req, res, next) {
  upload.single("file")(req, res, (err) => {
    if (!err) return next();

    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        return res.status(413).json({
          status: "error",
          message: "File size exceeds the 10 MB limit.",
        });
      }
      return res.status(400).json({
        status: "error",
        message: err.message,
      });
    }

    return next(err);
  });
}

// Home route
app.get("/", (req, res) => {
  res.send("S3 File Manager Backend is Running!");
});

// Health check
app.get("/api/health", (req, res) => {
  const missing = getMissingAwsEnvVars();
  res.json({
    status: "success",
    message: "Backend is working",
    awsConfigured: missing.length === 0,
  });
});

// Upload file to AWS S3
app.post("/api/upload", requireAwsConfig, handleSingleUpload, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        status: "error",
        message: "Please select a file",
      });
    }

    const file = req.file;
    const safeName = sanitizeFilename(file.originalname);
    const fileKey = `${randomUUID()}-${safeName}`;
    const contentType = file.mimetype || "application/octet-stream";

    const command = new PutObjectCommand({
      Bucket: process.env.AWS_BUCKET_NAME,
      Key: fileKey,
      Body: file.buffer,
      ContentType: contentType,
      Metadata: {
        originalname: encodeURIComponent(safeName),
      },
    });

    await s3.send(command);

    return res.status(201).json({
      status: "success",
      message: "File uploaded successfully",
      file: {
        name: safeName,
        filename: safeName,
        key: fileKey,
        type: contentType,
        fileType: contentType,
        size: file.size,
        fileSize: file.size,
      },
    });
  } catch (error) {
    console.error("Upload error:", error);
    const detail = error?.message || "File upload failed.";
    return res.status(500).json({
      status: "error",
      message: `File upload failed: ${detail}`,
    });
  }
});

// Retrieve uploaded files metadata from AWS S3
app.get("/api/files", requireAwsConfig, async (req, res) => {
  try {
    const bucket = process.env.AWS_BUCKET_NAME;
    const listResponse = await s3.send(
      new ListObjectsV2Command({
        Bucket: bucket,
      })
    );

    const objects = (listResponse.Contents || []).filter(
      (item) => item.Key && !item.Key.endsWith("/")
    );

    // Sort newest first
    objects.sort(
      (a, b) => new Date(b.LastModified || 0) - new Date(a.LastModified || 0)
    );

    const files = await Promise.all(
      objects.map(async (item) => {
        let contentType = "application/octet-stream";
        let displayName = decodeOriginalName(null, item.Key);

        try {
          const head = await s3.send(
            new HeadObjectCommand({
              Bucket: bucket,
              Key: item.Key,
            })
          );
          if (head.ContentType) {
            contentType = head.ContentType;
          }
          if (head.Metadata?.originalname) {
            displayName = decodeOriginalName(head.Metadata.originalname, item.Key);
          }
        } catch (headErr) {
          console.warn(`Metadata lookup failed for key "${item.Key}":`, headErr.message);
        }

        return {
          key: item.Key,
          name: displayName,
          type: contentType,
          size: item.Size ?? 0,
          lastModified: item.LastModified ? item.LastModified.toISOString() : null,
        };
      })
    );

    return res.json({
      status: "success",
      files,
    });
  } catch (error) {
    console.error("List files error:", error);
    const detail = error?.message || "Unknown S3 error.";
    return res.status(500).json({
      status: "error",
      message: `Unable to retrieve files from S3: ${detail}`,
    });
  }
});

// Generate a short-lived pre-signed URL for previewing or downloading a file
async function handleFileAccess(req, res, disposition) {
  try {
    const fileKey = req.params.key;
    if (!fileKey) {
      return res.status(400).json({
        status: "error",
        message: "File key is required.",
      });
    }

    const bucket = process.env.AWS_BUCKET_NAME;
    let head;
    try {
      head = await s3.send(
        new HeadObjectCommand({
          Bucket: bucket,
          Key: fileKey,
        })
      );
    } catch (err) {
      if (err?.$metadata?.httpStatusCode === 404 || err?.name === "NotFound") {
        return res.status(404).json({
          status: "error",
          message: "File not found in S3.",
        });
      }
      throw err;
    }

    const displayName = decodeOriginalName(head.Metadata?.originalname, fileKey);
    const contentType = head.ContentType || "application/octet-stream";

    const getCommand = new GetObjectCommand({
      Bucket: bucket,
      Key: fileKey,
      ResponseContentDisposition: buildContentDisposition(disposition, displayName),
      ResponseContentType: contentType,
    });

    const signedUrl = await getSignedUrl(s3, getCommand, { expiresIn: 60 });
    return res.redirect(signedUrl);
  } catch (error) {
    console.error(`File ${disposition} error:`, error);
    const detail = error?.message || "Unknown S3 error.";
    return res.status(500).json({
      status: "error",
      message: `Unable to ${disposition === "inline" ? "preview" : "download"} file: ${detail}`,
    });
  }
}

app.get("/api/files/:key/preview", requireAwsConfig, (req, res) =>
  handleFileAccess(req, res, "inline")
);

app.get("/api/files/:key/download", requireAwsConfig, (req, res) =>
  handleFileAccess(req, res, "attachment")
);

// Fallback 404 handler
app.use((req, res) => {
  res.status(404).json({
    status: "error",
    message: "Endpoint not found",
  });
});

// Global error handler
app.use((err, req, res, _next) => {
  console.error("Unhandled server error:", err);
  res.status(500).json({
    status: "error",
    message: "Internal server error",
  });
});

// Server
const PORT = process.env.PORT || 5000;

if (require.main === module) {
  const missing = getMissingAwsEnvVars();
  if (missing.length > 0) {
    console.warn(`Warning: Missing AWS environment variables: ${missing.join(", ")}`);
  }

  app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

module.exports = app;

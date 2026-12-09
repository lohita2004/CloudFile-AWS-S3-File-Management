const path = require("path");
const { S3Client } = require("@aws-sdk/client-s3");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const REQUIRED_ENV_VARS = [
  "AWS_REGION",
  "AWS_BUCKET_NAME",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
];

function getMissingAwsEnvVars() {
  return REQUIRED_ENV_VARS.filter((name) => !process.env[name]);
}

const s3 = new S3Client({
  region: process.env.AWS_REGION,
  credentials:
    process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY
      ? {
          accessKeyId: process.env.AWS_ACCESS_KEY_ID,
          secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
        }
      : undefined,
});

module.exports = {
  s3,
  getMissingAwsEnvVars,
};

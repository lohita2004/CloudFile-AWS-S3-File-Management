CloudFile — AWS S3 File Management System

A full-stack file upload, listing, preview, and download application built with React.js (Vite) on the frontend, **Node.js + Express.js** on the backend, and Amazon S3 for cloud storage.

 Project Structure

- `backend/` — Express.js API server and AWS SDK v3 (`@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`) integration
  - `s3.js` — S3 client initialization and environment variable validation
  - `server.js` — REST API endpoints for health checks, file upload, listing, preview, and download
  - `.env.example` — Template for required AWS and server environment variables
- `vite-project/` — React.js frontend built with Vite
  - `src/App.jsx` — Drag-and-drop / file-picker upload UI, uploaded file table, preview & download actions, and error/status handling
  - `src/App.css` — Responsive styling
  - `.env.example` — Template for `VITE_API_URL`
- `IMPLEMENTATION_REPORT.txt` — Detailed implementation report for project submission

## Features

- File Selection & Upload: Click-to-browse or drag-and-drop interface with client-side and server-side 10 MB size limit validation.
- Amazon S3 Storage: Files are uploaded via `PutObjectCommand` with UUID-prefixed keys and encoded original filename metadata.
- Dynamic File Display: Fetches stored objects via `ListObjectsV2Command` and `HeadObjectCommand` to display filename, MIME type, and formatted file size.
- Preview & Download: Generates short-lived (60-second) S3 pre-signed URLs with `Content-Disposition: inline` for browser preview and `Content-Disposition: attachment` for download.
- Secure Credential Management: AWS keys are stored only in `backend/.env` (excluded via `.gitignore`) and never exposed to the frontend.

## Setup & Running Locally

1. Backend
```bash
cd backend
npm install
# Configure backend/.env based on backend/.env.example
npm start
```
The backend runs on `http://localhost:5000` by default.

2. Frontend
```bash
cd vite-project
npm install
# Configure vite-project/.env based on vite-project/.env.example
npm run dev
```
The frontend runs on `http://localhost:5173` by default.

API Endpoints

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Health and AWS configuration check |
| `POST` | `/api/upload` | Upload a single file (`multipart/form-data`, field `file`) to S3 |
| `GET` | `/api/files` | List uploaded files with filename, type, size, and last modified timestamp |
| `GET` | `/api/files/:key/preview` | Redirect to a 60s pre-signed S3 URL (`inline`) for preview |
| `GET` | `/api/files/:key/download` | Redirect to a 60s pre-signed S3 URL (`attachment`) for download |

GitHub Repository

https://github.com/lohita2004/CloudFile-AWS-S3-File-Management
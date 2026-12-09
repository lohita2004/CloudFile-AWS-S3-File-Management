import { useCallback, useEffect, useRef, useState } from "react";
import "./App.css";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;

const parseJsonSafely = async (response) => {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    const plainText = text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    return plainText ? { message: plainText } : null;
  }
};

function App() {
  const [files, setFiles] = useState([]);
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const fileInputRef = useRef(null);

  const loadFilesFromApi = useCallback(async () => {
    const response = await fetch(`${API_URL}/api/files`);
    const data = await parseJsonSafely(response);
    if (!response.ok) {
      throw new Error(
        data?.message ||
          data?.error ||
          `Unable to load files (HTTP ${response.status} ${response.statusText}).`
      );
    }
    return data?.files || [];
  }, []);

  const fetchFiles = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const loadedFiles = await loadFilesFromApi();
      setFiles(loadedFiles);
    } catch (err) {
      setError(err.message || "Unable to load files.");
    } finally {
      setLoading(false);
    }
  }, [loadFilesFromApi]);

  useEffect(() => {
    let active = true;

    loadFilesFromApi()
      .then((loadedFiles) => {
        if (active) {
          setFiles(loadedFiles);
          setError("");
        }
      })
      .catch((err) => {
        if (active) {
          setError(err.message || "Unable to load files.");
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [loadFilesFromApi]);

  const selectFile = (file) => {
    setMessage("");
    setError("");

    if (!file) {
      setSelectedFile(null);
      return;
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      setError("File size exceeds the 10 MB limit.");
      return;
    }

    setSelectedFile(file);
  };

  const handleUpload = async (event) => {
    event.preventDefault();

    if (!selectedFile) {
      setError("Please select a file first.");
      return;
    }

    const formData = new FormData();
    formData.append("file", selectedFile);

    setUploading(true);
    setMessage("");
    setError("");

    try {
      const response = await fetch(`${API_URL}/api/upload`, {
        method: "POST",
        body: formData,
      });

      const data = await parseJsonSafely(response);
      if (!response.ok) {
        throw new Error(
          data?.message ||
            data?.error ||
            `Upload failed (HTTP ${response.status} ${response.statusText}).`
        );
      }

      setMessage(`"${selectedFile.name}" uploaded successfully!`);
      setSelectedFile(null);

      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }

      await fetchFiles();
    } catch (err) {
      setError(err.message || "Upload failed.");
    } finally {
      setUploading(false);
    }
  };

  const openFile = (file, action) => {
    const url = `${API_URL}/api/files/${encodeURIComponent(file.key)}/${action}`;
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const formatSize = (bytes) => {
    if (typeof bytes !== "number" || Number.isNaN(bytes)) return "0 B";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  return (
    <div className="app">
      <header className="header">
        <div className="brand">
          <div className="brand-icon">S3</div>
          <div>
            <h1>CloudFile</h1>
            <p>AWS S3 File Management System</p>
          </div>
        </div>
        <span className="status">Cloud Storage</span>
      </header>

      <main className="container">
        <section className="welcome">
          <p className="eyebrow">FILE MANAGEMENT</p>
          <h2>Manage your files in the cloud.</h2>
          <p>Upload, view and download files securely using Amazon S3.</p>
        </section>

        <section className="upload-card">
          <h3>Upload a file</h3>
          <p className="subtext">Choose or drag and drop a file (max 10 MB).</p>

          <form onSubmit={handleUpload}>
            <label
              className={`file-picker${dragging ? " dragging" : ""}`}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                const droppedFile = event.dataTransfer.files?.[0] || null;
                selectFile(droppedFile);
              }}
            >
              <span className="upload-icon">↑</span>
              <strong>
                {selectedFile ? selectedFile.name : "Choose a file"}
              </strong>
              <span>Click here or drag a file to browse</span>
              <input
                ref={fileInputRef}
                type="file"
                onChange={(event) => {
                  selectFile(event.target.files?.[0] || null);
                }}
              />
            </label>

            {selectedFile && (
              <p className="file-info">
                {selectedFile.type || "Unknown type"} ·{" "}
                {formatSize(selectedFile.size)}
              </p>
            )}

            <button
              className="primary-button"
              type="submit"
              disabled={!selectedFile || uploading}
            >
              {uploading ? "Uploading..." : "Upload to S3"}
            </button>
          </form>

          {message && <p className="success-message">{message}</p>}
          {error && <p className="error-message">{error}</p>}
        </section>

        <section className="files-section">
          <div className="section-heading">
            <div>
              <h3>Your uploaded files</h3>
              <p className="subtext">Files stored in your S3 bucket.</p>
            </div>
            <button
              className="refresh-button"
              onClick={fetchFiles}
              disabled={loading}
            >
              {loading ? "Refreshing..." : "Refresh"}
            </button>
          </div>

          {loading ? (
            <p className="empty-state">Loading files...</p>
          ) : files.length === 0 ? (
            <p className="empty-state">No files found. Upload your first file!</p>
          ) : (
            <div className="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th>File name</th>
                    <th>File type</th>
                    <th>Size</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {files.map((file) => (
                    <tr key={file.key}>
                      <td className="file-name">{file.name}</td>
                      <td>{file.type || "Unknown"}</td>
                      <td>{formatSize(file.size)}</td>
                      <td className="actions">
                        <button onClick={() => openFile(file, "preview")}>
                          Preview
                        </button>
                        <button onClick={() => openFile(file, "download")}>
                          Download
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      <footer>CloudFile · Powered by React.js and Amazon S3</footer>
    </div>
  );
}

export default App;

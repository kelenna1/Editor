# Editor

**An AI-assisted video editor for short-form creators.**

Drop in a raw talking-head video and let Editor build a first cut with tighter pacing, timed captions, punch-ins, and an opening hook. Review the result, save the style you like, and export a vertical MP4 ready for social media or further editing.

Editor is designed to run on your own computer. Its built-in Smart Auto director works without an API key, and you can optionally use a local language model through Ollama.

## Features

- Automatic first cuts with silence trimming, filler and retake detection, and voice audio leveling.
- Local, word-level transcription using Faster Whisper.
- Switch between editing directors for Smart Auto, Ollama, Gemini, and OpenAI.
- Live video preview with a scrubbable timeline, clickable transcript timestamps, and editable cut decisions.
- Animated word-by-word captions, configurable colors and placement, opening hooks, punch-ins, and social-video safe zones.
- **My Style**, a saved personal profile for captions, pacing, punch-ins, and director instructions that can be reused on new clips.
- **Learned Corrections**, a local memory for recurring spelling fixes and restored lines, plus style suggestions based on repeated changes across exported videos.
- Vertical MP4 export at 1080 × 1920, 30 FPS.

## Quick start (Windows)

### 1. Install the prerequisites

- Git. [Download Git](https://git-scm.com/downloads)
- Python 3.13, available as `python` on your PATH. [Download Python](https://www.python.org/downloads/)
- Node.js 22, which includes npm. [Download Node.js](https://nodejs.org/)

The development environment has been tested with Python 3.13.2 and Node.js 22.14.0 on Windows. The Windows launcher uses PowerShell. FFmpeg is provided through a Python dependency, with support for a system FFmpeg installation if available.

### 2. Clone the repository

Clone the project and install the frontend dependencies from PowerShell.

```powershell
git clone https://github.com/kelenna1/Editor.git
cd Editor
npm.cmd --prefix frontend ci
```

### 3. Launch Editor

Open the cloned `Editor` folder in File Explorer and double-click **Open Editor.cmd**. The launcher creates the Python virtual environment, installs missing dependencies, builds the interface as needed, and opens your default browser.

You can also launch it from PowerShell.

```powershell
.\start.ps1
```

Editor runs at [http://127.0.0.1:8000](http://127.0.0.1:8000). Give the first launch some time to complete. The first transcription also downloads a Whisper model, and rendering may download a browser on first use, so an internet connection is needed for initial setup.

The local server stays running in the background when you close the browser, so subsequent launches can reuse it.

To update an existing installation, stop the Editor server, then run these commands from the repository root before relaunching.

```powershell
git pull
npm.cmd --prefix frontend ci
.\backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
```

## Make your first edit

1. If you see the welcome page, select **Start a new edit**.
2. Choose or drop in a video (MP4, MOV, MKV, or WebM, subject to format support).
3. Pick a style preset, or open **My Style** to create your own default.
4. Leave **Director** on **Smart Auto** to try the local editing workflow. Under **More settings**, you can choose a Whisper model, AI model, and additional director notes.
5. Select **Create first cut**. Editor transcribes the clip, chooses cuts, and builds a preview.
6. Review the transcript, scrub the preview, restore or cut lines, correct captions, and adjust the visual style.
7. Select **Export MP4** and download the finished video.

If cuts are pending, **Apply cut** refreshes the preview. Export also rebuilds pending cut changes automatically.

### Your personal editing style

Open **My Style** to set your preferred captions, colors, pause trimming, punch-in frequency and strength, and director notes. Save the profile to use it as the default for new clips.

Editor also learns from explicit corrections you make.

- Double-click a caption word or enable **Edit words**, then select **Remember this spelling for future clips** when saving the correction.
- Restore a cut line and select **Remember this line** to keep matching wording in later clips.
- After the same style change appears in two different exported projects, review the suggestion under **My Style → Learned Corrections**. You can choose which suggestions to add to your saved profile.

## Choose an AI director

| Director | How it works | Setup |
| --- | --- | --- |
| Smart Auto | Local rules for pacing, pauses, fillers, and retakes | Ready to use |
| Ollama (local) | A local language model helps choose cuts, emphasis, zooms, and the hook | Ollama and an installed model |
| Gemini | Cloud model-assisted editing decisions | Gemini API key |
| OpenAI | Cloud model-assisted editing decisions | OpenAI API key |

Whisper transcribes the audio locally for all four options. Failed AI director requests can fall back to Smart Auto.

### Ollama (optional)

1. Install [Ollama](https://ollama.com/download).
2. Download a model such as Gemma, which has been used with Editor.

   ```powershell
   ollama pull gemma4:e2b
   ```

3. Start Ollama if it is not already running. Editor looks for its API at `http://localhost:11434`.
4. In **Edit setup**, choose **Ollama (local)** as the director. Open **More settings** to select the installed model.

Start with a short clip and a small model. Local performance depends on your available RAM, processor, and GPU. See the [Gemma model page](https://ollama.com/library/gemma4:e2b) for model information.

### Cloud API keys (optional)

You can enter an API key in the edit setup or create a `.env` file in the repository root with the following variables.

```dotenv
GEMINI_API_KEY=your_gemini_key_here
OPENAI_API_KEY=your_openai_key_here
```

Use the key corresponding to the director you select. Cloud directors send the transcript, segment and word timing information, editing preferences, and director notes to the selected service. Provider usage charges may apply.

## How it works

```text
Raw video
   |
FFmpeg audio extraction
   |
Faster Whisper transcription + timestamps
   |
Editing director + My Style + learned corrections
   |
FFmpeg rough cut
   |
Remotion preview (captions, hook, and punch-ins)
   |
Final vertical MP4
```

The editing director produces a structured edit decision from the transcript. FFmpeg handles the media processing, while Remotion composes and renders the final video. The frontend lets you review and adjust the result before export.

## Local files and privacy

Editor saves your projects and preferences inside the project directory.

| Location | Contents |
| --- | --- |
| `backend/data/projects/` | Uploaded footage, audio, edit plans, previews, and exported videos |
| `backend/data/my_style.json` | Your saved editing profile |
| `backend/data/editing_memory.json` | Remembered corrections and style feedback |
| `backend/data/launcher/8000/` | Launcher and server logs |
| `.env` | Optional private cloud API keys |

Each finished render is stored as `final_export.mp4` in its project subfolder. Use the download action to save a copy elsewhere.

Smart Auto and a local Ollama model allow editing to run on your computer. Model and software downloads may require internet access, and the interface may request fonts online. Cloud directors transmit transcript information as described above.

The server is intended for personal use on loopback (`127.0.0.1`). Treat project media, editing profiles, and API keys as private files when sharing the repository or opening a pull request.

## Development

The frontend uses React, TypeScript, Vite, Lucide, and Remotion. The backend uses Python, FastAPI, Faster Whisper, and FFmpeg.

```text
Editor/
├── backend/
│   ├── main.py             # HTTP API and editing pipeline
│   ├── director.py         # Editing decisions and AI providers
│   ├── transcriber.py      # Local transcription
│   ├── video_ops.py        # FFmpeg media processing
│   ├── style_profile.py    # My Style persistence
│   ├── editing_memory.py   # Correction rules and feedback
│   └── tests/              # Backend tests
├── frontend/
│   └── src/
│       ├── components/     # Studio and editing controls
│       └── remotion/       # Video composition and caption rendering
├── start.ps1
└── Open Editor.cmd
```

For hot reload on Windows, install dependencies from the repository root.

```powershell
python -m venv backend\.venv
.\backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
npm.cmd --prefix frontend ci
```

Close any existing Editor server using port 8000. Then run the backend and frontend in separate terminals.

**Terminal 1 (backend)**

```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

**Terminal 2 (frontend)**

```powershell
cd frontend
npm.cmd run dev
```

Open [http://localhost:5173](http://localhost:5173). Vite proxies API calls to the backend on port 8000. Interactive API documentation is available at [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs).

### Manual setup on macOS or Linux

These commands are the equivalent setup from the repository root. Windows is the platform tested so far.

```bash
cd frontend
npm ci
npm run build
cd ../backend
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -m uvicorn main:app --host 127.0.0.1 --port 8000
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000). Some Linux systems may also need extra system packages for the rendering browser.

### Verify changes

Run the backend tests from the repository root.

```powershell
cd backend
.\.venv\Scripts\python.exe -m unittest discover -s tests
```

In a separate terminal, build and type-check the frontend from the repository root.

```powershell
cd frontend
npm.cmd run build
```

## Troubleshooting

- **Launcher fails.** Check that `python --version` and `npm.cmd --version` work in PowerShell. See `backend/data/launcher/8000/server-error.log` for backend startup errors.
- **Port 8000 is in use.** Close the previous Editor server, or run `powershell.exe -NoProfile -File .\start.ps1 -Port 8001` from the repository root. For the normal launcher, the server process ID appears in `backend/data/launcher/8000/server-error.log` as `Started server process [PID]`. You can identify the Editor Python process using that PID in Task Manager before stopping it. Wait for active exports to finish first.
- **Ollama is unavailable.** Make sure Ollama is running and the desired model is installed, then reload Editor. Smart Auto is available immediately.
- **Transcription is slow.** Try the Tiny Whisper model in **More settings**, and begin with a shorter clip.
- **Export fails.** Check the error in Studio and the backend log. Make sure Node.js is installed and sufficient disk space is available for rendered video.

## Project status and contributions

Editor is an early-stage, speech-driven editor for short-form video. Future development is focused on more context-aware cuts, expressive text and motion graphics, and smarter visual editing.

Bug reports, feature ideas, and contributions are welcome. Include reproduction steps, relevant errors, and your Python and Node.js versions when reporting issues. Before submitting code, run the backend tests and frontend build. Keep personal projects, generated exports, API keys, virtual environments, and dependency folders out of pull requests.

## License

Editor's source code is licensed under the [MIT License](LICENSE). Third-party dependencies retain their own licenses. Review [Remotion's licensing terms](https://www.remotion.dev/license) for its rendering components.

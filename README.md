# 🧊 CubeFlow — Speedcubing Timer, Analytics & Community Companion

**CubeFlow** is a full-stack web application designed for speedcubers to time their solves, analyze their statistical progression, discover official World Cube Association (WCA) competitions and connecting with a companion Discord bot for real-time personal best and event notifications.

Developed as an individual project for the **"Tecnologie Web" (AA 2026–2027)** course at **UNIMORE** (Università degli Studi di Modena e Reggio Emilia).

---

### 📑 Index of Contents

- [🎯 Project Goal](#-project-goal)
- [🏗️ Architecture choices](#️-architecture-choices)
- [🚀 Getting Started (Installation & Running)](#-getting-started-installation--running)
- [🤖 AI Tools Usage Declaration](#-ai-tools-usage-declaration)
- [🌐 Live Demo & Presentation](#-live-demo--presentation)
- [📄 License](#-license)

---

## 🎯 Project Goal

**CubeFlow** addresses the need to unify speedcubing timing and training, performance tracking and WCA competition monitoring into a single platform:

1. **Multi-Mode Timer:** WCA scrambles (`2x2`, `3x3`, `4x4`), manual algorithm input, an interactive **3D cube configurator** solved via Kociemba's algorithm (for the *3x3* cube), free timer and a **Practice Mode toggle** that bypasses persistence.
2. **Persistent Analytics:** Stores atomic solve records in a relational SQLite database with official penalty management (`OK`, `+2`, `DNF`) and real-time computation of Personal Bests (PB), `Ao5`(Average of 5), `Ao12`(Average of 12) and progression charts.
3. **External APIs & Notifications:** Fetches live competition data from the **WCA REST API**, provides a bilingual **AI Coach** (Gemini API + database queries) and integrates a standalone **Discord Bot** for real-time *PB* and competition alerts.

<p align="center">
  <img src="docs/assets/collage_cubeflow_layout.jpg" alt="CubeFlow Preview" width="500">
</p>

---

## 🏗️ Architecture choices

CubeFlow follows a decoupled **Client–Server RESTful Architecture** paired with an independent **Background Worker** for Discord bot notifications:

- **Frontend (HTML5, CSS3, Vanilla JS, Chart.js, cubejs):** Client-side Single Page Application (SPA) managing 4 views (*Timer*, *Stats*, *Events & Links*, *AI Coach*) without page reloads. Avoiding heavy frameworks eliminates the build step, ensures millisecond precision and allows direct static deployment on GitHub Pages with `localStorage` fallback when the backend is offline.
- **Backend API (Python 3, Flask, Flask-CORS):** Lightweight micro-framework exposing JSON RESTful APIs (`/api/register`, `/api/login`, `/api/solves`, `/api/users/<id>/marked`, `/api/coach`), cleanly separating business logic from graphics.
- **Database & ORM (SQLite, SQLAlchemy 2.0, Flask-Migrate):** Serverless relational database in a single file with foreign keys. Solves are stored as atomic records rather than pre-computed averages so that *PB*, *Ao5*, and *Ao12* remain consistent even after edits or deletions.
- **Security & Input Validation:** Cryptographic password hashing (`werkzeug.security`), isolation of secret keys in `.env` files excluded from Git, and dual client/server registration validation (regex-enforced usernames and email syntax/DNS domain verification via `email-validator`).
- **Discord Bot:** Standalone background process in read-only mode and saving channel subscriptions in its own local database, preventing write conflicts with Flask.

> There are also files, libraries and URL included for the purpose of making the server independent via a deployment on Render, though these are NOT currently in use. They have not been deleted because they cause no issues when running locally.
>- `backend/Procfile`: Contains the line *gunicorn app:app*, to launch Flask using a production server instead of the built-in development server.
>- In `backend/requirements.txt`: Two additional libraries have been included:
>`gunicorn` (the production HTTP server for Flask) and `psycopg2-binary` (the driver for connecting to a cloud-based PostgreSQL database, replacing SQLite).
>- In `app.py`: Dynamic URL configuration *postgresql://* which continues using *app.db* in local.
>- To complete the migration to the cloud, all that remained was to update `API_BASE` in `frontend/app.js` with the public URL from Render and modify `discord_bot/bot.py` to read from the HTTP API instead of the local `app.db` file.

---

## 🚀 Getting Started (Installation & Running)

### Prerequisites
- **Python 3.10+** and **pip**
- **Git** and a modern web browser
- *(Optional)* A **Google Gemini API Key** (for free-text AI Coach) and a **Discord Bot Token**

### Clone & Setup Backend
#### 1. Clone the repository
```bash
git clone https://github.com/buffyval/cubeflow-webapp.git
```
#### 2. Navigate to the backend directory and activate venv
```bash
cd cubeflow-webapp/backend
python -m venv .venv
```
- Windows (PowerShell): `.venv\Scripts\activate`
>If blocked run `Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser` first.
- macOS/Linux: `source .venv/bin/activate`
#### 3. Install dependencies
```bash
pip install -r requirements.txt
```
#### 4. Initialize the database
```bash
flask db upgrade
```
#### 5. Start the application
```bash
python app.py
```
The REST API will be running at http://127.0.0.1:5000.
#### Optional
Create `backend/.env` with *GEMINI_API_KEY=your_key_code* before running the application.

⚠️ The .env file must be ignored by git. Check the `.gitignore`.


### Run Frontend
If you are still inside `cubeflow-webapp/backend`, return to the root folder with `cd ..` and open a second terminal in the repository root.
#### 1. Start a local HTTP server
```bash
python -m http.server 5500 --directory frontend
```
The frontend will be available at http://localhost:5500.
 >You can also access the static frontend online via GitHub Pages: https://buffyval.github.io/cubeflow-webapp/.

### *(Optional)* Run Discord Bot
#### 1. Navigate to the bot directory and install dependencies
```bash
cd discord_bot
pip install -r requirements.txt
```
#### 2. Configure the bot token
Visit https://discord.com/developers to create and activate your bot. Add the key to discord_bot/.env (or in backend/.env) *DISCORD_BOT_TOKEN=your_discord_bot_token*.

⚠️ Be careful! The Discord developers dashboard will show you the key only once. If you lose it you must reset the token and restart the bot.

#### 3. Start the bot
```bash
python bot.py
```
#### 4. Add the bot on your server
In the Discord Developer Portal:
- Go to *OAuth2 → URL Generator*
- Select *Scopes* (*bot and applications.commands*)
- Check *Send Messages* and *Read Message History* under *Bot Permissions*
- Copy the Generated URL, open it in your browser and select the Discord server and channel where you want to add the bot.

Once the bot is online in your server:
- Type `/activate` in any Discord text channel to get instructions. 
- Type `/user <cubeflow-username>` to receive real-time PB and marked WCA event notifications.
- Type `/unuser <cubeflow-username>` to disconnect notifications for that account.

---

## 🤖 AI Tools Usage Declaration
 
It is hereby declared that for the development of this software project, the author made use of the following Generative Artificial Intelligence tools:
- **Google Gemini** (used as a tutoring assistant for architectural brainstorming, debugging support, CSS styling refinements and code structuring explanations).  

#### Remain entirely the product of the author's original work:
- The software architecture and the business logic
- The overall concept, user convenience features (such as the interactive 3D cube configurator, Practice Mode toggle, penalty management, bilingual AI Coach workflow, and Discord companion notifications)
- Functional logic
- Every UI/UX design choice is made with awareness and precision.

The author declares that they have personally reviewed, tested, and verified the functional and security aspects of all generated code. **Assuming full and personal responsibility for the submitted project**.

---

## 🌐 Live Demo & Presentation

- **Live Frontend Demo (GitHub Pages):** 👉 https://buffyval.github.io/cubeflow-webapp/

  >*(Note: Timer, 3D Cube Solver, local Stats, WCA Events feed, and offline AI Coach FAQs work directly in the browser; account login, SQLite persistence, and Discord alerts require running the local Python backend and bot.)*
- **Project Presentation:** [View Slides (pdf)](docs/presentation/cubeflow_presentazione.pdf) or [View presentation (pptx)](docs/presentation/CubeFlow_presentazione.pptx)
> If you want to see more *(optional)*:
> - ***Very* detailed explanation of the main folders and files code:** [View Notion Page](https://ossified-gazelle-118.notion.site/Documentazione-progetto-TW-41a865e402328063b85ce389f7c53c11?source=copy_link)

---

## 📄 License

This project is licensed under the **MIT License** — see the [LICENSE](LICENSE) file for details.

![CubeFlow banner](docs/assets/CubeFlow_bot_banner.png)

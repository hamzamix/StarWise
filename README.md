# ⭐ StarWise

> 🤖 **Managed by an AI agent** — this project is planned, built, tested and released by an AI agent (OpenCode) working under the owner's direction. See [Contributing](#contributing) for details.

<p align="center">
  <img src="./logo.PNG" alt="StarWise Logo" width="120" height="120">
</p>

<p align="center">
  <strong>Organize your GitHub Stars with AI-powered tagging</strong>
</p>

<p align="center">
  Transform your scattered GitHub stars into an organized, searchable knowledge base using the power of Google Gemini AI.
</p>

<p align="center">
  <a href="#features">Features</a> •
  <a href="#quick-start">Quick Start</a> •
  <a href="#installation">Installation</a> •
  <a href="#docker">Docker</a> •
  <a href="#contributing">Contributing</a>
</p>

---

## ✨ Features

### 🤖 **AI-Powered Smart Tagging**
- **Automatic Tag Generation:** Uses Google Gemini AI to analyze repository metadata and generate relevant, technical tags
- **Background Processing:** Tag generation runs in the background with real-time progress tracking
- **Rate Limit Handling:** Automatically detects and handles API rate limits with pause/resume functionality
- **Progress Persistence:** Resume tagging from where you left off after any interruption

### 📋 **Powerful Organization**
- **Custom Lists:** Create and manage custom lists to categorize repositories
- **Advanced Filtering:** Filter by language, repository type, tags, and more
- **Smart Search:** Search across repository names, descriptions, and tags
- **Bulk Operations:** Move repositories between lists and manage tags efficiently
- **Force Sync:** Automatic sync when selecting "Recently Active" filter for up-to-date data

### 🔐 **Secure & Private**
- **GitHub OAuth:** Secure authentication using your GitHub account
- **Local Data Storage:** All your data stays on your machine
- **API Key Security:** Environment-based configuration for API keys

### 🎨 **Modern Interface**
- **Dark/Light Theme:** Beautiful themes that adapt to your preference
- **Responsive Design:** Works perfectly on desktop and mobile
- **Material-UI Components:** Clean, modern interface built with Material-UI
- **Real-time Updates:** Live progress tracking and instant feedback
- **Version Management:** Built-in version display with update notifications

---

## 🚀 Quick Start

### Option 1: Docker (Recommended)

1. **Clone the repository:**
   ```bash
   git clone https://github.com/yourusername/starwise.git
   cd starwise
   ```

2. **Set up environment variables:**
   ```bash
   cp backend/.env.example backend/.env
   # Edit backend/.env with your API keys (see setup guide below)
   ```

3. **Run with Docker:**
   ```bash
   docker-compose up --build
   ```

4. **Open your browser:**
   Navigate to [http://localhost:4000](http://localhost:4000)

### Option 2: Local Development

1. **Install dependencies:**
   ```bash
   npm install
   cd backend && npm install && cd ..
   ```

2. **Set up environment variables:**
   ```bash
   cp backend/.env.example backend/.env
   # Edit backend/.env with your API keys
   ```

3. **Start the backend:**
   ```bash
   cd backend && npm start
   ```

4. **Start the frontend (new terminal):**
   ```bash
   npm run dev
   ```

5. **Open your browser:**
   Navigate to [http://localhost:5173](http://localhost:5173)

---

## 🛠 Installation

### Prerequisites

- [Node.js](https://nodejs.org/) (v18 or later)
- [npm](https://www.npmjs.com/) or [yarn](https://yarnpkg.com/)
- [Docker](https://www.docker.com/) (optional, for Docker setup)
- [GitHub account](https://github.com/)
- [Google AI Studio API Key](https://aistudio.google.com/app/apikey)

### 1. GitHub OAuth Setup

Create a GitHub OAuth application to enable authentication:

#### For Local Development
1. Go to **GitHub Settings** → **Developer settings** → **OAuth Apps**
2. Click **New OAuth App**
3. Fill in the details:
   - **Application name:** StarWise (Development)
   - **Homepage URL:** `http://localhost:5173`
   - **Authorization callback URL:** `http://localhost:4000/auth/github/callback`
4. Save your **Client ID** and **Client Secret**

#### For Docker Deployment
1. Create another OAuth App (or update the existing one):
   - **Application name:** StarWise (Docker)
   - **Homepage URL:** `http://localhost:4000` ⚠️ **Important: Use port 4000 for Docker**
   - **Authorization callback URL:** `http://localhost:4000/auth/github/callback`
2. Use the same **Client ID** and **Client Secret** in your `.env` file

> **💡 Port Explanation:**
> - **Local Development:** Frontend runs on port `5173`, backend on port `4000`
> - **Docker Deployment:** Both frontend and backend run on port `4000` in a single container
> - **OAuth Setup:** Always use port `4000` for the callback URL, but Homepage URL differs based on deployment method

### 2. Google AI API Setup

1. Visit [Google AI Studio](https://aistudio.google.com/app/apikey)
2. Create a new API key
3. Save your API key securely

### 3. Environment Configuration

Create `backend/.env` with your credentials:

```env
# GitHub OAuth (from step 1)
GITHUB_CLIENT_ID=your_github_client_id
GITHUB_CLIENT_SECRET=your_github_client_secret
GITHUB_CALLBACK_URL=http://localhost:4000/auth/github/callback

# Google Gemini AI (from step 2)
API_KEY=your_google_ai_api_key

# Security
SESSION_SECRET=generate_a_long_random_string_here

# Server Configuration
PORT=4000
```

---

## 🐳 Docker

StarWise includes full Docker support for easy deployment with secure environment variable handling:

### ⚠️ Security Notice (December 2026)
**Docker Hub images older than v1.8.0 (`1.0.2` through `1.3.0b`) accidentally contained a local `.env` file in their layers and have been removed, including their manifests.** If you pulled one, delete the local image and rotate the credentials it contained (GitHub OAuth client secret, Gemini `API_KEY`, OpenRouter and NVIDIA keys) before upgrading. The `1.8.4` / `latest` images contain no `.env`, database, backup JSON, or log files. See the [v1.8.0 release notes](RELEASE_NOTES_v1.8.0.md) for details.

### 📊 Port Configuration Summary

| Deployment Method | Frontend Port | Backend Port | Access URL | GitHub OAuth Homepage URL |
|-------------------|---------------|--------------|------------|---------------------------|
| **Local Development** | `5173` | `4000` | `http://localhost:5173` | `http://localhost:5173` |
| **Docker** | `4000` | `4000` | `http://localhost:4000` | `http://localhost:4000` |

### 🔒 Security Note
For security, API keys are **never hardcoded** in the Docker Compose files. Instead, they're loaded from your local `.env` file or system environment variables.

See [SECURITY.md](SECURITY.md) for the full picture: the December 2026 credential
incident (and why no image older than 1.8.0 should be pulled), the credential
rotation checklist, and the defences that now fail CI if they regress —
including the image leak gate, the Trivy CVE scan, the auth-guard tests and the
upgrade-chain data-loss test. The published image runs `node` as an unprivileged
user (uid 1001) and rate-limits the API to 300 requests/minute.

### Development Deployment

1. **Ensure your `.env` file exists:**
   ```bash
   cp backend/.env.example backend/.env
   # Edit backend/.env with your actual API keys
   ```

2. **Update GitHub OAuth App:**
   - Set **Homepage URL** to `http://localhost:4000`
   - Keep **Callback URL** as `http://localhost:4000/auth/github/callback`

3. **Run with Docker Compose:**
   ```bash
   docker-compose up --build
   ```
   This uses `env_file: backend/.env` to securely load your environment variables.

4. **Access the application:**
   Navigate to [http://localhost:4000](http://localhost:4000)

### Production Deployment

For production, use environment variables from your deployment platform:

```bash
# Set environment variables in your deployment platform (Heroku, DigitalOcean, etc.)
export GITHUB_CLIENT_ID="your_actual_client_id"
export GITHUB_CLIENT_SECRET="your_actual_secret"
export API_KEY="your_actual_api_key"
export SESSION_SECRET="your_secure_session_secret"

# Then deploy with production compose file
docker-compose -f docker-compose.prod.yml up --build
```

> [!IMPORTANT]
> **Upgrading from v1.1.x?**
> Version 1.2.0 changes the database volume mount from `/app/backend` to `/data` to prevent code shadowing.
> You MUST update your `docker-compose.yml` to mount the volume to `/data` and set `NODE_ENV=production`.
> Your existing data in the `starwise_db` volume will be automatically preserved and migrated.

### Docker Files Explained

- **`docker-compose.yml`** - Development setup, loads from `backend/.env` file
- **`docker-compose.prod.yml`** - Production setup, uses system environment variables
- **`dockerfile`** - Multi-stage build with verification steps

### Environment Variables Loading Order

1. **Development:** `backend/.env` file → Docker container
2. **Production:** System environment variables → Docker container
3. **Fallbacks:** Default values for non-sensitive settings (like PORT=4000)

---

## 🏗 Technology Stack

- **Frontend:** React 18 + TypeScript + Vite + Material-UI
- **Backend:** Node.js + Express.js + Passport (GitHub OAuth) + SQLite (`better-sqlite3`)
- **AI:** Google Gemini (default), OpenAI, Anthropic, OpenRouter, NVIDIA, DeepSeek, Xiaomi MiMo, LM Studio, OpenCode CLI
- **Deployment:** Docker + Docker Compose
- **Styling:** Material-UI with dark/light theme support

---

## 📸 Screenshots

### 🏠 Home — dark theme
![StarWise Home in dark theme](Screenshots/home.png)
*Compact 4-per-row cards with search, list/tag/type/language filters, sort, tag input and quick actions (star, AI tags, details, lists, backup).*

### ☀️ Home — light theme
![StarWise Home in light theme](Screenshots/home-light.png)
*Dark and light themes are both first-class.*

### 📋 Lists
![StarWise Lists](Screenshots/lists.png)
*Your lists in a sidebar with counts; select a list to see its repositories, tags, filters and bulk actions.*

### 📊 Insights
![StarWise Insights](Screenshots/insights.png)
*Trends & Insights: starring activity, languages, top tags, collection health, lists breakdown, backup stats and the most-starred repositories.*

### 💾 Data & Backups
![StarWise Backups](Screenshots/backups.png)
*Repository backups and system/list snapshots — versions, size, schedule and status at a glance.*

### ⚙️ Settings
![StarWise Settings](Screenshots/settings.png)
*Pick the AI provider and model (Gemini, OpenAI, Anthropic, OpenRouter, NVIDIA, DeepSeek, Xiaomi MiMo, LM Studio, OpenCode CLI), accent/tag colors, and rate-limit behaviour.*

---

## 🤝 Contributing

We welcome contributions! StarWise is built with ❤️ for the developer community.

### 🤖 Contributors

- **OpenCode AI agent (MiMo)** — *project maintainer & contributor*: plans and implements features, reviews changes, runs the test suites, prepares releases, and keeps this README and the release notes up to date, all under the owner's direction.
- **hamzamix** — project owner: direction, review, and final say on every change.

### How to Contribute

1. **Fork the repository**
2. **Create a feature branch:** `git checkout -b feature/amazing-feature`
3. **Make your changes**
4. **Test thoroughly**
5. **Commit:** `git commit -m 'Add amazing feature'`
6. **Push:** `git push origin feature/amazing-feature`
7. **Open a Pull Request**

### Areas for Contribution

- 🎨 UI/UX improvements
- 🔧 New AI provider integrations and model support
- 📊 Analytics and insights features
- 🔍 Enhanced search and filtering
- 🌐 Internationalization
- 📱 Mobile app development
- 🧪 Testing improvements

---

## 📝 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

---

## 💝 Support

If StarWise helps you organize your GitHub stars, consider:

- ⭐ **Starring this repository**
- 🐛 **Reporting bugs** via [Issues](../../issues)
- 💡 **Suggesting features** via [Discussions](../../discussions)
- 🔗 **Sharing with fellow developers**

---

## 🎯 Roadmap

- [x] **Export/Import functionality** — full JSON export, selective export, and import
- [x] **Backup repositories feature** — per-repository release backups with schedules, automatic database snapshots and a Data & Backups page
- [x] **Sync GitHub Lists** — import GitHub's native starred repository lists and publish/sync lists as GitHub Gists
- [x] **Collaboration features** (shared lists) — share a list as Markdown or a GitHub Gist, with optional auto-sync to the Gist
- [x] **Browser extension** — `starwise-extension/` imports your GitHub Lists directly into StarWise
- [x] **Advanced analytics** — the Insights tab: activity chart, languages, top tags, collection health, lists breakdown, backup stats, most-starred repositories
- [ ] **Mobile app** — phone app (still planned)
- [x] **Additional AI providers** — 9 providers: Google Gemini, OpenAI, Anthropic, OpenRouter, NVIDIA, DeepSeek, Xiaomi MiMo, LM Studio and the OpenCode CLI
- [ ] **Team/Organization support** — shared team workspaces (still planned)

---

<p align="center">
  Made with ❤️ for the GitHub community
</p>

<p align="center">
  <a href="#top">↑ Back to top</a>
</p>
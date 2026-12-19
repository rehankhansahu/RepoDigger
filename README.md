# RepoDigger — GitHub Repository Quiz Generator & Codebase Test

**Live App:** [https://repodigger.onrender.com/](https://repodigger.onrender.com/)

RepoDigger turns any public or private GitHub repository into an interactive, code-grounded multiple-choice technical quiz using **Google Gemini** — featuring a **Client-Side Code Digest**, **Anti-Cheat Proctoring**, **Mentor Desk**, and **Super Admin** controls.

> **Security & Privacy Reminder:** Your Google Gemini API key and optional GitHub Personal Access Token stay in your own browser's `localStorage` and are sent only to official GitHub and Google Gemini endpoints.

---

## Key Features

- **Client-Side Code Digest (Ultra-Low Token Usage):** Analyzes folder structure, dependencies, entry points, import graphs, and key logic lines locally in the browser (`0` Gemini tokens) so almost every repository runs in **1 single Gemini call** with minimal token consumption.
- **Three Dedicated Portals:**
  - **User Portal:** Take Mentor-assigned proctored exams (Google Sign-In) or run instant Self Practice tests without signing in.
  - **Mentor Desk:** Generate quizzes from any repo or built-in Demo Repositories, customize questions, publish timed share links, and review student attempts.
  - **Super Admin:** Manage users, role assignments, Read-Only Mode, cheating logs, and `.txt` attempt reports.
- **Quiz Modes & Languages:**
  - **Quick Quiz:** `1 Easy`, `1 Medium`, `1 Hard`
  - **Custom Quiz:** Custom Easy / Medium / Hard counts (1–30)
  - **Languages:** Technical **English** and **Roman Urdu (Hinglish)**
- **Anti-Cheat Proctoring:** Tab-switch detection, countdown timer, and instant violation reporting for assigned tests.

---

## Local Setup & Development

```bash
git clone https://github.com/rehankhansahu/RepoDigger.git
cd RepoDigger
npm install
npm run dev
```

Run tests and production build:
```bash
npm test -- --run
npm run build
```

---

## Links

- **Live Web App:** [https://repodigger.onrender.com/](https://repodigger.onrender.com/)
- **Developer Portfolio:** [Muhammad Rehan](https://rehankhansahu.github.io/muhammad-rehan-portfolio/)

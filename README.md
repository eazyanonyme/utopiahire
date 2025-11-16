# UtopiaHire

Simple tools to rewrite resumes, run mock interviews, match jobs, and scan public developer activity.

This repository contains three main parts:
- `AiService/` — Python FastAPI service for resume processing and interviews
- `Backend/` — NestJS API that proxies requests and handles auth
- `frontend/` — React app for user interaction


Purpose: provide a working system to improve resumes and find relevant jobs. The README below shows the minimum required steps to run it locally.

---

## Requirements

- Node.js 18+ and npm
- Python 3.10+
- MongoDB (local or Atlas)

---

## Quick start (local)

1) Start the AI service

```bash
cd AiService
python -m venv .venv
source .venv/bin/activate    # macOS / Linux
pip install -r ../requirements.txt
uvicorn routes:app --host 127.0.0.1 --port 8000 --reload
```

2) Start the backend

```bash
cd Backend
npm install
npm run start:dev   # or `npm run start` for production build
```

3) Start the frontend

```bash
cd frontend
npm install
npm run dev
```

Open the frontend in your browser (Vite usually serves at http://localhost:5173).

---

## Required environment variables (minimum)

- `Backend/.env`: `PORT`, `MONGODB_URI`, `JWT_SECRET`, `PY_BACKEND_BASE_URL`
- `AiService/.env`: `GEMINI_API_KEY` (or set model keys your environment uses)
- `frontend/.env`: `VITE_API_BASE_URL`, `VITE_AI_API_BASE_URL`

See service folders for more environment options.

---

## File layout (high level)

- `AiService/` — resume_rewriter, ai_interviewer, job_matcher, routes
- `Backend/src/` — controllers, services, resume proxy
- `frontend/src/` — pages, components, hooks

---

## Notes

- Uploaded PDFs are processed in memory by the AI service; original files are not stored.
- The AI service uses external model APIs and requires keys configured in `AiService/.env`.
- This project is a working prototype. Review AI output before using in applications.

---

If you want, I can convert this README to a short PDF report or keep it as markdown.

#### 2. Start the Backend (NestJS)

```bash
cd Backend

# Install dependencies
npm install

# Create .env file
cp .env.example .env
# Edit .env and configure MongoDB URI, JWT_SECRET, etc.

# Start the server
npm run start:dev
```

Verify at: `http://127.0.0.1:3000`

#### 3. Start the Frontend (React)

```bash
cd frontend

# Install dependencies
npm install

# Create .env file
cp .env.example .env
# Edit .env and configure API URLs

# Start development server
npm run dev
```

Open: `http://127.0.0.1:5173`

##  API Endpoints

### Backend (NestJS) - Port 3000

#### Authentication

- `POST /auth/register` - Register new user
- `POST /auth/login` - Login user
- `GET /auth/me` - Get current user (requires JWT)

#### Profile

- `GET /profile/me` - Get user profile
- `PATCH /profile` - Update profile
- `POST /profile/avatar` - Upload avatar

#### Resume

- `POST /resume/rewrite` - Rewrite resume (proxies to AI service)
- `GET /resume/history` - Get resume history
- `GET /resume/:id` - Get specific resume analysis

#### Interviewer

- `POST /interviewer/generate-questions` - Generate interview questions
- `POST /interviewer/analyze-response` - Analyze interview response
- `POST /interviewer/generate-profile` - Generate interview profile

#### Job Matcher

- `POST /job-matcher/search` - Search jobs
- `POST /job-matcher/analyze-cv` - Analyze CV for job matching

#### Footprint

- `POST /footprint/github` - Analyze GitHub profile
- `POST /footprint/stackoverflow` - Analyze StackOverflow profile

#### Reports

- `POST /create_report` - Generate single-source career report
- `POST /create_report/aggregate` - Generate comprehensive report

#### Dashboard

- `GET /dashboard/overview` - Get dashboard overview
- `GET /dashboard/activity` - Get recent activity
- `GET /dashboard/stats` - Get user statistics

### AI Service (FastAPI) - Port 8000

Full API documentation available at `/docs` (Swagger UI)

##  Security Features

- **Authentication**: JWT-based with 7-day expiration
- **Password Security**: bcrypt hashing with salt rounds = 10
- **Data Encryption**: HTTPS in production, MongoDB encryption at rest
- **Input Validation**: DTOs with class-validator
- **Rate Limiting**: 100 requests/minute per IP (configurable)
- **CORS**: Configured for frontend origin only
- **File Upload Limits**: Max 10MB for resume uploads
- **Privacy-by-Design**: Minimal data collection, no PII exposure

##  Regional Adaptation

### Sub-Saharan Africa & MENA Features

1. **Low-Bandwidth Optimization**
   - PDF compression
   - Lazy loading
   - Minimized API calls
   - Efficient asset delivery

2. **Cultural Sensitivity**
   - Region-aware career guidance
   - Recognition of non-Western education
   - Multilingual support (planned)
   - Local job board integration (planned)

3. **Accessibility**
   - CPU-optimized AI models (int8 quantization)
   - Works without GPU
   - Keyboard navigation
   - Screen reader compatible

##  Testing

```bash
# Backend tests
cd Backend
npm run test
npm run test:e2e

# Frontend tests
cd frontend
npm run test

# Python tests
cd AiService
pytest tests/
```

## Performance Metrics

- **Resume Rewriting**: 3-8 seconds
- **Interview Question Generation**: 2-5 seconds
- **Response Analysis**: 2-5 seconds
- **Job Search**: 0.8-2.5 seconds
- **GitHub/StackOverflow Scan**: 3-10 seconds
- **Camera Processing**: 15-30 FPS (real-time)

### Environment Configuration

Ensure all environment variables are set in your deployment platform:

- Gemini API Key
- MongoDB URI
- JWT Secret
- External API keys (GitHub, RapidAPI, StackExchange)

from fastapi import FastAPI, UploadFile, File, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response, StreamingResponse
import json
import base64
import tempfile
import os
from resume_rewriter import rewrite_resume, extract_text_from_pdf, create_pdf_from_text  
from create_report import create_report, create_aggregate_report 
from ai_interviewer import AIInterviewer, VideoInterviewer
from job_matcher import JobMatcher
from footprint_scanner import FootprintScanner
from pydantic import BaseModel
from typing import List, Dict, Optional, Tuple, Any
from datetime import datetime
import logging
import numpy as np
import time
import cv2
import io

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(
    title="UtopiaHire AI Platform",
    description="Comprehensive AI-powered hiring and career development platform",
    version="1.0.0"
)

# Add CORS middleware to allow frontend requests
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # In production, replace with specific origins
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Pydantic models for request/response
class JobDescriptionRequest(BaseModel):
    job_description: str
    interview_type: str = "mixed"
    num_questions: int = 8

class ResponseAnalysisRequest(BaseModel):
    question: str
    response: str
    question_type: str = "general"

class InterviewSession(BaseModel):
    responses: List[Dict]

# Job Matcher models
class CandidateProfileRequest(BaseModel):
    name: str
    email: str
    location: str
    skills: List[str]
    experience_years: int
    education: List[str] = []
    certifications: List[str] = []
    preferred_locations: List[str] = []
    salary_expectation: Optional[int] = None
    job_type_preference: str = "full-time"
    resume_text: str

class JobSearchRequest(BaseModel):
    candidate_profile: CandidateProfileRequest
    job_filters: Dict[str, Any] = {}
    max_results: int = 20

class SkillGapRequest(BaseModel):
    candidate_skills: List[str]
    target_jobs: List[Dict[str, Any]]

class CVAnalysisRequest(BaseModel):
    resume_text: str

# Resume PDF-from-text model
class ResumePdfFromTextRequest(BaseModel):
    rewritten_resume: str
    templateId: str = "ats"

# Footprint Scanner models
class ProfileAnalysisRequest(BaseModel):
    github_username: Optional[str] = None
    stackoverflow_id: Optional[str] = None
    target_role: str = "Software Developer"
    region: str = "Global"

class RegionalInsightsRequest(BaseModel):
    region: str
    target_role: str = "Software Developer"

# Voice/Video Interview models
class VideoSessionRequest(BaseModel):
    job_description: str
    num_questions: int = 5
    interview_type: str = "mixed"

class VideoFrameRequest(BaseModel):
    session_id: str
    frame_data: str  # Base64 encoded frame image (JPEG)
    question_index: int = 0  # Current question being answered
    
class VideoTranscriptionRequest(BaseModel):
    audio_data: str  # Base64 encoded audio
    session_id: str
    question_index: int

class VideoAnalysisRequest(BaseModel):
    session_id: str
    question_index: int
    transcription: str
    
class TextToSpeechRequest(BaseModel):
    text: str
    voice: str = "en-US-AriaNeural"  # Edge TTS voice

# Singleton instance for VideoInterviewer to prevent model reloading
_video_interviewer_instance = None

def get_video_interviewer():
    """Get or create singleton VideoInterviewer instance"""
    global _video_interviewer_instance
    if _video_interviewer_instance is None:
        logger.info("Creating VideoInterviewer singleton instance")
        _video_interviewer_instance = VideoInterviewer()
    return _video_interviewer_instance

@app.get("/")
def main():
    return {
        "message": "Welcome to UtopiaHire AI Platform",
        "version": "1.0.0",
        "status": "operational",
        "services": {
            "resume_writer": {
                "description": "AI-powered resume enhancement and optimization",
                "endpoints": ["/resume_writer", "/resume_writer/pdf", "/resume_writer/pdf-from-text"]
            },
            "report_creator": {
                "description": "Generate comprehensive candidate assessment reports",
                "endpoints": ["/create_report", "/create_report/aggregate"]
            },
            "job_matcher": {
                "description": "AI-powered job matching with regional intelligence",
                "endpoints": ["/job_matcher/analyze_cv", "/job_matcher/search_jobs"]
            },
            "ai_interviewer": {
                "description": "Video-based interview endpoints (capture → transcription → LLM analysis)",
                "endpoints": ["/ai_interviewer/video/start_session", "/ai_interviewer/video/process_response", "/ai_interviewer/video/analyze_and_next", "/ai_interviewer/video/text_to_speech", "/ai_interviewer/video/generate_profile"]
            },
            "footprint_scanner": {
                "description": "Multi-platform professional profile analysis",
                "endpoints": ["/footprint_scanner/analyze_github", "/footprint_scanner/analyze_stackoverflow"]
            }
        },
        "documentation": "/docs",
        "health_check": "/health"
    }

@app.get("/health")
async def health_check():
    """
    Comprehensive health check for all AI services
    Tests connectivity to Google Gemini, Whisper model availability, and other dependencies
    """
    health_status = {
        "status": "healthy",
        "timestamp": datetime.now().isoformat(),
        "services": {}
    }
    
    # Check Whisper model (lazy loaded)
    try:
        # use the VideoInterviewer singleton (text-only interviewer removed)
        video_interviewer = get_video_interviewer()
        health_status["services"]["whisper_stt"] = {
            "status": "ready",
            # model_size is an optional attribute on VideoInterviewer; guard access to avoid type-check warnings
            "model_size": getattr(video_interviewer, "model_size", "unknown"),
            "message": "Whisper model ready (lazy-loaded)"
        }
    except Exception as e:
        health_status["services"]["whisper_stt"] = {
            "status": "error",
            "error": str(e)
        }
        health_status["status"] = "degraded"
    
    # Check Edge TTS availability
    try:
        import edge_tts
        health_status["services"]["edge_tts"] = {
            "status": "operational",
            "message": "Edge TTS available for text-to-speech"
        }
    except ImportError:
        health_status["services"]["edge_tts"] = {
            "status": "unavailable",
            "message": "Edge TTS not installed. Install with: pip install edge-tts"
        }
        health_status["status"] = "degraded"
    
    # Check Resume services
    try:
        from resume_rewriter import rewrite_resume
        health_status["services"]["resume_writer"] = {"status": "operational"}
    except Exception as e:
        health_status["services"]["resume_writer"] = {"status": "error", "error": str(e)}
        health_status["status"] = "degraded"
    
    # Check Job Matcher
    try:
        from job_matcher import JobMatcher
        health_status["services"]["job_matcher"] = {"status": "operational"}
    except Exception as e:
        health_status["services"]["job_matcher"] = {"status": "error", "error": str(e)}
        health_status["status"] = "degraded"
    
    # Check Footprint Scanner
    try:
        from footprint_scanner import FootprintScanner
        health_status["services"]["footprint_scanner"] = {"status": "operational"}
    except Exception as e:
        health_status["services"]["footprint_scanner"] = {"status": "error", "error": str(e)}
        health_status["status"] = "degraded"
    
    # Overall status determination
    unavailable_services = sum(1 for s in health_status["services"].values() 
                               if s.get("status") in ["unavailable", "error"])
    
    if unavailable_services > 0:
        health_status["status"] = "degraded"
        health_status["message"] = f"{unavailable_services} service(s) unavailable or degraded"
    else:
        health_status["message"] = "All services operational"
    
    return health_status

@app.post("/resume_writer")
async def resume_writer(file: UploadFile = File(...)):
    pdf_bytes = await file.read()
    resume_text = extract_text_from_pdf(pdf_bytes)
    rewritten = rewrite_resume(resume_text)
    return {"rewritten_resume": rewritten}

@app.post("/resume_writer/pdf")
async def resume_writer_pdf(file: UploadFile = File(...), templateId: str = "ats"):
    pdf_bytes = await file.read()
    resume_text = extract_text_from_pdf(pdf_bytes)
    rewritten = rewrite_resume(resume_text)
    # Note: templateId is currently ignored as create_pdf_from_text uses default style
    pdf_out = create_pdf_from_text(rewritten)
    return Response(content=pdf_out, media_type="application/pdf", headers={
        "Content-Disposition": "attachment; filename=enhanced_resume.pdf"
    })

@app.post("/resume_writer/pdf-from-text")
async def resume_writer_pdf_from_text(payload: ResumePdfFromTextRequest):
    # Note: templateId is currently ignored as create_pdf_from_text uses default style
    # Future enhancement: map templateId to different TextPdfStyle configurations
    pdf_out = create_pdf_from_text(payload.rewritten_resume)
    return Response(content=pdf_out, media_type="application/pdf", headers={
        "Content-Disposition": "attachment; filename=enhanced_resume.pdf"
    })

@app.post("/create_report")
async def create_report_route(file: UploadFile = File(...)):
    pdf_bytes = await file.read()
    resume_text = extract_text_from_pdf(pdf_bytes)
    # Use return_json=True to get structured data
    report = create_report(resume_text, return_json=True)
    return {"report": report}

@app.post("/create_report/aggregate")
async def create_aggregate_report_route(payload: Dict[str, Any]):
    try:
        report = create_aggregate_report(payload)
        return {"success": True, "report": report}
    except Exception as e:
        return {"success": False, "error": str(e), "message": "Failed to create aggregate report"}


@app.post("/job_matcher/analyze_cv")
async def analyze_cv(request: CVAnalysisRequest):
    """Analyze CV and extract skills, determine job categories, and generate keywords"""
    try:
        # Initialize JobMatcher with JSearch API
        job_matcher = JobMatcher()
        analysis = job_matcher.analyze_cv(request.resume_text)
        
        return {
            "success": True,
            "analysis": analysis
        }
    except Exception as e:
        return {
            "success": False,
            "error": str(e),
            "message": "Failed to analyze CV"
        }

class SearchJobsRequest(BaseModel):
    keywords: str
    location: Optional[str] = ""
    max_jobs: Optional[int] = 50
    region: Optional[str] = ""
    remote_ok: Optional[bool] = False
    currency: Optional[str] = ""

@app.post("/job_matcher/search_jobs")
async def search_jobs_with_params(request: SearchJobsRequest):
    """Search for jobs using keywords, location, and JSearch API."""
    try:
        keywords = request.keywords
        location = request.location or ""
        max_jobs = request.max_jobs or 50
        region = request.region or ""
        remote_ok = request.remote_ok or False
        currency = request.currency or ""
        from job_matcher import JobAPIClient, JobMatcher
        
        # Use JSearch API client
        api_client = JobAPIClient()
        # Normalize incoming location/region (support common country codes/aliases)
        def normalize_term(term: str) -> str:
            if not term:
                return ""
            t = term.strip().lower()
            aliases = {
                # MENA common
                "uae": "united arab emirates",
                "u.a.e": "united arab emirates",
                "ksa": "saudi arabia",
                # Europe/North America common
                "uk": "united kingdom",
                "u.k.": "united kingdom",
                "us": "united states",
                "u.s.": "united states",
                "usa": "united states",
                "u.s.a.": "united states",
                # Other variants
                "czech": "czechia",
                "ivory coast": "cote d'ivoire",
                "drc": "democratic republic of the congo",
                "dr congo": "democratic republic of the congo",
            }
            return aliases.get(t, term.strip())

        location = normalize_term(location)
        region = normalize_term(region)
        # Decide a single-location query only (one country/city term per request)
        jobs = []
        
        # Region → country/keyword mapping to drive queries and post-filter results
        region_to_countries = {
            "europe": [
                "europe", "eu",
                "united kingdom", "uk", "england", "scotland", "wales", "northern ireland",
                "ireland", "france", "germany", "spain", "portugal", "italy",
                "netherlands", "belgium", "luxembourg", "switzerland", "austria",
                "poland", "czechia", "czech", "slovakia", "hungary", "romania", "bulgaria",
                "greece", "sweden", "norway", "denmark", "finland", "iceland",
                "estonia", "latvia", "lithuania", "slovenia", "croatia",
                "bosnia", "bosnia and herzegovina", "serbia", "montenegro", "kosovo", "albania",
                "north macedonia", "macedonia", "moldova", "ukraine", "belarus",
                "cyprus", "malta", "monaco", "andorra", "san marino", "liechtenstein", "vatican"
            ],
            "north america": [
                "united states", "usa", "us", "u.s.", "u.s.a.",
                "canada", "mexico", "north america"
            ],
            "mena": [
                "mena", "middle east",
                "algeria", "bahrain", "egypt", "iran", "iraq", "israel",
                "jordan", "kuwait", "lebanon", "libya", "morocco", "oman",
                "palestine", "qatar", "saudi arabia", "saudi", "ksa",
                "syria", "tunisia", "united arab emirates", "uae", "yemen",
                "western sahara"
            ],
            "north africa": [
                "north africa", "maghreb",
                "morocco", "algeria", "tunisia", "libya", "egypt", "sudan", "mauritania", "western sahara"
            ],
            "sub-saharan africa": [
                "sub-saharan", "sub saharan",
                "nigeria", "ghana", "kenya", "south africa", "ethiopia", "rwanda", "uganda", "tanzania",
                "angola", "mozambique", "zambia", "zimbabwe", "botswana", "namibia", "cameroon",
                "dr congo", "democratic republic of the congo", "congo", "cote d'ivoire", "ivory coast",
                "senegal", "sierra leone", "liberia", "benin", "togo", "burkina faso", "mali", "niger",
                "guinea", "guinea-bissau", "gabon", "equatorial guinea", "eritrea", "somalia", "south sudan",
                "lesotho", "eswatini", "swaziland", "mauritius", "seychelles", "gambia"
            ],
            "asia": [
                "asia",
                "china", "india", "japan", "south korea", "korea", "north korea",
                "singapore", "malaysia", "indonesia", "philippines", "vietnam", "thailand",
                "hong kong", "taiwan", "pakistan", "bangladesh", "sri lanka", "nepal",
                "cambodia", "laos", "myanmar", "burma", "mongolia", "brunei", "timor-leste", "east timor"
            ]
        }

        # Choose a single search_location
        region_key_lookup = (region or "").lower()
        country_terms = region_to_countries.get(region_key_lookup, [])
        preferred_country_for_region = {
            "mena": "united arab emirates",
            "north africa": "morocco",
            "sub-saharan africa": "south africa",
            "europe": "germany",
            "north america": "united states",
            "asia": "india"
        }
        if location:
            search_location = location
        elif country_terms:
            search_location = preferred_country_for_region.get(region_key_lookup, country_terms[0])
        else:
            search_location = region or ""

        # Detect country code from location
        location_lower = search_location.lower()
        country_code_map = {
            "united arab emirates": "ae", "uae": "ae",
            "saudi arabia": "sa", "ksa": "sa",
            "egypt": "eg",
            "morocco": "ma",
            "tunisia": "tn",
            "algeria": "dz",
            "lebanon": "lb",
            "jordan": "jo",
            "qatar": "qa",
            "kuwait": "kw",
            "bahrain": "bh",
            "oman": "om",
            "south africa": "za",
            "nigeria": "ng",
            "kenya": "ke",
            "ghana": "gh",
            "ethiopia": "et",
            "united states": "us", "usa": "us",
            "canada": "ca",
            "united kingdom": "gb", "uk": "gb",
            "france": "fr",
            "germany": "de",
            "spain": "es",
            "italy": "it",
            "netherlands": "nl",
            "india": "in",
            "china": "cn",
            "japan": "jp",
            "australia": "au",
        }
        
        detected_country = "us"  # Default
        for country_name, code in country_code_map.items():
            if country_name in location_lower:
                detected_country = code
                break

        # API call using JSearch API
        jobs = api_client.search_jobs(keywords, search_location, max_jobs, detected_country)
        
        # Convert JobData objects to dictionaries
        job_list = []
        # Simple regional priors (can be expanded)
        regional_priors = {
            "north africa": {"tech": ["python", "javascript", "react", "node", "devops"], "remote": 0.6},
            "sub-saharan africa": {"tech": ["python", "java", "cloud", "data"], "remote": 0.5},
            "mena": {"tech": ["javascript", "react", "node", "devops"], "remote": 0.5},
            "europe": {"tech": ["typescript", "react", "java", "cloud"], "remote": 0.7},
            "north america": {"tech": ["typescript", "react", "python", "ml", "cloud"], "remote": 0.8},
            "asia": {"tech": ["java", "android", "cloud", "data"], "remote": 0.6},
            "": {"tech": [], "remote": 0.6}
        }
        region_key = (region or location or "").lower()
        priors = None
        for key in regional_priors.keys():
            if key and key in region_key:
                priors = regional_priors[key]
                break
        if priors is None:
            priors = regional_priors[""]

        # Helper: does a location string belong to the chosen region?
        def location_in_region(loc: str) -> bool:
            if not region:
                return True
            lk = (loc or "").lower()
            rkey = (region or "").lower()
            country_list = region_to_countries.get(rkey, [])
            if not country_list:
                return rkey in lk
            return any(c in lk for c in country_list)

        def compute_market_alignment(title: str, description: str = "") -> int:
            """
            Calculate market alignment score based on job title and description
            Base score for any job + bonus for relevant tech keywords
            """
            text = f"{title or ''} {description or ''}".lower()
            
            # Base score for developer/engineer roles
            base_keywords = ["developer", "engineer", "programmer", "software", "coder", "architect"]
            base_score = 40 if any(kw in text for kw in base_keywords) else 20
            
            # Bonus score for specific tech stack matches
            tech_score = 0
            for kw in priors["tech"]:
                if kw in text:
                    tech_score += 15
            
            # Seniority bonus
            if any(level in text for level in ["senior", "lead", "principal", "staff"]):
                tech_score += 10
            elif any(level in text for level in ["junior", "entry", "graduate"]):
                tech_score += 5
            
            return min(100, base_score + tech_score)

        def is_remote(title: str, loc: str) -> bool:
            ll = (loc or "").lower()
            tt = (title or "").lower()
            return ("remote" in ll) or ("remote" in tt) or ("work from home" in tt)

        def region_match(loc: str) -> bool:
            if not region and not location:
                return False
            return location_in_region(loc)

        # Build list and normalize fields
        for job in jobs:
            remote_flag = is_remote(job.title, job.location)
            if remote_ok and not remote_flag:
                # If user prefers remote, down-rank non-remote by skipping into tail later
                pass
            # Pass both title and description for better alignment scoring
            job_description = getattr(job, "description", "") or ""
            al = compute_market_alignment(job.title, job_description)
            posted_date_value = getattr(job, "posted_date", None) or "Unknown"
            # Region match strictly by location string
            region_match_val = region_match(job.location)
            job_entry = {
                "title": job.title,
                "company": job.company,
                "location": job.location,
                "job_link": job.job_link,
                "posted_date": posted_date_value,
                # Added fields
                "region_match": region_match_val,
                "inferred_salary_range": None,
                "remote_flag": remote_flag,
                "market_alignment": al
            }
            job_list.append(job_entry)

        # If a region is selected, strictly filter to region-matching locations (allow remote if preferred)
        if (region or "").strip():
            job_list = [j for j in job_list if j["region_match"] or (remote_ok and j["remote_flag"])]

        # Sort by regional preference and alignment
        job_list.sort(key=lambda x: (
            0 if (remote_ok and x["remote_flag"]) else 1,
            0 if x["region_match"] else 1,
            -x["market_alignment"]
        ))
        
        return {
            "success": True,
            "jobs": job_list,
            "total_found": len(job_list),
            "keywords": keywords,
            "location": location,
            "region": region,
            "remote_ok": remote_ok,
            "currency": currency
        }
    except Exception as e:
        return {
            "success": False,
            "error": str(e),
            "message": "Failed to search for jobs"
        }

# @app.get("/job_matcher/test_linkedin")
# async def test_linkedin_api():
#     """Test the LinkedIn Job Search API"""
#     # Commented out as classes don't exist

@app.get("/job_matcher")
def job_matcher_info():
    """Get Job Matcher service information"""
    return {
        "service": "Job Matcher",
        "description": "AI-powered job matching with regional intelligence",
        "features": [
            "Smart skill matching",
            "Regional job market insights",
            "Salary benchmarking",
            "Skill gap analysis",
            "Personalized learning recommendations",
            "Real-time LinkedIn job data"
        ],
        "endpoints": [
            "/job_matcher/analyze_profile",
            "/job_matcher/find_jobs",
            "/job_matcher/regional_insights/{location}",
            "/job_matcher/skill_gaps",
            "/job_matcher/test_linkedin"
        ]
    }

# Text-based AI interviewer endpoints removed.
# The service now supports video-based interviews only (capture → transcription → LLM analysis).
# Use the `/ai_interviewer/video/*` endpoints for starting sessions, processing audio, analysis, and profile generation.

# Video Interview endpoints
@app.post("/ai_interviewer/video/warmup")
async def warmup_models():
    """
    Pre-load Whisper model and other AI models before starting interview
    Call this endpoint first to avoid delays during the interview
    """
    try:
        logger.info("Warming up video interview models...")
        start_time = time.time()
        
        video_interviewer = get_video_interviewer()
        
        # Pre-load Whisper model
        logger.info("Loading Whisper model...")
        whisper_start = time.time()
        video_interviewer._get_whisper_model()
        whisper_time = time.time() - whisper_start
        logger.info(f"Whisper model loaded in {whisper_time:.2f}s")
        
        total_time = time.time() - start_time
        
        return {
            "success": True,
            "message": "Models warmed up successfully",
            "load_times": {
                "whisper_model": f"{whisper_time:.2f}s",
                "total": f"{total_time:.2f}s"
            },
            "ready": True
        }
    except Exception as e:
        logger.error(f"Failed to warm up models: {e}")
        return {
            "success": False,
            "error": str(e),
            "message": "Model warmup failed, but interview can still proceed (models will load on first use)"
        }

@app.post("/ai_interviewer/video/start_session")
async def start_video_session(request: VideoSessionRequest):
    """
    Start a new video interview session
    Generates questions and returns session_id
    """
    try:
        logger.info(f"Starting video interview session with {request.num_questions} questions")
        video_interviewer = get_video_interviewer()
        
        # Generate interview questions using VideoInterviewer's AI
        questions = video_interviewer.ai.generate_questions(
            job_description=request.job_description,
            interview_type=request.interview_type,
            num_questions=request.num_questions
        )
        
        # Create session ID and initialize camera monitoring state
        import uuid
        session_id = str(uuid.uuid4())
        
        # Store session state for camera monitoring
        if not hasattr(app.state, 'video_sessions'):
            app.state.video_sessions = {}
        
        app.state.video_sessions[session_id] = {
            'flagged_events': [],
            'questions': questions,
            'started_at': time.time()
        }
        
        logger.info(f"Video session {session_id} created with {len(questions)} questions")
        
        return {
            "success": True,
            "session_id": session_id,
            "questions": questions,
            "total_questions": len(questions),
            "message": "Video interview session started successfully"
        }
    except Exception as e:
        logger.error(f"Failed to start video session: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to start video session: {str(e)}")

@app.post("/ai_interviewer/video/process_response")
async def process_video_response(request: VideoTranscriptionRequest):
    """
    Process audio response from video - convert speech to text
    Accepts base64 encoded audio (WebM format from browser MediaRecorder)
    """
    try:
        logger.info(f"Processing audio for session {request.session_id}, question {request.question_index}")
        logger.info(f"Audio data size: {len(request.audio_data)} characters (base64)")
        
        video_interviewer = get_video_interviewer()
        
        # Decode base64 audio
        try:
            audio_bytes = base64.b64decode(request.audio_data)
            logger.info(f"Decoded audio size: {len(audio_bytes)} bytes")
        except Exception as e:
            logger.error(f"Failed to decode base64 audio: {e}")
            raise HTTPException(status_code=400, detail=f"Invalid base64 audio data: {str(e)}")
        
        # Save to temporary file
        with tempfile.NamedTemporaryFile(delete=False, suffix=".webm") as temp_audio:
            temp_audio.write(audio_bytes)
            temp_audio_path = temp_audio.name
        
        logger.info(f"Saved audio to temporary file: {temp_audio_path}")
        
        try:
            # Transcribe audio using VideoInterviewer's speech_to_text
            logger.info("Starting transcription...")
            transcription = video_interviewer.speech_to_text(temp_audio_path)
            
            if not transcription or transcription.strip() == "":
                logger.warning("Transcription returned empty result")
                return {
                    "success": False,
                    "session_id": request.session_id,
                    "question_index": request.question_index,
                    "transcribed_text": "",
                    "message": "No speech detected in audio. Please try speaking louder or check your microphone.",
                    "error": "empty_transcription"
                }
            
            logger.info(f"Transcription successful: {transcription[:100]}...")
            
            return {
                "success": True,
                "session_id": request.session_id,
                "question_index": request.question_index,
                "transcribed_text": transcription,
                "message": "Audio transcribed successfully"
            }
        finally:
            # Cleanup temporary file
            if os.path.exists(temp_audio_path):
                os.remove(temp_audio_path)
                logger.info(f"Cleaned up temporary file: {temp_audio_path}")
                
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Failed to process audio: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Failed to process audio: {str(e)}")

@app.post("/ai_interviewer/video/analyze_and_next")
async def analyze_video_and_next(request: VideoAnalysisRequest):
    """
    Analyze the transcribed response and determine next action
    Returns analysis and whether to continue or end interview
    """
    try:
        logger.info(f"Analyzing response for session {request.session_id}, question {request.question_index}")
        video_interviewer = get_video_interviewer()
        
        # Get session state for camera flags
        session_state = getattr(app.state, 'video_sessions', {}).get(request.session_id, {})
        flagged_events = session_state.get('flagged_events', [])
        questions = session_state.get('questions', [])
        
        # Get the actual question text
        question_text = "Interview question"
        if questions and request.question_index < len(questions):
            question_text = questions[request.question_index].get('question', question_text)
            question_type = questions[request.question_index].get('type', 'general')
        else:
            question_type = 'general'
        
        # Analyze the response using VideoInterviewer's AI (proper LLM analysis, not fallback)
        analysis = video_interviewer.ai.analyze_response(
            question=question_text,
            response=request.transcription,
            question_type=question_type
        )
        
        # Check camera flags - warn if user was looking away
        camera_warnings = []
        if flagged_events:
            recent_flags = [f for f in flagged_events if f.get('question_index') == request.question_index]
            if recent_flags:
                camera_warnings = [f.get('type', 'unknown') for f in recent_flags]
                logger.warning(f"Camera flags detected for Q{request.question_index}: {camera_warnings}")
                # Optionally reduce score slightly for camera issues
                if 'look_away' in camera_warnings or 'no_face' in camera_warnings:
                    analysis['camera_flags'] = camera_warnings
                    analysis['camera_warning'] = "Note: Camera detected you looking away during this response."
        
        logger.info(f"Analysis complete. Score: {analysis.get('overall_score', 'N/A')}")
        
        return {
            "success": True,
            "session_id": request.session_id,
            "question_index": request.question_index,
            "analysis": analysis,
            "camera_warnings": camera_warnings,
            "continue_interview": True,  # Frontend decides based on question count
            "message": "Response analyzed successfully"
        }
    except Exception as e:
        logger.error(f"Failed to analyze response: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to analyze response: {str(e)}")

@app.post("/ai_interviewer/video/process_frame")
async def process_video_frame(request: VideoFrameRequest):
    """
    Process a video frame to detect camera issues (looking away, multiple faces, phone usage)
    This should be called periodically while the user is answering questions
    Uses MediaPipe Face Mesh for accurate gaze detection
    """
    try:
        logger.info(f"Processing frame for session {request.session_id}")
        
        # Decode base64 frame
        frame_bytes = base64.b64decode(request.frame_data)
        nparr = np.frombuffer(frame_bytes, np.uint8)
        frame = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        
        if frame is None:
            raise ValueError("Invalid frame data")
        
        # Get session state
        if not hasattr(app.state, 'video_sessions'):
            app.state.video_sessions = {}
        
        session_state = app.state.video_sessions.get(request.session_id)
        if not session_state:
            raise ValueError(f"Session {request.session_id} not found")
        
        # Initialize gaze tracking state if not exists
        if 'gaze_state' not in session_state:
            session_state['gaze_state'] = {
                'looking_away_start': None,
                'total_look_away_time': 0,
                'look_away_count': 0,
                'last_check_time': time.time()
            }
        
        warnings = []
        gaze_info = {}
        
        # Try MediaPipe for accurate gaze detection
        try:
            import mediapipe as mp
            
            # Initialize MediaPipe Face Mesh (lazy loading)
            if not hasattr(app.state, 'mp_face_mesh'):
                app.state.mp_face_mesh = mp.solutions.face_mesh.FaceMesh(
                    max_num_faces=2,
                    refine_landmarks=True,
                    min_detection_confidence=0.5,
                    min_tracking_confidence=0.5
                )
            
            face_mesh = app.state.mp_face_mesh
            
            # Convert BGR to RGB for MediaPipe
            rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            results = face_mesh.process(rgb_frame)
            
            num_faces = 0
            is_looking_away = False
            
            if results.multi_face_landmarks:
                num_faces = len(results.multi_face_landmarks)
                
                # Check if multiple people detected
                if num_faces > 1:
                    warnings.append("multiple_faces_detected")
                    session_state['flagged_events'].append({
                        'time': time.time(),
                        'type': 'multiple_faces',
                        'question_index': request.question_index,
                        'msg': f'{num_faces} faces detected - possible cheating',
                        'severity': 'high'
                    })
                
                # Analyze gaze direction for the primary face
                face_landmarks = results.multi_face_landmarks[0]
                
                # Get key landmarks for head pose estimation
                h, w = frame.shape[:2]
                
                # Nose tip (1), chin (152), left eye (33), right eye (263), 
                # left mouth corner (61), right mouth corner (291)
                nose_tip = face_landmarks.landmark[1]
                chin = face_landmarks.landmark[152]
                left_eye = face_landmarks.landmark[33]
                right_eye = face_landmarks.landmark[263]
                
                # Convert normalized coordinates to pixel coordinates
                nose_2d = (int(nose_tip.x * w), int(nose_tip.y * h))
                
                # Calculate head pose using eye and nose positions
                # Simple heuristic: check if face is centered and forward-facing
                face_center_x = nose_tip.x
                face_center_y = nose_tip.y
                
                # Calculate yaw (horizontal) and pitch (vertical) angles
                # Center of frame should be around 0.5
                yaw_offset = abs(face_center_x - 0.5)
                pitch_offset = abs(face_center_y - 0.5)
                
                # Thresholds for "looking away" (configurable)
                YAW_THRESHOLD = 0.15  # 15% from center horizontally
                PITCH_THRESHOLD = 0.18  # 18% from center vertically
                
                # Check if looking away based on head position
                if yaw_offset > YAW_THRESHOLD or pitch_offset > PITCH_THRESHOLD:
                    is_looking_away = True
                    warnings.append("looking_away")
                    
                    # Calculate approximate angles in degrees for logging
                    yaw_degrees = yaw_offset * 100  # rough approximation
                    pitch_degrees = pitch_offset * 100
                    
                    gaze_info = {
                        "yaw_offset": round(yaw_offset, 3),
                        "pitch_offset": round(pitch_offset, 3),
                        "yaw_degrees": round(yaw_degrees, 1),
                        "pitch_degrees": round(pitch_degrees, 1),
                        "looking_direction": "left" if face_center_x < 0.5 else "right"
                    }
                
                # Track continuous look-away time
                current_time = time.time()
                gaze_state = session_state['gaze_state']
                
                if is_looking_away:
                    if gaze_state['looking_away_start'] is None:
                        # Started looking away
                        gaze_state['looking_away_start'] = current_time
                    else:
                        # Calculate how long they've been looking away
                        look_away_duration = current_time - gaze_state['looking_away_start']
                        
                        # Threshold: 3 seconds continuous look-away = cheating flag
                        CHEATING_THRESHOLD = 3.0
                        
                        if look_away_duration >= CHEATING_THRESHOLD:
                            warnings.append("prolonged_look_away")
                            session_state['flagged_events'].append({
                                'time': current_time,
                                'type': 'look_away',
                                'question_index': request.question_index,
                                'duration': round(look_away_duration, 2),
                                'msg': f'Looking away for {look_away_duration:.1f}s - possible cheating',
                                'severity': 'high',
                                'gaze_info': gaze_info
                            })
                            gaze_state['look_away_count'] += 1
                            gaze_state['total_look_away_time'] += look_away_duration
                            # Reset the timer
                            gaze_state['looking_away_start'] = current_time
                else:
                    # Looking at camera - reset timer
                    if gaze_state['looking_away_start'] is not None:
                        look_away_duration = current_time - gaze_state['looking_away_start']
                        gaze_state['total_look_away_time'] += look_away_duration
                        gaze_state['looking_away_start'] = None
                
            else:
                # No face detected
                num_faces = 0
                warnings.append("no_face_detected")
                session_state['flagged_events'].append({
                    'time': time.time(),
                    'type': 'no_face',
                    'question_index': request.question_index,
                    'msg': 'No face visible in frame - left camera view',
                    'severity': 'medium'
                })
            
            return {
                "success": True,
                "session_id": request.session_id,
                "warnings": warnings,
                "num_faces": num_faces,
                "is_looking_away": is_looking_away,
                "gaze_info": gaze_info,
                "look_away_stats": {
                    "total_look_away_time": round(session_state['gaze_state']['total_look_away_time'], 2),
                    "look_away_count": session_state['gaze_state']['look_away_count']
                },
                "timestamp": time.time()
            }
            
        except ImportError:
            # Fallback to OpenCV if MediaPipe not available
            logger.warning("MediaPipe not available, using basic face detection")
            
            # Convert to grayscale for face detection
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            
            # Load OpenCV face cascade (built-in)
            face_cascade = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_frontalface_default.xml')
            faces = face_cascade.detectMultiScale(gray, 1.1, 4)
            
            # Check number of faces
            num_faces = len(faces)
            if num_faces == 0:
                warnings.append("no_face_detected")
                session_state['flagged_events'].append({
                    'time': time.time(),
                    'type': 'no_face',
                    'question_index': request.question_index,
                    'msg': 'No face visible in frame'
                })
            elif num_faces > 1:
                warnings.append("multiple_faces_detected")
                session_state['flagged_events'].append({
                    'time': time.time(),
                    'type': 'multiple_faces',
                    'question_index': request.question_index,
                    'msg': f'{num_faces} faces detected'
                })
            
            return {
                "success": True,
                "session_id": request.session_id,
                "warnings": warnings,
                "num_faces": num_faces,
                "timestamp": time.time(),
                "note": "Using basic face detection - install mediapipe for gaze tracking"
            }
        
    except Exception as e:
        logger.error(f"Failed to process frame: {e}")
        import traceback
        traceback.print_exc()
        # Don't fail the interview if frame processing fails
        return {
            "success": False,
            "error": str(e),
            "warnings": []
        }

@app.get("/ai_interviewer/video/cheating_stats/{session_id}")
async def get_cheating_stats(session_id: str):
    """
    Get comprehensive cheating detection statistics for a session
    Returns detailed information about look-away events, multiple faces, and no-face events
    """
    try:
        if not hasattr(app.state, 'video_sessions'):
            raise HTTPException(status_code=404, detail="No active sessions")
        
        session_state = app.state.video_sessions.get(session_id)
        if not session_state:
            raise HTTPException(status_code=404, detail=f"Session {session_id} not found")
        
        flagged_events = session_state.get('flagged_events', [])
        gaze_state = session_state.get('gaze_state', {})
        
        # Categorize events by type
        look_away_events = [e for e in flagged_events if e.get('type') == 'look_away']
        no_face_events = [e for e in flagged_events if e.get('type') == 'no_face']
        multiple_faces_events = [e for e in flagged_events if e.get('type') == 'multiple_faces']
        
        # Calculate total look-away duration
        total_look_away_duration = gaze_state.get('total_look_away_time', 0)
        look_away_count = gaze_state.get('look_away_count', 0)
        
        # Calculate severity score (0-100, higher = more suspicious)
        severity_score = 0
        
        # Each prolonged look-away adds 15 points
        severity_score += min(look_away_count * 15, 60)
        
        # Multiple faces detected adds 20 points per occurrence
        severity_score += min(len(multiple_faces_events) * 20, 40)
        
        # No face events add 5 points each (less severe, could be technical)
        severity_score += min(len(no_face_events) * 5, 20)
        
        severity_score = min(severity_score, 100)
        
        # Determine risk level
        if severity_score >= 70:
            risk_level = "HIGH - Strong evidence of cheating"
        elif severity_score >= 40:
            risk_level = "MEDIUM - Suspicious behavior detected"
        elif severity_score >= 20:
            risk_level = "LOW - Minor issues detected"
        else:
            risk_level = "MINIMAL - Clean interview"
        
        return {
            "success": True,
            "session_id": session_id,
            "severity_score": severity_score,
            "risk_level": risk_level,
            "summary": {
                "total_look_away_events": look_away_count,
                "total_look_away_duration": round(total_look_away_duration, 2),
                "multiple_faces_detected": len(multiple_faces_events),
                "no_face_events": len(no_face_events),
                "total_flagged_events": len(flagged_events)
            },
            "detailed_events": {
                "look_away_events": [
                    {
                        "time": e.get('time'),
                        "duration": e.get('duration'),
                        "question_index": e.get('question_index'),
                        "gaze_info": e.get('gaze_info', {}),
                        "severity": e.get('severity')
                    }
                    for e in look_away_events
                ],
                "multiple_faces_events": [
                    {
                        "time": e.get('time'),
                        "question_index": e.get('question_index'),
                        "message": e.get('msg'),
                        "severity": e.get('severity')
                    }
                    for e in multiple_faces_events
                ],
                "no_face_events": [
                    {
                        "time": e.get('time'),
                        "question_index": e.get('question_index'),
                        "message": e.get('msg')
                    }
                    for e in no_face_events
                ]
            },
            "recommendations": _get_cheating_recommendations(severity_score, {
                'look_away_count': look_away_count,
                'multiple_faces': len(multiple_faces_events),
                'no_face': len(no_face_events)
            })
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Failed to get cheating stats: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to get cheating stats: {str(e)}")

def _get_cheating_recommendations(severity_score: int, event_counts: dict) -> List[str]:
    """Generate recommendations based on cheating detection results"""
    recommendations = []
    
    if severity_score >= 70:
        recommendations.append("⚠️ HIGH RISK: This candidate should be flagged for review")
        recommendations.append("Consider requiring a supervised re-interview")
        recommendations.append("Review video recordings if available")
    
    if event_counts.get('look_away_count', 0) >= 3:
        recommendations.append(f"Candidate looked away {event_counts['look_away_count']} times for extended periods")
        recommendations.append("This may indicate reading from notes or external assistance")
    
    if event_counts.get('multiple_faces', 0) > 0:
        recommendations.append("⚠️ CRITICAL: Multiple people detected in frame")
        recommendations.append("This is a serious integrity violation")
    
    if event_counts.get('no_face', 0) >= 5:
        recommendations.append("Candidate left camera view multiple times")
        recommendations.append("Could indicate technical issues or intentional evasion")
    
    if severity_score < 20:
        recommendations.append("✅ Clean interview - no significant issues detected")
        recommendations.append("Candidate maintained good camera presence")
    
    return recommendations

@app.post("/ai_interviewer/video/text_to_speech")
async def text_to_speech_video(request: TextToSpeechRequest):
    """
    Convert text to speech audio for video interview
    Returns base64 encoded MP3 audio
    """
    try:
        logger.info(f"Converting text to speech: {request.text[:50]}...")
        video_interviewer = get_video_interviewer()
        
        # Generate speech audio using VideoInterviewer
        import tempfile
        with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as temp_audio:
            temp_audio_path = temp_audio.name
        
        # Use the async text_to_speech method
        await video_interviewer.text_to_speech(request.text, temp_audio_path)
        
        # Read the audio file
        with open(temp_audio_path, 'rb') as f:
            audio_bytes = f.read()
        
        # Cleanup
        os.remove(temp_audio_path)
        
        # Encode to base64
        audio_base64 = base64.b64encode(audio_bytes).decode('utf-8')
        
        logger.info(f"TTS conversion successful. Audio size: {len(audio_bytes)} bytes")
        
        return {
            "success": True,
            "audio_data": audio_base64,
            "audio_format": "mp3",
            "text_length": len(request.text),
            "message": "Text converted to speech successfully"
        }
    except Exception as e:
        logger.error(f"Failed to convert text to speech: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to convert text to speech: {str(e)}")

@app.post("/ai_interviewer/video/generate_profile")
async def generate_video_profile(request: dict):
    """
    Generate comprehensive interview profile for video interview
    Includes cheating detection statistics and camera behavior analysis
    """
    try:
        session_id = request.get('session_id')
        responses = request.get('responses', [])
        
        if not session_id:
            raise HTTPException(status_code=400, detail="session_id is required")
        
        if not responses:
            raise HTTPException(status_code=400, detail="responses list is required")
        
        # Get session state for camera flags
        session_state = None
        camera_flags = []
        cheating_stats = None
        
        if hasattr(app.state, 'video_sessions'):
            session_state = app.state.video_sessions.get(session_id)
            if session_state:
                camera_flags = session_state.get('flagged_events', [])
        
        # Generate AI profile analysis
        video_interviewer = get_video_interviewer()
        profile = video_interviewer.ai.generate_profile(responses, camera_flags)
        
        # Get comprehensive cheating statistics
        if session_state:
            flagged_events = camera_flags
            gaze_state = session_state.get('gaze_state', {})
            
            look_away_events = [e for e in flagged_events if e.get('type') == 'look_away']
            no_face_events = [e for e in flagged_events if e.get('type') == 'no_face']
            multiple_faces_events = [e for e in flagged_events if e.get('type') == 'multiple_faces']
            
            total_look_away_duration = gaze_state.get('total_look_away_time', 0)
            look_away_count = gaze_state.get('look_away_count', 0)
            
            # Calculate severity score
            severity_score = 0
            severity_score += min(look_away_count * 15, 60)
            severity_score += min(len(multiple_faces_events) * 20, 40)
            severity_score += min(len(no_face_events) * 5, 20)
            severity_score = min(severity_score, 100)
            
            if severity_score >= 70:
                risk_level = "HIGH"
            elif severity_score >= 40:
                risk_level = "MEDIUM"
            elif severity_score >= 20:
                risk_level = "LOW"
            else:
                risk_level = "MINIMAL"
            
            cheating_stats = {
                "severity_score": severity_score,
                "risk_level": risk_level,
                "total_look_away_events": look_away_count,
                "total_look_away_duration": round(total_look_away_duration, 2),
                "multiple_faces_detected": len(multiple_faces_events),
                "no_face_events": len(no_face_events),
                "total_flagged_events": len(flagged_events),
                "camera_behavior_score": max(0, 100 - severity_score)  # Inverse of severity
            }
        
        logger.info(f"Profile generated for session {session_id}")
        
        return {
            "success": True,
            "session_id": session_id,
            "profile": profile,
            "cheating_detection": cheating_stats,
            "camera_flags_count": len(camera_flags),
            "message": "Profile generated successfully with camera behavior analysis"
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Failed to generate video profile: {e}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Failed to generate profile: {str(e)}")

@app.get("/ai_interviewer/video")
def video_interviewer_info():
    """Get Video Interviewer service information"""
    return {
        "service": "Video Interviewer",
        "description": "AI-powered video interview with speech recognition, synthesis, and video monitoring",
        "features": [
            "Speech-to-text transcription (Whisper)",
            "Text-to-speech synthesis (Edge TTS)",
            "Real-time video processing",
            "Browser audio/video support (WebM format)",
            "Automatic format conversion",
            "Video frame analysis (optional)"
        ],
        "endpoints": [
            "/ai_interviewer/video/start_session",
            "/ai_interviewer/video/process_response",
            "/ai_interviewer/video/analyze_and_next",
            "/ai_interviewer/video/text_to_speech"
        ],
        "audio_formats": {
            "input": ["webm", "wav", "mp3"],
            "output": ["mp3"]
        },
        "video_formats": {
            "input": ["webm", "mp4"]
        }
    }

# Footprint Scanner endpoints
@app.post("/footprint_scanner/analyze_github")
async def analyze_github_profile(username: str = Query(...), target_role: str = Query(default="Software Developer"), region: str = Query(default="Global")):
    """Analyze GitHub profile and contributions with enhanced AI analysis"""
    try:
        logger.info(f"🔍 Analyzing GitHub profile: {username}, role: {target_role}, region: {region}")
        scanner = FootprintScanner()
        github_profile = scanner.analyze_github_profile(
            username=username,
            target_role=target_role,
            region=region
        )
        
        result = {
            "success": True,
            "github_profile": {
                "name": github_profile.name,
                "avatar_url": github_profile.avatar_url,
                "bio": github_profile.bio,
                "company": github_profile.company,
                "location": github_profile.location,
                "blog": github_profile.blog,
                "username": github_profile.username,
                "public_repos": github_profile.public_repos,
                "followers": github_profile.followers,
                "following": github_profile.following,
                "total_stars": github_profile.total_stars,
                "total_forks": github_profile.total_forks,
                "languages": github_profile.languages,
                "recent_activity": github_profile.recent_activity,
                "orgs": github_profile.orgs,
                "top_repos": github_profile.top_repos
            }
        }
        logger.info(f"✅ GitHub analysis successful for {username}")
        return result
    except Exception as e:
        logger.error(f"❌ Failed to analyze GitHub profile {username}: {e}")
        return {
            "success": False,
            "error": str(e),
            "message": "Failed to analyze GitHub profile"
        }

@app.post("/footprint_scanner/analyze_stackoverflow")
async def analyze_stackoverflow_profile(user_id: str = Query(...), target_role: str = Query(default="Developer"), region: str = Query(default="Global")):
    """Analyze StackOverflow profile and contributions (contribution-centric, no scores)."""
    try:
        logger.info(f"🔍 Analyzing StackOverflow profile: {user_id}, role: {target_role}, region: {region}")
        scanner = FootprintScanner()
        so_profile = scanner.analyze_stackoverflow_profile(
            user_id=user_id,
            target_role=target_role,
            region=region
        )
        result = {
            "success": True,
            "stackoverflow_profile": {
                "user_id": so_profile.user_id,
                "display_name": so_profile.display_name,
                "reputation": so_profile.reputation,
                "badge_counts": so_profile.badge_counts,
                "profile_image": so_profile.profile_image,
                "location": so_profile.location,
                "website_url": so_profile.website_url,
                "about_me": so_profile.about_me,
                "view_count": so_profile.view_count,
                "creation_date": so_profile.creation_date,
                "last_access_date": so_profile.last_access_date,
                "answers": so_profile.answers,
                "questions": so_profile.questions,
                "accepted_answer_rate": so_profile.accepted_answer_rate,
                "top_tags": so_profile.top_tags,
                "top_question_tags": so_profile.top_question_tags,
                "recent_questions": so_profile.recent_questions,
                "recent_answers": so_profile.recent_answers,
            }
        }
        logger.info(f"✅ StackOverflow analysis successful for {user_id}")
        return result
    except Exception as e:
        logger.error(f"❌ Failed to analyze StackOverflow profile {user_id}: {e}")
        return {
            "success": False,
            "error": str(e),
            "message": "Failed to analyze StackOverflow profile"
        }

@app.get("/footprint_scanner")
def footprint_scanner_info():
    """Get Footprint Scanner service information"""
    return {
        "service": "Footprint Scanner",
        "description": "Secure public profile analysis using official APIs only",
        "features": [
            "GitHub profile analysis (Official API)",
            "StackOverflow contribution analysis (Official API)",
            "Skills and reputation scoring",
            "No web scraping - 100% legal API usage"
        ],
        "endpoints": [
            "/footprint_scanner/analyze_github",
            "/footprint_scanner/analyze_stackoverflow"
        ],
        "note": "LinkedIn analysis removed - uses illegal scraping API"
    }

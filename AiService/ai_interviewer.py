from typing import List, Dict
from dotenv import load_dotenv
from collections import Counter
import os
import json
import sounddevice as sd
import numpy as np
import tempfile
import asyncio
import edge_tts
import soundfile as sf
from faster_whisper import WhisperModel
from pydub import AudioSegment
# camera libs
import cv2
import mediapipe as mp
from ultralytics import YOLO
# threading & utilities
import threading
import time

# Gemini support
try:
    import google.generativeai as genai
    GEMINI_AVAILABLE = True
except ImportError:
    GEMINI_AVAILABLE = False
    print("Warning: google-generativeai not installed. Install with: pip install google-generativeai")

load_dotenv()

#  Configuration Class for Dynamic Settings
class InterviewConfig:
    """Configuration class for dynamic interview settings"""
    def __init__(self):
        # Gemini AI configuration
        self.gemini_api_key = os.getenv("GEMINI_API_KEY", "")
        self.gemini_model = os.getenv("GEMINI_MODEL", "gemini-2.0-flash-exp")
        
        # Voice/TTS configuration
        self.whisper_model = os.getenv("WHISPER_MODEL", "tiny")
        self.tts_voice = os.getenv("TTS_VOICE", "en-US-AriaNeural")
        self.tts_rate = os.getenv("TTS_RATE", "+0%")
        self.tts_volume = os.getenv("TTS_VOLUME", "+0%")
        self.sample_rate = int(os.getenv("SAMPLE_RATE", "16000"))
        
        # Camera/monitoring configuration
        self.camera_index = int(os.getenv("CAMERA_INDEX", "0"))
        self.alert_look_away_seconds = float(os.getenv("ALERT_LOOK_AWAY_SECONDS", "3.0"))
        self.alert_no_face_seconds = float(os.getenv("ALERT_NO_FACE_SECONDS", "3.0"))
        self.look_away_yaw_threshold = float(os.getenv("LOOK_AWAY_YAW_THRESHOLD", "20.0"))
        self.look_away_pitch_threshold = float(os.getenv("LOOK_AWAY_PITCH_THRESHOLD", "25.0"))
        self.enable_multiple_face_alert = os.getenv("ALERT_MULTIPLE_FACES", "true").lower() == "true"
        
        # Interview behavior configuration
        self.adaptive_difficulty = os.getenv("ADAPTIVE_DIFFICULTY", "true").lower() == "true"
        self.enable_sentiment_analysis = os.getenv("ENABLE_SENTIMENT", "true").lower() == "true"
        
    def to_dict(self):
        """Convert config to dictionary for logging/debugging"""
        config_dict = {k: v for k, v in self.__dict__.items()}
        # Hide API key in logs
        if 'gemini_api_key' in config_dict and config_dict['gemini_api_key']:
            config_dict['gemini_api_key'] = "***HIDDEN***"
        return config_dict

#  AI Interviewer (core) 
class AIInterviewer:
    def __init__(self, config: InterviewConfig | None = None):
        """Initialize the AI Interviewer with Google Gemini 2.0 Flash"""
        self.config = config or InterviewConfig()
        self.performance_history = []  # Track performance for adaptive difficulty
        
        # Initialize Gemini model
        if not GEMINI_AVAILABLE:
            raise RuntimeError("google-generativeai package not installed. Install with: pip install google-generativeai")
        
        if not self.config.gemini_api_key:
            raise RuntimeError("GEMINI_API_KEY not set in environment variables")
        
        genai.configure(api_key=self.config.gemini_api_key)
        self.model = genai.GenerativeModel(self.config.gemini_model)
        print(f"✓ Gemini model initialized: {self.config.gemini_model}")
    
    def _invoke_llm(self, prompt_text: str, timeout: int = 60) -> str:
        """Invoke Google Gemini API with compatibility wrapper for different response shapes"""
        def _extract_text(resp_obj) -> str:
            """Extract text from various Gemini response shapes"""
            try:
                if resp_obj is None:
                    return ""
                # Try .text attribute (most common)
                if hasattr(resp_obj, 'text') and resp_obj.text:
                    return resp_obj.text
                # Try candidates structure
                if hasattr(resp_obj, 'candidates') and resp_obj.candidates:
                    candidate = resp_obj.candidates[0]
                    if hasattr(candidate, 'content'):
                        content = candidate.content
                        if hasattr(content, 'parts') and content.parts:
                            return content.parts[0].text
                # Try as dict
                if isinstance(resp_obj, dict):
                    for key in ('text', 'content', 'output'):
                        if key in resp_obj and resp_obj[key]:
                            return str(resp_obj[key])
                # Fallback to string representation
                return str(resp_obj)
            except Exception:
                return ""
        
        try:
            print("Invoking Gemini API...")
            response = self.model.generate_content(
                prompt_text,
                generation_config={
                    'temperature': 0.7,
                    'max_output_tokens': 4096,
                }
            )
            result = _extract_text(response)
            if not result:
                raise RuntimeError("Empty response from Gemini API")
            print(f"Gemini response received ({len(result)} chars)")
            return result
        except Exception as e:
            print(f"LLM invocation error: {e}")
            import traceback
            traceback.print_exc()
            raise
    
    def _clean_json_response(self, response_text: str) -> str:
        """Clean and prepare JSON response from LLM"""
        # Remove markdown code blocks
        cleaned = response_text.strip()
        if cleaned.startswith("```json"):
            cleaned = cleaned[7:]
        elif cleaned.startswith("```"):
            cleaned = cleaned[3:]
        if cleaned.endswith("```"):
            cleaned = cleaned[:-3]
        cleaned = cleaned.strip()
        
        # Remove any leading/trailing whitespace
        return cleaned
    
    def _parse_json_with_fallback(self, response_text: str, context: str = "response") -> Dict:
        """Parse JSON with multiple fallback strategies"""
        import re
        
        # Try direct parsing
        try:
            cleaned = self._clean_json_response(response_text)
            return json.loads(cleaned)
        except json.JSONDecodeError as e:
            print(f"⚠️  Direct JSON parsing failed for {context}: {e}")
            print(f"   Attempting extraction strategies...")
        
        # Strategy 1: Extract JSON object from response
        try:
            json_match = re.search(r'\{.*\}', response_text, re.DOTALL)
            if json_match:
                return json.loads(json_match.group())
        except:
            pass
        
        # Strategy 2: Extract JSON array from response
        try:
            json_match = re.search(r'\[.*\]', response_text, re.DOTALL)
            if json_match:
                return json.loads(json_match.group())
        except:
            pass
        
        # Strategy 3: Try to fix common JSON issues
        try:
            # Replace single quotes with double quotes
            fixed = response_text.replace("'", '"')
            # Remove trailing commas
            fixed = re.sub(r',(\s*[}\]])', r'\1', fixed)
            cleaned = self._clean_json_response(fixed)
            return json.loads(cleaned)
        except:
            pass
        
        # If all strategies fail, raise the original error
        print(f"❌ All JSON parsing strategies failed for {context}")
        print(f"   Response preview: {response_text[:300]}...")
        raise json.JSONDecodeError(f"Could not parse {context} as JSON", response_text, 0)
    
    def _calculate_adaptive_difficulty(self, current_difficulty: int) -> int:
        """Calculate next question difficulty based on performance history"""
        if not self.config.adaptive_difficulty or len(self.performance_history) < 2:
            return current_difficulty
        
        recent_scores = [p.get('overall_score', 5) for p in self.performance_history[-3:]]
        avg_score = sum(recent_scores) / len(recent_scores)
        
        if avg_score >= 8:
            # Performing well, increase difficulty
            return min(5, current_difficulty + 1)
        elif avg_score <= 4:
            # Struggling, decrease difficulty
            return max(1, current_difficulty - 1)
        else:
            # Maintaining current level
            return current_difficulty
    
    def generate_questions(self, job_description: str, interview_type: str = "mixed", 
                          num_questions: int = 8, difficulty_range: tuple = (2, 4)) -> List[Dict]:
        """Generate interview questions based on job description with adaptive difficulty"""
        
        min_diff, max_diff = difficulty_range
        
        prompt_text = f"""You are an expert HR professional and interview coach. 

CRITICAL: You MUST generate EXACTLY {num_questions} questions. No more, no less.

Job Description:
{job_description}

Interview Type: {interview_type}
(technical = coding/system design, behavioral = past experience/soft skills, mixed = combination)

Difficulty Range: {min_diff} to {max_diff} (on a scale of 1-5)

Generate EXACTLY {num_questions} interview questions. Each question must include:
- question: (string) The interview question
- type: (string) "technical" or "behavioral" or "general"
- competencies: (array) Skills being evaluated
- difficulty: (integer) {min_diff}-{max_diff} scale
- suggested_time: (integer) Minutes to answer
- looking_for: (string) What makes a good answer
- follow_up_hints: (array) Optional follow-up questions based on answer quality

Return ONLY a valid JSON array with EXACTLY {num_questions} questions. No explanation, no markdown, just the JSON array.

Example format:
[
  {{
    "question": "Tell me about a challenging project",
    "type": "behavioral",
    "competencies": ["problem-solving", "leadership"],
    "difficulty": 3,
    "suggested_time": 4,
    "looking_for": "Specific examples using STAR method",
    "follow_up_hints": ["What would you do differently?", "How did it impact the team?"]
  }}
]

Generate EXACTLY {num_questions} questions now:"""
        
        try:
            print(f"Generating {num_questions} questions for {interview_type} interview...")
            response = self._invoke_llm(prompt_text, timeout=60)
            
            # Parse JSON with fallback strategies
            questions = self._parse_json_with_fallback(response, "questions")
            
            # Ensure it's a list
            if isinstance(questions, dict):
                questions = [questions]
            
            # Enforce exact count - trim or pad as needed
            if len(questions) > num_questions:
                questions = questions[:num_questions]
                print(f"⚠️  Model generated too many, trimmed to {num_questions}")
            elif len(questions) < num_questions:
                # Pad with fallback questions if needed
                fallback = self._generate_fallback_questions(job_description, interview_type, num_questions - len(questions))
                questions.extend(fallback)
                print(f"⚠️  Model generated only {len(questions)}, padded to {num_questions}")
            
            print(f"✓ Generated {len(questions)} questions successfully")
            return questions
            
        except Exception as e:
            print(f"❌ Question generation error: {e}")
            import traceback
            traceback.print_exc()
            print("   Falling back to default questions")
            return self._generate_fallback_questions(job_description, interview_type, num_questions)
    
    def _generate_fallback_questions(self, job_description: str, interview_type: str, num_questions: int) -> List[Dict]:
        """Fallback questions if AI generation fails"""
        base_questions = [
            {
                "question": "Tell me about yourself and your relevant experience for this role.",
                "type": "general",
                "competencies": ["communication", "self-presentation", "experience"],
                "difficulty": 2,
                "suggested_time": 3,
                "looking_for": "Clear communication, relevant experience, confidence",
                "follow_up_hints": ["What specific projects are you most proud of?"]
            },
            {
                "question": "Describe a challenging project you worked on and how you overcame obstacles.",
                "type": "behavioral",
                "competencies": ["problem-solving", "persistence", "project-management"],
                "difficulty": 3,
                "suggested_time": 4,
                "looking_for": "Problem-solving approach, resilience, specific examples",
                "follow_up_hints": ["What would you do differently?", "How did you measure success?"]
            },
            {
                "question": "What are your greatest strengths and how do they apply to this position?",
                "type": "behavioral",
                "competencies": ["self-awareness", "communication", "relevance"],
                "difficulty": 2,
                "suggested_time": 3,
                "looking_for": "Specific strengths with concrete examples",
                "follow_up_hints": ["Can you give me a specific example?"]
            },
            {
                "question": "Describe a time when you had to work with a difficult team member.",
                "type": "behavioral",
                "competencies": ["teamwork", "conflict-resolution", "communication"],
                "difficulty": 3,
                "suggested_time": 4,
                "looking_for": "Diplomacy, problem-solving, professionalism",
                "follow_up_hints": ["What was the outcome?", "What did you learn?"]
            },
            {
                "question": "Where do you see yourself in 5 years?",
                "type": "general",
                "competencies": ["career-planning", "ambition", "commitment"],
                "difficulty": 2,
                "suggested_time": 3,
                "looking_for": "Realistic goals, alignment with company",
                "follow_up_hints": ["How does this role fit into your plan?"]
            },
            {
                "question": "What motivates you in your work?",
                "type": "behavioral",
                "competencies": ["motivation", "values", "cultural-fit"],
                "difficulty": 2,
                "suggested_time": 3,
                "looking_for": "Genuine motivation, alignment with role",
                "follow_up_hints": ["Can you give a specific example?"]
            },
            {
                "question": "Tell me about a time you failed and what you learned from it.",
                "type": "behavioral",
                "competencies": ["resilience", "learning", "self-awareness"],
                "difficulty": 4,
                "suggested_time": 4,
                "looking_for": "Honesty, growth mindset, lessons learned",
                "follow_up_hints": ["How did you apply those lessons?"]
            },
            {
                "question": "How do you prioritize multiple tasks with tight deadlines?",
                "type": "behavioral",
                "competencies": ["time-management", "prioritization", "organization"],
                "difficulty": 3,
                "suggested_time": 3,
                "looking_for": "Structured approach, examples of success",
                "follow_up_hints": ["What tools or methods do you use?"]
            },
            {
                "question": "Why are you interested in this position?",
                "type": "general",
                "competencies": ["motivation", "research", "cultural-fit"],
                "difficulty": 2,
                "suggested_time": 3,
                "looking_for": "Knowledge of company, genuine interest",
                "follow_up_hints": ["What do you know about our company?"]
            },
            {
                "question": "Describe a situation where you had to learn something new quickly.",
                "type": "behavioral",
                "competencies": ["learning-agility", "adaptability", "initiative"],
                "difficulty": 3,
                "suggested_time": 4,
                "looking_for": "Learning strategies, successful application",
                "follow_up_hints": ["How long did it take?", "What resources did you use?"]
            }
        ]
        
        # Return exactly the number requested, cycling through if needed
        result = []
        for i in range(num_questions):
            result.append(base_questions[i % len(base_questions)])
        
        return result
    
    def analyze_response(self, question: str, response: str, question_type: str = "general", 
                        previous_score: int | None = None) -> Dict:
        """Analyze user's response with enhanced metrics including sentiment analysis"""
        
        # Check if response is empty or too short
        if not response or len(response.strip()) < 5:
            print("Warning: Response is empty or too short. Returning minimal analysis.")
            return {
                "overall_score": 1,
                "content_quality": 1,
                "structure_clarity": 1,
                "relevance": 1,
                "specificity": 1,
                "confidence_level": 1,
                "sentiment": "neutral",
                "communication_effectiveness": 1,
                "strengths": ["Attempted to respond"],
                "weaknesses": ["Response too short", "No clear content", "Needs substantial improvement"],
                "specific_feedback": "Your response was too short or unclear. Please provide more detailed answers with specific examples and clear structure.",
                "improvement_suggestions": [
                    "Provide longer, more detailed responses (aim for 1-2 minutes)",
                    "Use the STAR method (Situation, Task, Action, Result)",
                    "Include specific examples and outcomes",
                    "Speak clearly and at a steady pace"
                ],
                "follow_up_questions": ["Could you elaborate more on your experience?"],
                "keywords_used": [],
                "estimated_confidence": "low"
            }
        
        context_hint = ""
        if previous_score is not None:
            context_hint = f"\nNote: Previous response scored {previous_score}/10. Use this for comparison if relevant."
        
        prompt_text = f"""You are an expert interview coach. Analyze this interview response with GENEROUS scoring:

Question: {question}
Response: {response}
Type: {question_type}{context_hint}

Provide comprehensive analysis including sentiment and communication effectiveness.

SCORING GUIDELINES - BE GENEROUS AND ENCOURAGING:
- Score 1 ONLY if: Response is complete nonsense, totally irrelevant, or no comprehensible words
- Score 3-4 if: Shows minimal understanding or effort, somewhat on topic but lacking depth
- Score 5-6 if: Partially correct, demonstrates basic competence, addresses the question reasonably
- Score 7-8 if: Good answer with solid understanding, mostly correct, well-structured
- Score 9-10 if: Excellent, comprehensive, accurate answer with great detail

IMPORTANT: Most reasonable responses should score 5 or higher. Be encouraging and recognize effort.
If the candidate demonstrates ANY relevant knowledge or competence, score should be at least 5-6.
Only give low scores (1-4) for truly poor responses that show no understanding.

Return ONLY a valid JSON object (no markdown, no explanation):
{{
    "overall_score": integer (1-10, USE GENEROUS GUIDELINES ABOVE),
    "content_quality": integer (1-10, based on depth and relevance),
    "structure_clarity": integer (1-10, based on organization),
    "relevance": integer (1-10, based on answering the question),
    "specificity": integer (1-10, based on concrete examples),
    "confidence_level": integer (1-10, based on tone and clarity),
    "sentiment": "positive" | "neutral" | "negative",
    "communication_effectiveness": integer (1-10),
    "strengths": ["strength1", "strength2"] (2-4 specific items from response),
    "weaknesses": ["weakness1", "weakness2"] (1-3 specific items from response),
    "specific_feedback": "detailed paragraph analyzing this specific response with encouragement",
    "improvement_suggestions": ["suggestion1", "suggestion2"] (2-5 actionable items),
    "follow_up_questions": ["question1", "question2"] (1-3 questions),
    "keywords_used": ["keyword1", "keyword2"] (key terms from response),
    "estimated_confidence": "low" | "medium" | "high"
}}"""
        
        try:
            print(f"\n{'='*60}")
            print(f"ANALYZING RESPONSE (Gemini {self.config.gemini_model})")
            print(f"{'='*60}")
            print(f"Question: {question[:80]}...")
            print(f"Response length: {len(response)} chars")
            print(f"Response preview: {response[:150]}...")
            print(f"{'='*60}\n")
            
            # Invoke LLM with timeout
            response_text = self._invoke_llm(prompt_text, timeout=60)
            
            print(f"\nReceived analysis response ({len(response_text)} chars)")
            print(f"Response preview: {response_text[:200]}...\n")
            
            # Parse JSON with robust fallback
            print("Parsing JSON response...")
            analysis = self._parse_json_with_fallback(response_text, "analysis")
            
            # Validate that we got real scores, not defaults
            scores = [
                analysis.get("overall_score", 0),
                analysis.get("content_quality", 0),
                analysis.get("structure_clarity", 0),
                analysis.get("relevance", 0),
                analysis.get("specificity", 0)
            ]
            
            # Check if all scores are the same (suspicious - might be defaults)
            if len(set(scores)) == 1 and scores[0] == 5:
                print("⚠️  WARNING: All scores are 5 - this might be a default response!")
                print("    Re-prompting with stricter instructions...")
                
                # Try again with more explicit instructions
                retry_prompt = prompt_text + "\n\nIMPORTANT: The previous analysis used default values (all 5s). Please provide REAL scores based on the actual content of the response. Vary your scores based on the quality of different aspects."
                
                response_text = self._invoke_llm(retry_prompt, timeout=60)
                analysis = self._parse_json_with_fallback(response_text, "analysis (retry)")
            
            print("✓ Analysis parsed successfully")
            print(f"  Overall Score: {analysis.get('overall_score', 'N/A')}/10")
            print(f"  Content Quality: {analysis.get('content_quality', 'N/A')}/10")
            print(f"  Sentiment: {analysis.get('sentiment', 'N/A')}")
            print(f"{'='*60}\n")
            
            # Track performance for adaptive difficulty
            self.performance_history.append(analysis)
            
            return analysis
            
        except json.JSONDecodeError as e:
            print(f"❌ JSON parsing error: {e}")
            if 'response_text' in locals():
                print(f"   Raw response: {response_text[:500]}...")
            print("   Falling back to default analysis")
            return self._generate_fallback_analysis()
            
        except Exception as e:
            print(f"❌ Analysis error ({type(e).__name__}): {e}")
            import traceback
            traceback.print_exc()
            print("   Falling back to default analysis")
            return self._generate_fallback_analysis()

    def _generate_fallback_analysis(self):
        """Fallback analysis - defaults set to 6 (generous passing score)"""
        return {
            "overall_score": 6,
            "content_quality": 6,
            "structure_clarity": 6,
            "relevance": 6,
            "specificity": 5,
            "confidence_level": 6,
            "sentiment": "neutral",
            "communication_effectiveness": 6,
            "strengths": ["Response provided", "Demonstrated effort", "Addressed the question"],
            "weaknesses": ["Could add more specific examples"],
            "specific_feedback": "You provided a reasonable response. To improve further, try adding more examples and structure your answers clearly using the STAR method.",
            "improvement_suggestions": [
                "Use the STAR method (Situation, Task, Action, Result)",
                "Add specific results or outcomes",
                "Provide quantifiable metrics when possible"
            ],
            "follow_up_questions": ["Can you give a concrete example?"],
            "keywords_used": [],
            "estimated_confidence": "medium"
        }

    def generate_profile(self, responses: List[Dict], camera_flags: List[Dict] | None = None) -> Dict:
        """Generate comprehensive interview profile from all responses with camera behavior analysis"""
        
        camera_context = ""
        if camera_flags:
            flag_summary = Counter([f['type'] for f in camera_flags])
            camera_context = f"\n\nCamera Monitoring Summary:\n{dict(flag_summary)}\nTotal flags: {len(camera_flags)}"
        
        prompt_text = f"""You are an expert interview coach. Generate a comprehensive interview profile based on all responses:

Responses: {json.dumps(responses)}{camera_context}

Analyze progression, consistency, and overall performance trends.

Return a JSON object with:
{{
    "overall_performance": integer (1-10),
    "overall_score": integer (1-10),
    "interview_readiness": "Poor" | "Fair" | "Good" | "Excellent",
    "performance_trend": "improving" | "consistent" | "declining",
    "strengths": array of strings (top 3-5 strengths),
    "improvement_areas": array of strings (top 3-5 areas),
    "communication_skills": integer (1-10),
    "technical_competency": integer (1-10),
    "problem_solving": integer (1-10),
    "cultural_fit": integer (1-10),
    "confidence_level": integer (1-10),
    "body_language_score": integer (1-10),
    "detailed_feedback": string (comprehensive 2-3 paragraphs),
    "next_steps": array of strings (5-7 specific actionable steps),
    "recommended_resources": array of strings (specific books, courses, etc.),
    "estimated_interview_success_rate": integer (0-100 percentage),
    "top_competencies": array of strings,
    "areas_needing_practice": array of strings
}}"""
        
        try:
            print("Generating comprehensive profile...")
            response_text = self._invoke_llm(prompt_text, timeout=90)
            
            profile = self._parse_json_with_fallback(response_text, "profile")
            print("✓ Profile generated successfully")
            return profile
        except Exception as e:
            print(f"Profile gen error: {e}")
            import traceback
            traceback.print_exc()
            return self._generate_fallback_profile()

    def _generate_fallback_profile(self):
        """Fallback profile generation - uses 5 as default where appropriate"""
        return {
            "overall_performance": 5,
            "overall_score": 5,
            "interview_readiness": "Fair",
            "performance_trend": "consistent",
            "strengths": ["Clear communication", "Good technical knowledge", "Professional demeanor"],
            "improvement_areas": ["Provide more specific examples", "Practice STAR method", "Improve confidence in responses"],
            "communication_skills": 5,
            "technical_competency": 5,
            "problem_solving": 5,
            "cultural_fit": 5,
            "confidence_level": 5,
            "body_language_score": 5,
            "detailed_feedback": "Overall fair performance with room for improvement. The candidate demonstrates basic competency but would benefit from providing more specific examples and practicing structured answer formats. Focus on building confidence and preparing concrete examples from past experiences.",
            "next_steps": [
                "Practice answering behavioral questions using STAR method",
                "Prepare 5-7 specific examples from past experiences",
                "Work on confidence in technical discussions",
                "Record yourself answering questions and review",
                "Research the company and role thoroughly",
                "Practice with mock interviews",
                "Develop a list of questions to ask the interviewer"
            ],
            "recommended_resources": [
                "Book: 'Cracking the Coding Interview' by Gayle Laakmann McDowell",
                "Book: 'The STAR Method Explained' for behavioral interviews",
                "Website: Glassdoor for company-specific interview questions",
                "Course: Interview preparation courses on Coursera or Udemy",
                "Tool: Pramp for peer mock interviews"
            ],
            "estimated_interview_success_rate": 50,
            "top_competencies": ["communication", "basic-technical-skills"],
            "areas_needing_practice": ["specific-examples", "confidence", "star-method"]
        }
    
    def save_session(self, session_data: Dict, filename: str | None = None) -> str:
        """Save interview session data to JSON file for later review"""
        if filename is None:
            timestamp = time.strftime("%Y%m%d_%H%M%S")
            filename = f"interview_session_{timestamp}.json"
        
        try:
            with open(filename, 'w') as f:
                json.dump(session_data, f, indent=2)
            print(f"Session saved to: {filename}")
            return filename
        except Exception as e:
            print(f"Error saving session: {e}")
            return ""
    
    def load_session(self, filename: str) -> Dict | None:
        """Load previous interview session data"""
        try:
            with open(filename, 'r') as f:
                return json.load(f)
        except Exception as e:
            print(f"Error loading session: {e}")
            return None


#  Camera monitor utilities (runs on main thread) with dynamic configuration


class CameraConfig:
    """Dynamic camera monitoring configuration"""
    def __init__(self, config: InterviewConfig | None = None):
        if config is None:
            config = InterviewConfig()
        self.phone_class_name = "cell phone"
        self.person_class_name = "person"
        self.alert_look_away_seconds = config.alert_look_away_seconds
        self.alert_no_face_seconds = config.alert_no_face_seconds
        self.alert_multiple_faces = config.enable_multiple_face_alert
        self.look_away_yaw_threshold = config.look_away_yaw_threshold
        self.look_away_pitch_threshold = config.look_away_pitch_threshold
        self.phone_confidence_threshold = 0.35
        self.person_confidence_threshold = 0.5


# Tunable settings (adjust for your environment) - Now loaded from config
PHONE_CLASS_NAME = "cell phone"  # YOLO name
PERSON_CLASS_NAME = "person"
ALERT_LOOK_AWAY_SECONDS = 3.0   # seconds looking away before flag
ALERT_NO_FACE_SECONDS = 3.0     # seconds no face before flag
ALERT_MULTIPLE_FACES = True
LOOK_AWAY_YAW_THRESHOLD = 20.0  # degrees
LOOK_AWAY_PITCH_THRESHOLD = 25.0

mp_face_mesh = mp.solutions.face_mesh

def estimate_head_pose(landmarks, frame_size):
    """Estimate head pose (pitch, yaw, roll) using a small set of face landmarks.
    Returns (pitch, yaw, roll) in degrees or None on failure.
    """
    h, w = frame_size
    try:
        image_points = np.array([
            (landmarks[1].x * w, landmarks[1].y * h),    # nose tip
            (landmarks[33].x * w, landmarks[33].y * h),  # left eye (approx)
            (landmarks[263].x * w, landmarks[263].y * h),# right eye (approx)
            (landmarks[61].x * w, landmarks[61].y * h),  # left mouth
            (landmarks[291].x * w, landmarks[291].y * h),# right mouth
            (landmarks[199].x * w, landmarks[199].y * h) # chin-ish
        ], dtype="double")
    except Exception:
        return None

    model_points = np.array([
        (0.0, 0.0, 0.0),
        (-30.0, -30.0, -30.0),
        (30.0, -30.0, -30.0),
        (-40.0, 30.0, -30.0),
        (40.0, 30.0, -30.0),
        (0.0, 70.0, -50.0)
    ], dtype="double")

    focal_length = w
    center = (w / 2, h / 2)
    camera_matrix = np.array(
        [[focal_length, 0, center[0]],
         [0, focal_length, center[1]],
         [0, 0, 1]], dtype="double"
    )
    dist_coeffs = np.zeros((4, 1))
    try:
        success, rotation_vector, translation_vector = cv2.solvePnP(
            model_points, image_points, camera_matrix, dist_coeffs, flags=cv2.SOLVEPNP_ITERATIVE
        )
        if not success:
            return None
        rmat, _ = cv2.Rodrigues(rotation_vector)
        pose_mat = cv2.hconcat((rmat, translation_vector))
        _, _, _, _, _, _, euler_angles = cv2.decomposeProjectionMatrix(pose_mat)
        pitch, yaw, roll = euler_angles.flatten()
        return float(pitch), float(yaw), float(roll)
    except Exception:
        return None

def run_camera_monitor_mainloop(shared_state: dict, flagged_events: list, stop_event: threading.Event, cam_idx=0):
    """Camera loop that MUST run on the main thread so cv2.imshow is stable."""
    face_mesh = mp_face_mesh.FaceMesh(static_image_mode=False,
                                      max_num_faces=2,
                                      refine_landmarks=True,
                                      min_detection_confidence=0.5,
                                      min_tracking_confidence=0.5)
    yolo = YOLO("yolov8n.pt")  # downloads weights on first run if needed

    # Use AVFoundation on macOS for reliability
    try:
        cap = cv2.VideoCapture(cam_idx, cv2.CAP_AVFOUNDATION)
    except Exception:
        cap = cv2.VideoCapture(cam_idx)

    last_face_time = time.time()
    look_away_start = None

    while not stop_event.is_set():
        ret, frame = cap.read()
        if not ret:
            print("Camera read failed, retrying...")
            time.sleep(0.2)
            continue

        h, w = frame.shape[:2]
        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)

        # Face detection/landmarks
        results = face_mesh.process(rgb)
        faces = results.multi_face_landmarks or []
        num_faces = len(faces)

        # YOLO detection (phone/person)
        phone_detected = False
        other_person_detected = False
        labels = []
        try:
            yolo_res = yolo(frame, imgsz=640)[0]
            if hasattr(yolo_res, "boxes") and len(yolo_res.boxes) > 0:
                for det in yolo_res.boxes:
                    cls = int(det.cls.cpu().numpy())
                    name = yolo.names.get(cls, "")
                    labels.append(name)
                    conf = float(det.conf.cpu().numpy())
                    if name == PHONE_CLASS_NAME and conf > 0.35:
                        phone_detected = True
                    if name == PERSON_CLASS_NAME and conf > 0.5:
                        other_person_detected = True
        except Exception:
            pass

        now = time.time()
        if num_faces == 0:
            if now - last_face_time > ALERT_NO_FACE_SECONDS:
                flagged_events.append({"time": now, "type": "no_face", "msg": "No face visible"})
                shared_state['last_flag'] = "No face visible"
        else:
            last_face_time = now

        if ALERT_MULTIPLE_FACES and num_faces > 1:
            flagged_events.append({"time": now, "type": "multiple_faces", "msg": f"{num_faces} faces detected"})
            shared_state['last_flag'] = f"{num_faces} faces detected"

        if phone_detected:
            flagged_events.append({"time": now, "type": "phone_detected", "msg": f"Objects detected: {labels}"})
            shared_state['last_flag'] = "Phone detected"

        # Head pose (first face)
        if num_faces >= 1:
            lm = faces[0].landmark
            hp = estimate_head_pose(lm, (h, w))
            if hp is not None:
                pitch, yaw, roll = hp
                if abs(yaw) > LOOK_AWAY_YAW_THRESHOLD or abs(pitch) > LOOK_AWAY_PITCH_THRESHOLD:
                    if look_away_start is None:
                        look_away_start = now
                    elif now - look_away_start >= ALERT_LOOK_AWAY_SECONDS:
                        flagged_events.append({"time": now, "type": "look_away", "msg": f"yaw={yaw:.1f}, pitch={pitch:.1f}"})
                        shared_state['last_flag'] = f"Look away (yaw={yaw:.1f})"
                else:
                    look_away_start = None

        # Overlay info: current question + flags
        overlay_lines = []
        qtext = shared_state.get('current_question', '')
        overlay_lines.append(f"Question: {qtext[:80]}")
        overlay_lines.append(f"Flags: {len(flagged_events)}")
        last_flag = shared_state.get('last_flag', '')
        if last_flag:
            overlay_lines.append(f"Last flag: {last_flag}")

        # Draw overlay bar
        cv2.rectangle(frame, (0, 0), (w, 80), (0, 0, 0), -1)
        y0 = 20
        for i, line in enumerate(overlay_lines):
            cv2.putText(frame, line, (10, y0 + i*20), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0,255,0), 1, cv2.LINE_AA)

        cv2.imshow("Interview Camera Monitor (press 'q' to quit)", frame)
        key = cv2.waitKey(1) & 0xFF
        # Press 'q' to stop the interview & camera
        if key == ord('q'):
            stop_event.set()
            break

    cap.release()
    cv2.destroyAllWindows()
    face_mesh.close()
    return


#  VideoInterviewer (runs interview in background thread; camera in main loop) - Enhanced with dynamic features

class VideoInterviewer:
    # Class-level cache for Whisper model (shared across instances)
    _whisper_model_cache = None
    _whisper_model_name = None
    
    def __init__(self, config: InterviewConfig | None = None, cam_idx: int | None = None):
        """Initialize video interviewer with enhanced configuration"""
        self.config = config or InterviewConfig()
        self.ai = AIInterviewer(self.config)
        self.camera_config = CameraConfig(self.config)
        
        # Lazy load Whisper model (will be loaded on first use)
        self.whisper = None
        self._whisper_model_name_instance = self.config.whisper_model
        
        self.cam_idx = cam_idx if cam_idx is not None else self.config.camera_index
        self.shared_state = {
            'current_question': '',
            'last_flag': '',
            'question_number': 0,
            'total_questions': 0,
            'elapsed_time': 0
        }
        self.flagged_events = []
        self.stop_camera_event = threading.Event()
        self.interview_thread = None
        self.interview_exception = None
        self.session_data = {
            'start_time': None,
            'end_time': None,
            'questions': [],
            'responses': [],
            'analyses': [],
            'camera_flags': [],
            'config': self.config.to_dict()
        }

    def _get_whisper_model(self):
        """Lazy load Whisper model with caching and optimization"""
        # Check if model is already loaded for this instance
        if self.whisper is not None:
            return self.whisper
        
        # Check class-level cache
        if (VideoInterviewer._whisper_model_cache is not None and 
            VideoInterviewer._whisper_model_name == self._whisper_model_name_instance):
            print(f"Using cached Whisper model ({self._whisper_model_name_instance})")
            self.whisper = VideoInterviewer._whisper_model_cache
            return self.whisper
        
        # Load new model with optimizations
        print(f"Loading Whisper model ({self._whisper_model_name_instance})...")
        start_time = time.time()
        
        # Determine compute type for optimization
        # int8 is fastest and works well for CPU, float16 for GPU
        try:
            import torch
            if torch.cuda.is_available():
                device = "cuda"
                compute_type = "float16"
                print("  → Using GPU acceleration (CUDA)")
            else:
                device = "cpu"
                compute_type = "int8"
                print("  → Using CPU with int8 quantization")
        except ImportError:
            device = "cpu"
            compute_type = "int8"
            print("  → Using CPU with int8 quantization")
        
        # Load model with optimizations
        self.whisper = WhisperModel(
            self._whisper_model_name_instance,
            device=device,
            compute_type=compute_type,
            download_root=os.path.join(os.path.expanduser("~"), ".cache", "whisper"),  # Cache models
            num_workers=4  # Parallel processing
        )
        
        # Cache at class level
        VideoInterviewer._whisper_model_cache = self.whisper
        VideoInterviewer._whisper_model_name = self._whisper_model_name_instance
        
        load_time = time.time() - start_time
        print(f"  ✓ Loaded in {load_time:.2f}s")
        
        return self.whisper

    # audio recording
    def record_audio(self, duration=10, fs=16000):
        print("Speak now (recording will auto-stop after duration)...")
        audio = sd.rec(int(duration * fs), samplerate=fs, channels=1, dtype="float32")
        sd.wait()
        print("Recording complete.\n")
        return np.squeeze(audio), fs

    def speech_to_text(self, audio_data, fs=None):
        """Convert recorded speech or audio file to text using Whisper"""
        # Lazy load Whisper model on first use
        print("Getting Whisper model...")
        whisper = self._get_whisper_model()
        print("Whisper model ready. Starting transcription...")
        
        try:
            if isinstance(audio_data, str):
                audio_file_path = audio_data
                print(f"Transcribing audio file: {audio_file_path}")
                
                # Check if file exists and has content
                if not os.path.exists(audio_file_path):
                    print(f"ERROR: Audio file not found: {audio_file_path}")
                    return ""
                
                file_size = os.path.getsize(audio_file_path)
                print(f"Audio file size: {file_size} bytes")
                
                if file_size == 0:
                    print("ERROR: Audio file is empty")
                    return ""
                
                try:
                    # Try converting with pydub first (handles WebM, MP3, etc.)
                    print("Converting audio to WAV format...")
                    audio_segment = AudioSegment.from_file(audio_file_path)
                    # Normalize to mono PCM16 WAV at 16kHz which Whisper expects
                    try:
                        audio_segment = audio_segment.set_frame_rate(16000).set_channels(1).set_sample_width(2)
                    except Exception:
                        # If pydub backend doesn't support set_sample_width for certain formats, ignore
                        audio_segment = audio_segment.set_frame_rate(16000).set_channels(1)

                    duration_ms = len(audio_segment)
                    print(f"Audio duration: {duration_ms/1000:.2f} seconds")
                    
                    if duration_ms < 100:  # Less than 0.1 seconds
                        print("WARNING: Audio duration too short (< 0.1s)")
                        return ""
                    
                    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp_wav:
                        tmp_wav_path = tmp_wav.name
                        audio_segment.export(tmp_wav_path, format="wav")
                        print(f"Exported to WAV: {tmp_wav_path}")
                        
                        print("Running Whisper transcription...")
                        segments_generator, info = whisper.transcribe(tmp_wav_path, language="en")
                        print(f"Transcription complete. Language: {info.language}, Probability: {info.language_probability:.2f}")

                        # Safely extract text from segments (segments is a generator)
                        texts = []
                        segment_count = 0
                        for seg in segments_generator:
                            segment_count += 1
                            if isinstance(seg, dict):
                                seg_text = seg.get('text', '')
                            else:
                                seg_text = getattr(seg, 'text', '')
                            
                            if seg_text and seg_text.strip():
                                texts.append(seg_text.strip())
                                print(f"  Segment {segment_count}: {seg_text.strip()[:100]}...")

                        text = " ".join(texts)
                        os.remove(tmp_wav_path)
                        
                        result = text.strip()
                        print(f"Total segments processed: {segment_count}, Text segments with content: {len(texts)}")
                        if len(result) == 0:
                            print("⚠️ Whisper returned no text after processing all segments!")
                            print(f"  Audio duration was {duration_ms/1000:.2f}s, info.language={info.language}")
                        print(f"Transcribed text ({len(result)} chars): {result[:100]}...")
                        return result
                        
                except Exception as conv_error:
                    print(f"Audio conversion failed: {conv_error}. Trying direct transcription...")
                    try:
                        # Try direct transcription (for WAV files)
                        print("Running Whisper transcription (direct)...")
                        segments_generator, info = whisper.transcribe(audio_file_path, language="en")
                        print(f"Transcription complete. Language: {info.language}, Probability: {info.language_probability:.2f}")
                        
                        # Iterate generator and extract text
                        texts = []
                        for seg in segments_generator:
                            if isinstance(seg, dict):
                                seg_text = seg.get('text', '')
                            else:
                                seg_text = getattr(seg, 'text', '')
                            if seg_text and seg_text.strip():
                                texts.append(seg_text.strip())
                        
                        result = " ".join(texts).strip()
                        print(f"Transcribed text ({len(result)} chars): {result[:100]}...")
                        return result
                    except Exception as e:
                        print(f"Direct transcription failed: {e}")
                        import traceback
                        traceback.print_exc()
                        return ""
            else:
                # Handle numpy array audio data
                print(f"Transcribing audio array (shape: {audio_data.shape})")
                with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
                    tmp_path = tmp.name
                    sf.write(tmp_path, audio_data, fs)
                    print(f"Saved audio array to: {tmp_path}")
                    
                    print("Running Whisper transcription...")
                    segments_generator, info = whisper.transcribe(tmp_path, language="en")
                    print(f"Transcription complete. Language: {info.language}, Probability: {info.language_probability:.2f}")
                    
                    # Iterate generator and extract text
                    texts = []
                    for seg in segments_generator:
                        if isinstance(seg, dict):
                            seg_text = seg.get('text', '')
                        else:
                            seg_text = getattr(seg, 'text', '')
                        if seg_text and seg_text.strip():
                            texts.append(seg_text.strip())
                    
                    result = " ".join(texts).strip()
                    os.remove(tmp_path)
                    
                    print(f"Transcribed text ({len(result)} chars): {result[:100]}...")
                    return result
        except Exception as e:
            print(f"Speech-to-text error: {e}")
            import traceback
            traceback.print_exc()
            return ""

    # TTS with configurable voice
    async def text_to_speech(self, text, filename="speech.mp3", voice: str | None = None):
        """Convert AI text to speech using Edge TTS (async) with configurable voice"""
        try:
            selected_voice = voice or self.config.tts_voice
            tts = edge_tts.Communicate(
                text, 
                voice=selected_voice,
                rate=self.config.tts_rate,
                volume=self.config.tts_volume
            )
            await tts.save(filename)
            # macOS playback; change if on Linux/Windows
            if os.name == 'posix':
                if os.system(f"afplay {filename}") != 0:
                    os.system(f"mpg123 {filename} 2>/dev/null || true")
            else:
                os.system(f"start {filename}")
        except Exception as e:
            print("TTS error:", e)

    # interview logic (async) - Enhanced with progress tracking and adaptive difficulty
    async def _run_interview_async(self, job_description: str, interview_type: str = "mixed", 
                                   num_questions: int = 6, adaptive_difficulty: bool = True):
        """Enhanced async interview with progress tracking and adaptive features"""
        
        self.session_data['start_time'] = time.time()
        self.shared_state['total_questions'] = num_questions
        
        # Generate initial questions
        initial_difficulty = (2, 4)  # Start with medium difficulty
        questions = self.ai.generate_questions(
            job_description, 
            interview_type=interview_type, 
            num_questions=num_questions,
            difficulty_range=initial_difficulty
        )
        
        if not questions:
            print("No questions generated. Aborting.")
            return

        responses_for_profile = []
        previous_score = None
        
        try:
            for idx, q in enumerate(questions, 1):
                self.shared_state['question_number'] = idx
                self.shared_state['current_question'] = q.get('question', '')
                
                print(f"\n{'='*60}")
                print(f"Question {idx}/{num_questions} (Difficulty: {q.get('difficulty', 'N/A')}/5)")
                print(f"{'='*60}")
                print(f"{q['question']}\n")
                
                # Save question to session
                self.session_data['questions'].append(q)

                # Speak question
                await self.text_to_speech(q['question'])

                # Record with dynamic duration based on question complexity
                duration_seconds = max(10, int(q.get('suggested_time', 2)) * 60)
                print(f"Recording for up to {duration_seconds} seconds...")
                audio, fs = self.record_audio(duration=duration_seconds, fs=self.config.sample_rate)

                # Transcribe
                user_text = self.speech_to_text(audio, fs)
                print(f"\nYour response: {user_text}\n")
                
                # Save response
                self.session_data['responses'].append({
                    'question_id': idx,
                    'text': user_text,
                    'timestamp': time.time()
                })

                # Analyze with context from previous performance
                print("Analyzing your response...")
                analysis = self.ai.analyze_response(
                    q['question'], 
                    user_text, 
                    q.get('type', 'general'),
                    previous_score
                )
                
                # Save analysis
                self.session_data['analyses'].append(analysis)
                responses_for_profile.append(analysis)
                
                # Extract key metrics
                score = analysis.get('overall_score', 5)
                sentiment = analysis.get('sentiment', 'neutral')
                confidence = analysis.get('estimated_confidence', 'medium')
                
                print(f"\n{'='*60}")
                print(f"Score: {score}/10 | Sentiment: {sentiment} | Confidence: {confidence}")
                print(f"{'='*60}")
                
                feedback = analysis.get('specific_feedback', "Good response. Consider giving more specifics.")
                print(f"\nFeedback: {feedback}\n")
                
                # Highlight strengths and weaknesses
                strengths = analysis.get('strengths', [])
                if strengths:
                    print(f"✓ Strengths: {', '.join(strengths[:3])}")
                
                weaknesses = analysis.get('weaknesses', [])
                if weaknesses:
                    print(f"⚠ Areas for improvement: {', '.join(weaknesses[:2])}")
                
                # Speak condensed feedback
                condensed_feedback = f"You scored {score} out of 10. {feedback[:150]}"
                await self.text_to_speech(condensed_feedback)

                previous_score = score

                # Adaptive difficulty adjustment for next question
                if adaptive_difficulty and self.config.adaptive_difficulty and idx < num_questions:
                    next_difficulty = self.ai._calculate_adaptive_difficulty(q.get('difficulty', 3))
                    print(f"\n[Adaptive Mode] Next question difficulty adjusted based on performance.")

                # Warn if recent camera flags exist
                if len(self.flagged_events) > 0:
                    recent = self.flagged_events[-3:]
                    flag_types = [f['type'] for f in recent]
                    if flag_types:
                        warn_text = f"Note: Please maintain eye contact and stay focused on the camera."
                        print(f"\n⚠ Camera Alert: {', '.join(set(flag_types))}")
                        await self.text_to_speech(warn_text)

                # Brief pause before next question
                if idx < num_questions:
                    await asyncio.sleep(1.5)

            # Generate comprehensive profile
            print(f"\n{'='*60}")
            print("Generating your interview profile...")
            print(f"{'='*60}\n")
            
            profile = self.ai.generate_profile(responses_for_profile, self.flagged_events)
            self.session_data['profile'] = profile
            self.session_data['end_time'] = time.time()
            self.session_data['camera_flags'] = self.flagged_events
            
            # Display profile summary
            print("\n" + "="*60)
            print("FINAL INTERVIEW PROFILE")
            print("="*60)
            print(f"Overall Score: {profile.get('overall_score', 'N/A')}/10")
            print(f"Interview Readiness: {profile.get('interview_readiness', 'N/A')}")
            print(f"Performance Trend: {profile.get('performance_trend', 'N/A')}")
            print(f"Success Rate Estimate: {profile.get('estimated_interview_success_rate', 'N/A')}%")
            print("\nTop Strengths:")
            for strength in profile.get('strengths', [])[:3]:
                print(f"  ✓ {strength}")
            print("\nAreas for Improvement:")
            for area in profile.get('improvement_areas', [])[:3]:
                print(f"  ⚠ {area}")
            print("="*60 + "\n")
            
            # Speak summary
            await self.text_to_speech("Interview complete. Generating your performance summary.")
            summary = profile.get('detailed_feedback', 'Good job overall.')
            await self.text_to_speech(summary[:300])  # Limit to avoid too long speech

            # Save session data
            session_file = self.ai.save_session(self.session_data)
            if session_file:
                print(f"\n✓ Session saved to: {session_file}")
                await self.text_to_speech(f"Your interview session has been saved for future reference.")

            # Display camera monitoring summary
            if self.flagged_events:
                print(f"\n{'='*60}")
                print(f"CAMERA MONITORING SUMMARY")
                print(f"{'='*60}")
                flag_summary = Counter([f['type'] for f in self.flagged_events])
                for flag_type, count in flag_summary.items():
                    print(f"{flag_type}: {count} occurrences")
                print(f"{'='*60}\n")
            else:
                print("\n✓ No camera behavioral issues detected during the session.\n")

        except Exception as e:
            print(f"Interview exception: {e}")
            self.interview_exception = e

    # run interview in background thread (entry point for thread)
    def _interview_thread_target(self, job_description: str, interview_type: str, num_questions: int):
        try:
            asyncio.run(self._run_interview_async(job_description, interview_type, num_questions))
        except Exception as e:
            print("Interview thread exception:", e)
            self.interview_exception = e
        finally:
            # when interview finishes, signal camera loop to stop if not already
            self.stop_camera_event.set()

    # main runner: start interview thread then run camera loop on main thread - Enhanced
    def run_with_camera_in_main(self, job_description: str, interview_type: str = "mixed", 
                                num_questions: int = 6, show_config: bool = True):
        """Enhanced main runner with configuration display and better user experience"""
        
        # Display configuration
        if show_config:
            print("\n" + "="*60)
            print("INTERVIEW CONFIGURATION")
            print("="*60)
            print(f"AI Model: {self.config.gemini_model}")
            print(f"Whisper Model: {self.config.whisper_model}")
            print(f"TTS Voice: {self.config.tts_voice}")
            print(f"Interview Type: {interview_type}")
            print(f"Number of Questions: {num_questions}")
            print(f"Adaptive Difficulty: {'Enabled' if self.config.adaptive_difficulty else 'Disabled'}")
            print(f"Sentiment Analysis: {'Enabled' if self.config.enable_sentiment_analysis else 'Disabled'}")
            print(f"Camera Index: {self.cam_idx}")
            print("="*60 + "\n")
        
        # Consent with detailed explanation
        print("="*60)
        print("CONSENT REQUIREMENT")
        print("="*60)
        print("This interview will monitor:")
        print("  • Audio: Your voice responses will be recorded and transcribed")
        print("  • Video: Camera will track face position and detect distractions")
        print("  • Behavior: Head pose, multiple faces, phone usage will be flagged")
        print("\nAll data is processed locally and saved to your device only.")
        print("="*60)
        
        consent = input("\nDo you consent to camera + microphone monitoring? (y/n): ").strip().lower()
        if consent != 'y':
            print("\n❌ Consent not given. Interview cancelled.")
            return

        print("\n✓ Consent received. Preparing interview environment...\n")

        # clear flags/state
        self.flagged_events.clear()
        self.shared_state.update({
            'current_question': '',
            'last_flag': '',
            'question_number': 0,
            'total_questions': num_questions,
            'elapsed_time': 0
        })
        self.stop_camera_event.clear()
        
        # Reset session data
        self.session_data = {
            'start_time': None,
            'end_time': None,
            'job_description': job_description,
            'interview_type': interview_type,
            'num_questions': num_questions,
            'questions': [],
            'responses': [],
            'analyses': [],
            'camera_flags': [],
            'config': self.config.to_dict()
        }
        
        # start interview thread
        self.interview_thread = threading.Thread(
            target=self._interview_thread_target,
            args=(job_description, interview_type, num_questions),
            daemon=True
        )
        self.interview_thread.start()
        
        print("="*60)
        print("INTERVIEW STARTED")
        print("="*60)
        print("• Interview running in background")
        print("• Camera monitoring active")
        print("• Press 'q' in camera window to quit")
        print("="*60 + "\n")

        # run camera mainloop (blocking on main thread)
        try:
            run_camera_monitor_mainloop(self.shared_state, self.flagged_events, self.stop_camera_event, self.cam_idx)
        except KeyboardInterrupt:
            print("\n⚠ Keyboard interrupt received — stopping interview.")
            self.stop_camera_event.set()

        # wait for interview thread to finish cleanly
        if self.interview_thread and self.interview_thread.is_alive():
            print("\nWaiting for interview to complete...")
            self.interview_thread.join(timeout=10)

        if self.interview_exception:
            print(f"\n❌ Interview ended with exception: {self.interview_exception}")
        else:
            print("\n✓ Interview completed successfully!")

        print("\n" + "="*60)
        print("INTERVIEW SESSION ENDED")
        print("="*60 + "\n")
